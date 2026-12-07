import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import QRCode from "qrcode";
import { btn, Card, Skeleton } from "@/components/ui";
import { requireCompany } from "@/lib/auth";
import { getPlan } from "@/lib/data";
import { formatMoney, frequencyLabel } from "@/lib/format";

export default function PlanPage({ params }: PageProps<"/empresa/planes/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[520px] max-w-3xl" />}>
      <PlanQr params={params} />
    </Suspense>
  );
}

/** URL pública para el QR. Usa APP_URL (p. ej. la IP de tu laptop en la red) para escanearlo desde un celular. */
async function baseUrl(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

async function PlanQr({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const session = await requireCompany();
  const plan = await getPlan(id);
  if (!plan || plan.company_id !== session.companyId) notFound();

  const url = `${await baseUrl()}/alta/${plan.id}`;
  const qr = await QRCode.toDataURL(url, { width: 640, margin: 1, color: { dark: "#064e3b" } });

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
        </div>
      </Card>
    </div>
  );
}
