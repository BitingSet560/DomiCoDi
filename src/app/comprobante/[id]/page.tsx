import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PrintButton } from "@/app/empresa/reportes/charts";
import { btn, Card, Skeleton } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { isMockTransaction } from "@/lib/codi";
import { getReceipt } from "@/lib/data";
import { formatDate, formatDateTime, formatMoney, receiptFolio } from "@/lib/format";

const sameText = (a: string, b: string) =>
  a.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() === b.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Comprobante de pago: lo ve el cliente que pagó y la empresa que recibió el pago. */
export default function ReceiptPage({ params }: PageProps<"/comprobante/[id]">) {
  return (
    <div className="mx-auto max-w-lg">
      <Suspense fallback={<Skeleton className="h-[560px]" />}>
        <Receipt params={params} />
      </Suspense>
    </div>
  );
}

async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const [session, r] = await Promise.all([getSession(), getReceipt(id)]);
  const allowed =
    r &&
    ((session?.role === "customer" && session.customerId === r.customer_id) ||
      (session?.role === "company" && session.companyId === r.company_id));
  if (!r || !allowed) notFound();
  const back = session?.role === "company" ? "/empresa" : "/cliente";
  const bankRef = r.pey_transaction_id && !isMockTransaction(r.pey_transaction_id) ? r.pey_transaction_id : null;

  const rows: [string, string][] = [
    ["Cliente", r.customer_name],
    ["Concepto", sameText(r.plan_name, r.concept) ? r.plan_name : `${r.plan_name} · ${r.concept}`],
    ["Cobro del", formatDate(r.due_date)],
    ["Fecha de pago", formatDateTime(r.paid_at)],
    ["Medio", "CoDi / SPEI, autorizado por el cliente en su banco"],
    ["Folio", receiptFolio(r.id)],
  ];
  if (bankRef) rows.push(["Referencia Pey", bankRef]);

  return (
    <div className="space-y-4">
      <Link href={back} className="text-sm text-slate-500 hover:underline print:hidden">
        ← Volver
      </Link>
      <Card className="space-y-5 p-6">
        <div className="text-center">
          <div
            aria-hidden
            className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-2xl text-green-700"
          >
            ✓
          </div>
          <p className="text-sm font-medium text-green-700">Pago recibido</p>
          <p className="text-3xl font-bold tabular-nums">{formatMoney(r.amount)}</p>
          <p className="mt-1 text-sm text-slate-600">
            <strong>{r.company_name}</strong> confirma que recibió este pago.
          </p>
        </div>
        <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-right font-medium break-all">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-slate-500">
          Recibe: {r.legal_name ?? r.company_name}
          {r.rfc ? ` · RFC ${r.rfc}` : ""}. Comprobante emitido por DomiCodi en nombre de {r.company_name}; no es una
          factura fiscal.
        </p>
        <div className="print:hidden">
          <PrintButton className={`${btn.secondary} w-full`} />
        </div>
      </Card>
    </div>
  );
}
