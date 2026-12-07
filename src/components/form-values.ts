"use client";

// React 19 limpia los formularios con `action` al terminar la acción. Si la acción regresa
// un error, el usuario perdería todo lo que capturó. `keepValues` envuelve la acción y
// regresa también lo que se envió, para usarlo como defaultValue al volver a pintar.
// Nunca se conservan contraseñas ni códigos OTP.

export type Values = Record<string, string>;
export type WithValues<S> = S & { values?: Values };

const OMIT = new Set(["password", "code"]);

export function keepValues<S extends object | undefined>(
  action: (prev: S, formData: FormData) => Promise<S>,
): (prev: WithValues<S> | undefined, formData: FormData) => Promise<WithValues<S> | undefined> {
  return async (prev, formData) => {
    const values: Values = {};
    for (const [key, value] of formData) {
      if (typeof value === "string" && !key.startsWith("$") && !OMIT.has(key)) values[key] = value;
    }
    // No se reenvían los valores al servidor como parte del estado previo.
    let base = prev as S;
    if (prev && "values" in prev) {
      const rest: WithValues<S> = { ...prev };
      delete rest.values;
      base = rest as S;
    }
    const result = await action(base, formData);
    return result ? { ...result, values } : ({ values } as WithValues<S>);
  };
}
