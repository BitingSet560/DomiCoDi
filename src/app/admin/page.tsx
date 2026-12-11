import { connection } from "next/server";
import { Suspense } from "react";
import { Badge, Card, CardTitle, Skeleton, Stat } from "@/components/ui";
import { getCompaniesOverview, getCompanyUsersOverview, getCustomersOverview, getPlatformTotals } from "@/lib/admin";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime, formatMoney } from "@/lib/format";
import { maskPhone } from "@/lib/validation";

export default function AdminPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[640px]" />}>
      <AdminDashboard />
    </Suspense>
  );
}

const PEY_STATUS: Record<string, { label: string; tone: string }> = {
  ACTIVE: { label: "CLABE activa", tone: "bg-green-100 text-green-800" },
  PENDING: { label: "CLABE en revisión", tone: "bg-amber-100 text-amber-800" },
  PROCESSING: { label: "CLABE en revisión", tone: "bg-amber-100 text-amber-800" },
  ERROR: { label: "CLABE con error", tone: "bg-rose-100 text-rose-800" },
};

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500";
const td = "px-3 py-2.5 align-top";
const fmtDate = (d: Date | null) => (d ? formatDateTime(d) : "—");

async function AdminDashboard() {
  await connection();
  const session = await requireAdmin();
  const [t, companies, users, customers] = await Promise.all([
    getPlatformTotals(),
    getCompaniesOverview(),
    getCompanyUsersOverview(),
    getCustomersOverview(),
  ]);
  const rate = t.closed ? Math.round((t.paid / t.closed) * 100) : null;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Superusuario · {session.userName}</p>
        <h1 className="text-2xl font-bold">Resumen de la plataforma</h1>
        <nav className="mt-2 flex flex-wrap gap-3 text-sm">
          <a href="#empresas" className="text-brand-700 hover:underline">Empresas</a>
          <a href="#usuarios" className="text-brand-700 hover:underline">Usuarios de empresa</a>
          <a href="#clientes" className="text-brand-700 hover:underline">Clientes</a>
        </nav>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Empresas" value={t.companies} hint={`${t.companies_month} nuevas este mes · ${t.company_users} usuarios`} />
        <Stat label="Clientes registrados" value={t.customers} hint={`${t.customers_verified} con celular verificado · ${t.customers_month} nuevos este mes`} />
        <Stat label="Domiciliaciones activas" value={t.mandates_active} hint={rate === null ? "Sin cobros cerrados" : `${rate}% de cobros exitosos`} />
        <Stat label="Cobrado en la plataforma" value={formatMoney(t.collected_total)} hint={`${formatMoney(t.collected_month)} este mes`} />
      </div>

      <Card id="empresas" className="scroll-mt-24">
        <CardTitle aside={<span className="text-xs text-slate-500">{companies.length} empresas</span>}>Empresas dadas de alta</CardTitle>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-slate-200">
              <tr>
                <th className={`${th} pl-5`}>Empresa</th>
                <th className={th}>Alta</th>
                <th className={th}>Cuenta de cobro</th>
                <th className={`${th} text-right`}>Planes</th>
                <th className={`${th} text-right`}>Clientes</th>
                <th className={`${th} text-right`}>Activas</th>
                <th className={`${th} text-right`}>Cobrado mes</th>
                <th className={`${th} text-right`}>Cobrado total</th>
                <th className={`${th} pr-5`}>Último acceso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((c) => {
                const pey = PEY_STATUS[c.pey_codi_status ?? ""] ?? { label: "Sin registrar", tone: "bg-slate-100 text-slate-600" };
                return (
                  <tr key={c.id}>
                    <td className={`${td} pl-5`}>
                      <p className="font-medium">{c.name}</p>
                      <p className="text-xs text-slate-500">
                        {[c.legal_name, c.rfc].filter(Boolean).join(" · ") || "Sin datos fiscales"}
                      </p>
                      <p className="text-xs text-slate-500">
                        {c.owner_email ?? "sin usuarios"} · {c.users} usuario(s)
                      </p>
                    </td>
                    <td className={`${td} whitespace-nowrap`}>{fmtDate(c.created_at)}</td>
                    <td className={td}>
                      <Badge tone={pey.tone}>{pey.label}</Badge>
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{c.plans}</td>
                    <td className={`${td} text-right tabular-nums`}>{c.customers}</td>
                    <td className={`${td} text-right tabular-nums`}>{c.mandates_active}</td>
                    <td className={`${td} text-right tabular-nums`}>{formatMoney(c.collected_month)}</td>
                    <td className={`${td} text-right font-medium tabular-nums`}>{formatMoney(c.collected_total)}</td>
                    <td className={`${td} whitespace-nowrap pr-5`}>{fmtDate(c.last_login_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card id="usuarios" className="scroll-mt-24">
        <CardTitle aside={<span className="text-xs text-slate-500">{t.company_users} usuarios</span>}>Usuarios de empresa</CardTitle>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-slate-200">
              <tr>
                <th className={`${th} pl-5`}>Nombre</th>
                <th className={th}>Correo</th>
                <th className={th}>Empresa</th>
                <th className={th}>Registro</th>
                <th className={`${th} pr-5`}>Último acceso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className={`${td} pl-5 font-medium`}>{u.name}</td>
                  <td className={td}>{u.email}</td>
                  <td className={td}>{u.company}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDate(u.created_at)}</td>
                  <td className={`${td} whitespace-nowrap pr-5`}>{fmtDate(u.last_login_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card id="clientes" className="scroll-mt-24">
        <CardTitle
          aside={
            <span className="text-xs text-slate-500">
              {customers.length < t.customers ? `Mostrando ${customers.length} de ${t.customers}` : `${t.customers} clientes`}
            </span>
          }
        >
          Clientes (usuarios finales)
        </CardTitle>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-slate-200">
              <tr>
                <th className={`${th} pl-5`}>Cliente</th>
                <th className={th}>Celular</th>
                <th className={th}>Empresas</th>
                <th className={`${th} text-right`}>Activas</th>
                <th className={`${th} text-right`}>Pagado</th>
                <th className={`${th} pr-5`}>Registro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className={`${td} pl-5`}>
                    <p className="font-medium">{c.name}</p>
                    {c.email && <p className="text-xs text-slate-500">{c.email}</p>}
                  </td>
                  <td className={td}>
                    <span className="tabular-nums">{maskPhone(c.phone)}</span>
                    <p className={`text-xs ${c.verified ? "text-green-700" : "text-slate-500"}`}>
                      {c.verified ? "✓ Verificado" : "Sin verificar"}
                    </p>
                  </td>
                  <td className={td}>{c.companies ?? "—"}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    {c.mandates_active}
                    <span className="text-slate-400"> / {c.mandates_total}</span>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{formatMoney(c.paid_total)}</td>
                  <td className={`${td} whitespace-nowrap pr-5`}>{fmtDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
