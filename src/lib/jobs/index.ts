import { getBoss } from "./boss";
import { QUEUES } from "./queues";
import { ensureSchema } from "../schema";
import { runBillingTick } from "../billing";

const g = globalThis as unknown as { __jobsStarted?: boolean };

/** Crea el esquema, inicia pg-boss, programa el ciclo de cobranza y registra los workers. */
export async function startJobs(): Promise<void> {
  if (g.__jobsStarted) return;
  g.__jobsStarted = true;

  try {
    await ensureSchema();
    const boss = await getBoss();

    await boss.createQueue(QUEUES.ping);
    await boss.work(QUEUES.ping, async (jobs) => {
      for (const job of jobs) {
        console.log("[jobs] ping recibido:", job.id, job.data);
      }
    });

    // Un solo tick a la vez (policy "singleton"), cada minuto.
    await boss.createQueue(QUEUES.billingTick, { policy: "singleton" });
    await boss.schedule(QUEUES.billingTick, "* * * * *");
    await boss.work(QUEUES.billingTick, async () => {
      await runBillingTick();
    });

    console.log("[jobs] pg-boss listo; cobranza programada cada minuto");
  } catch (error) {
    g.__jobsStarted = false;
    console.error("[jobs] no se pudo iniciar pg-boss:", error);
  }
}
