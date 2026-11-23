// Next.js ejecuta register() una vez cuando arranca el servidor.
// Aquí se inicia pg-boss para que los cobros programados corran en el mismo proceso.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJobs } = await import("./lib/jobs");
    await startJobs();
  }
}
