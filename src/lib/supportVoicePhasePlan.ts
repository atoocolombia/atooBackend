/**
 * Plan de arranque — asistente de voz (Fase voz).
 * La clave GEMINI_API_KEY nunca va al navegador.
 */
export const SUPPORT_VOICE_PHASE_PLAN = {
  goal: "Conversación bidireccional en tiempo real (audio nativo) en el portal conductor, sin exponer la API key.",
  recommendedModels: [
    {
      id: "gemini-live-2.5-flash-native-audio",
      role: "Live GA estable; audio nativo, herramientas, transcripciones opcionales.",
      docs: "https://docs.cloud.google.com/gemini/platform/models/live-api",
    },
    {
      id: "gemini-3.8-live",
      role: "Live GA recomendado por Google para agentes de voz de baja latencia (más capacidades, distinto pricing).",
      docs: "https://docs.cloud.google.com/gemini/platform/models/guides/gemini-3-8-live",
    },
  ],
  alternativePipeline: {
    description: "STT + mismo modelo de texto del asistente + TTS (más piezas, más control de coste).",
    sttLive: ["gemini-transcribe-live-1", "gemini-3.5-transcribe-live"],
    text: "GEMINI_MODEL / cadena de texto (p. ej. gemini-2.5-flash)",
    tts: ["gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts"],
  },
  pocSteps: [
    "Railway: recargar Prepay (Billing → Buy credits); GEMINI_API_KEY del proyecto con saldo positivo.",
    "Variables: GEMINI_LIVE_MODEL, GEMINI_LIVE_MODEL_FALLBACKS, GEMINI_LIVE_ENABLED=true (proxy aún off).",
    "Backend: endpoint autenticado que emite token efímero (POST generativelanguage.googleapis.com/v1beta/auth_tokens) O proxy WebSocket server-side.",
    "Activar GEMINI_LIVE_PROXY_ENABLED=true y montar upgrade WS en server.ts (ws o similar): cliente → proxy atoo → Google Live WSS.",
    "Primer mensaje upstream: BidiGenerateContentSetup con model, generationConfig.responseModalities=[AUDIO], speechConfig.",
    "Cliente: captura micrófono → PCM 16 kHz; reproduce PCM 24 kHz devuelto en inlineData.",
    "Límites: timeout 120 s sin actividad en Live API; cerrar sesión con código 1000.",
    "Fase 2: function calling (mismas herramientas de portal), transcripciones para historial en dashboard.",
  ],
  security: [
    "Nunca pasar GEMINI_API_KEY al frontend.",
    "Preferir auth_tokens de corta vida ligados al userId/sesión de soporte.",
    "Rate limit y requireAuth en la ruta del proxy.",
  ],
} as const;