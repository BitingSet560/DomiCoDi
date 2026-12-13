import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, Skeleton } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { getPlan } from "@/lib/data";
import { maskPhone } from "@/lib/validation";
import {
  countCharges,
  formatDate,
  formatMoney,
  frequencyLabel,
  planFirstChargeDate,
  validityLabel,
  validityState,
} from "@/lib/format";
import { CodiHelp } from "@/components/codi-help";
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
  const first = planFirstChargeDate(plan);
  const total = first ? countCharges(plan, first) : null;
  const hasValidity = Boolean(plan.valid_from || plan.valid_until);

  return (
    <Card className="space-y-5 p-6">
      <div>
        <p className="text-sm font-medium text-brand-700">
          {plan.company_name}
        </p>
        <h1 className="text-2xl font-bold">{plan.name}</h1>
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-xl border border-brand-200 bg-brand-50 p-3 text-center text-sm">
        <div>
          <dt className="text-xs text-brand-800/70">Monto</dt>
          <dd className="font-semibold">{formatMoney(plan.amount)}</dd>
        </div>
        <div>
          <dt className="text-xs text-brand-800/70">Frecuencia</dt>
          <dd className="font-semibold">
            {frequencyLabel(plan.frequency, plan.charge_day).replace(/,.*/, "")}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-brand-800/70">Primer cobro</dt>
          <dd className="font-semibold">{first ? formatDate(first) : "—"}</dd>
        </div>
      </dl>
      {hasValidity && (
        <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          <strong>Vigencia:</strong> {validityLabel(plan)}.
          {validityState(plan) === "upcoming" &&
            " Puedes domiciliar desde hoy; el primer cobro llega cuando inicie."}
          {first &&
            total !== null &&
            ` Serán ${total} cobro(s) de ${formatMoney(plan.amount)}: ${formatMoney(total * plan.amount)} en total.`}
        </p>
      )}
      {!first ? (
        <p className="rounded-xl border border-slate-200 p-4 text-center text-sm text-slate-600">
          Este plan ya terminó su vigencia y no acepta nuevas domiciliaciones.
        </p>
      ) : (
        <>
        <CodiHelp />
        <MandateForm
          planId={plan.id}
          company={plan.company_name}
          customer={
            session?.role === "customer"
              ? { name: session.userName, phoneHint: maskPhone(session.phone) }
              : null
          }
        />
        </>
      )}
    </Card>
  );
}
