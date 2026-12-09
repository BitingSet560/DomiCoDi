import { getSession } from "@/lib/auth";
import { CHARGE_STATUS, frequencyShort, MANDATE_STATUS, type Frequency } from "@/lib/format";
import { getMonthCharges, getSubscriptions, parseMonth } from "@/lib/reports";

// Descarga de reportes en CSV (se abre directo en Excel: UTF-8 con BOM para los acentos).

function csv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    // Evita que Excel interprete celdas como fórmulas.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

const dateTime = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" }).format(d) : "";
const amount = (n: number) => n.toFixed(2);

export async function GET(request: Request) {
  const session = await getSession();
  if (session?.role !== "company") {
    return new Response("Inicia sesión como empresa para descargar reportes.", { status: 401 });
  }
  const url = new URL(request.url);
  const tipo = url.searchParams.get("tipo");
  const m = parseMonth(url.searchParams.get("mes"));

  let body: string;
  let name: string;
  if (tipo === "cobros") {
    const charges = await getMonthCharges(session.companyId, m);
    body = csv([
      ["Fecha de cobro", "Cliente", "Celular", "Plan", "Monto", "Estado", "Resultado", "Intentos", "Pagado el", "Folio CoDi"],
      ...charges.map((c) => [
        c.due_date,
        c.customer_name,
        c.phone,
        c.plan_name,
        amount(c.amount),
        c.projected ? "Programado (aún no se genera)" : (CHARGE_STATUS[c.status]?.label ?? c.status),
        { paid: "Cobrado", failed: "No cobrado", pending: "Pendiente" }[c.bucket],
        c.attempts,
        dateTime(c.paid_at),
        c.codi_id && c.codi_id !== "mock" ? c.codi_id : "",
      ]),
    ]);
    name = `domicodi-cobros-${m.month}.csv`;
  } else if (tipo === "suscripciones") {
    const subs = await getSubscriptions(session.companyId);
    body = csv([
      [
        "Cliente",
        "Celular",
        "Plan",
        "Monto",
        "Frecuencia",
        "Estado",
        "Próximo cobro",
        "Alta",
        "Pagos cobrados",
        "Total cobrado",
        "No cobrados",
        "Pendientes",
        "Tasa de éxito",
        "Cancelado por",
        "Fecha de cancelación",
        "Motivo de cancelación",
      ],
      ...subs.map((s) => {
        const closed = s.paid_count + s.failed_count;
        return [
          s.customer_name,
          s.phone,
          s.plan_name,
          amount(s.amount),
          frequencyShort(s.frequency as Frequency),
          MANDATE_STATUS[s.status]?.label ?? s.status,
          s.status === "active" ? s.next_charge_date : "",
          dateTime(s.accepted_at),
          s.paid_count,
          amount(s.paid_amount),
          s.failed_count,
          s.pending_count,
          closed ? `${Math.round((s.paid_count / closed) * 100)}%` : "",
          s.cancelled_by === "company" ? "Empresa" : s.cancelled_by === "customer" ? "Cliente" : "",
          dateTime(s.cancelled_at),
          s.cancel_reason ?? "",
        ];
      }),
    ]);
    name = `domicodi-suscripciones-${m.month}.csv`;
  } else {
    return new Response("tipo debe ser cobros o suscripciones", { status: 400 });
  }

  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
