import { Card } from "@/components/ui";
import { RegisterCompanyForm } from "../company-forms";

export default function RegistroEmpresaPage() {
  return (
    <div className="mx-auto max-w-lg">
      <Card className="space-y-5 p-6">
        <div>
          <h1 className="text-2xl font-bold">Registra tu empresa</h1>
          <p className="mt-1 text-sm text-slate-600">
            Crea tus planes de cobro recurrente y recibe los pagos CoDi directo en tu cuenta.
          </p>
        </div>
        <RegisterCompanyForm />
      </Card>
    </div>
  );
}
