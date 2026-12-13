// Ayuda para quien aún no tiene CoDi: enlaces a las páginas oficiales de Banco de México.
// Se abren en otra pestaña para no perder lo que el cliente ya escribió en el formulario.

export const CODI_INFO_URL = "https://www.banxico.org.mx/sistemas-de-pago/codi-cobro-digital-banco-me.html";
export const CODI_BANKS_URL = "https://www.banxico.org.mx/sistemas-de-pago/codi-avances-banco-mexico.html";

const link = "font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900";

export function CodiHelp({ open = false }: { open?: boolean }) {
  return (
    <details open={open} className="group rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium">
        <span>¿No tienes CoDi activado en tu banco?</span>
        <span aria-hidden className="text-sky-700 transition group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="mt-2 space-y-2 text-sky-900">
        <p>
          Para autorizar tus pagos necesitas CoDi, que viene incluido en la app de tu banco. Es gratis y se activa en
          unos minutos:
        </p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Abre la app de tu banco y busca la opción «CoDi» o «Cobro Digital».</li>
          <li>Regístrate con el mismo número de celular que vas a usar aquí.</li>
          <li>Regresa a esta página y termina tu alta.</li>
        </ol>
        <p className="flex flex-col gap-1">
          <a href={CODI_INFO_URL} target="_blank" rel="noopener noreferrer" className={link}>
            Conoce CoDi y cómo usarlo (Banco de México) ↗
          </a>
          <a href={CODI_BANKS_URL} target="_blank" rel="noopener noreferrer" className={link}>
            Revisa si tu banco ya ofrece CoDi ↗
          </a>
        </p>
      </div>
    </details>
  );
}
