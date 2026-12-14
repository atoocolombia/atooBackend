export function logSupportChatPipelineError(
  stage: string,
  err: unknown,
  context?: Record<string, unknown>,
): void {
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  console.error("[support-chat-pipeline]", {
    stage,
    ...context,
    message,
    stack,
  });
}

/** Errores que deben mostrarse al conductor (no el mensaje genérico 500). */
export function isUserFacingSupportChatMessage(message: string): boolean {
  const m = message.toLowerCase();
  if (
    message.includes("documentos") ||
    message.includes("pregunta") ||
    message.includes("modelo de vehículo") ||
    message.includes("configurado") ||
    message.includes("mensaje") ||
    message.includes("archivo") ||
    message.includes("GEMINI") ||
    message.includes("demanda") ||
    message.includes("inténtalo") ||
    message.includes("intentalo") ||
    message.includes("revisión") ||
    message.includes("asistente")
  ) {
    return true;
  }
  if (m.includes("quota") || m.includes("429") || m.includes("too many")) return true;
  return false;
}