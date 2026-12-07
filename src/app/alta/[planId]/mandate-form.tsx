"use client";

import { useActionState } from "react";
import { confirmMandate, startMandate, type MandateState } from "@/app/actions";
import { SimulatedCode } from "@/app/cliente/otp-login";
import { SubmitButton } from "@/components/client";
import { keepValues } from "@/components/form-values";
import { btn, input, label } from "@/components/ui";

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6);

type Props = {
  planId: string;
  company: string;
  /** Si el cliente ya inició sesión, su nombre y celular salen de su cuenta. */
  customer: { name: string; phoneHint: string } | null;
};

export function MandateForm({ planId, company, customer }: Props) {
  const [sent, start] = useActionState(keepValues<MandateState>(startMandate.bind(null, planId)), undefined);
  const [confirmed, confirm] = useActionState<MandateState, FormData>(confirmMandate.bind(null, planId), undefined);

  const v = sent?.values ?? {};

  if (sent?.step === "code") {
    return (
      <form action={confirm} className="space-y-4">
        <input type="hidden" name="otpId" value={sent.otpId} />
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900">
          <p className="font-semibold">Confirma tu autorización</p>
          <p className="mt-1">
            Para firmar la domiciliación con {company} te enviamos un código por {sent.sentVia ?? "mensaje"} al <strong>{sent.phoneHint}</strong>.
          </p>
        </div>
        {sent.simulatedCode && <SimulatedCode code={sent.simulatedCode} via={sent.sentVia} />}
        <div>
          <label className={label} htmlFor="code">
            Código de 6 dígitos
          </label>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            autoFocus
            className={`${input} text-center text-2xl tracking-[0.5em]`}
          />
        </div>
        {confirmed?.error && <p className="text-sm text-rose-600">{confirmed.error}</p>}
        <SubmitButton className={`${btn.primary} w-full py-3`} pending="Verificando…">
          Autorizar domiciliación
        </SubmitButton>
        <p className="text-center text-xs text-slate-500">
          El código vence en 5 minutos. Si no te llegó, recarga la página y vuelve a intentarlo en 30 segundos.
        </p>
      </form>
    );
  }

  return (
    <form action={start} className="space-y-4">
      {customer ? (
        <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          Domiciliar como <strong>{customer.name}</strong> · {customer.phoneHint}
        </div>
      ) : (
        <>
          <div>
            <label className={label} htmlFor="name">
              Nombre completo
            </label>
            <input id="name" name="name" required autoComplete="name" className={input} defaultValue={v.name} />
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
              defaultValue={v.phone}
            />
          </div>
          <div>
            <label className={label} htmlFor="email">
              Correo (opcional)
            </label>
            <input id="email" name="email" type="email" autoComplete="email" className={input} defaultValue={v.email} />
          </div>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="preferredHour">
            ¿A qué hora prefieres pagar?
          </label>
          <select key={`h${v.preferredHour}`} id="preferredHour" name="preferredHour" defaultValue={v.preferredHour ?? "10"} className={input}>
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
          <select key={`r${v.reminderDays}`} id="reminderDays" name="reminderDays" defaultValue={v.reminderDays ?? "1"} className={input}>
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
              className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 px-2 py-2 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-800"
            >
              <input type="radio" name="notifyChannel" value={value} defaultChecked={value === (v.notifyChannel ?? "sms")} className="sr-only" />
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
          <li>Firmo este mandato con un código que me llega por WhatsApp o SMS a mi celular.</li>
        </ul>
        <label className="mt-3 flex items-start gap-2">
          <input type="checkbox" name="accept" required defaultChecked={v.accept === "on"} className="mt-0.5 size-4 accent-brand-600" />
          <span>Leí y acepto el mandato digital.</span>
        </label>
      </div>

      {sent?.error && <p className="text-sm text-rose-600">{sent.error}</p>}
      <SubmitButton className={`${btn.primary} w-full py-3`} pending="Enviando código…">
        Continuar y recibir código
      </SubmitButton>
    </form>
  );
}
