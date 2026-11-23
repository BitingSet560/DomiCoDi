"use client";

import { useEffect, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";

/** Vuelve a pedir los datos del servidor cada `seconds` para ver cobros y pagos en vivo. */
export function AutoRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}

export function SubmitButton({
  children,
  pending: pendingText,
  className,
}: {
  children: ReactNode;
  pending?: ReactNode;
  className: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (pendingText ?? "Procesando…") : children}
    </button>
  );
}
