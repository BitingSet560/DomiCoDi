import { Card } from "@/components/ui";
import { AdminLoginForm } from "../admin-forms";

export default function AdminLoginPage() {
  return (
    <div className="mx-auto max-w-sm">
      <Card className="space-y-5 p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Superusuario</p>
          <h1 className="text-xl font-bold">Administración de DomiCodi</h1>
          <p className="mt-1 text-sm text-slate-600">Resumen de empresas y usuarios de la plataforma.</p>
        </div>
        <AdminLoginForm />
      </Card>
    </div>
  );
}
