import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, Skeleton } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { getPlan } from "@/lib/data";
import { maskPhone } from "@/lib/validation";
import { firstChargeDate, formatDate, formatMoney, frequencyLabel } from "@/lib/format";
import { MandateForm } from "./mandate-form";

export default function AltaPage({ params }: PageProps<"/alta/[planId]">) {
  return (
    <div className="mx-auto max-w-md">
      <Suspense fallback={<Skeleton className="h-[640px]" />}>
        <Alta params={params} />
      </Suspense>
    </div>
  );
}

async function Alta({ params }: { params: Promise<{ planId: string }> }) {
  await connection();
  const { planId } = await params;
  const plan = await getPlan(planId);
  if (!plan || !plan.active) notFound();
  const session = await getSession();

  return (
    <Card className="space-y-5 p-6">
      <div>
        <p className="text-sm font-medium text-brand-700">{plan.company_name}</p>
        <h1 className="text-2xl font-bold">{plan.name}</h1>
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-xl border border-brand-200 bg-brand-50 p-3 text-center text-sm">
        <div>
          <dt className="text-xs text-brand-800/70">Monto</dt>
          <dd className="font-semibold">{formatMoney(plan.amount)}</dd>
        </div>
        <div>
          <dt className="text-xs text-brand-800/70">Frecuencia</dt>
          <dd className="font-semibold">{frequencyLabel(plan.frequency, plan.charge_day).replace(/,.*/, "")}</dd>
        </div>
        <div>
          <dt className="text-xs text-brand-800/70">Primer cobro</dt>
          <dd className="font-semibold">{formatDate(firstChargeDate(plan.frequency, plan.charge_day))}</dd>
        </div>
      </dl>
      <MandateForm
        planId={plan.id}
        company={plan.company_name}
        customer={session?.role === "customer" ? { name: session.userName, phoneHint: maskPhone(session.phone) } : null}
      />
    </Card>
  );
}
