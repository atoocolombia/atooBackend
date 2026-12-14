import type { SupportTopicId } from "./supportKnowledgePaths.js";

const EMERGENCY_ID = 5 as SupportTopicId;

export function classifySupportTopic(
  question: string,
  sessionTopic?: number | null,
): SupportTopicId {
  const q = question.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

  if (
    /emergencia|accidente|choque|volcamiento|incendio|herido|ambulancia|bomberos|\b123\b|\b125\b|\b119\b|socorro|me chocaron|atropell/.test(
      q,
    )
  ) {
    return EMERGENCY_ID;
  }
  if (/seguro|poliza|siniestro|amparo|responsabilidad civil/.test(q)) {
    return 4;
  }
  if (/pago|cuota|cartera|wompi|deposito|factura|saldo|abono|vencim|mora|canon/.test(q)) {
    return 3;
  }
  if (/contrato|arrendamiento|clausula|opci[oó]n de compra|legal.*contrato/.test(q)) {
    return 2;
  }
  if (
    /vehiculo|auto|carro|bateria|carga|cargador|manual|falla|ruido|neumatico|kilometraje|placa|\bvin\b/.test(
      q,
    )
  ) {
    return 1;
  }

  if (sessionTopic && [1, 2, 3, 4, 5].includes(sessionTopic)) {
    return sessionTopic as SupportTopicId;
  }

  return 3;
}