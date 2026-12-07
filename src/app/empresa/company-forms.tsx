"use client";

import Link from "next/link";
import { useActionState } from "react";
import { loginCompany, registerCompany, updateCompanyAccount } from "@/app/auth-actions";
import { SubmitButton } from "@/components/client";
import { keepValues, type Values } from "@/components/form-values";
import { btn, input, label } from "@/components/ui";

function Field({
  name,
  text,
  hint,
  ...props
}: { name: string; text: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className={label} htmlFor={name}>
        {text}
      </label>
      <input id={name} name={name} className={input} {...props} />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

type Account = {
  name: string;
  legal_name: string | null;
  rfc: string | null;
  clabe: string | null;
};

function PayoutFields({ account, values }: { account?: Account; values?: Values }) {
  const v = (key: string, fallback: string | null | undefined) => values?.[key] ?? fallback ?? "";
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="companyName" text="Nombre comercial" required defaultValue={v("companyName", account?.name)} placeholder="Gimnasio Pulso" />
        <Field name="rfc" text="RFC" required defaultValue={v("rfc", account?.rfc)} placeholder="GPU200101AB1" maxLength={13} />
      </div>
      <Field
        name="legalName"
        text="Razón social"
        required
        defaultValue={v("legalName", account?.legal_name)}
        placeholder="Gimnasio Pulso S.A. de C.V."
      />
      <Field
        name="clabe"
        text="CLABE interbancaria (donde recibes los pagos)"
        required
        inputMode="numeric"
        maxLength={22}
        defaultValue={v("clabe", account?.clabe)}
        placeholder="18 dígitos"
        hint="La registramos en CoDi por ti. Debe ser de un banco con CoDi y estar a nombre de la razón social."
      />
    </>
  );
}

export function RegisterCompanyForm() {
  const [state, action] = useActionState(keepValues(registerCompany), undefined);
  return (
    <form action={action} className="space-y-4">
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Tu empresa y datos de cobro</legend>
        <PayoutFields values={state?.values} />
      </fieldset>
      <fieldset className="space-y-3 border-t border-slate-200 pt-4">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Tu usuario</legend>
        <Field name="userName" text="Tu nombre" required autoComplete="name" defaultValue={state?.values?.userName} />
        <Field name="email" text="Correo" type="email" required autoComplete="email" defaultValue={state?.values?.email} />
        <Field name="password" text="Contraseña" type="password" required minLength={8} autoComplete="new-password" hint="Mínimo 8 caracteres." />
      </fieldset>
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      <SubmitButton className={`${btn.primary} w-full`} pending="Creando cuenta…">
        Crear cuenta de empresa
      </SubmitButton>
      <p className="text-center text-sm text-slate-600">
        ¿Ya tienes cuenta?{" "}
        <Link href="/empresa/login" className="font-medium text-brand-700 hover:underline">
          Inicia sesión
        </Link>
      </p>
    </form>
  );
}

export function LoginCompanyForm() {
  const [state, action] = useActionState(keepValues(loginCompany), undefined);
  return (
    <form action={action} className="space-y-3">
      <Field name="email" text="Correo" type="email" required autoComplete="email" defaultValue={state?.values?.email} />
      <Field name="password" text="Contraseña" type="password" required autoComplete="current-password" />
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      <SubmitButton className={`${btn.primary} w-full`} pending="Entrando…">
        Entrar
      </SubmitButton>
      <p className="text-center text-sm text-slate-600">
        ¿Tu empresa aún no tiene cuenta?{" "}
        <Link href="/empresa/registro" className="font-medium text-brand-700 hover:underline">
          Regístrala
        </Link>
      </p>
    </form>
  );
}

export function CompanyAccountForm({ account }: { account: Account }) {
  const [state, action] = useActionState(keepValues(updateCompanyAccount), undefined);
  return (
    <form action={action} className="space-y-3">
      <PayoutFields account={account} values={state?.values} />
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      {state?.ok && <p className="text-sm text-brand-700">{state.ok}</p>}
      <SubmitButton className={btn.primary} pending="Guardando…">
        Guardar datos de cobro
      </SubmitButton>
    </form>
  );
}
