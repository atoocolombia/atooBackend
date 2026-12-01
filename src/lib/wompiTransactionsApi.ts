import { getWompiConfig, isWompiPrivateApiConfigured } from "./wompiConfig.js";

const WOMPI_API_BASE = "https://production.wompi.co/v1";

export type WompiTransactionSnapshot = {
  id: string;
  reference: string;
  status: string;
  amountInCents: number;
};

type WompiListResponse = {
  data?: Array<{
    id?: string;
    reference?: string;
    status?: string;
    amount_in_cents?: number;
  }>;
};

/** Consulta transacciones del comercio por referencia exacta (requiere llave privada). */
export async function listWompiTransactionsByReference(reference: string): Promise<WompiTransactionSnapshot[]> {
  if (!isWompiPrivateApiConfigured()) {
    throw Object.assign(new Error("Wompi: llave privada no configurada en el servidor"), { statusCode: 503 });
  }

  const { privateKey } = getWompiConfig();
  if (!privateKey) {
    throw Object.assign(new Error("Wompi: llave privada no configurada en el servidor"), { statusCode: 503 });
  }

  const url = new URL(`${WOMPI_API_BASE}/transactions`);
  url.searchParams.set("reference", reference);
  url.searchParams.set("page_size", "5");

  const res = await fetch(url.toString(), {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${privateKey}`,
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw Object.assign(new Error(`Wompi API ${res.status}: ${text.slice(0, 200)}`), { statusCode: 502 });
  }

  const body = (await res.json()) as WompiListResponse;
  const rows = body.data ?? [];
  return rows
    .filter((row) => Boolean(row.id && row.reference && row.status))
    .map((row) => ({
      id: row.id as string,
      reference: row.reference as string,
      status: String(row.status).toUpperCase(),
      amountInCents: row.amount_in_cents ?? 0,
    }));
}