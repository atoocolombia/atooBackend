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

function wompiDateParam(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function extractTransactionRows(body: unknown): WompiTransactionRow[] {
  if (Array.isArray(body)) return body as WompiTransactionRow[];

  if (!body || typeof body !== "object") return [];

  const record = body as Record<string, unknown>;
  const raw = record.data;

  if (Array.isArray(raw)) return raw as WompiTransactionRow[];

  if (raw && typeof raw === "object") {
    const nested = raw as Record<string, unknown>;
    if (Array.isArray(nested.data)) return nested.data as WompiTransactionRow[];
    if (Array.isArray(nested.transactions)) return nested.transactions as WompiTransactionRow[];
  }

  if (Array.isArray(record.transactions)) return record.transactions as WompiTransactionRow[];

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

  const until = new Date();
  const from = new Date(until.getTime() - 90 * 24 * 60 * 60 * 1000);

  const url = new URL(`${getWompiApiBaseUrl()}/transactions`);
  url.searchParams.set("reference", reference);
  url.searchParams.set("from_date", wompiDateParam(from));
  url.searchParams.set("until_date", wompiDateParam(until));
  url.searchParams.set("page", "1");
  url.searchParams.set("page_size", "25");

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

  const body: unknown = await res.json();
  const rows = extractTransactionRows(body);
  if (rows.length === 0) {
    console.warn("[wompi] Sin transacciones en API para referencia:", reference);
  }
  return rows
    .filter((row) => Boolean(row.id && row.reference && row.status) && row.reference === reference)
    .map((row) => ({
      id: row.id as string,
      reference: row.reference as string,
      status: String(row.status).toUpperCase(),
      amountInCents: row.amount_in_cents ?? 0,
    }));
}