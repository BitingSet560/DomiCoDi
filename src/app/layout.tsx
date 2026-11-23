import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { isMockMode } from "@/lib/codi";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DomiCodi · Domiciliación asistida por CoDi",
  description:
    "Cobros recurrentes con CoDi: autorizaciones programadas, recordatorios inteligentes y el control siempre en manos del usuario.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const mock = isMockMode();
  return (
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-900">
        {mock && (
          <div className="bg-amber-100 px-4 py-1.5 text-center text-xs text-amber-900">
            Modo simulación: las solicitudes CoDi no se envían a un banco real. Configura <code>PEY_API_KEY</code> para
            usar Pey.
          </div>
        )}
        <header className="border-b border-slate-200 bg-white">
          <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/" className="flex items-center gap-2 font-semibold">
              <span className="grid size-8 place-items-center rounded-lg bg-emerald-600 text-sm font-bold text-white">
                D
              </span>
              DomiCodi
            </Link>
            <div className="flex items-center gap-1 text-sm">
              <Link href="/empresa" className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100">
                Empresa
              </Link>
              <Link href="/cliente" className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100">
                Mis compromisos
              </Link>
            </div>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-slate-200 py-4 text-center text-xs text-slate-500">
          DomiCodi · No reemplazamos la domiciliación ni CoDi: combinamos lo mejor de ambos.
        </footer>
      </body>
    </html>
  );
}
