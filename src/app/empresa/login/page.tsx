import { Card } from "@/components/ui";
import { LoginCompanyForm } from "../company-forms";

export default function LoginEmpresaPage() {
  return (
    <div className="mx-auto max-w-sm">
      <Card className="space-y-5 p-6">
        <div>
          <h1 className="text-xl font-bold">Entrar como empresa</h1>
          <p className="mt-1 text-sm text-slate-600">Administra tus planes, clientes y cobros.</p>
        </div>
        <LoginCompanyForm />
      </Card>
    </div>
  );
}
