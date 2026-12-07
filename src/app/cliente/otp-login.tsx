"use client";

import { useActionState } from "react";
import { requestCustomerLogin, verifyCustomerLogin, type AuthState } from "@/app/auth-actions";
import { SubmitButton } from "@/components/client";
import { keepValues } from "@/components/form-values";
import { btn, Card, input, label } from "@/components/ui";

/** Inicio de sesión del cliente: celular → código por WhatsApp o SMS → (si es nuevo) nombre. */
export function OtpLogin() {
  const [sent, requestAction] = useActionState(keepValues<AuthState>(requestCustomerLogin), undefined);
  const [verified, verifyAction] = useActionState(keepValues<AuthState>(verifyCustomerLogin), undefined);
  // El estado del paso 2 hereda los datos del paso 1 (otpId, isNew…) para mostrar errores sin perderlos.
  const step2 = sent?.step === "code" ? { ...sent, error: verified?.error } : null;

  return (
    <div className="mx-auto max-w-sm">
      <Card className="space-y-4 p-6">
        <div>
          <h1 className="text-xl font-bold">Mis compromisos de pago</h1>
          <p className="mt-1 text-sm text-slate-600">
            Entra con tu celular. Te mandamos un código por WhatsApp (o SMS); no necesitas contraseña.
          </p>
        </div>

        {!step2 ? (
          <form action={requestAction} className="space-y-3">
            <div>
              <label className={label} htmlFor="phone">
                Celular
              </label>
              <input id="phone" name="phone" inputMode="numeric" autoComplete="tel-national" required placeholder="10 dígitos" className={input} defaultValue={sent?.values?.phone} />
            </div>
            {sent?.error && <p className="text-sm text-rose-600">{sent.error}</p>}
            <SubmitButton className={`${btn.primary} w-full`} pending="Enviando código…">
              Enviarme un código
            </SubmitButton>
          </form>
        ) : (
          <form action={verifyAction} className="space-y-3">
            <input type="hidden" name="otpId" value={step2.otpId} />
            <input type="hidden" name="isNew" value={step2.isNew ? "1" : "0"} />
            <p className="text-sm text-slate-600">
              Te enviamos un código de 6 dígitos por {step2.sentVia ?? "mensaje"} al <strong>{step2.phoneHint}</strong>.
            </p>
            {step2.simulatedCode && <SimulatedCode code={step2.simulatedCode} via={step2.sentVia} />}
            <div>
              <label className={label} htmlFor="code">
                Código
              </label>
              <input
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                className={`${input} text-center text-2xl tracking-[0.5em]`}
              />
            </div>
            {step2.isNew && (
              <>
                <p className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
                  Es tu primera vez: completa tus datos para crear tu cuenta.
                </p>
                <div>
                  <label className={label} htmlFor="name">
                    Nombre completo
                  </label>
                  <input id="name" name="name" required autoComplete="name" className={input} defaultValue={verified?.values?.name} />
                </div>
                <div>
                  <label className={label} htmlFor="email">
                    Correo (opcional)
                  </label>
                  <input id="email" name="email" type="email" autoComplete="email" className={input} defaultValue={verified?.values?.email} />
                </div>
              </>
            )}
            {step2.error && <p className="text-sm text-rose-600">{step2.error}</p>}
            <SubmitButton className={`${btn.primary} w-full`} pending="Verificando…">
              {step2.isNew ? "Crear cuenta y entrar" : "Entrar"}
            </SubmitButton>
          </form>
        )}
        {step2 && (
          <form action={requestAction}>
            <input type="hidden" name="phone" value={step2.phone} />
            <SubmitButton className="w-full text-center text-sm text-slate-500 hover:text-slate-700" pending="Reenviando…">
              ¿No te llegó? Reenviar código
            </SubmitButton>
          </form>
        )}
      </Card>
    </div>
  );
}

export function SimulatedCode({ code, via = "Mensaje" }: { code: string; via?: string }) {
  return (
    <p className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
      {via} simulado (sin proveedor configurado). Tu código es <strong className="font-mono">{code}</strong>
    </p>
  );
}
