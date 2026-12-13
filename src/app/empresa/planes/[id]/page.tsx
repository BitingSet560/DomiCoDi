import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import QRCode from "qrcode";
import { Badge, btn, Card, Skeleton } from "@/components/ui";
import { requireCompany } from "@/lib/auth";
import { publicUrl } from "@/lib/public-url";
import { getPlan } from "@/lib/data";
import { countCharges, formatMoney, frequencyLabel, planFirstChargeDate, validityLabel, validityState, VALIDITY_STATUS } from "@/lib/format";
import { PlanValidityForm } from "../../plan-form";

export default function PlanPage({ params }: PageProps<"/empresa/planes/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[520px] max-w-3xl" />}>
      <PlanQr params={params} />
    </Suspense>
  );
}


async function PlanQr({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const session = await requireCompany();
  const plan = await getPlan(id);
  if (!plan || plan.company_id !== session.companyId) notFound();

  const base = publicUrl(await headers());
  const url = `${base.url}/alta/${plan.id}`;
  const state = validityState(plan);
  const first = planFirstChargeDate(plan);
  const remaining = first ? countCharges(plan, first) : 0;
  const qr = await QRCode.toDataURL(url, { width: 640, margin: 1, color: { dark: "#400468" } });

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/empresa" className="text-sm text-slate-500 hover:underline">
        ← Volver al panel
      </Link>
      <Card className="grid gap-6 p-8 md:grid-cols-2 md:items-center">
        <div className="space-y-4">
          <p className="text-sm font-medium text-brand-700">{plan.company_name}</p>
          <h1 className="text-3xl font-bold">{plan.name}</h1>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Monto</dt>
              <dd className="font-semibold">{formatMoney(plan.amount)}</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Frecuencia</dt>
              <dd className="font-medium">{frequencyLabel(plan.frequency, plan.charge_day)}</dd>
            </div>
            <div className="flex justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Concepto</dt>
              <dd className="font-medium">{plan.concept}</dd>
            </div>
            <div className="flex justify-between gap-3 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Vigencia</dt>
              <dd className="text-right font-medium">
                {validityLabel(plan)}
                <span className="ml-2">
                  <Badge tone={VALIDITY_STATUS[state].tone}>{VALIDITY_STATUS[state].label}</Badge>
                </span>
              </dd>
            </div>
            {remaining !== null && state !== "ended" && (
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Cobros para quien se dé de alta hoy</dt>
                <dd className="font-medium">{remaining}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-slate-500">Clientes activos</dt>
              <dd className="font-medium">{plan.mandates_active}</dd>
            </div>
          </dl>
          <p className="text-sm text-slate-600">
            Tus clientes escanean este código con la cámara del celular, revisan el mandato y lo aceptan. Cada cobro
            les llegará como solicitud CoDi para autorizar en su banco.
          </p>
          <Link href={`/alta/${plan.id}`} className={btn.secondary}>
            Abrir enlace de alta
          </Link>
        </div>
        <div className="text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL generado en el servidor */}
          <img src={qr} alt={`Código QR para darse de alta en ${plan.name}`} className="mx-auto w-full max-w-xs" />
          <p className="mt-2 break-all text-xs text-slate-400">{url}</p>
          {base.source === "lan" && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
              Estás en tu computadora: este QR usa la IP de tu red local. Para abrirlo, el celular debe estar en la
              misma red Wi-Fi. En Railway apunta a tu dominio público.
            </p>
          )}
          {base.source === "localhost" && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
              Este QR apunta a localhost y un celular no podrá abrirlo. Define APP_URL con tu dominio público.
            </p>
          )}
        </div>
      </Card>
      <Card className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">Vigencia del plan</h2>
          <p className="text-sm text-slate-600">
            Fuera de este rango no se aceptan altas ni se envían cobros. Si acortas la fecha de fin, las domiciliaciones
            activas terminan en la nueva fecha y se avisa a cada cliente.
          </p>
        </div>
        <PlanValidityForm planId={plan.id} from={plan.valid_from} until={plan.valid_until} />
      </Card>
    </div>
  );
}
