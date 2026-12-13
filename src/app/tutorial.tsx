"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { btn } from "@/components/ui";

// Tutorial interactivo de la landing: pasos para la empresa y para el cliente,
// cada uno con una mini vista de la pantalla real.

type Role = "empresa" | "cliente";
type Step = { title: string; text: string; tip?: string; mock: ReactNode };

/* ---------- Piezas de las mini vistas ---------- */

function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div aria-hidden className="overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-sm">
      <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50 px-3 py-2">
        <span className="size-2 rounded-full bg-slate-300" />
        <span className="size-2 rounded-full bg-slate-300" />
        <span className="size-2 rounded-full bg-slate-300" />
        <span className="ml-2 truncate text-[11px] text-slate-500">{title}</span>
      </div>
      <div className="space-y-2 p-4 text-xs">{children}</div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-0.5 text-[10px] font-medium text-slate-500">{label}</p>
      <p className="rounded-md border border-slate-200 px-2 py-1.5 text-slate-800">{value}</p>
    </div>
  );
}

function Pill({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${tone}`}>{children}</span>;
}

const ok = "bg-green-100 text-green-800";
const warn = "bg-amber-100 text-amber-800";
const brand = "bg-brand-100 text-brand-800";
const muted = "bg-slate-100 text-slate-600";

function Button({ children, primary }: { children: ReactNode; primary?: boolean }) {
  return (
    <span
      className={`inline-block rounded-md px-2.5 py-1 text-[11px] font-medium ${
        primary ? "bg-brand-600 text-white" : "border border-slate-300 text-slate-700"
      }`}
    >
      {children}
    </span>
  );
}

function Phone({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden className="mx-auto w-56 rounded-[2rem] border-4 border-slate-800 bg-slate-800 p-1 shadow-md">
      <div className="space-y-2 rounded-[1.6rem] bg-slate-50 p-3 text-left text-xs">
        <div className="mx-auto mb-2 h-1 w-12 rounded-full bg-slate-300" />
        {children}
      </div>
    </div>
  );
}

function Bubble({ from, children }: { from: string; children: ReactNode }) {
  return (
    <div className="rounded-xl rounded-tl-sm bg-white p-2.5 shadow-sm">
      <p className="mb-0.5 text-[10px] font-semibold text-green-700">{from}</p>
      <p className="text-slate-700">{children}</p>
    </div>
  );
}

/* ---------- Pasos ---------- */

const STEPS: Record<Role, Step[]> = {
  empresa: [
    {
      title: "Registra tu empresa",
      text: "Crea tu cuenta con el nombre comercial, la razón social, el RFC y la CLABE donde quieres recibir los pagos. Nosotros damos de alta esa CLABE en CoDi para que el dinero caiga directo en tu cuenta.",
      tip: "La activación de la CLABE en CoDi puede tardar hasta 5 días hábiles. Ves su estado en «Datos de cobro».",
      mock: (
        <Screen title="domicodi · Registrar empresa">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Nombre comercial" value="Gimnasio Pulso" />
            <Field label="RFC" value="GPU200101AB1" />
          </div>
          <Field label="CLABE interbancaria" value="012 180 •••• •••• 4521" />
          <Field label="Correo" value="admin@gimnasiopulso.mx" />
          <Button primary>Crear cuenta de empresa</Button>
        </Screen>
      ),
    },
    {
      title: "Crea un plan de cobro",
      text: "Define el nombre, el monto, la frecuencia (semanal, quincenal o mensual) y el día de cobro. Si es un curso o una promoción, ponle vigencia con fecha de inicio y de fin.",
      tip: "Fuera de la vigencia no se aceptan altas ni se envían cobros; al terminar, las domiciliaciones finalizan solas.",
      mock: (
        <Screen title="domicodi · Nuevo plan">
          <Field label="Nombre del plan" value="Membresía mensual" />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Monto" value="$499.00" />
            <Field label="Frecuencia" value="Cada mes, día 5" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Vigente desde" value="1 ene 2027" />
            <Field label="Hasta (opcional)" value="—" />
          </div>
          <Button primary>Crear plan</Button>
        </Screen>
      ),
    },
    {
      title: "Comparte el código QR",
      text: "Cada plan tiene su QR y su enlace de alta. Imprímelo en tu mostrador, mándalo por WhatsApp o ponlo en tu sitio. Tus clientes se dan de alta solos desde su celular.",
      mock: (
        <Screen title="domicodi · Membresía mensual">
          <div className="flex items-center gap-4">
            <div className="grid size-24 shrink-0 grid-cols-6 gap-0.5 rounded-md border border-slate-200 p-1.5">
              {Array.from({ length: 36 }, (_, i) => (
                <span key={i} className={(i * 7 + (i % 5)) % 3 === 0 ? "bg-white" : "bg-brand-900"} />
              ))}
            </div>
            <div className="space-y-1.5">
              <p className="font-semibold text-slate-800">Escanea para domiciliar</p>
              <p className="text-slate-500">$499.00 · cada mes</p>
              <Button>Abrir enlace de alta</Button>
            </div>
          </div>
        </Screen>
      ),
    },
    {
      title: "Sigue tus cobros en el panel",
      text: "En cada fecha enviamos la solicitud CoDi a la hora en que tu cliente suele pagar. Si no la autoriza, reintentamos automáticamente. Cuando paga, le confirmamos de tu parte que recibiste el pago, con folio y comprobante.",
      tip: "Con «Cobrar ahora» adelantas un cobro y la solicitud sale al instante.",
      mock: (
        <Screen title="domicodi · Panel de empresa">
          {[
            ["Sofía Morales", "Pagado", ok],
            ["Diego Flores", "Solicitud enviada", warn],
            ["Camila Reyes", "Reintento 2/3", brand],
          ].map(([n, s, t]) => (
            <div key={n} className="flex items-center justify-between rounded-md border border-slate-100 px-2 py-1.5">
              <span className="font-medium text-slate-800">{n}</span>
              <Pill tone={t}>{s}</Pill>
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            <Button>Cobrar ahora</Button>
            <Button>Ver historial</Button>
          </div>
        </Screen>
      ),
    },
    {
      title: "Administra a tus clientes",
      text: "Entra al detalle de cada cliente para ver su historial de estatus (alta, pausas, cambios, cancelación), sus cobros y el estado de cada confirmación de pago. Si hace falta, cancela su domiciliación indicando el motivo; le avisamos al cliente.",
      mock: (
        <Screen title="domicodi · Sofía Morales">
          <div className="space-y-2 border-l border-slate-200 pl-3">
            {[
              ["Pago confirmado", "Folio DC-3F9A21B0 · WhatsApp enviado", "bg-green-600"],
              ["Preferencias modificadas", "hora 10:00 → 14:00", "bg-slate-400"],
              ["Alta", "Mandato digital firmado", "bg-brand-600"],
            ].map(([t, d, c]) => (
              <div key={t} className="relative">
                <span className={`absolute -left-[17px] top-1 size-2 rounded-full ${c}`} />
                <p className="font-medium text-slate-800">{t}</p>
                <p className="text-slate-500">{d}</p>
              </div>
            ))}
          </div>
          <Button>Cancelar domiciliación</Button>
        </Screen>
      ),
    },
    {
      title: "Mide resultados con reportes",
      text: "En «Reportes» ves por mes las suscripciones activas, lo cobrado contra lo esperado, la tasa de éxito y los pagos por plan. Descarga el detalle en CSV o guárdalo como PDF.",
      mock: (
        <Screen title="domicodi · Reporte de cobranza">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ["Esperado", "$36,197"],
              ["Cobrado", "$26,456"],
              ["Éxito", "79%"],
            ].map(([l, v]) => (
              <div key={l} className="rounded-md bg-slate-50 p-1.5">
                <p className="text-[10px] text-slate-500">{l}</p>
                <p className="font-semibold text-slate-800">{v}</p>
              </div>
            ))}
          </div>
          <div className="flex h-16 items-end gap-1">
            {[40, 65, 30, 80, 55, 90, 45, 70].map((h, i) => (
              <span key={i} className="flex-1 rounded-t bg-brand-200" style={{ height: `${h}%` }}>
                <span className="block rounded-t bg-brand-700" style={{ height: `${Math.round(h * 0.7)}%` }} />
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Button>Cobros (CSV)</Button>
            <Button>Guardar PDF</Button>
          </div>
        </Screen>
      ),
    },
  ],
  cliente: [
    {
      title: "Escanea el QR de tu empresa",
      text: "Con la cámara de tu celular escanea el código que te comparte tu gimnasio, escuela o proveedor. Verás el monto, la frecuencia, la fecha de tu primer cobro y, si aplica, hasta cuándo dura el plan.",
      mock: (
        <Phone>
          <p className="text-[10px] font-medium text-brand-700">Gimnasio Pulso</p>
          <p className="text-sm font-bold text-slate-900">Membresía mensual</p>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-brand-50 p-2 text-center">
            <div>
              <p className="text-[9px] text-slate-500">Monto</p>
              <p className="font-semibold">$499</p>
            </div>
            <div>
              <p className="text-[9px] text-slate-500">Cada</p>
              <p className="font-semibold">mes</p>
            </div>
            <div>
              <p className="text-[9px] text-slate-500">1er cobro</p>
              <p className="font-semibold">5 ene</p>
            </div>
          </div>
        </Phone>
      ),
    },
    {
      title: "Acepta el mandato con un código",
      text: "Escribe tu nombre y el celular ligado a tu app bancaria, elige a qué hora prefieres pagar y si quieres recordatorio. Te mandamos un código por WhatsApp para firmar el mandato digital.",
      tip: "El mandato no es un cargo automático: solo autoriza que te enviemos solicitudes de cobro. Tú apruebas cada pago.",
      mock: (
        <Phone>
          <Field label="Celular (CoDi)" value="55 •••• 4821" />
          <Field label="Hora preferida" value="10:00" />
          <Field label="Código de verificación" value="4 8 2 1 9 0" />
          <Button primary>Autorizar domiciliación</Button>
        </Phone>
      ),
    },
    {
      title: "Recibe tu recordatorio",
      text: "Antes de cada fecha te avisamos por WhatsApp o SMS cuánto, de quién y cuándo llegará la solicitud. Sin sorpresas.",
      mock: (
        <Phone>
          <Bubble from="DomiCodi">
            Recordatorio: el lun 5 ene cerca de las 10:00 te llegará la solicitud CoDi de Gimnasio Pulso por $499.00.
          </Bubble>
        </Phone>
      ),
    },
    {
      title: "Autoriza el pago en tu banco",
      text: "La solicitud CoDi llega a la app de tu banco. Revísala y autorízala con un toque; el dinero se transfiere por SPEI al instante. Si no puedes en ese momento, la volvemos a enviar más tarde.",
      mock: (
        <Phone>
          <p className="text-center text-[10px] font-semibold text-slate-500">Tu app bancaria · CoDi</p>
          <div className="rounded-lg bg-white p-2.5 text-center shadow-sm">
            <p className="text-[10px] text-slate-500">Solicitud de cobro</p>
            <p className="text-lg font-bold text-slate-900">$499.00</p>
            <p className="text-slate-600">Gimnasio Pulso</p>
          </div>
          <div className="flex justify-center gap-2">
            <Button>Rechazar</Button>
            <Button primary>Autorizar</Button>
          </div>
        </Phone>
      ),
    },
    {
      title: "Recibe la confirmación de tu pago",
      text: "En cuanto el banco confirma tu pago, la empresa te avisa que lo recibió, con folio y la fecha de tu siguiente cobro. Tu comprobante queda disponible en «Mis compromisos» para imprimirlo o guardarlo.",
      mock: (
        <Phone>
          <Bubble from="Gimnasio Pulso vía DomiCodi">
            Pago recibido: confirmamos tu pago de $499.00 por Membresía mensual (folio DC-3F9A21B0). Tu próximo cobro: 5
            feb.
          </Bubble>
          <div className="rounded-lg bg-white p-2 text-center shadow-sm">
            <p className="font-semibold text-green-700">✓ Comprobante de pago</p>
          </div>
        </Phone>
      ),
    },
    {
      title: "Controla tus compromisos",
      text: "Entra a «Mis compromisos» con tu celular y un código que te llega por WhatsApp. Ahí ves tus próximos cobros, pagas por adelantado, cambias la hora o el recordatorio, pausas o cancelas tu domiciliación y consultas su historial.",
      mock: (
        <Phone>
          <div className="flex items-center justify-between">
            <p className="font-semibold text-slate-900">Membresía mensual</p>
            <Pill tone={brand}>Activo</Pill>
          </div>
          <p className="text-slate-500">Próximo cobro: 5 feb · 10:00</p>
          <div className="flex flex-wrap gap-1.5">
            <Button primary>Pagar ahora</Button>
            <Button>Pausar</Button>
            <Button>Cancelar</Button>
          </div>
          <p className="text-[10px] text-slate-500">
            <Pill tone={muted}>Historial de estatus (3)</Pill>
          </p>
        </Phone>
      ),
    },
  ],
};

const ROLES: { id: Role; label: string; cta: { href: string; text: string } }[] = [
  { id: "empresa", label: "Soy empresa", cta: { href: "/empresa/registro", text: "Registrar mi empresa" } },
  { id: "cliente", label: "Soy cliente", cta: { href: "/cliente", text: "Entrar a mis compromisos" } },
];

export function Tutorial() {
  const [role, setRole] = useState<Role>("empresa");
  const [step, setStep] = useState(0);
  const steps = STEPS[role];
  const current = steps[step];
  const last = step === steps.length - 1;
  const cta = ROLES.find((r) => r.id === role)!.cta;
  const listRef = useRef<HTMLOListElement>(null);

  // En celular la lista de pasos es horizontal: centra el paso activo sin mover la página.
  useEffect(() => {
    const list = listRef.current;
    const item = list?.children[step] as HTMLElement | undefined;
    if (!list || !item || list.scrollWidth <= list.clientWidth) return;
    list.scrollTo({ left: item.offsetLeft - (list.clientWidth - item.clientWidth) / 2, behavior: "smooth" });
  }, [step, role]);

  // Enlaces directos: /#tutorial-cliente abre la pestaña del cliente.
  useEffect(() => {
    const apply = () => {
      if (location.hash === "#tutorial-cliente") {
        setRole("cliente");
        setStep(0);
      } else if (location.hash === "#tutorial-empresa") {
        setRole("empresa");
        setStep(0);
      }
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  const choose = (r: Role) => {
    setRole(r);
    setStep(0);
  };

  return (
    <section id="tutorial" className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Tutorial</p>
          <h2 className="text-2xl font-bold text-slate-900">Aprende a usar DomiCodi en minutos</h2>
        </div>
        <div role="tablist" aria-label="Tipo de usuario" className="inline-flex rounded-xl bg-slate-100 p-1">
          {ROLES.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              id={`tab-${r.id}`}
              aria-selected={role === r.id}
              aria-controls="tutorial-panel"
              onClick={() => choose(r.id)}
              className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${
                role === r.id ? "bg-white text-brand-800 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div
        id="tutorial-panel"
        role="tabpanel"
        aria-labelledby={`tab-${role}`}
        className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]"
      >
        <ol ref={listRef} className="relative flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
          {steps.map((s, i) => (
            <li key={s.title} className="shrink-0">
              <button
                type="button"
                onClick={() => setStep(i)}
                aria-current={i === step ? "step" : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition ${
                  i === step ? "bg-brand-50 text-brand-900" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    i === step ? "bg-brand-600 text-white" : i < step ? "bg-brand-200 text-brand-800" : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {i < step ? "✓" : i + 1}
                </span>
                <span className="whitespace-nowrap font-medium lg:whitespace-normal">{s.title}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="grid gap-6 rounded-2xl bg-slate-50 p-5 md:grid-cols-2 md:items-center">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Paso {step + 1} de {steps.length}
            </p>
            <h3 className="mt-1 text-xl font-semibold text-slate-900">{current.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{current.text}</p>
            {current.tip && (
              <p className="mt-3 rounded-lg border border-brand-200 bg-white p-3 text-sm text-slate-700">
                <span className="font-semibold text-brand-800">Tip: </span>
                {current.tip}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                disabled={step === 0}
                className={`${btn.secondary} disabled:opacity-40`}
              >
                Anterior
              </button>
              {last ? (
                <Link href={cta.href} className={btn.primary}>
                  {cta.text}
                </Link>
              ) : (
                <button type="button" onClick={() => setStep((s) => s + 1)} className={btn.primary}>
                  Siguiente
                </button>
              )}
            </div>
          </div>
          <div className="min-w-0">{current.mock}</div>
        </div>
      </div>
    </section>
  );
}
