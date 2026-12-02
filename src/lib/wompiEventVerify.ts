import { createHash } from "node:crypto";

function readPath(obj: unknown, path: string): string {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== "object") return "";
    cur = (cur as Record<string, unknown>)[part];
  }
  if (cur == null) return "";
  return String(cur);
}

function eventUnixTimestamp(body: {
  timestamp?: number | string;
  signature?: { timestamp?: number | string };
}): number | undefined {
  const raw = body.timestamp ?? body.signature?.timestamp;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/** Valida evento Wompi según docs (properties + timestamp + events secret). */
export function verifyWompiEventChecksum(
  body: {
    data?: unknown;
    signature?: { properties?: string[]; checksum?: string; timestamp?: number | string };
    timestamp?: number | string;
  },
  eventsSecret: string,
  headerChecksum: string | undefined,
): boolean {
  if (!eventsSecret.trim()) {
    console.warn("[wompi] Secreto de eventos no configurado; se omite validación de checksum");
    return true;
  }

  const expected = body.signature?.checksum ?? headerChecksum;
  if (!expected) return false;

  const props = body.signature?.properties ?? [];
  let chain = "";
  for (const prop of props) {
    const path = prop.startsWith("data.") ? prop.slice("data.".length) : prop;
    chain += readPath(body.data, path);
  }
  const timestamp = eventUnixTimestamp(body);
  if (timestamp != null) {
    chain += String(timestamp);
  }
  chain += eventsSecret;

  const calculated = createHash("sha256").update(chain).digest("hex");
  return calculated === expected || calculated.toUpperCase() === expected.toUpperCase();
}