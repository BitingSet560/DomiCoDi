import { networkInterfaces } from "node:os";

// URL pública de la app: la que va en los QR de alta y en los enlaces de WhatsApp/SMS.
// Un celular no puede abrir "localhost", así que nunca se usa como respuesta final:
//   1. APP_URL, si está definida y no apunta a localhost.
//   2. RAILWAY_PUBLIC_DOMAIN (Railway la inyecta sola con el dominio público del servicio).
//   3. El host de la petición (x-forwarded-host / host), si no es local.
//   4. En tu computadora: la IP de tu red local (Wi-Fi) con el puerto, para escanear desde
//      un celular conectado a la misma red.

export type PublicUrl = { url: string; source: "app_url" | "railway" | "request" | "lan" | "localhost" };

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?)(:\d+)?$/i;

/**
 * Convierte lo que venga en la variable en un origen válido ("https://dominio"), o null.
 * Acepta "dominio.com", "https://dominio.com/", "dominio.com/cualquier/ruta", con espacios o comillas.
 * Sin el "https://" el QR quedaría como texto y la cámara del celular lo buscaría en Google.
 */
export function normalizeOrigin(raw: string | undefined | null): string | null {
  let v = (raw ?? "").trim().replace(/^["']|["']$/g, "").trim();
  if (!v) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `${LOCAL_HOST.test(v.split("/")[0]) ? "http" : "https"}://${v}`;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".") && !LOCAL_HOST.test(u.host)) return null;
    return u.origin;
  } catch {
    return null;
  }
}

function isLocalOrigin(origin: string): boolean {
  return LOCAL_HOST.test(new URL(origin).host);
}

/** IPv4 privada de la red local (192.168.x, 10.x, 172.16–31.x), o null. */
export function lanAddress(): string | null {
  const candidates: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === "IPv4" && !a.internal) candidates.push(a.address);
    }
  }
  const rank = (ip: string) =>
    ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 9;
  const best = candidates.filter((ip) => rank(ip) < 9).sort((a, b) => rank(a) - rank(b))[0];
  return best ?? null;
}

/** URL configurada sin depender de la petición (para avisos enviados desde tareas en segundo plano). */
export function configuredPublicUrl(): string | null {
  return configured()?.url ?? null;
}

function configured(): PublicUrl | null {
  const app = normalizeOrigin(process.env.APP_URL);
  if (app && !isLocalOrigin(app)) return { url: app, source: "app_url" };
  const railway = normalizeOrigin(process.env.RAILWAY_PUBLIC_DOMAIN);
  if (railway && !isLocalOrigin(railway)) return { url: railway.replace(/^http:/, "https:"), source: "railway" };
  return null;
}

/** URL pública para una página: usa la configuración y, si no hay, el host de la petición. */
export function publicUrl(h: Headers): PublicUrl {
  const fromEnv = configured();
  if (fromEnv) return fromEnv;

  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000").split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim();
  if (!LOCAL_HOST.test(host)) {
    const isIp = /^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(host);
    return { url: `${proto || (isIp ? "http" : "https")}://${host}`, source: "request" };
  }

  // Abriste la app como localhost: se usa la IP de la red local con el mismo puerto.
  const port = host.match(/:(\d+)$/)?.[1] ?? process.env.PORT ?? "3000";
  const ip = lanAddress();
  if (ip) return { url: `http://${ip}:${port}`, source: "lan" };
  return { url: `http://${host}`, source: "localhost" };
}
