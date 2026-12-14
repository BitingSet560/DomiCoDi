import Link from "next/link";
import {
  authorizeAction,
  cancelByCustomerAction,
  payNowAction,
  setMandateStatusAction,
  updateChannelAction,
  updatePreferencesAction,
} from "@/app/actions";
import { CancelMandateForm } from "@/components/cancel-mandate";
import { AutoRefresh, SubmitButton } from "@/components/client";
import { CANCEL_REASONS, getHistory } from "@/lib/mandates";
import { StatusHistory } from "@/components/status-history";
import { Badge, btn, Card, CardTitle } from "@/components/ui";
import { canSimulateAuthorization, isMockTransaction } from "@/lib/codi";
import { getCustomer, getCustomerCharges, getCustomerEvents, getCustomerMandates } from "@/lib/data";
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

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6);

/** Panel del cliente con sesión iniciada. */
export async function CustomerPanel({ customerId: id }: { customerId: string }) {
  const customer = await getCustomer(id);
  if (!customer) return null;

  const [mandates, charges, events] = await Promise.all([
    getCustomerMandates(id),
    getCustomerCharges(id),
    getCustomerEvents(id),
  ]);
  const history = await getHistory(mandates.map((m) => m.id));
  const requested = charges.filter((c) => c.status === "requested");
  const active = mandates.filter((m) => m.status === "active");
  const monthly = active.reduce(
    (sum, m) => sum + m.amount * (m.frequency === "monthly" ? 1 : m.frequency === "biweekly" ? 26 / 12 : 52 / 12),
    0,
  );

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={4} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">Mis compromisos de pago</p>
          <h1 className="text-2xl font-bold">Hola, {customer.name.split(" ")[0]}</h1>
        </div>
        <div className="flex flex-col items-end gap-2">
          <p className="text-sm text-slate-600">
            {active.length} compromisos activos · aprox. <strong>{formatMoney(monthly)}</strong> al mes
          </p>
          <form action={updateChannelAction} className="flex items-center gap-2 text-sm">
            <label htmlFor="notifyChannel" className="text-slate-500">
              Avisos por
            </label>
            <select
              id="notifyChannel"
              name="notifyChannel"
              defaultValue={customer.notify_channel}
              key={customer.notify_channel}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1"
            >
              <option value="whatsapp">WhatsApp</option>
              <option value="sms">SMS</option>
              <option value="none">Solo en la app</option>
            </select>
            <SubmitButton className={btn.small} pending="…">
              Guardar
            </SubmitButton>
          </form>
        </div>
      </div>

      {requested.map((c) => (
        <div
          key={c.id}
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Solicitud de cobro CoDi</p>
            <p className="mt-1 text-lg font-semibold">
              {c.company_name} · {formatMoney(c.amount)}
            </p>
            <p className="text-sm text-slate-600">
              {c.concept} · vence {c.expires_at ? formatDateTime(c.expires_at) : "pronto"} · intento {c.attempts}
            </p>
          </div>
          {canSimulateAuthorization() && isMockTransaction(c.pey_transaction_id) ? (
            <form action={authorizeAction.bind(null, c.id)}>
              <SubmitButton className={btn.primary} pending="Autorizando…">
                Autorizar en mi banco (simulado)
              </SubmitButton>
            </form>
          ) : (
            <p className="text-sm font-medium text-amber-900">Ábrela y autorízala en la app de tu banco.</p>
          )}
        </div>
      ))}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {mandates.length === 0 && (
            <Card>
              <p className="text-sm text-slate-500">No tienes compromisos registrados.</p>
            </Card>
          )}
          {mandates.map((m) => (
            <Card key={m.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-brand-700">{m.company_name}</p>
                  <h2 className="text-lg font-semibold">{m.plan_name}</h2>
                  <p className="text-sm text-slate-500">{frequencyLabel(m.frequency, m.charge_day)}</p>
                </div>
                <div className="text-right">
                  <p className="text-xl font-semibold tabular-nums">{formatMoney(m.amount)}</p>
                  <Badge tone={MANDATE_STATUS[m.status].tone}>{MANDATE_STATUS[m.status].label}</Badge>
                </div>
              </div>

              {m.status === "cancelled" && (
                <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                  {m.cancelled_by === "company" ? `${m.company_name} canceló esta domiciliación` : "Cancelaste esta domiciliación"}
                  {m.cancelled_at ? ` (${formatDateTime(m.cancelled_at)})` : ""}
                  {m.cancel_reason ? `. Motivo: ${m.cancel_reason}.` : "."} No recibirás más solicitudes de cobro.
                </p>
              )}
              {m.status === "completed" && (
                <p className="mt-4 rounded-xl bg-sky-50 p-3 text-sm text-sky-900">
                  Esta domiciliación terminó: el plan tenía vigencia
                  {m.valid_until ? ` hasta el ${formatDate(m.valid_until)}` : ""}. No recibirás más solicitudes de cobro.
                </p>
              )}
              {(m.status === "active" || m.status === "paused") && (
                <>
                  <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-sm md:grid-cols-3">
                    <div>
                      <p className="text-xs text-slate-500">Próximo cobro</p>
                      <p className="font-medium">{formatDate(m.next_charge_date)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Te llegará cerca de las</p>
                      <p className="font-medium">{formatHour(m.preferred_hour)}</p>
                    </div>
                    {m.valid_until && (
                      <div>
                        <p className="text-xs text-slate-500">Último cobro posible</p>
                        <p className="font-medium">{formatDate(m.valid_until)}</p>
                      </div>
                    )}
                    <div>
                      <p className="text-xs text-slate-500">Recordatorio</p>
                      <p className="font-medium">
                        {m.reminder_days_before ? `${m.reminder_days_before} día(s) antes` : "Desactivado"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {m.status === "active" && m.open_charge_status !== "requested" && (
                      <form action={payNowAction.bind(null, m.id)}>
                        <SubmitButton className={btn.small} pending="Enviando…">
                          Pagar ahora
                        </SubmitButton>
                      </form>
                    )}
                    <form
                      action={setMandateStatusAction.bind(
                        null,
                        m.id,
                        m.status === "active" ? "paused" : "active",
                      )}
                    >
                      <SubmitButton className={btn.small}>{m.status === "active" ? "Pausar" : "Reactivar"}</SubmitButton>
                    </form>
                    <CancelMandateForm
                      action={cancelByCustomerAction.bind(null, m.id)}
                      reasons={CANCEL_REASONS.customer}
                      label="Cancelar domiciliación"
                      warning={`Ya no recibirás solicitudes de cobro de ${m.company_name}. Para volver a domiciliar tendrás que darte de alta otra vez con su QR.`}
                    />
                  </div>

                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer text-slate-500 hover:text-slate-700">Preferencias</summary>
                    <form
                      action={updatePreferencesAction.bind(null, m.id)}
                      className="mt-3 flex flex-wrap items-end gap-3"
                    >
                      <label className="text-xs text-slate-600">
                        Hora preferida
                        <select
                          name="preferredHour"
                          defaultValue={m.preferred_hour}
                          className="mt-1 block rounded-lg border border-slate-300 px-2 py-1 text-sm"
                        >
                          {HOURS.map((h) => (
                            <option key={h} value={h}>
                              {formatHour(h)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs text-slate-600">
                        Recordatorio
                        <select
                          name="reminderDays"
                          defaultValue={m.reminder_days_before}
                          className="mt-1 block rounded-lg border border-slate-300 px-2 py-1 text-sm"
                        >
                          {[0, 1, 2, 3].map((d) => (
                            <option key={d} value={d}>
                              {d === 0 ? "Sin recordatorio" : `${d} día(s) antes`}
                            </option>
                          ))}
                        </select>
                      </label>
                      <SubmitButton className={btn.small}>Guardar</SubmitButton>
                    </form>
                  </details>
                </>
              )}
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-slate-500 hover:text-slate-700">
                  Historial de estatus ({history.get(m.id)?.length ?? 0})
                </summary>
                <div className="mt-3">
                  <StatusHistory entries={history.get(m.id) ?? []} viewer="customer" />
                </div>
              </details>
            </Card>
          ))}

          <Card>
            <CardTitle>Historial de cobros</CardTitle>
            {charges.length === 0 ? (
              <p className="text-sm text-slate-500">Todavía no hay cobros.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {charges.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="font-medium">
                        {c.plan_name} <span className="font-normal text-slate-500">· {formatDate(c.due_date)}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {c.paid_at ? (
                          <>
                            Pagado {formatDateTime(c.paid_at)} ·{" "}
                            <Link href={`/comprobante/${c.id}`} className="font-medium text-brand-700 hover:underline">
                              Ver comprobante
                            </Link>
                          </>
                        ) : c.status === "scheduled" && c.next_attempt_at
                          ? `Se enviará ${formatDateTime(c.next_attempt_at)}`
                          : `${c.attempts} intento(s)`}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums">{formatMoney(c.amount)}</span>
                      <Badge tone={CHARGE_STATUS[c.status].tone}>{CHARGE_STATUS[c.status].label}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card className="h-fit">
          <CardTitle>Notificaciones</CardTitle>
          {events.length === 0 ? (
            <p className="text-sm text-slate-500">Sin notificaciones.</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {events.map((e) => (
                <li key={e.id} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs font-medium text-brand-700">{e.company_name}</p>
                  <p className="text-slate-700">{e.message}</p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-400">{formatDateTime(e.created_at)}</p>
                    {(() => {
                      const n = notifyLabel(e.notify_status, e.notify_channel);
                      return (
                        n && (
                          <span title={e.notify_error ?? undefined}>
                            <Badge tone={n.tone}>{n.label}</Badge>
                          </span>
                        )
                      );
                    })()}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
