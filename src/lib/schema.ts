import { query } from "./db";

// Esquema idempotente: se aplica al arrancar el servidor (instrumentation.ts).
// Para un hackathon basta con CREATE ... IF NOT EXISTS; más adelante, migraciones.
const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS companies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text NOT NULL,
  concept     text NOT NULL,
  amount      numeric(12,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
  -- weekly/biweekly: charge_day = día de la semana ISO (1 lunes .. 7 domingo)
  -- monthly: charge_day = día del mes (1..28)
  frequency   text NOT NULL CHECK (frequency IN ('weekly','biweekly','monthly')),
  charge_day  int  NOT NULL CHECK (charge_day BETWEEN 1 AND 28),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  phone       text NOT NULL UNIQUE CHECK (phone ~ '^[0-9]{10}$'),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Mandato digital: el cliente autoriza que se le ENVÍEN solicitudes de cobro CoDi
-- programadas. No es un débito automático: cada pago se autoriza en su banco.
CREATE TABLE IF NOT EXISTS mandates (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id               uuid NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  customer_id           uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled')),
  next_charge_date      date NOT NULL,
  preferred_hour        int  NOT NULL DEFAULT 10 CHECK (preferred_hour BETWEEN 6 AND 22),
  reminder_days_before  int  NOT NULL DEFAULT 1 CHECK (reminder_days_before BETWEEN 0 AND 7),
  terms_version         text NOT NULL,
  accepted_at           timestamptz NOT NULL DEFAULT now(),
  accepted_ip           text,
  accepted_user_agent   text,
  created_at            timestamptz NOT NULL DEFAULT now()
);
-- Una sola domiciliación abierta (activa o en pausa) por cliente y plan.
CREATE UNIQUE INDEX IF NOT EXISTS mandates_open_per_plan
  ON mandates (plan_id, customer_id) WHERE status IN ('active','paused');

CREATE TABLE IF NOT EXISTS charges (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandate_id          uuid NOT NULL REFERENCES mandates(id) ON DELETE CASCADE,
  due_date            date NOT NULL,
  amount              numeric(12,2) NOT NULL,
  status              text NOT NULL DEFAULT 'scheduled'
                      CHECK (status IN ('scheduled','requesting','requested','paid','failed','cancelled')),
  attempts            int  NOT NULL DEFAULT 0,
  next_attempt_at     timestamptz,
  pey_transaction_id  text,
  codi_id             text,
  requested_at        timestamptz,
  expires_at          timestamptz,
  paid_at             timestamptz,
  last_error          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mandate_id, due_date)
);
CREATE INDEX IF NOT EXISTS charges_status_idx ON charges (status, next_attempt_at);

