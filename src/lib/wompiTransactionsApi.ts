import { getWompiApiBaseUrl, getWompiConfig, isWompiPrivateApiConfigured } from "./wompiConfig.js";

export type WompiTransactionSnapshot = {
  id: string;
  reference: string;
  status: string;
  amountInCents: number;
};

type WompiTransactionRow = {
  id?: string;
  reference?: string;
  status?: string;
  amount_in_cents?: number;
};

type WompiListResponse = {
  data?: WompiTransactionRow[] | { data?: WompiTransactionRow[] };
};

function extractTransactionRows(body: WompiListResponse): WompiTransactionRow[] {
  const raw = body.data;
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object" && Array.isArray(raw.data)) return raw.data;
  return [];
}

/** Consulta transacciones del comercio por referencia exacta (requiere llave privada). */
export async function listWompiTransactionsByReference(reference: string): Promise<WompiTransactionSnapshot[]> {
  if (!isWompiPrivateApiConfigured()) {
    throw Object.assign(new Error("Wompi: llave privada no configurada en el servidor"), { statusCode: 503 });
  }

  const { privateKey, sandbox } = getWompiConfig();
  if (!privateKey) {
    throw Object.assign(new Error("Wompi: llave privada no configurada en el servidor"), { statusCode: 503 });
  }

  const url = new URL(`${getWompiApiBaseUrl()}/transactions`);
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
    const host = sandbox ? "sandbox" : "production";
    throw Object.assign(
      new Error(`Wompi API (${host}) ${res.status}: ${text.slice(0, 200)}`),
      { statusCode: 502 },
    );
  }

  const body = (await res.json()) as WompiListResponse;
  const rows = extractTransactionRows(body);
  return rows
    .filter((row) => Boolean(row.id && row.reference && row.status))
    .map((row) => ({
      id: row.id as string,
      reference: row.reference as string,
      status: String(row.status).toUpperCase(),
      amountInCents: row.amount_in_cents ?? 0,
    }));
}