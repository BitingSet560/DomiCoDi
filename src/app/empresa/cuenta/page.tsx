import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, Skeleton } from "@/components/ui";
import { requireCompany } from "@/lib/auth";
import { getCompany } from "@/lib/data";
import { CompanyAccountForm } from "../company-forms";
import { PayoutStatus } from "../payout-status";

export default function CuentaEmpresaPage() {
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <Link href="/empresa" className="text-sm text-slate-500 hover:underline">
        ← Volver al panel
      </Link>
      <Suspense fallback={<Skeleton className="h-[480px]" />}>
        <Cuenta />
      </Suspense>
    </div>
  );
}

async function Cuenta() {
  await connection();
  const session = await requireCompany();
  const company = await getCompany(session.companyId);
  if (!company) return null;
  return (
    <Card className="space-y-5 p-6">
      <div>
        <h1 className="text-xl font-bold">Datos de cobro</h1>
        <p className="mt-1 text-sm text-slate-600">
          Aquí se depositan los pagos que autorizan tus clientes por CoDi.
        </p>
      </div>
      <PayoutStatus {...company} />
      <CompanyAccountForm account={company} />
    </Card>
  );
}
