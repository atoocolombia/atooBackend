import { prisma } from "./prisma.js";

/** Diagnóstico ligero de conectividad (no expone credenciales). */
export async function checkPrismaDatabase(): Promise<{
  ok: boolean;
  latencyMs: number;
  code?: string;
  detail?: string;
}> {
  const started = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const code =
      err && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string"
        ? (err as { code: string }).code
        : undefined;
    const detail = err instanceof Error ? err.message.slice(0, 280) : String(err).slice(0, 280);
    return { ok: false, latencyMs, code, detail };
  }
}