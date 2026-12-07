import { isMockMode } from "./codi";
import { query } from "./db";
import { createBankAccount, getBankAccount, PeyError, type CodiStatus } from "./pey";

// Cuenta de depósito de cada empresa.
//
// Cuando una empresa da de alta (o cambia) su CLABE, la registramos en Pey con
// POST /bank-account. Pey la da de alta en CoDi ante Banxico: empieza en PENDING y puede
// tardar hasta 5 días hábiles en quedar ACTIVE. Mientras no esté ACTIVE, los cobros caen en
// la cuenta ligada a la API key (la de DomiCodi); en cuanto se activa, caen directo en la
// CLABE de la empresa. El ciclo de cobranza revisa el estado cada pocos minutos.

type CompanyPayout = {
  id: string;
  name: string;
  legal_name: string | null;
  rfc: string | null;
  clabe: string | null;
  pey_bank_account_id: string | null;
  pey_account_clabe: string | null;
};

function errorText(error: unknown): string {
  if (error instanceof PeyError) return `Pey ${error.status}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

/**
 * Registra la CLABE de la empresa en Pey si aún no está registrada (o si cambió).
 * Nunca lanza: un fallo se guarda en pey_account_error y se muestra en "Datos de cobro".
 */
export async function registerPayoutAccount(companyId: string): Promise<void> {
  const { rows } = await query<CompanyPayout>(
    `SELECT id, name, legal_name, rfc, clabe, pey_bank_account_id, pey_account_clabe FROM companies WHERE id = $1`,
    [companyId],
  );
  const co = rows[0];
  if (!co?.clabe || !co.legal_name) return;
  // Ya registrada con esta misma CLABE.
  if (co.pey_bank_account_id && co.pey_account_clabe === co.clabe) return;
  if (isMockMode()) {
    await query(
      `UPDATE companies SET pey_bank_account_id = NULL, pey_codi_status = NULL, pey_account_clabe = NULL,
                            pey_account_error = 'Modo simulación: la CLABE no se registra en Pey', pey_synced_at = now()
        WHERE id = $1`,
      [companyId],
    );
    return;
  }

  try {
    const account = await createBankAccount({
      alias: co.name.slice(0, 255),
      name: co.legal_name.slice(0, 255),
      clabe: co.clabe,
      entity: co.rfc?.length === 13 ? "PERSON" : "BUSINESS",
      taxId: co.rfc ?? undefined,
    });
    await query(
      `UPDATE companies SET pey_bank_account_id = $2, pey_codi_status = $3, pey_account_clabe = $4,
                            pey_account_error = $5, pey_synced_at = now()
        WHERE id = $1`,
      [companyId, account.id, account.codiStatus, co.clabe, account.errorMessage ?? null],
    );
    console.log(`[payout] CLABE de ${co.name} registrada en Pey (${account.codiStatus})`);
  } catch (error) {
    console.error(`[payout] no se pudo registrar la CLABE de ${co.name}`, errorText(error));
    // La cuenta anterior (si había) deja de usarse: ya no es la CLABE que la empresa quiere.
    await query(
      `UPDATE companies SET pey_bank_account_id = NULL, pey_codi_status = 'ERROR', pey_account_clabe = NULL,
                            pey_account_error = $2, pey_synced_at = now()
        WHERE id = $1`,
      [companyId, errorText(error)],
    );
  }
}

/** Actualiza el estado de las cuentas que Pey aún está activando. Lo llama el ciclo de cobranza. */
export async function syncPayoutAccounts(): Promise<void> {
  if (isMockMode()) return;
  const { rows } = await query<{ id: string; name: string; pey_bank_account_id: string; pey_codi_status: CodiStatus }>(
    `SELECT id, name, pey_bank_account_id, pey_codi_status FROM companies
      WHERE pey_bank_account_id IS NOT NULL AND pey_codi_status IN ('PENDING', 'PROCESSING')
        AND (pey_synced_at IS NULL OR pey_synced_at < now() - interval '5 minutes')
      LIMIT 20`,
  );
  for (const co of rows) {
    try {
      const account = await getBankAccount(co.pey_bank_account_id);
      await query(
        `UPDATE companies SET pey_codi_status = $2, pey_account_error = $3, pey_synced_at = now() WHERE id = $1`,
        [co.id, account.codiStatus, account.errorMessage ?? null],
      );
      if (account.codiStatus !== co.pey_codi_status) {
        console.log(`[payout] cuenta de ${co.name}: ${co.pey_codi_status} → ${account.codiStatus}`);
      }
    } catch (error) {
      console.error(`[payout] no se pudo consultar la cuenta de ${co.name}`, errorText(error));
      await query(`UPDATE companies SET pey_synced_at = now() WHERE id = $1`, [co.id]);
    }
  }
}
