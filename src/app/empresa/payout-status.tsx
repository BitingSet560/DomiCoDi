import type { CompanyAccount } from "@/lib/data";

type Props = Pick<CompanyAccount, "clabe" | "pey_bank_account_id" | "pey_codi_status" | "pey_account_error">;

/** Texto corto para el encabezado del panel. */
export function payoutSummary(c: Props): string {
  if (!c.clabe) return "Sin CLABE registrada";
  const clabe = `CLABE •••• ${c.clabe.slice(-4)}`;
  switch (c.pey_codi_status) {
    case "ACTIVE":
      return `Depósitos directos a ${clabe}`;
    case "PENDING":
    case "PROCESSING":
      return `${clabe} en activación CoDi`;
    case "ERROR":
      return `${clabe} rechazada por Pey`;
    default:
      return `${clabe} sin registrar en Pey`;
  }
}

/** Aviso detallado en "Datos de cobro". */
export function PayoutStatus(c: Props) {
  if (!c.clabe) return null;
  const s = c.pey_codi_status;
  const tone =
    s === "ACTIVE"
      ? "border-brand-200 bg-brand-50 text-brand-900"
      : s === "ERROR"
        ? "border-rose-200 bg-rose-50 text-rose-900"
        : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <div className={`rounded-xl border p-3 text-sm ${tone}`}>
      {s === "ACTIVE" && (
        <p>
          <strong>CLABE activa en CoDi.</strong> Los pagos que autorizan tus clientes se depositan directo en tu CLABE
          •••• {c.clabe.slice(-4)}.
        </p>
      )}
      {(s === "PENDING" || s === "PROCESSING") && (
        <p>
          <strong>Activando tu CLABE en CoDi.</strong> Pey la está dando de alta ante Banxico (puede tardar hasta 5
          días hábiles). Mientras tanto, los cobros se reciben en la cuenta de DomiCodi.
        </p>
      )}
      {s === "ERROR" && (
        <p>
          <strong>Pey no pudo registrar tu CLABE.</strong> {c.pey_account_error ?? "Revisa los datos y vuelve a guardar."}{" "}
          Mientras tanto, los cobros se reciben en la cuenta de DomiCodi.
        </p>
      )}
      {!s && (
        <p>
          <strong>Tu CLABE aún no está registrada en Pey.</strong>{" "}
          {c.pey_account_error ?? "Guarda tus datos para registrarla."} Mientras tanto, los cobros se reciben en la
          cuenta de DomiCodi.
        </p>
      )}
    </div>
  );
}
