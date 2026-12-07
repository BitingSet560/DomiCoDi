import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { OtpLogin } from "./otp-login";
import { CustomerPanel } from "./panel";

export default function ClientePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-64" />
        </div>
      }
    >
      <ClienteContent />
    </Suspense>
  );
}

async function ClienteContent() {
  await connection();
  const session = await getSession();
  if (session?.role === "customer") return <CustomerPanel customerId={session.customerId} />;
  return <OtpLogin />;
}
