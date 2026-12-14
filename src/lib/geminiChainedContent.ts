import { GoogleGenAI } from "@google/genai";
import { resolveGeminiModelChain } from "./geminiModels.js";

export type GeminiContentPart =
  | { inlineData: { mimeType: string; data: string } }
  | { text: string };

export type GeminiCallFailureKind =
  | "quota"
  | "auth"
  | "billing"
  | "model"
  | "timeout"
  | "network"
  | "blocked"
  | "unknown";

export type GeminiFailureAudience = "document-review" | "support-chat";

export type GeminiErrorDetails = {
  httpStatus: number | null;
  googleStatus: string | null;
  googleCode: number | null;
  googleMessage: string | null;
  reason: string | null;
  summary: string;
};

export type GeminiModelAttempt = {
  model: string;
  kind: GeminiCallFailureKind;
  details: GeminiErrorDetails;
};

function parseGoogleErrorPayload(message: string): {
  googleCode: number | null;
  googleStatus: string | null;
  googleMessage: string | null;
  reason: string | null;
} {
  const trimmed = message.trim();
  if (!trimmed.startsWith("{")) {
    return { googleCode: null, googleStatus: null, googleMessage: null, reason: null };
  }
  try {
    const outer = JSON.parse(trimmed) as { error?: Record<string, unknown> };
    const err = outer.error;
    if (!err || typeof err !== "object") {
      return { googleCode: null, googleStatus: null, googleMessage: null, reason: null };
    }
    const googleCode = typeof err.code === "number" ? err.code : null;
    const googleStatus = typeof err.status === "string" ? err.status : null;
    const googleMessage = typeof err.message === "string" ? err.message : null;
    let reason: string | null = null;
    const details = err.details;
    if (Array.isArray(details)) {
      for (const d of details) {
        if (d && typeof d === "object" && (d as { reason?: string }).reason) {
          reason = String((d as { reason: string }).reason);
          break;
        }
      }
    }
    return { googleCode, googleStatus, googleMessage, reason };
  } catch {
    return { googleCode: null, googleStatus: null, googleMessage: null, reason: null };
  }
}

/** status HTTP + mensaje de Google cuando el SDK devuelve ApiError. */
export function extractGeminiErrorDetails(err: unknown): GeminiErrorDetails {
  const httpStatus =
    err && typeof err === "object" && "status" in err && typeof (err as { status: unknown }).status === "number"
      ? (err as { status: number }).status
      : null;
  const raw = err instanceof Error ? err.message : String(err);
  const parsed = parseGoogleErrorPayload(raw);
  const googleMessage = parsed.googleMessage ?? (parsed.googleCode === null ? raw : null);
  const summaryParts = [
    httpStatus !== null ? `HTTP ${httpStatus}` : null,
    parsed.googleStatus,
    parsed.reason,
    googleMessage,
  ].filter(Boolean);
  const summary = summaryParts.length ? summaryParts.join(" — ") : raw;
  return {
    httpStatus,
    googleStatus: parsed.googleStatus,
    googleCode: parsed.googleCode,
    googleMessage,
    reason: parsed.reason,
    summary: summary.slice(0, 500),
  };
}

export function classifyGeminiError(message: string): GeminiCallFailureKind {
  if (
    /leaked|API_KEY_INVALID|API key not valid|INVALID_ARGUMENT.*api key|401|UNAUTHENTICATED/i.test(message)
  ) {
    return "auth";
  }
  if (/403|PERMISSION_DENIED/i.test(message) && !/not found|NOT_FOUND|404/i.test(message)) {
    return "auth";
  }
  // Check quota before billing: Google's 429 text often mentions "billing details".
  if (/429|Too Many Requests|quota exceeded|Quota exceeded|RESOURCE_EXHAUSTED|rate-limit|rate limits/i.test(message)) {
    return "quota";
  }
  if (
    /402|Payment Required|prepay credits|credit balance|depleted|no credits|PAYMENT_REQUIRED/i.test(
      message,
    )
  ) {
    return "billing";
  }
  if (/FAILED_PRECONDITION|not available in your country|enable billing/i.test(message)) {
    return "billing";
  }
  if (/404|not found|not supported for generateContent|is not found for API version/i.test(message)) {
    return "model";
  }
  if (/DEADLINE_EXCEEDED|timeout|ETIMEDOUT|timed out/i.test(message)) return "timeout";
  if (/fetch failed|ECONNRESET|ENOTFOUND|socket|network|UNAVAILABLE|503/i.test(message)) {
    return "network";
  }
  if (/SAFETY|blocked|BLOCK/i.test(message)) return "blocked";
  return "unknown";
}

