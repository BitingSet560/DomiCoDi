import Link from "next/link";
import { btn } from "@/components/ui";
import { Tutorial } from "./tutorial";

const steps = [
  { t: "La empresa crea un plan", d: "Monto, frecuencia y día de cobro. DomiCodi genera un código QR." },
  { t: "El cliente escanea y acepta", d: "Firma un mandato digital: autoriza que le enviemos solicitudes, no cargos." },
  { t: "Recordatorio a tiempo", d: "Antes de cada fecha le avisamos cuánto, de quién y cuándo." },
  { t: "Solicitud CoDi en su mejor hora", d: "Enviamos el cobro a la hora en que suele pagar; él lo autoriza en su banco." },
  { t: "Pago por SPEI al instante y sin cargos", d: "La empresa recibe la confirmación. Si vence, reintentamos automáticamente." },
];

export default function Home() {
  return (
    <div className="space-y-12">
      <section className="grid gap-8 py-6 md:grid-cols-2 md:items-center">
        <div>
          <p className="mb-3 inline-block rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-800">
            Domiciliación asistida por CoDi
          </p>
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 md:text-5xl">
            Cobros recurrentes sin cargos sorpresa.
          </h1>
          <p className="mt-4 text-lg text-slate-600">
            La automatización de la domiciliación con el control de CoDi. Más pagos a tiempo para las empresas, cero
            débitos sin permiso para las personas.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/empresa/registro" className={btn.primary}>
              Registrar mi empresa
            </Link>
            <Link href="/cliente" className={btn.secondary}>
              Ver mis compromisos
            </Link>
            <a href="#tutorial" className={`${btn.secondary} border-transparent`}>
              Ver tutorial ↓
            </a>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm">
          {[
            ["Empresa", "Menos morosidad, sin llamadas de cobranza, confirmación inmediata."],
            ["Usuario", "Sin compartir tarjeta, sin recargos por olvido, autoriza cada pago."],
            ["vs. domiciliación", "No hay débito permanente: cada cargo requiere un sí."],
            ["vs. CoDi tradicional", "Programado, con recordatorios y reintentos en el momento óptimo."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="font-semibold text-slate-900">{t}</p>
              <p className="mt-1 text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">Cómo funciona</h2>
        <ol className="grid gap-3 md:grid-cols-5">
          {steps.map((s, i) => (
            <li key={s.t} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="grid size-7 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">
                {i + 1}
              </span>
              <p className="mt-3 font-semibold text-slate-900">{s.t}</p>
              <p className="mt-1 text-sm text-slate-600">{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <Tutorial />
    </div>
  );
}
