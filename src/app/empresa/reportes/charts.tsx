"use client";

import { useState } from "react";

// Gráficas del reporte mensual. SVG a mano (sin dependencias) con capa de hover.
// Colores validados con el validador de paletas (CVD y contraste); el tono claro queda
// por debajo de 3:1 sobre blanco, por eso cada gráfica trae leyenda y tabla de datos.

const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
const money2 = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
const dayFmt = new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function dayLabel(date: string): string {
  const s = dayFmt.format(new Date(`${date}T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const EXPECTED = "#c98fdc";
const COLLECTED = "#7d22a0";

export type DailyPoint = { date: string; expected: number; collected: number; failed: number; pending: number };

function niceMax(v: number): number {
  if (v <= 0) return 100;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

/** Fechas de cobro del mes: ingreso esperado por día y la parte que ya se cobró. */
export function ExpectedVsCollectedChart({ daily }: { daily: DailyPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 260;
  const pad = { top: 12, right: 8, bottom: 28, left: 64 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(...daily.map((d) => d.expected)));
  const band = plotW / daily.length;
  const barW = Math.max(3, Math.min(14, band - 4));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const point = hover === null ? null : daily[hover];
  const empty = daily.every((d) => d.expected === 0);

  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm" style={{ background: EXPECTED }} /> Esperado (total del día)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm" style={{ background: COLLECTED }} /> Cobrado
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Ingreso esperado contra cobrado por fecha de cobro">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
            <text x={pad.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-slate-500 text-[11px]">
              {money.format(t)}
            </text>
          </g>
        ))}
        {daily.map((d, i) => {
          const cx = pad.left + band * i + band / 2;
          const day = Number(d.date.slice(8));
          return (
            <g key={d.date}>
              {d.expected > 0 && (
                <rect x={cx - barW / 2} width={barW} y={y(d.expected)} height={y(0) - y(d.expected)} rx={2} fill={EXPECTED} />
              )}
              {d.collected > 0 && (
                <rect
                  x={cx - barW / 2}
                  width={barW}
                  y={y(d.collected)}
                  height={y(0) - y(d.collected)}
                  rx={2}
                  fill={COLLECTED}
                  stroke="#fff"
                  strokeWidth={d.collected < d.expected ? 2 : 0}
                  paintOrder="stroke"
                />
              )}
              {(day === 1 || day % 5 === 0) && (
                <text x={cx} y={H - 10} textAnchor="middle" className="fill-slate-500 text-[11px]">
                  {day}
                </text>
              )}
              {hover === i && (
                <rect x={pad.left + band * i} width={band} y={pad.top} height={plotH} fill="#0f172a" opacity={0.05} />
              )}
              <rect
                x={pad.left + band * i}
                width={band}
                y={pad.top}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            </g>
          );
        })}
        <line x1={pad.left} x2={W - pad.right} y1={y(0)} y2={y(0)} stroke="#94a3b8" strokeWidth={1} />
      </svg>
      {empty && (
        <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-slate-500">
          No hay cobros programados este mes.
        </p>
      )}
      {point && point.expected > 0 && (
        <div
          className="pointer-events-none absolute top-8 z-10 w-52 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg"
          style={{
            left: `${Math.min(((pad.left + band * (hover! + 0.5)) / W) * 100, 70)}%`,
          }}
        >
          <p className="mb-1 font-semibold text-slate-900">{dayLabel(point.date)}</p>
          <Row label="Esperado" value={point.expected} swatch={EXPECTED} />
          <Row label="Cobrado" value={point.collected} swatch={COLLECTED} />
          {point.failed > 0 && <Row label="No cobrado" value={point.failed} />}
          {point.pending > 0 && <Row label="Pendiente" value={point.pending} />}
        </div>
      )}
    </div>
  );
}

function Row({ label, value, swatch }: { label: string; value: number; swatch?: string }) {
  return (
    <p className="flex items-center justify-between gap-3 text-slate-600">
      <span className="flex items-center gap-1.5">
        {swatch ? <span className="size-2.5 rounded-sm" style={{ background: swatch }} /> : <span className="size-2.5" />}
        {label}
      </span>
      <span className="font-medium tabular-nums text-slate-900">{money2.format(value)}</span>
    </p>
  );
}

// Paleta categórica validada (orden fijo; nunca se recicla). Más de 6 planes → "Otros".
const PLAN_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
const OTHER = "#94a3b8";

export type PlanSlice = { planId: string; name: string; amount: number; count: number };

/** Pastel (dona) de los pagos cobrados por plan. */
export function PaymentsByPlanChart({ plans }: { plans: PlanSlice[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = plans.slice(0, PLAN_COLORS.length);
  const rest = plans.slice(PLAN_COLORS.length);
  const slices = [
    ...top.map((p, i) => ({ ...p, color: PLAN_COLORS[i] })),
    ...(rest.length
      ? [
          {
            planId: "otros",
            name: `Otros (${rest.length} planes)`,
            amount: rest.reduce((s, p) => s + p.amount, 0),
            count: rest.reduce((s, p) => s + p.count, 0),
            color: OTHER,
          },
        ]
      : []),
  ];
  const total = slices.reduce((s, p) => s + p.amount, 0);

  if (!total) {
    return <p className="py-16 text-center text-sm text-slate-500">Aún no hay pagos cobrados este mes.</p>;
  }

  const R = 90;
  const r = 58;
  const C = 100;
  let angle = -Math.PI / 2;
  const arcs = slices.map((s) => {
    const sweep = (s.amount / total) * Math.PI * 2;
    const a0 = angle;
    const a1 = angle + sweep;
    angle = a1;
    return { ...s, a0, a1 };
  });
  // Redondeado: evita diferencias de punto flotante entre servidor y navegador al hidratar.
  const pt = (rad: number, a: number) => `${(C + rad * Math.cos(a)).toFixed(2)} ${(C + rad * Math.sin(a)).toFixed(2)}`;
  const path = (a0: number, a1: number) => {
    if (a1 - a0 >= Math.PI * 2 - 1e-6) {
      // Un solo plan: anillo completo.
      return `M ${pt(R, 0)} A ${R} ${R} 0 1 1 ${pt(R, Math.PI)} A ${R} ${R} 0 1 1 ${pt(R, 0)} M ${pt(r, 0)} A ${r} ${r} 0 1 0 ${pt(r, Math.PI)} A ${r} ${r} 0 1 0 ${pt(r, 0)} Z`;
    }
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M ${pt(R, a0)} A ${R} ${R} 0 ${large} 1 ${pt(R, a1)} L ${pt(r, a1)} A ${r} ${r} 0 ${large} 0 ${pt(r, a0)} Z`;
  };
  const focus = hover === null ? null : arcs[hover];

  return (
    <div className="flex min-w-0 flex-col items-center gap-5">
      <svg viewBox="0 0 200 200" className="w-48 shrink-0" role="img" aria-label="Pagos cobrados por plan">
        {arcs.map((a, i) => (
          <path
            key={a.planId}
            d={path(a.a0, a.a1)}
            fill={a.color}
            fillRule="evenodd"
            stroke="#fff"
            strokeWidth={2}
            opacity={hover === null || hover === i ? 1 : 0.35}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        <text x={C} y={C - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">
          {focus ? focus.name.slice(0, 22) : "Total cobrado"}
        </text>
        <text x={C} y={C + 10} textAnchor="middle" className="fill-slate-900 text-[15px] font-semibold">
          {money.format(focus ? focus.amount : total)}
        </text>
        {focus && (
          <text x={C} y={C + 26} textAnchor="middle" className="fill-slate-500 text-[10px]">
            {Math.round((focus.amount / total) * 100)}% · {focus.count} pago(s)
          </text>
        )}
      </svg>
      <ul className="w-full min-w-0 space-y-1.5 text-sm">
        {arcs.map((a, i) => (
          <li
            key={a.planId}
            className={`flex items-center justify-between gap-3 rounded-lg px-2 py-1 ${hover === i ? "bg-slate-100" : ""}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-3 shrink-0 rounded-sm" style={{ background: a.color }} />
              <span className="truncate text-slate-700">{a.name}</span>
            </span>
            <span className="shrink-0 tabular-nums text-slate-900">
              {money2.format(a.amount)} <span className="text-slate-500">· {Math.round((a.amount / total) * 100)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PrintButton({ className }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={className}>
      Imprimir / guardar PDF
    </button>
  );
}