export function userMessageForGeminiFailure(
  kind: GeminiCallFailureKind,
  audience: GeminiFailureAudience = "document-review",
): string {
  if (audience === "support-chat") {
    switch (kind) {
      case "quota":
        return "Hay mucha demanda en el asistente. Espera unos minutos y vuelve a escribirnos.";
      case "auth":
        return "El asistente no está disponible en este momento. Inténtalo más tarde o contáctanos si el problema continúa.";
      case "billing":
        return "El asistente no está disponible: revisa la facturación o los créditos de la API de Gemini e inténtalo de nuevo.";
      case "model":
        return "No pudimos responder en este intento. Vuelve a escribirnos en unos minutos.";
      case "timeout":
        return "La respuesta tardó demasiado. Intenta con un mensaje más corto o sin archivos muy pesados.";
      case "network":
        return "Perdimos la conexión con el asistente. Revisa tu internet e inténtalo de nuevo.";
      case "blocked":
        return "No pudimos procesar ese archivo. Prueba con otra imagen o un mensaje de texto.";
      default:
        return "No pudimos consultar el asistente en este momento. Inténtalo de nuevo en unos minutos.";
    }
  }

  switch (kind) {
    case "quota":
      return "Hay mucha demanda en la revisión automática. Espera unos minutos y vuelve a intentarlo.";
    case "auth":
      return "La revisión automática no está disponible en este momento. Inténtalo más tarde o contáctanos si el problema continúa.";
    case "billing":
      return "La revisión automática no está disponible temporalmente. Inténtalo de nuevo más tarde.";
    case "model":
      return "No pudimos completar la revisión en este intento. Vuelve a subir el archivo en unos minutos.";
    case "timeout":
      return "La revisión tardó demasiado. Prueba con un archivo más liviano o una imagen más nítida.";
    case "network":
      return "Perdimos la conexión con el servicio de revisión. Revisa tu internet e inténtalo de nuevo.";
    case "blocked":
      return "No pudimos procesar este archivo por seguridad. Sube una foto o PDF más claro.";
    default:
      return "No pudimos revisar tu archivo automáticamente. Inténtalo de nuevo en unos minutos.";
  }
}

function failureKindForChainAttempts(attempts: GeminiModelAttempt[]): GeminiCallFailureKind {
  if (!attempts.length) return "unknown";
  const kinds = attempts.map((a) => a.kind);
  if (kinds.every((k) => k === "auth")) return "auth";
  if (kinds.every((k) => k === "billing")) return "billing";
  if (kinds.some((k) => k === "quota")) return "quota";
  return attempts[attempts.length - 1]!.kind;
}

export class GeminiModelChainError extends Error {
  readonly attempts: GeminiModelAttempt[];
  readonly chainFailureKind: GeminiCallFailureKind;

  constructor(attempts: GeminiModelAttempt[]) {
    const chainFailureKind = failureKindForChainAttempts(attempts);
    const last = attempts[attempts.length - 1];
    super(last?.details.summary ?? "Todos los modelos Gemini fallaron");
    this.name = "GeminiModelChainError";
    this.attempts = attempts;
    this.chainFailureKind = chainFailureKind;
  }
}

/** Log técnico en consola + mensaje corto para el usuario final. */
export function geminiErrorToUserFacing(
  err: unknown,
  logPrefix: string,
  context?: string,
  audience: GeminiFailureAudience = "document-review",
): string {
  if (err instanceof GeminiModelChainError) {
    console.error(`${logPrefix} Cadena Gemini agotada`, {
      context: context ?? null,
      chainFailureKind: err.chainFailureKind,
      attempts: err.attempts.map((a) => ({
        model: a.model,
        kind: a.kind,
        httpStatus: a.details.httpStatus,
        googleStatus: a.details.googleStatus,
        googleCode: a.details.googleCode,
        reason: a.details.reason,
        message: a.details.googleMessage ?? a.details.summary,
      })),
    });
    return userMessageForGeminiFailure(err.chainFailureKind, audience);
  }

  const details = extractGeminiErrorDetails(err);
  const kind = classifyGeminiError(details.summary);
  const stack = err instanceof Error ? err.stack : undefined;
  console.error(`${logPrefix} Error comunicación IA`, {
    context: context ?? null,
    kind,
    httpStatus: details.httpStatus,
    googleStatus: details.googleStatus,
    googleCode: details.googleCode,
    reason: details.reason,
    message: details.googleMessage ?? details.summary,
    stack,
  });
  return userMessageForGeminiFailure(kind, audience);
}

/** Cuando la IA responde pero no devuelve JSON usable. */
export function geminiInvalidJsonToUserFacing(err: unknown, logPrefix: string, context?: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  console.error(`${logPrefix} Respuesta IA no interpretable`, {
    context: context ?? null,
    message: raw,
    stack: err instanceof Error ? err.stack : undefined,
  });
  return "No pudimos interpretar la revisión automática. Vuelve a intentar con el mismo archivo o uno más legible.";
}

export function extractJsonObjectFromModelText(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON en la respuesta del modelo");
  }
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
}

