import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { btn, Card, CardTitle, Skeleton, Stat } from "@/components/ui";
import { requireCompany } from "@/lib/auth";
import { getCompany } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { getCompanyReport, parseMonth, type CompanyReport } from "@/lib/reports";
import { ExpectedVsCollectedChart, PaymentsByPlanChart, PrintButton } from "./charts";

export default function ReportesPage({ searchParams }: PageProps<"/empresa/reportes">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-28" />
          <Skeleton className="h-80" />
        </div>
      }
    >
      <Reporte searchParams={searchParams} />
    </Suspense>
  );
}

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

async function Reporte({ searchParams }: { searchParams: PageProps<"/empresa/reportes">["searchParams"] }) {
  await connection();
  const session = await requireCompany();
  const sp = await searchParams;
  const m = parseMonth(typeof sp.mes === "string" ? sp.mes : null);
  const [company, report] = await Promise.all([getCompany(session.companyId), getCompanyReport(session.companyId, m)]);
  if (!company) return null;
  const { totals } = report;
  const download = (tipo: string) => `/empresa/reportes/descargar?tipo=${tipo}&mes=${m.month}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/empresa" className="text-sm text-slate-500 hover:underline print:hidden">
            ← Volver al panel
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Reporte de cobranza</h1>
          <p className="text-sm text-slate-600">
            {company.name} · {m.label}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Link href={`/empresa/reportes?mes=${m.prev}`} className={btn.small} aria-label="Mes anterior">
            ←
          </Link>
          <form className="flex items-center gap-2">
            <input
              type="month"
              name="mes"
              defaultValue={m.month}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm"
              aria-label="Mes del reporte"
            />
            <button type="submit" className={btn.small}>
              Ver
            </button>
          </form>
          <Link href={`/empresa/reportes?mes=${m.next}`} className={btn.small} aria-label="Mes siguiente">
            →
          </Link>
        </div>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-slate-600">Descarga el detalle para abrirlo en Excel o compartir el reporte.</p>
        <div className="flex flex-wrap gap-2">
          <a href={download("cobros")} className={btn.secondary}>
            Cobros del mes (CSV)
          </a>
          <a href={download("suscripciones")} className={btn.secondary}>
            Suscripciones (CSV)
          </a>
          <PrintButton className={btn.primary} />
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat
          label="Suscripciones activas"
          value={report.subscriptions.active}
          hint={`${report.subscriptions.paused} en pausa · ${report.subscriptions.cancelled} canceladas · ${report.subscriptions.completed} finalizadas`}
        />
        <Stat label="Ingreso esperado" value={formatMoney(report.expected)} hint={`${count(report)} cobros en el mes`} />
        <Stat label="Cobrado" value={formatMoney(totals.paid.amount)} hint={`${pct(report.collectedShare)} de lo esperado`} />
        <Stat
          label="Tasa de éxito"
          value={pct(report.successRate)}
          hint={`${totals.paid.count} cobrados de ${totals.paid.count + totals.failed.count} cerrados`}
        />
        <Stat label="Pendiente" value={formatMoney(totals.pending.amount)} hint={`${totals.pending.count} por cobrar`} />
      </div>

      <Card>
        <CardTitle>Cobros del mes por estado</CardTitle>
        <StatusBar report={report} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-5 [&>*]:min-w-0">
        <Card className="lg:col-span-3">
          <CardTitle>Fechas de cobro contra ingreso esperado</CardTitle>
          <ExpectedVsCollectedChart daily={report.daily} />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-slate-500 hover:text-slate-700">Ver tabla de datos</summary>
            <DailyTable report={report} />
          </details>
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle>Pagos cobrados por plan</CardTitle>
          <PaymentsByPlanChart plans={report.byPlan} />
        </Card>
      </div>

      <p className="text-xs text-slate-500">
        El ingreso esperado incluye los cobros ya enviados y los que se programarán este mes para las suscripciones
        activas. La tasa de éxito considera solo los cobros cerrados (cobrados o no autorizados después de todos los
        reintentos).
      </p>
    </div>
  );
}

function count(r: CompanyReport): number {
  return r.totals.paid.count + r.totals.failed.count + r.totals.pending.count;
}

const STATUS = [
  { key: "paid", label: "Cobrados", icon: "✓", color: "#0aac23" },
  { key: "failed", label: "No cobrados", icon: "✕", color: "#dc3c3d" },
  { key: "pending", label: "Pendientes", icon: "◷", color: "#fbb315" },
] as const;

/** Barra segmentada: cuánto del mes se cobró, cuánto no y cuánto sigue pendiente. */
function StatusBar({ report }: { report: CompanyReport }) {
  const total = report.expected;
  if (!total) return <p className="text-sm text-slate-500">No hay cobros en este mes.</p>;
  return (
    <div className="space-y-3">
      <div className="flex h-4 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100">
        {STATUS.map((s) => {
          const amount = report.totals[s.key].amount;
          return amount > 0 ? (
            <div
              key={s.key}
              style={{ width: `${(amount / total) * 100}%`, background: s.color }}
              title={`${s.label}: ${formatMoney(amount)}`}
            />
          ) : null;
        })}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {STATUS.map((s) => {
          const t = report.totals[s.key];
          return (
            <div key={s.key} className="flex items-center gap-2 text-sm">
              <span
                className="grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white"
                style={{ background: s.color }}
                aria-hidden
              >
                {s.icon}
              </span>
              <span className="text-slate-700">
                {s.label}: <strong className="tabular-nums text-slate-900">{formatMoney(t.amount)}</strong>{" "}
                <span className="text-slate-500">
                  · {t.count} cobro(s) · {Math.round((t.amount / total) * 100)}%
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DailyTable({ report }: { report: CompanyReport }) {
  const rows = report.daily.filter((d) => d.expected > 0);
  if (!rows.length) return <p className="mt-2 text-slate-500">Sin cobros.</p>;
  return (
    <table className="mt-2 w-full text-left text-xs">
      <thead className="text-slate-500">
        <tr>
          <th className="py-1 font-medium">Fecha</th>
          <th className="py-1 text-right font-medium">Esperado</th>
          <th className="py-1 text-right font-medium">Cobrado</th>
          <th className="py-1 text-right font-medium">No cobrado</th>
          <th className="py-1 text-right font-medium">Pendiente</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((d) => (
          <tr key={d.date} className="border-t border-slate-100">
            <td className="py-1">{d.date}</td>
            <td className="py-1 text-right">{formatMoney(d.expected)}</td>
            <td className="py-1 text-right">{formatMoney(d.collected)}</td>
            <td className="py-1 text-right">{formatMoney(d.failed)}</td>
            <td className="py-1 text-right">{formatMoney(d.pending)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
