"use client";

import { useActionState } from "react";
import { acceptMandate, type FormState } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { btn, input, label } from "@/components/ui";

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6);

export function MandateForm({ planId, company }: { planId: string; company: string }) {
  const [state, action] = useActionState<FormState, FormData>(acceptMandate.bind(null, planId), undefined);

  return (
    <form action={action} className="space-y-4">
      <div>
        <label className={label} htmlFor="name">
          Nombre completo
        </label>
        <input id="name" name="name" required autoComplete="name" className={input} />
      </div>
      <div>
        <label className={label} htmlFor="phone">
          Celular ligado a tu app bancaria (CoDi)
        </label>
        <input
          id="phone"
          name="phone"
          required
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="10 dígitos"
          className={input}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="preferredHour">
            ¿A qué hora prefieres pagar?
          </label>
          <select id="preferredHour" name="preferredHour" defaultValue="10" className={input}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="reminderDays">
            Recordatorio
          </label>
          <select id="reminderDays" name="reminderDays" defaultValue="1" className={input}>
            <option value="0">Sin recordatorio</option>
            <option value="1">1 día antes</option>
            <option value="2">2 días antes</option>
            <option value="3">3 días antes</option>
          </select>
        </div>
      </div>

      <fieldset>
        <legend className={label}>¿Por dónde te avisamos?</legend>
        <div className="grid grid-cols-3 gap-2 text-sm">
          {[
            ["whatsapp", "WhatsApp"],
            ["sms", "SMS"],
            ["none", "Solo en la app"],
          ].map(([value, text]) => (
            <label
              key={value}
              className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 px-2 py-2 has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50 has-[:checked]:text-emerald-800"
            >
              <input type="radio" name="notifyChannel" value={value} defaultChecked={value === "whatsapp"} className="sr-only" />
              {text}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
        <p className="mb-2 font-semibold">Mandato digital</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Autorizo a {company} a enviarme solicitudes de cobro CoDi en cada fecha de pago.</li>
          <li>
            <strong>Esto no es un cargo automático:</strong> cada pago lo autorizo yo desde la app de mi banco.
          </li>
          <li>Si una solicitud vence sin autorizarla, se me podrá reenviar hasta 3 veces.</li>
          <li>Puedo pausar o cancelar este mandato en cualquier momento desde mi panel.</li>
          <li>Acepto recibir recordatorios y avisos de cobro por el canal que elegí.</li>
        </ul>
        <label className="mt-3 flex items-start gap-2">
          <input type="checkbox" name="accept" required className="mt-0.5 size-4 accent-emerald-600" />
          <span>Leí y acepto el mandato digital.</span>
        </label>
      </div>

      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      <SubmitButton className={`${btn.primary} w-full py-3`} pending="Registrando…">
        Aceptar y activar
      </SubmitButton>
    </form>
  );
}
