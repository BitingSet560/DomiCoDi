import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, Skeleton } from "@/components/ui";
import { adminSetupEnabled } from "@/lib/auth";
import { AdminRegisterForm } from "../admin-forms";

export default function AdminRegisterPage() {
  return (
    <div className="mx-auto max-w-sm">
      <Card className="space-y-5 p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Superusuario</p>
          <h1 className="text-xl font-bold">Crear cuenta de superusuario</h1>
        </div>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <RegisterBody />
        </Suspense>
        <p className="text-center text-sm text-slate-600">
          <Link href="/admin/login" className="font-medium text-brand-700 hover:underline">
            Ya tengo cuenta
          </Link>
        </p>
      </Card>
    </div>
  );
}

async function RegisterBody() {
  await connection();
  if (!adminSetupEnabled()) {
    return (
      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
        El alta de superusuarios está deshabilitada. Para habilitarla, agrega la variable <code>ADMIN_SETUP_TOKEN</code>{" "}
        (un código secreto de al menos 16 caracteres) en el servidor y vuelve a cargar esta página.
      </p>
    );
  }
  return <AdminRegisterForm />;
}
