"use client";

import { useActionState, useState } from "react";
import type { CancelState } from "@/app/actions";
import { SubmitButton } from "@/components/client";
import { btn } from "@/components/ui";

type Props = {
  /** Server action ya ligada al mandato. */
  action: (prev: CancelState, formData: FormData) => Promise<CancelState>;
  reasons: string[];
  /** Texto del botón inicial. */
  label: string;
  /** Explicación que se muestra antes de confirmar. */
  warning: string;
  /** Título de la ventana de confirmación. */
  title?: string;
};

/** Botón "Cancelar" con un paso de confirmación y motivo obligatorio. */
export function CancelMandateForm({
  action,
  reasons,
  label,
  warning,
  title = "¿Cancelar la domiciliación?",
}: Props) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(action, undefined);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={btn.danger}
      >
        {label}
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        >
          <form
            action={formAction}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 text-left text-sm shadow-xl"
          >
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            <p className="rounded-xl bg-rose-50 p-3 text-rose-900">{warning}</p>
            <select
              name="reason"
              required
              defaultValue=""
              autoFocus
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            >
              <option value="" disabled>
                Elige el motivo…
              </option>
              {reasons.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              name="comment"
              maxLength={200}
              placeholder="Comentario (opcional)"
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            />
            {state?.error && <p className="text-rose-700">{state.error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className={btn.small}
              >
                No cancelar
              </button>
              <SubmitButton
                className="inline-flex items-center justify-center rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                pending="Cancelando…"
              >
                Sí, cancelar
              </SubmitButton>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