function parseRetryDelayMs(message: string): number | null {
  const m = message.match(/retry in ([\d.]+)\s*s/i);
  if (!m) return null;
  const sec = parseFloat(m[1]);
  if (!Number.isFinite(sec) || sec < 0) return null;
  return Math.min(25_000, Math.ceil(sec * 1000) + 500);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

function logLine(prefix: string, message: string, extra?: unknown): void {
  if (extra !== undefined) {
    console.error(`${prefix} ${message}`, extra);
  } else {
    console.error(`${prefix} ${message}`);
  }
}

function toSdkContents(parts: GeminiContentPart[]) {
  return [
    {
      role: "user" as const,
      parts: parts.map((p) => {
        if ("text" in p) return { text: p.text };
        return {
          inlineData: {
            mimeType: p.inlineData.mimeType,
            data: p.inlineData.data,
          },
        };
      }),
    },
  ];
}

async function callGeminiOnce(
  ai: GoogleGenAI,
  modelName: string,
  parts: GeminiContentPart[],
): Promise<string> {
  const supportsThinking = /gemini-2\.5|gemini-3/i.test(modelName);
  const response = await ai.models.generateContent({
    model: modelName,
    contents: toSdkContents(parts),
    config: {
      ...(supportsThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      temperature: 0.2,
      maxOutputTokens: 2048,
    },
  });

  const text = response.text?.trim() ?? "";
  if (!text) {
    const block = response.promptFeedback?.blockReason;
    throw new Error(block ? `Response blocked: ${block}` : "Empty model response");
  }
  return text;
}

/** Prueba varios modelos Gemini y un reintento con espera ante 429. */
export async function generateContentWithModelChain(
  apiKey: string,
  parts: GeminiContentPart[],
  logPrefix: string,
): Promise<{ text: string }> {
  const ai = new GoogleGenAI({ apiKey });
  const chain = resolveGeminiModelChain(logPrefix);
  logLine(logPrefix, `Cadena de modelos: ${chain.join(" → ")}`);

  const attempts: GeminiModelAttempt[] = [];

  const recordFailure = (modelName: string, err: unknown): GeminiModelAttempt => {
    const details = extractGeminiErrorDetails(err);
    const kind = classifyGeminiError(details.summary);
    const attempt: GeminiModelAttempt = { model: modelName, kind, details };
    attempts.push(attempt);
    logLine(logPrefix, `Fallo con modelo "${modelName}" (${kind})`, {
      httpStatus: details.httpStatus,
      googleStatus: details.googleStatus,
      googleCode: details.googleCode,
      reason: details.reason,
      message: details.googleMessage ?? details.summary,
    });
    return attempt;
  };

  for (const modelName of chain) {
    const run = async (): Promise<string> => callGeminiOnce(ai, modelName, parts);

    try {
      const text = await run();
      logLine(logPrefix, `Respuesta OK con modelo "${modelName}".`);
      return { text };
    } catch (err) {
      const details = extractGeminiErrorDetails(err);
      const kind = classifyGeminiError(details.summary);
      recordFailure(modelName, err);

      if (kind === "quota") {
        const wait = parseRetryDelayMs(details.summary) ?? 12_000;
        logLine(logPrefix, `429 en "${modelName}": esperando ${wait}ms y reintentando una vez…`);
        await sleep(wait);
        try {
          const text = await run();
          logLine(logPrefix, `Respuesta OK tras reintento con "${modelName}".`);
          return { text };
        } catch (err2) {
          recordFailure(modelName, err2);
        }
      }
    }
  }

  throw attempts.length ? new GeminiModelChainError(attempts) : new Error("Todos los modelos Gemini fallaron");
}

/** Llamada mínima para diagnosticar Railway / local sin subir documentos. */
export async function pingGemini(apiKey: string): Promise<{
  ok: boolean;
  model: string | null;
  kind: GeminiCallFailureKind | null;
  detail: string | null;
  latencyMs: number;
}> {
  const started = Date.now();
  const chain = resolveGeminiModelChain("[health/ai/ping]");
  const ai = new GoogleGenAI({ apiKey });

  for (const modelName of chain) {
    try {
      const text = await callGeminiOnce(ai, modelName, [
        { text: 'Responde solo con el JSON {"ok":true} sin markdown.' },
      ]);
      return {
        ok: true,
        model: modelName,
        kind: null,
        detail: text.slice(0, 80),
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      const details = extractGeminiErrorDetails(err);
      const kind = classifyGeminiError(details.summary);
      const detail = (details.googleMessage ?? details.summary).slice(0, 280);
      if (modelName === chain[chain.length - 1]) {
        return {
          ok: false,
          model: modelName,
          kind,
          detail,
          latencyMs: Date.now() - started,
        };
      }
    }
  }

  return {
    ok: false,
    model: null,
    kind: "unknown",
    detail: "Sin modelos en la cadena",
    latencyMs: Date.now() - started,
  };
}
