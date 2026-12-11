import Link from "next/link";
import { payoutSummary } from "./payout-status";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  cancelByCompanyAction,
  chargeNowAction,
  runTickAction,
  seedDemoAction,
} from "@/app/actions";
import { CancelMandateForm } from "@/components/cancel-mandate";
import { CANCEL_REASONS } from "@/lib/mandates";
import { AutoRefresh, SubmitButton } from "@/components/client";
import { Badge, btn, Card, CardTitle, Skeleton, Stat } from "@/components/ui";
import { requireCompany } from "@/lib/auth";
import {
  getCompany,
  getCompanyActivity,
  getCompanyMandates,
  getKpis,
  getPlans,
} from "@/lib/data";
import {
  CHARGE_STATUS,
  formatDate,
  formatDateTime,
  formatHour,
  formatMoney,
  frequencyLabel,
  MANDATE_STATUS,
  validityLabel,
  validityState,
  VALIDITY_STATUS,
} from "@/lib/format";
import { PlanForm } from "./plan-form";

export default function EmpresaPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-28" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  await connection();
  const session = await requireCompany();
  const company = await getCompany(session.companyId);
  if (!company) return null;
  const [kpis, plans, mandates, activity] = await Promise.all([
    getKpis(company.id),
    getPlans(company.id),
    getCompanyMandates(company.id),
    getCompanyActivity(company.id),
  ]);
  const closed = kpis.paid + kpis.failed;
  const recovery = closed ? Math.round((kpis.paid / closed) * 100) : null;

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={6} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">
            Panel de empresa · {session.userName}
          </p>
          <h1 className="text-2xl font-bold">{company.name}</h1>
          <p className="mt-1 text-xs text-slate-500">
            {payoutSummary(company)}
            {" · "}
            <Link
              href="/empresa/cuenta"
              className="font-medium text-brand-700 hover:underline"
            >
              Datos de cobro
            </Link>
            {" · "}
            <Link
              href="/empresa/reportes"
              className="font-medium text-brand-700 hover:underline"
            >
              Reportes
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {plans.length === 0 && (
            <form action={seedDemoAction}>
              <SubmitButton className={btn.secondary} pending="Cargando…">
                Cargar datos de ejemplo
              </SubmitButton>
            </form>
          )}
          <form action={runTickAction}>
            <SubmitButton className={btn.secondary} pending="Ejecutando…">
              Ejecutar ciclo de cobranza
            </SubmitButton>
          </form>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat
          label="Tasa de recuperación"
          value={recovery === null ? "—" : `${recovery}%`}
          hint={`${kpis.paid} pagados de ${closed} cerrados`}
        />
        <Stat
          label="Cobrado"
          value={formatMoney(kpis.collected)}
          hint="Vía CoDi / SPEI"
        />
        <Stat
          label="Por cobrar"
          value={formatMoney(kpis.pending)}
          hint={`${kpis.open} solicitudes abiertas`}
        />
        <Stat
          label="Rescatados por reintento"
          value={kpis.rescued}
          hint={`${kpis.firstTry} pagados al primer intento`}
        />
        <Stat
          label="Tiempo para autorizar"
          value={kpis.avgMinutes === null ? "—" : `${kpis.avgMinutes} min`}
          hint={`${kpis.activeMandates} mandatos activos`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardTitle
              aside={
                <span className="text-xs text-slate-500">
                  {mandates.length} clientes
                </span>
              }
            >
              Clientes y mandatos
            </CardTitle>
            {mandates.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Aún no hay clientes. Comparte el QR de un plan para que se den
                de alta.
              </p>
            ) : (
              <div className="-mx-5 overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-2 font-medium">Cliente</th>
                      <th className="px-2 py-2 font-medium">Plan</th>
                      <th className="px-2 py-2 font-medium">Próximo cobro</th>
                      <th className="px-2 py-2 font-medium">Estado</th>
                      <th className="px-5 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {mandates.map((m) => {
                      const open = m.open_charge_status
                        ? CHARGE_STATUS[m.open_charge_status]
                        : null;
                      const last = m.last_status
                        ? CHARGE_STATUS[m.last_status]
                        : null;
                      return (
                        <tr
                          key={m.id}
                          className="border-b border-slate-100 last:border-0"
                        >
                          <td className="px-5 py-3">
                            <Link
                              href={`/empresa/clientes/${m.id}`}
                              className="font-medium text-brand-800 hover:underline"
                            >
                              {m.customer_name}
                            </Link>
                            <p className="text-xs text-slate-500">{m.phone}</p>
                          </td>
                          <td className="px-2 py-3">
                            {m.plan_name}
                            <p className="text-xs text-slate-500">
                              {formatMoney(m.amount)}
                            </p>
                          </td>
                          <td className="px-2 py-3">
                            {formatDate(m.next_charge_date)}
                            <p className="text-xs text-slate-500">
                              hora óptima {formatHour(m.preferred_hour)}
                            </p>
                          </td>
                          <td className="px-2 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <Badge tone={MANDATE_STATUS[m.status].tone}>
                                {MANDATE_STATUS[m.status].label}
                              </Badge>
                              <Link
                                href={`/empresa/clientes/${m.id}`}
                                className="text-xs text-brand-700 hover:underline"
                              >
                                Ver historial
                              </Link>
                              {(open ?? last) && (
                                <Badge tone={(open ?? last)!.tone}>
                                  {(open ?? last)!.label}
                                </Badge>
                              )}
                              {m.status === "cancelled" && m.cancelled_by && (
                                <p className="max-w-48 text-xs text-slate-500">
                                  Por{" "}
                                  {m.cancelled_by === "company"
                                    ? "la empresa"
                                    : "el cliente"}
                                  {m.cancelled_at
                                    ? ` · ${formatDateTime(m.cancelled_at)}`
                                    : ""}
                                  {m.cancel_reason
                                    ? ` · ${m.cancel_reason}`
                                    : ""}
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="flex flex-col items-end gap-1.5">
                              {m.status === "active" &&
                                m.open_charge_status !== "requested" && (
                                  <form
                                    action={chargeNowAction.bind(null, m.id)}
                                  >
                                    <SubmitButton
                                      className={btn.small}
                                      pending="Enviando…"
                                    >
                                      Cobrar ahora
                                    </SubmitButton>
                                  </form>
                                )}
                              {(m.status === "active" ||
                                m.status === "paused") && (
                                <CancelMandateForm
                                  title={`¿Cancelar la domiciliación de ${m.customer_name}?`}
                                  action={cancelByCompanyAction.bind(
                                    null,
                                    m.id,
                                  )}
                                  reasons={CANCEL_REASONS.company}
                                  label="Cancelar"
                                  warning={`Se dejará de cobrar a ${m.customer_name} y se le avisará por su canal. Para volver a cobrarle tendrá que darse de alta otra vez.`}
                                />
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardTitle>Actividad reciente</CardTitle>
            {activity.length === 0 ? (
              <p className="text-sm text-slate-500">Sin actividad todavía.</p>
            ) : (
              <ul className="space-y-3">
                {activity.map((e) => (
                  <li key={e.id} className="flex gap-3 text-sm">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" />
                    <div>
                      <p>
                        <span className="font-medium">{e.customer_name}</span>{" "}
                        <span className="text-slate-500">· {e.plan_name}</span>
                      </p>
                      <p className="text-slate-600">{e.message}</p>
                      <p className="text-xs text-slate-400">
                        {formatDateTime(e.created_at)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Planes</CardTitle>
            {plans.length === 0 ? (
              <p className="text-sm text-slate-500">
                Crea tu primer plan para obtener su QR de alta.
              </p>
            ) : (
              <ul className="space-y-2">
                {plans.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/empresa/planes/${p.id}`}
                      className="flex items-center justify-between rounded-xl border border-slate-200 p-3 hover:border-brand-400"
                    >
                      <div>
                        <p className="font-medium">{p.name}</p>
                        <p className="text-xs text-slate-500">
                          {frequencyLabel(p.frequency, p.charge_day)}
                        </p>
                        {(p.valid_from || p.valid_until) && (
                          <p className="mt-1 text-xs text-slate-500">
                            <Badge
                              tone={VALIDITY_STATUS[validityState(p)].tone}
                            >
                              {VALIDITY_STATUS[validityState(p)].label}
                            </Badge>{" "}
                            {validityLabel(p)}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">
                          {formatMoney(p.amount)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {p.mandates_active} activos · ver QR
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardTitle>Nuevo plan</CardTitle>
            <PlanForm />
          </Card>
        </div>
      </div>
    </div>
  );
}
