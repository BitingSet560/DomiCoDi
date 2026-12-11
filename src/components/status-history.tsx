import { formatDateTime, HISTORY_ACTION, HISTORY_ACTOR } from "@/lib/format";
import type { HistoryEntry } from "@/lib/mandates";

/** Línea de tiempo con los cambios de estatus de una domiciliación (más reciente arriba). */
export function StatusHistory({ entries, viewer }: { entries: HistoryEntry[]; viewer: "customer" | "company" }) {
  if (!entries.length) return <p className="text-sm text-slate-500">Sin movimientos registrados.</p>;
  const who = (actor: string) =>
    actor === viewer ? (viewer === "customer" ? "Tú" : "Tu empresa") : (HISTORY_ACTOR[actor] ?? actor);
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5">
      {entries.map((e) => {
        const a = HISTORY_ACTION[e.action] ?? { label: e.action, dot: "bg-slate-400" };
        return (
          <li key={e.id} className="relative">
            <span aria-hidden className={`absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${a.dot}`} />
            <p className="text-sm font-medium">
              {a.label}
              <span className="font-normal text-slate-500"> · {who(e.actor)}</span>
            </p>
            {e.detail && <p className="text-sm text-slate-600">{e.detail}</p>}
            <p className="text-xs text-slate-400">{formatDateTime(e.created_at)}</p>
          </li>
        );
      })}
    </ol>
  );
}
