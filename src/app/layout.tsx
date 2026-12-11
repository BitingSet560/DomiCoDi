import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { NavLinks } from "@/components/nav";
import { paymentModeLabel } from "@/lib/codi";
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
  const mode = paymentModeLabel();
  // La banda de modo (simulación / Pey de prueba) solo se ve en desarrollo. En Railway
  // (next start → NODE_ENV=production) se oculta; SHOW_MODE_BANNER=1 la vuelve a mostrar.
  const showBanner = process.env.NODE_ENV !== "production" || process.env.SHOW_MODE_BANNER === "1";
  return (
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-900">
        {showBanner && (
        <div
          role="status"
          className={`cursor-default select-none px-4 py-1.5 text-center text-xs print:hidden ${
            mode.live ? "bg-brand-700 text-white" : "bg-amber-100 text-amber-900"
          }`}
        >
          {mode.text}
        </div>
        )}
        <header className="border-b border-slate-200 bg-white print:hidden">
          <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2">
            <Link href="/" aria-label="DomiCodi, inicio" className="shrink-0">
              <Image src="/logo.png" alt="DomiCodi · Pagos domiciliados con CoDi" width={1038} height={821} priority className="h-20 w-auto" />
            </Link>
            <div className="flex items-center gap-1 text-sm">
              <Suspense fallback={null}>
                <NavLinks />
              </Suspense>
            </div>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-slate-200 py-4 print:hidden text-center text-xs text-slate-500">
          DomiCodi · No reemplazamos la domiciliación ni CoDi: combinamos lo mejor de ambos.
        </footer>
      </body>
    </html>
  );
}