CREATE TABLE IF NOT EXISTS events (
  id          bigserial PRIMARY KEY,
  mandate_id  uuid NOT NULL REFERENCES mandates(id) ON DELETE CASCADE,
  charge_id   uuid REFERENCES charges(id) ON DELETE CASCADE,
  type        text NOT NULL,
  ref_date    date,
  message     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_mandate_idx ON events (mandate_id, created_at DESC);

-- Avisos por WhatsApp / SMS (v2). El cliente elige el canal al darse de alta.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS notify_channel text NOT NULL DEFAULT 'whatsapp';
DO $$ BEGIN
  ALTER TABLE customers ADD CONSTRAINT customers_notify_channel_chk
    CHECK (notify_channel IN ('whatsapp','sms','none'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- notify_status: NULL = no se notifica; pending -> sending -> sent | simulated | skipped | failed
ALTER TABLE events ADD COLUMN IF NOT EXISTS notify_status text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS notify_channel text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS notify_error text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS notify_attempts int NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN IF NOT EXISTS provider_message_id text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS notified_at timestamptz;
CREATE INDEX IF NOT EXISTS events_notify_pending_idx ON events (created_at) WHERE notify_status = 'pending';

-- Cuentas (v3). Empresas: correo + contraseña. Clientes: celular + OTP (sin contraseña).
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal_name text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS rfc text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS clabe text;
-- Cuenta de Pey donde se depositan los cobros CoDi de esta empresa (bankAccountId).
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pey_bank_account_id text;
-- Estado de la CLABE registrada en Pey (POST /bank-account): PENDING, PROCESSING, ACTIVE, ERROR.
-- Los cobros solo usan la cuenta de la empresa cuando está ACTIVE.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pey_codi_status text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pey_account_error text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pey_account_clabe text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pey_synced_at timestamptz;

CREATE TABLE IF NOT EXISTS company_users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name           text NOT NULL,
  email          text NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at  timestamptz
);

ALTER TABLE customers ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;

-- id = sha256 del token de la cookie (el token en claro nunca se guarda).
CREATE TABLE IF NOT EXISTS sessions (
  id               text PRIMARY KEY,
  role             text NOT NULL CHECK (role IN ('company','customer')),
  company_user_id  uuid REFERENCES company_users(id) ON DELETE CASCADE,
  customer_id      uuid REFERENCES customers(id) ON DELETE CASCADE,
  expires_at       timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone        text NOT NULL,
  purpose      text NOT NULL CHECK (purpose IN ('login','mandate')),
  code_hash    text NOT NULL,
  context      jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts     int NOT NULL DEFAULT 0,
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otp_phone_idx ON otp_codes (phone, created_at DESC);

-- Evidencia de la autorización: el mandato se firmó con un OTP enviado al celular.
ALTER TABLE mandates ADD COLUMN IF NOT EXISTS otp_verified_at timestamptz;

-- Cancelación (v4): quién canceló la domiciliación, cuándo y por qué.
ALTER TABLE mandates ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE mandates ADD COLUMN IF NOT EXISTS cancelled_by text;
ALTER TABLE mandates ADD COLUMN IF NOT EXISTS cancel_reason text;
DO $$ BEGIN
  ALTER TABLE mandates ADD CONSTRAINT mandates_cancelled_by_chk CHECK (cancelled_by IN ('customer','company'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Vigencia de los planes (v5): rango de fechas en el que se puede domiciliar y cobrar.
-- Al terminar la vigencia, las domiciliaciones pasan a 'completed' (finalizadas).
ALTER TABLE plans ADD COLUMN IF NOT EXISTS valid_from date;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS valid_until date;
DO $$ BEGIN
  ALTER TABLE plans ADD CONSTRAINT plans_validity_chk
    CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mandates_status_check'
                    AND pg_get_constraintdef(oid) LIKE '%completed%') THEN
    ALTER TABLE mandates DROP CONSTRAINT IF EXISTS mandates_status_check;
    ALTER TABLE mandates ADD CONSTRAINT mandates_status_check
      CHECK (status IN ('active','paused','cancelled','completed'));
  END IF;
END $$;
-- Índice anterior (impedía volver a domiciliar después de que una domiciliación finalizaba).
DROP INDEX IF EXISTS mandates_one_open_per_plan;

-- Historial de estatus (v6): cada cambio de una domiciliación con fecha, quién lo hizo y el detalle.
CREATE TABLE IF NOT EXISTS mandate_history (
  id          bigserial PRIMARY KEY,
  mandate_id  uuid NOT NULL REFERENCES mandates(id) ON DELETE CASCADE,
  action      text NOT NULL CHECK (action IN ('created','paused','resumed','preferences','plan_changed','cancelled','completed')),
  status      text NOT NULL,
  actor       text NOT NULL CHECK (actor IN ('customer','company','system')),
  detail      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mandate_history_idx ON mandate_history (mandate_id, created_at);
-- Historial inicial de las domiciliaciones que ya existían.
INSERT INTO mandate_history (mandate_id, action, status, actor, detail, created_at)
  SELECT m.id, 'created', 'active', 'customer', 'Alta con mandato digital firmado', m.accepted_at FROM mandates m
   WHERE NOT EXISTS (SELECT 1 FROM mandate_history h WHERE h.mandate_id = m.id AND h.action = 'created');
INSERT INTO mandate_history (mandate_id, action, status, actor, detail, created_at)
  SELECT m.id, 'cancelled', 'cancelled', m.cancelled_by, m.cancel_reason, m.cancelled_at FROM mandates m
   WHERE m.status = 'cancelled' AND m.cancelled_at IS NOT NULL AND m.cancelled_by IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM mandate_history h WHERE h.mandate_id = m.id AND h.action = 'cancelled');

-- Superusuario (v7): el dueño de la plataforma ve el resumen de empresas y usuarios.
-- Las cuentas se crean en /admin/registro con el código secreto ADMIN_SETUP_TOKEN.
CREATE TABLE IF NOT EXISTS platform_admins (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  email          text NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at  timestamptz
);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS admin_id uuid REFERENCES platform_admins(id) ON DELETE CASCADE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'sessions'::regclass AND contype = 'c'
                    AND pg_get_constraintdef(oid) LIKE '%admin%') THEN
    ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_role_check;
    ALTER TABLE sessions ADD CONSTRAINT sessions_role_check CHECK (role IN ('company','customer','admin'));
  END IF;
END $$;
`;

export async function ensureSchema(): Promise<void> {
  await query(SCHEMA);
}
