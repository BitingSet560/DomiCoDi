import { requireEnv } from "./env";

// Solo para servidor. Nunca importes este archivo desde un componente de cliente.
const BASE_URL = process.env.PEY_BASE_URL ?? "https://api.pey.mx";

type Metadata = Record<string, string | number | boolean | null>;

export class PeyError extends Error {
  readonly status: number;
  readonly type?: string;
  readonly requestId?: string;

  constructor(status: number, message: string, type?: string, requestId?: string) {
    super(message);
    this.name = "PeyError";
    this.status = status;
    this.type = type;
    this.requestId = requestId;
  }

  /** Errores 5xx (incluye 503 por mantenimiento): conviene reintentar. Los 4xx no. */
  get retryable(): boolean {
    return this.status >= 500;
  }
}

async function peyFetch<T>(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: init.method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${requireEnv("PEY_API_KEY")}`,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const err = data?.error;
    throw new PeyError(res.status, err?.message ?? res.statusText, err?.type, err?.requestId);
  }
  return data as T;
}

// ---------- POST /codi/pn: solicitud de cobro por notificación push ----------

export type CodiPushInput = {
  /** MXN. Mayor que 0 y hasta 1,000,000. */
  amount: number;
  /** Celular del pagador, 10 dígitos. */
  phoneNumber: string;
  concept?: string;
  /** Vigencia en segundos. Mínimo 360 (6 minutos); Pey usa 360 si se omite. */
  expirationSeconds?: number;
  /** Referencia numérica, hasta 7 dígitos. */
  numRef?: string;
  /** Cuenta que recibe el pago. Si se omite, la cuenta CoDi ligada a tu API key. */
  bankAccountId?: string;
  /** Hasta 50 pares; valores escalares. Pey los devuelve como strings. */
  metadata?: Metadata;
};

export type CodiPushResult = {
  transactionId: string;
  codiId: string;
};

export function createCodiPush(input: CodiPushInput): Promise<CodiPushResult> {
  if (!/^[0-9]{10}$/.test(input.phoneNumber)) {
    throw new RangeError("phoneNumber debe tener exactamente 10 dígitos");
  }
  if (!(input.amount > 0 && input.amount <= 1_000_000)) {
    throw new RangeError("amount debe ser mayor que 0 y de hasta 1,000,000");
  }
  if (input.expirationSeconds !== undefined && input.expirationSeconds < 360) {
    throw new RangeError("expirationSeconds debe ser de al menos 360");
  }
  if (input.numRef !== undefined && !/^[0-9]{1,7}$/.test(input.numRef)) {
    throw new RangeError("numRef debe tener de 1 a 7 dígitos");
  }

  return peyFetch<CodiPushResult>("/codi/pn", {
    method: "POST",
    body: {
      amount: Math.round(input.amount * 100) / 100,
      phoneNumber: input.phoneNumber,
      concept: input.concept,
      expiration: input.expirationSeconds,
      numRef: input.numRef,
      bankAccountId: input.bankAccountId,
      metadata: input.metadata,
    },
  });
}

// ---------- GET /transaction/{id}: estado de una transacción ----------

export type PeyTransaction = {
  id: string;
  status: "PENDING" | "PAID";
  amount: number;
  paymentMethod: "CARD" | "CODI";
  payableType: "PAYMENT_LINK" | "API_CODI_QR" | "API_CODI_PN";
  dateCreated: number; // Unix, segundos
  datePaid?: number; // Unix, segundos; solo cuando ya se pagó
  metadata?: Record<string, unknown>; // tus datos vienen en metadata.externalMetadata
};

export function getTransaction(id: string): Promise<PeyTransaction> {
  return peyFetch<PeyTransaction>(`/transaction/${encodeURIComponent(id)}`, {
    method: "GET",
  });
}

// ---------- POST /bank-account: registra una CLABE para recibir cobros CoDi ----------

export type CodiStatus = "PENDING" | "PROCESSING" | "ACTIVE" | "ERROR";

export type BankAccountInput = {
  /** Nombre corto para identificarla. */
  alias: string;
  /** Nombre legal del titular de la cuenta (persona o empresa). */
  name: string;
  /** 18 dígitos; el banco debe tener CoDi habilitado. */
  clabe: string;
  entity: "BUSINESS" | "PERSON";
  /** RFC: 12 caracteres para empresa, 13 para persona. */
  taxId?: string;
};

export type BankAccount = {
  id: string;
  alias?: string;
  name?: string;
  clabe?: string;
  entity?: "BUSINESS" | "PERSON";
  taxId?: string;
  codiStatus: CodiStatus;
  /** Solo cuando codiStatus es ERROR. */
  errorMessage?: string;
};

/** Pey la da de alta ante Banxico; puede tardar hasta 5 días hábiles en quedar ACTIVE. */
export function createBankAccount(input: BankAccountInput): Promise<BankAccount> {
  return peyFetch<BankAccount>("/bank-account", { method: "POST", body: input });
}

export function getBankAccount(id: string): Promise<BankAccount> {
  return peyFetch<BankAccount>(`/bank-account/${encodeURIComponent(id)}`, { method: "GET" });
}
