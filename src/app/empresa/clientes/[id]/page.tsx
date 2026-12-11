import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { cancelByCompanyAction, resendReceiptAction } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { CancelMandateForm } from "@/components/cancel-mandate";
import { StatusHistory } from "@/components/status-history";
import { Badge, btn, Card, CardTitle, Skeleton } from "@/components/ui";
import { requireCompany } from "@/lib/auth";
import { getCompanyMandate, getMandateCharges } from "@/lib/data";
import {
  CHARGE_STATUS,
  formatDate,
  formatDateTime,
  formatHour,
  formatMoney,
  frequencyLabel,
  MANDATE_STATUS,
  notifyLabel,
} from "@/lib/format";
import { CANCEL_REASONS, getHistory } from "@/lib/mandates";

export default function MandateDetailPage({ params }: PageProps<"/empresa/clientes/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[560px] max-w-4xl" />}>
      <MandateDetail params={params} />
    </Suspense>
  );
}

async function MandateDetail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const session = await requireCompany();
  const m = await getCompanyMandate(session.companyId, id);
  if (!m) notFound();
  const [history, charges] = await Promise.all([getHistory([m.id]), getMandateCharges(m.id)]);
  const open = m.status === "active" || m.status === "paused";
  const status = MANDATE_STATUS[m.status];

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href="/empresa" className="text-sm text-slate-500 hover:underline">
        ← Volver al panel
      </Link>
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-brand-700">{m.plan_name}</p>
            <h1 className="text-2xl font-bold">{m.customer_name}</h1>
            <p className="text-sm text-slate-500">{m.phone}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500">Estatus actual</p>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-sm md:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-500">Monto</dt>
            <dd className="font-medium">{formatMoney(m.amount)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Frecuencia</dt>
            <dd className="font-medium">{frequencyLabel(m.frequency, m.charge_day)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{open ? "Próximo cobro" : "Alta"}</dt>
            <dd className="font-medium">
              {open ? `${formatDate(m.next_charge_date)} · ${formatHour(m.preferred_hour)}` : formatDateTime(m.accepted_at)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Fin de vigencia</dt>
            <dd className="font-medium">{m.valid_until ? formatDate(m.valid_until) : "Sin fecha de término"}</dd>
          </div>
        </dl>
        {open && (
          <CancelMandateForm
            action={cancelByCompanyAction.bind(null, m.id)}
            reasons={CANCEL_REASONS.company}
            label="Cancelar domiciliación"
            title={`¿Cancelar la domiciliación de ${m.customer_name}?`}
            warning="El cliente dejará de recibir solicitudes de cobro y le avisaremos de la cancelación."
          />
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardTitle>Historial de estatus</CardTitle>
          <StatusHistory entries={history.get(m.id) ?? []} viewer="company" />
        </Card>
        <Card>
          <CardTitle>Cobros</CardTitle>
          {charges.length === 0 ? (
            <p className="text-sm text-slate-500">Aún no hay cobros.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {charges.map((c) => {
                const s = CHARGE_STATUS[c.status];
                return (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                    <div>
                      <p className="font-medium">{formatDate(c.due_date)}</p>
                      <p className="text-xs text-slate-500">
                        {c.attempts} intento(s){c.paid_at ? ` · pagado ${formatDateTime(c.paid_at)}` : ""}
                      </p>
                      {c.status === "paid" && <ReceiptInfo charge={c} />}
                    </div>
                    <div className="text-right">
                      <p className="tabular-nums">{formatMoney(c.amount)}</p>
                      <Badge tone={s?.tone ?? ""}>{s?.label ?? c.status}</Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Estado de la confirmación de pago que se le mandó al cliente, con reenvío y comprobante. */
function ReceiptInfo({
  charge: c,
}: {
  charge: { id: string; receipt_status: string | null; receipt_channel: string | null; receipt_at: Date | null };
}) {
  const n = notifyLabel(c.receipt_status, c.receipt_channel);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      <span className="text-slate-500">Confirmación al cliente:</span>
      {n ? <Badge tone={n.tone}>{n.label}</Badge> : <span className="text-slate-500">solo en su panel</span>}
      <Link href={`/comprobante/${c.id}`} className="font-medium text-brand-700 hover:underline">
        Comprobante
      </Link>
      <form action={resendReceiptAction.bind(null, c.id)}>
        <SubmitButton className={`${btn.small} !px-2 !py-0.5 !text-xs`} pending="Enviando…">
          Reenviar
        </SubmitButton>
      </form>
    </div>
  );
}
