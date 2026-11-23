"use client";

import { useActionState, useState } from "react";
import { createPlan } from "@/app/actions";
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
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      <SubmitButton className={`${btn.primary} w-full`} pending="Creando…">
        Crear plan y generar QR
      </SubmitButton>
    </form>
  );
}
