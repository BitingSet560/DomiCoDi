// Utilidades de fechas y formato. Sin dependencias de servidor: se pueden usar en cualquier lado.

export const TZ = "America/Mexico_City";
export const TERMS_VERSION = "2026-11-v1";

export type Frequency = "weekly" | "biweekly" | "monthly";

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** Fecha de hoy en la Ciudad de México, "YYYY-MM-DD". */
export function todayMx(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
}

function parseDate(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

function toDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Primera fecha de cobro (>= hoy) según la frecuencia y el día de cobro del plan. */
export function firstChargeDate(frequency: Frequency, chargeDay: number, today = todayMx()): string {
  const d = parseDate(today);
  if (frequency === "monthly") {
    if (d.getUTCDate() > chargeDay) d.setUTCMonth(d.getUTCMonth() + 1);
    d.setUTCDate(chargeDay);
    return toDateString(d);
  }
  const isoDow = ((d.getUTCDay() + 6) % 7) + 1;
  d.setUTCDate(d.getUTCDate() + ((chargeDay - isoDow + 7) % 7));
  return toDateString(d);
}

/** Siguiente fecha de cobro después de `date` según la frecuencia. */
export function advanceDate(frequency: Frequency, date: string): string {
  const d = parseDate(date);
  if (frequency === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else if (frequency === "biweekly") d.setUTCDate(d.getUTCDate() + 14);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return toDateString(d);
}

/** Vigencia de un plan: fechas "YYYY-MM-DD" o null si no tiene límite. */
export type Validity = { valid_from: string | null; valid_until: string | null };
type PlanTiming = Validity & { frequency: Frequency; charge_day: number };

/** "upcoming": aún no inicia · "current": vigente · "ended": ya terminó. */
export function validityState(v: Validity, today = todayMx()): "upcoming" | "current" | "ended" {
  if (v.valid_until && today > v.valid_until) return "ended";
  if (v.valid_from && today < v.valid_from) return "upcoming";
  return "current";
}

/** Primer cobro de una nueva domiciliación respetando la vigencia; null si ya no cabe ningún cobro. */
export function planFirstChargeDate(p: PlanTiming, today = todayMx()): string | null {
  const from = p.valid_from && p.valid_from > today ? p.valid_from : today;
  const first = firstChargeDate(p.frequency, p.charge_day, from);
  return p.valid_until && first > p.valid_until ? null : first;
}

/** Cuántos cobros habrá desde `first` hasta el fin de la vigencia (null si no tiene fin). */
export function countCharges(p: PlanTiming, first: string): number | null {
  if (!p.valid_until) return null;
  let n = 0;
  for (let d = first; d <= p.valid_until; d = advanceDate(p.frequency, d)) n++;
  return n;
}

const longDate = new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

/** "Del 1 ene 2027 al 30 jun 2027", "Desde …", "Hasta …" o "Sin fecha de término". */
export function validityLabel(v: Validity): string {
  const f = (s: string) => longDate.format(parseDate(s));
  if (v.valid_from && v.valid_until) return `Del ${f(v.valid_from)} al ${f(v.valid_until)}`;
  if (v.valid_from) return `Desde el ${f(v.valid_from)}, sin fecha de término`;
  if (v.valid_until) return `Hasta el ${f(v.valid_until)}`;
  return "Sin fecha de término";
}

export const VALIDITY_STATUS = {
  upcoming: { label: "Próximamente", tone: "bg-sky-100 text-sky-800" },
  current: { label: "Vigente", tone: "bg-brand-100 text-brand-800" },
  ended: { label: "Vigencia terminada", tone: "bg-slate-100 text-slate-500" },
} as const;

export const HISTORY_ACTION: Record<string, { label: string; dot: string }> = {
  created: { label: "Alta", dot: "bg-brand-600" },
  paused: { label: "Pausada", dot: "bg-amber-500" },
  resumed: { label: "Reactivada", dot: "bg-brand-600" },
  preferences: { label: "Preferencias modificadas", dot: "bg-slate-400" },
  plan_changed: { label: "Plan modificado", dot: "bg-sky-500" },
  cancelled: { label: "Cancelada", dot: "bg-rose-600" },
  completed: { label: "Finalizada", dot: "bg-sky-600" },
};

export const HISTORY_ACTOR: Record<string, string> = {
  customer: "Cliente",
  company: "Empresa",
  system: "Automático",
};

/** Folio legible del comprobante de un cobro, p. ej. "DC-3F9A21B0". */
export function receiptFolio(chargeId: string): string {
  return `DC-${chargeId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

export function frequencyLabel(frequency: Frequency, chargeDay: number): string {
  switch (frequency) {
    case "weekly":
      return `Cada semana, los ${WEEKDAYS[chargeDay - 1]}`;
    case "biweekly":
      return `Cada 2 semanas, los ${WEEKDAYS[chargeDay - 1]}`;
    case "monthly":
      return `Cada mes, el día ${chargeDay}`;
  }
}

export function frequencyShort(frequency: Frequency): string {
  return { weekly: "semanal", biweekly: "quincenal", monthly: "mensual" }[frequency];
}

const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
export function formatMoney(n: number): string {
  return money.format(n);
}

export function formatDate(s: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(parseDate(s));
}

export function formatDateTime(d: Date | string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(d));
}

export function formatHour(h: number): string {
  return `${String(h).padStart(2, "0")}:00`;
}

export const CHARGE_STATUS: Record<string, { label: string; tone: string }> = {
  scheduled: { label: "Programado", tone: "bg-slate-100 text-slate-700" },
  requesting: { label: "Enviando", tone: "bg-sky-100 text-sky-800" },
  requested: { label: "Esperando autorización", tone: "bg-amber-100 text-amber-800" },
  paid: { label: "Pagado", tone: "bg-brand-100 text-brand-800" },
  failed: { label: "No autorizado", tone: "bg-rose-100 text-rose-800" },
  cancelled: { label: "Cancelado", tone: "bg-slate-100 text-slate-500" },
};

const CHANNEL_NAME: Record<string, string> = { whatsapp: "WhatsApp", sms: "SMS" };

/** Etiqueta del estado de envío de un aviso, o null si el evento no se notifica. */
export function notifyLabel(status: string | null, channel: string | null): { label: string; tone: string } | null {
  const ch = CHANNEL_NAME[channel ?? ""] ?? "";
  switch (status) {
    case "pending":
    case "sending":
      return { label: `Enviando ${ch}…`, tone: "bg-sky-100 text-sky-800" };
    case "sent":
      return { label: `${ch} enviado`, tone: "bg-brand-100 text-brand-800" };
    case "simulated":
      return { label: `${ch} (simulado)`, tone: "bg-slate-200 text-slate-700" };
    case "failed":
      return { label: `${ch} no enviado`, tone: "bg-rose-100 text-rose-800" };
    default:
      return null;
  }
}

export const MANDATE_STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Activo", tone: "bg-brand-100 text-brand-800" },
  paused: { label: "En pausa", tone: "bg-amber-100 text-amber-800" },
  completed: { label: "Finalizado", tone: "bg-sky-100 text-sky-800" },
  cancelled: { label: "Cancelado", tone: "bg-slate-100 text-slate-500" },
};
