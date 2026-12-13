import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// En desarrollo, permite abrir la app desde un celular en la misma red (la URL del QR usa
// la IP local de esta computadora). Solo aplica a `next dev`.
const lanHosts = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a && a.family === "IPv4" && !a.internal)
  .map((a) => a!.address);

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  allowedDevOrigins: lanHosts,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
