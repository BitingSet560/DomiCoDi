// Next.js ejecuta register() una vez cuando arranca el servidor.
// Aquí se crea el esquema y se inicia pg-boss para que los cobros programados corran en el
// mismo proceso. Con JOBS_DISABLED=1 (p. ej. un segundo servidor de pruebas) solo se crea
// el esquema y no se corre el ciclo de cobranza.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.JOBS_DISABLED === "1") {
      const { ensureSchema } = await import("./lib/schema");
      await ensureSchema();
      console.log("[jobs] desactivados (JOBS_DISABLED=1)");
      return;
    }
    const { startJobs } = await import("./lib/jobs");
    await startJobs();
  }
}
