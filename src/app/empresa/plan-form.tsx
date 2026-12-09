"use client";

import { useActionState, useState } from "react";
import { createPlan, updatePlanValidityAction } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { btn, input, label } from "@/components/ui";

const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export function PlanForm() {
  const [state, action] = useActionState(createPlan, undefined);
  const [frequency, setFrequency] = useState("monthly");

  return (
    <form action={action} className="space-y-3">
      <div>
        <label className={label} htmlFor="name">
          Nombre del plan
        </label>
        <input id="name" name="name" required placeholder="Membresía mensual" className={input} />
      </div>
      <div>
        <label className={label} htmlFor="concept">
          Concepto (lo ve el cliente en su banco)
        </label>
        <input id="concept" name="concept" required maxLength={40} placeholder="Membresia Gimnasio" className={input} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="amount">
            Monto (MXN)
          </label>
          <input id="amount" name="amount" type="number" min="1" step="0.01" required placeholder="599" className={input} />
        </div>
        <div>
          <label className={label} htmlFor="frequency">
            Frecuencia
          </label>
          <select
            id="frequency"
            name="frequency"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
            className={input}
          >
            <option value="monthly">Mensual</option>
            <option value="biweekly">Cada 2 semanas</option>
            <option value="weekly">Semanal</option>
          </select>
        </div>
      </div>
      <div>
        <label className={label} htmlFor="chargeDay">
          {frequency === "monthly" ? "Día del mes" : "Día de la semana"}
        </label>
        <select id="chargeDay" name="chargeDay" key={frequency} className={input} defaultValue="1">
          {frequency === "monthly"
            ? Array.from({ length: 28 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  Día {i + 1}
                </option>
              ))
            : WEEKDAYS.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
        </select>
      </div>
      <ValidityFields />
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      <SubmitButton className={`${btn.primary} w-full`} pending="Creando…">
        Crear plan y generar QR
      </SubmitButton>
    </form>
  );
}

/** Rango de vigencia del plan. Ambas fechas son opcionales. */
function ValidityFields({ from, until }: { from?: string | null; until?: string | null }) {
  return (
    <fieldset>
      <legend className={label}>Vigencia (opcional)</legend>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs text-slate-500" htmlFor="validFrom">
            Desde
          </label>
          <input id="validFrom" name="validFrom" type="date" defaultValue={from ?? ""} className={input} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-500" htmlFor="validUntil">
            Hasta
          </label>
          <input id="validUntil" name="validUntil" type="date" defaultValue={until ?? ""} className={input} />
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Solo se cobra dentro de este rango. Al terminar, las domiciliaciones finalizan solas. Déjalo vacío para un plan
        sin fecha de término.
      </p>
    </fieldset>
  );
}

/** Edita la vigencia de un plan existente (página del plan). */
export function PlanValidityForm({ planId, from, until }: { planId: string; from: string | null; until: string | null }) {
  const [state, action] = useActionState(updatePlanValidityAction.bind(null, planId), undefined);
  return (
    <form action={action} className="space-y-3">
      <ValidityFields from={from} until={until} />
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      {state?.ok && <p className="text-sm text-brand-700">{state.ok}</p>}
      <SubmitButton className={btn.secondary} pending="Guardando…">
        Guardar vigencia
      </SubmitButton>
    </form>
  );
}
