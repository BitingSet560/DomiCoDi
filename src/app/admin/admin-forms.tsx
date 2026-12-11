"use client";

import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/client";
import { keepValues } from "@/components/form-values";
import { btn, input, label } from "@/components/ui";
import { loginAdmin, registerAdmin } from "./admin-actions";

function Field({ name, text, hint, ...props }: { name: string; text: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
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

export function AdminLoginForm() {
  const [state, action] = useActionState(keepValues(loginAdmin), undefined);
  return (
    <form action={action} className="space-y-3">
      <Field name="email" text="Correo" type="email" required autoComplete="email" defaultValue={state?.values?.email} />
      <Field name="password" text="Contraseña" type="password" required autoComplete="current-password" />
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      <SubmitButton className={`${btn.primary} w-full`} pending="Entrando…">
        Entrar
      </SubmitButton>
      <p className="text-center text-sm text-slate-600">
        ¿Primera vez?{" "}
        <Link href="/admin/registro" className="font-medium text-brand-700 hover:underline">
          Crea tu cuenta de superusuario
        </Link>
      </p>
    </form>
  );
}

export function AdminRegisterForm() {
  const [state, action] = useActionState(keepValues(registerAdmin), undefined);
  const v = state?.values ?? {};
  return (
    <form action={action} className="space-y-3">
      <Field
        name="setupToken"
        text="Código de alta"
        type="password"
        required
        autoComplete="off"
        hint="Es el valor de ADMIN_SETUP_TOKEN en las variables del servidor."
      />
      <Field name="name" text="Tu nombre" required autoComplete="name" defaultValue={v.name} />
      <Field name="email" text="Correo" type="email" required autoComplete="email" defaultValue={v.email} />
      <Field name="password" text="Contraseña" type="password" required minLength={10} autoComplete="new-password" hint="Mínimo 10 caracteres." />
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      <SubmitButton className={`${btn.primary} w-full`} pending="Creando…">
        Crear cuenta de superusuario
      </SubmitButton>
    </form>
  );
}
