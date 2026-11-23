"use client";

import { useActionState } from "react";
import { findMyCommitments } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { btn, Card, input, label } from "@/components/ui";

export default function ClienteLookupPage() {
  const [state, action] = useActionState(findMyCommitments, undefined);
  return (
    <div className="mx-auto max-w-sm">
      <Card className="space-y-4 p-6">
        <div>
          <h1 className="text-xl font-bold">Mis compromisos de pago</h1>
          <p className="mt-1 text-sm text-slate-600">Consulta tus cobros programados, recordatorios y pagos.</p>
        </div>
        <form action={action} className="space-y-3">
          <div>
            <label className={label} htmlFor="phone">
              Celular
            </label>
            <input id="phone" name="phone" inputMode="numeric" required placeholder="10 dígitos" className={input} />
          </div>
          {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
          <SubmitButton className={`${btn.primary} w-full`} pending="Buscando…">
            Ver mis compromisos
          </SubmitButton>
        </form>
        <p className="text-xs text-slate-400">
          Demo: prueba con 5512345678 después de cargar los datos de ejemplo.
        </p>
      </Card>
    </div>
  );
}
