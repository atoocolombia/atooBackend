/** Modelos solo Live API (WebSocket); no usar en generateContent / asistente de texto. */
export const GEMINI_LIVE_ONLY_MODEL_PATTERNS = [
  /-live$/i,
  /^gemini-live-/i,
  /native-audio/i,
  /transcribe-live/i,
  /flash-live/i,
] as const;

export function isGeminiLiveOnlyModel(modelId: string): boolean {
  return GEMINI_LIVE_ONLY_MODEL_PATTERNS.some((re) => re.test(modelId));
}

/** Modelos retirados de la API v1beta (provocan 404 si se usan como GEMINI_MODEL). */
export const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-1.5-flash",
  "gemini-1.5-flash-latest",
  "gemini-1.5-flash-8b",
  "gemini-1.5-pro",
  "gemini-1.5-pro-latest",
  "gemini-2.0-flash",
  /** Retirado para cuentas/API keys nuevas (Google indica gemini-3.5-flash-lite). */
  "gemini-2.5-flash-lite",
]);

/** Orden probado en local: 2.5 estable; 3.8 y 3.5-lite como respaldo. */
export const DEFAULT_GEMINI_MODEL_CHAIN = [
  "gemini-2.5-flash",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
] as const;

/**
 * Modelos Live (audio nativo, WebSocket BidiGenerateContent).
 * IDs GA según documentación actual de Google Live API.
 * @see https://docs.cloud.google.com/gemini/platform/models/live-api
 */
/**
 * Orden para Gemini API (AI Studio, generativelanguage…/v1beta).
 * `gemini-live-2.5-flash-native-audio` figura como GA en documentación Cloud/Vertex;
 * muchas claves de AI Studio aún reciben 1008 "not found" en BidiGenerateContent.
 */
export const DEFAULT_GEMINI_LIVE_MODEL_CHAIN = [
  "gemini-3.8-live",
  "gemini-live-1",
  "gemini-live-2.5-flash-native-audio",
] as const;

export const DEPRECATED_GEMINI_LIVE_MODELS = new Set([
  /** Sustituido por gemini-live-2.5-flash-native-audio en documentación Live GA. */
  "gemini-2.5-flash-native-audio-preview-12-2025",
]);

export function resolveGeminiLiveModelChain(logPrefix = "[gemini-live]"): string[] {
  const extra = process.env.GEMINI_LIVE_MODEL_FALLBACKS?.trim();
  const fromEnv = extra
    ? extra
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const primary = process.env.GEMINI_LIVE_MODEL?.trim();
  const defaults = [...DEFAULT_GEMINI_LIVE_MODEL_CHAIN];

  if (primary && DEPRECATED_GEMINI_LIVE_MODELS.has(primary)) {
    console.warn(
      `${logPrefix} GEMINI_LIVE_MODEL="${primary}" está obsoleto. Usa gemini-live-2.5-flash-native-audio o gemini-3.8-live.`,
    );
  }

  const validPrimary =
    primary && !DEPRECATED_GEMINI_LIVE_MODELS.has(primary) ? primary : null;
  const merged = validPrimary
    ? [
        validPrimary,
        ...defaults.filter((m) => m !== validPrimary),
        ...fromEnv.filter((m) => m !== validPrimary),
      ]
    : [...defaults, ...fromEnv];

  return [...new Set(merged.filter((m) => !DEPRECATED_GEMINI_LIVE_MODELS.has(m)))];
}

/** Cierra de Google Live por modelo no disponible (antes de setupComplete). */
export function isGeminiLiveModelUnavailableSignal(input: {
  closeCode?: number;
  message?: string;
}): boolean {
  const text = (input.message ?? "").toLowerCase();
  if (input.closeCode === 1008) return true;
  return (
    /not found for api version/i.test(text) ||
    /not supported for bidigeneratecontent/i.test(text) ||
    /invalid model/i.test(text)
  );
}

/** Cadena para generateContent (asistente de texto, revisión de documentos, etc.). */
export function resolveGeminiModelChain(logPrefix = "[gemini]"): string[] {
  const extra = process.env.GEMINI_MODEL_FALLBACKS?.trim();
  const fromEnv = extra
    ? extra
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const primary = process.env.GEMINI_MODEL?.trim();
  const defaults = [...DEFAULT_GEMINI_MODEL_CHAIN];

  if (primary && DEPRECATED_GEMINI_MODELS.has(primary)) {
    console.warn(
      `${logPrefix} GEMINI_MODEL="${primary}" ya no está disponible. Usa gemini-3.8-flash o gemini-2.5-flash en Railway y elimina el valor obsoleto.`,
    );
  }

  if (primary && isGeminiLiveOnlyModel(primary)) {
    console.warn(
      `${logPrefix} GEMINI_MODEL="${primary}" es un modelo Live (voz). Usa GEMINI_LIVE_MODEL y deja GEMINI_MODEL para texto (p. ej. gemini-2.5-flash).`,
    );
  }

  const validPrimary =
    primary &&
    !DEPRECATED_GEMINI_MODELS.has(primary) &&
    !isGeminiLiveOnlyModel(primary)
      ? primary
      : null;
  const merged = validPrimary
    ? [validPrimary, ...defaults.filter((m) => m !== validPrimary), ...fromEnv.filter((m) => m !== validPrimary)]
    : [...defaults, ...fromEnv];

  return [
    ...new Set(
      merged.filter((m) => !DEPRECATED_GEMINI_MODELS.has(m) && !isGeminiLiveOnlyModel(m)),
    ),
  ];
}
