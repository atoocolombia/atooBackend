import { resolveGeminiLiveModelChain } from "./geminiModels.js";
import { SUPPORT_VOICE_PHASE_PLAN } from "./supportVoicePhasePlan.js";

/** Gemini API (AI Studio) — mismo host que generateContent; clave solo en servidor. */
export const GEMINI_LIVE_WS_PATH =
  "/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

export const GEMINI_LIVE_WS_HOST = "generativelanguage.googleapis.com";

/** Entrada de micrófono: PCM 16-bit little-endian, 16 kHz (documentación Live API). */
export const GEMINI_LIVE_INPUT_AUDIO_MIME = "audio/pcm;rate=16000";

/** Salida del modelo: PCM 24 kHz (documentación Live API). */
export const GEMINI_LIVE_OUTPUT_AUDIO_RATE_HZ = 24_000;

/** Documentación: https://aistudio.google.com/docs/live-api/get-started-websocket */
export function buildGeminiLiveUpstreamWebSocketUrl(apiKey: string): string {
  const key = apiKey.trim();
  if (!key) {
    throw new Error("GEMINI_API_KEY requerida para Live API");
  }
  return `wss://${GEMINI_LIVE_WS_HOST}${GEMINI_LIVE_WS_PATH}?key=${encodeURIComponent(key)}`;
}

export function isGeminiLiveFeatureEnabled(): boolean {
  return process.env.GEMINI_LIVE_ENABLED?.trim().toLowerCase() === "true";
}

/** POC WebSocket proxy (cliente ↔ backend ↔ Google). Desactivado por defecto. */
export function isGeminiLiveProxyEnabled(): boolean {
  return process.env.GEMINI_LIVE_PROXY_ENABLED?.trim().toLowerCase() === "true";
}

export function resolveGeminiLiveVoiceName(): string | null {
  const v = process.env.GEMINI_LIVE_VOICE_NAME?.trim();
  return v || null;
}

export function resolveGeminiLiveLanguageCode(): string {
  return process.env.GEMINI_LIVE_LANGUAGE_CODE?.trim() || "es-CO";
}

/** Sin secretos: para que el frontend sepa si la fase voz está armada. */
export function getGeminiLivePublicConfig() {
  const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const featureOn = isGeminiLiveFeatureEnabled();
  const proxyOn = isGeminiLiveProxyEnabled();

  return {
    featureEnabled: featureOn,
    proxyEnabled: proxyOn,
    ready: hasKey && featureOn,
    proxyReady: hasKey && featureOn && proxyOn,
    modelChain: resolveGeminiLiveModelChain("[health/ai/live]"),
    primaryModel: resolveGeminiLiveModelChain("[health/ai/live]")[0] ?? null,
    languageCode: resolveGeminiLiveLanguageCode(),
    voiceName: resolveGeminiLiveVoiceName(),
    audio: {
      inputMimeType: GEMINI_LIVE_INPUT_AUDIO_MIME,
      outputSampleRateHz: GEMINI_LIVE_OUTPUT_AUDIO_RATE_HZ,
    },
    protocol: "wss",
    apiVersion: "v1beta",
    docs: {
      websocketGuide: "https://aistudio.google.com/docs/live-api/get-started-websocket",
      apiReference: "https://aistudio.google.com/api-reference/live",
      liveOverview: "https://docs.cloud.google.com/gemini/platform/models/live-api",
      pricing: "https://ai.google.dev/gemini-api/docs/pricing",
      ephemeralTokens: "https://aistudio.google.com/api-reference/live (POST /v1beta/auth_tokens)",
    },
    hint: !hasKey
      ? "Falta GEMINI_API_KEY."
      : !featureOn
        ? "Pon GEMINI_LIVE_ENABLED=true cuando arranques la fase voz."
        : !proxyOn
          ? "POC: activa GEMINI_LIVE_PROXY_ENABLED y el proxy en server (ver supportVoicePhasePlan)."
          : "Config lista; falta implementar o activar el proxy WebSocket en el backend.",
    voicePhasePocSteps: SUPPORT_VOICE_PHASE_PLAN.pocSteps,
  };
}