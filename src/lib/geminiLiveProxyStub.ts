import type { Server as HttpServer } from "node:http";
import { getGeminiLivePublicConfig, isGeminiLiveProxyEnabled } from "./geminiLiveConfig.js";
import { SUPPORT_VOICE_PHASE_PLAN } from "./supportVoicePhasePlan.js";

/**
 * Punto de enganche futuro: proxy WebSocket servidor ↔ Google Live API.
 * Implementación pendiente (dependencia `ws` + auth del portal en el upgrade).
 */
export function attachGeminiLiveWebSocketProxy(_server: HttpServer): void {
  if (!isGeminiLiveProxyEnabled()) {
    return;
  }

  const cfg = getGeminiLivePublicConfig();
  console.warn(
    "[gemini-live-proxy] GEMINI_LIVE_PROXY_ENABLED=true pero el proxy aún no está implementado.",
    {
      primaryModel: cfg.primaryModel,
      steps: SUPPORT_VOICE_PHASE_PLAN.pocSteps.slice(2, 6),
    },
  );
}