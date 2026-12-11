import Link from "next/link";
import { connection } from "next/server";
import { logout } from "@/app/auth-actions";
import { getSession } from "@/lib/auth";

const link = "rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100";

/** Menú según el rol de la sesión. Va dentro de <Suspense> porque lee cookies. */
export async function NavLinks() {
  await connection();
  const session = await getSession();

  if (!session) {
    return (
      <>
        <Link href="/empresa/login" className={link}>
          Empresas
        </Link>
        <Link href="/cliente" className={link}>
          Mis compromisos
        </Link>
      </>
    );
  }

  return (
    <>
      {session.role === "admin" ? (
        <Link href="/admin" className={link}>
          Resumen
        </Link>
      ) : session.role === "company" ? (
        <>
          <Link href="/empresa" className={link}>
            Panel
          </Link>
          <Link href="/empresa/reportes" className={link}>
            Reportes
          </Link>
          <Link href="/empresa/cuenta" className={link}>
            Datos de cobro
          </Link>
        </>
      ) : (
        <Link href="/cliente" className={link}>
          Mis compromisos
        </Link>
      )}
      <span className="hidden px-2 text-xs text-slate-400 sm:inline">
        {session.role === "company" ? session.companyName : session.userName}
      </span>
      <form action={logout}>
        <button type="submit" className={link}>
          Salir
        </button>
      </form>
    </>
  );
}
