import { redirect } from "next/navigation";

// Los enlaces viejos /cliente/<id> ya no dan acceso: el panel requiere iniciar sesión con OTP.
export default function ClienteLegacyPage() {
  redirect("/cliente");
}
