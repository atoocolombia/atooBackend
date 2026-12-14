import fs from "node:fs";
import path from "node:path";
import mammoth from "mammoth";
import {
  generateContentWithModelChain,
  geminiErrorToUserFacing,
  type GeminiContentPart,
} from "./geminiChainedContent.js";
import {
  extractPdfText,
  PDF_INLINE_MAX_BYTES,
  pickRelevantTextExcerpt,
} from "./extractPdfText.js";
import {
  resolveKnowledgeFiles,
  SUPPORT_TOPICS,
  type SupportTopicId,
  type SupportVehicle,
} from "./supportKnowledgePaths.js";
import {
  SUPPORT_CHAT_GEMINI_IMAGE_MAX_BYTES,
  SUPPORT_CHAT_GEMINI_VIDEO_MAX_BYTES,
  supportChatAttachmentKind,
} from "./supportChatUpload.js";

const MAX_FILES_PER_REQUEST = 4;

async function fileToParts(
  filePath: string,
  question: string,
): Promise<GeminiContentPart[]> {
  const ext = path.extname(filePath).toLowerCase();
  const name = path.basename(filePath);
  const buf = fs.readFileSync(filePath);

  if (ext === ".pdf") {
    if (buf.length <= PDF_INLINE_MAX_BYTES) {
      return [
        { text: `--- Documento: ${name} ---` },
        { inlineData: { mimeType: "application/pdf", data: buf.toString("base64") } },
      ];
    }
    const raw = await extractPdfText(buf);
    const excerpt = pickRelevantTextExcerpt(raw, question);
    return [
      {
        text: `--- Manual (texto extraído de ${name}, manual grande) ---\n${excerpt || "(no se pudo extraer texto)"}`,
      },
    ];
  }

  if (ext === ".txt") {
    return [{ text: `--- Documento: ${name} ---\n${buf.toString("utf8").slice(0, 120_000)}` }];
  }

  if (ext === ".docx") {
    const extracted = await mammoth.extractRawText({ buffer: buf });
    const text = extracted.value.trim().slice(0, 120_000);
    return [{ text: `--- Documento: ${name} ---\n${text || "(sin texto extraíble)"}` }];
  }

  return [];
}

export function topicLabel(topic: SupportTopicId, vehicle?: SupportVehicle): string {
  const meta = SUPPORT_TOPICS.find((t) => t.id === topic);
  let label = meta ? `${meta.emoji} ${meta.label}` : `Tema ${topic}`;
  if (topic === 1 && vehicle) {
    label += vehicle === "nammi" ? " (Nammi)" : " (Aeolus / Sky)";
  }
  return label;
}

export async function buildSupportKnowledgeBundle(input: {
  topic: SupportTopicId;
  vehicle?: SupportVehicle;
  question: string;
  userMedia?: { absolutePath: string; mimeType: string };
}): Promise<{ docParts: GeminiContentPart[]; sources: string[]; userMediaParts: GeminiContentPart[] }> {
  const question = input.question.trim();
  const files = resolveKnowledgeFiles(input.topic, input.vehicle).slice(0, MAX_FILES_PER_REQUEST);
  if (!files.length) {
    throw new Error(
      "No hay documentos cargados para este tema todavía. Contacta a soporte atoo.",
    );
  }
  const docParts: GeminiContentPart[] = [];
  for (const file of files) {
    docParts.push(...(await fileToParts(file, question)));
  }
  const sources = files.map((f) => path.basename(f));

  const userMediaParts: GeminiContentPart[] = [];
  if (input.userMedia) {
    const kind = supportChatAttachmentKind(input.userMedia.mimeType);
    const buf = fs.readFileSync(input.userMedia.absolutePath);
    const maxBytes =
      kind === "video" ? SUPPORT_CHAT_GEMINI_VIDEO_MAX_BYTES : SUPPORT_CHAT_GEMINI_IMAGE_MAX_BYTES;
    if (kind && buf.length <= maxBytes) {
      userMediaParts.push({
        text: `--- ${kind === "video" ? "Video" : "Foto"} enviada por el cliente ---`,
      });
      userMediaParts.push({
        inlineData: { mimeType: input.userMedia.mimeType, data: buf.toString("base64") },
      });
    } else {
      userMediaParts.push({
        text:
          "--- El cliente adjuntó un archivo multimedia. Si no puedes verlo, pídele más detalle por texto o sugiere hablar con un humano. ---",
      });
    }
  }
  return { docParts, sources, userMediaParts };
}

function formatConversationHistory(
  history: Array<{ role: "user" | "bot" | "agent"; text: string }> | undefined,
): string {
  if (!history?.length) return "";
  const lines = history.slice(-12).map((m) => {
    const who = m.role === "user" ? "Cliente" : m.role === "agent" ? "Equipo atoo" : "Asistente";
    return `${who}: ${m.text.replace(/\s+/g, " ").trim().slice(0, 500)}`;
  });
  return lines.join("\n");
}

export async function answerSupportKnowledgeQuestion(input: {
  topic: SupportTopicId;
  vehicle?: SupportVehicle;
  question: string;
  clientName?: string;
  userMedia?: { absolutePath: string; mimeType: string };
  conversationHistory?: Array<{ role: "user" | "bot" | "agent"; text: string }>;
  portalContextJson?: string;
}): Promise<{ answer: string; sources: string[] }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("El asistente no está configurado (falta GEMINI_API_KEY).");
  }

  const question = input.question.trim();
  if (question.length < 3 && !input.userMedia) {
    throw new Error("Escribe una pregunta un poco más detallada o adjunta una foto o video.");
  }
  if (question.length > 2000) {
    throw new Error("La pregunta es demasiado larga.");
  }

  if ((input.topic === 1 || input.topic === 5) && !input.vehicle) {
    throw new Error(
      "Aún no tenemos registrado tu modelo de vehículo en atoo. Escríbenos por WhatsApp para actualizar tus datos.",
    );
  }

  const { docParts, sources, userMediaParts } = await buildSupportKnowledgeBundle({
    topic: input.topic,
    vehicle: input.vehicle,
    question,
    userMedia: input.userMedia,
  });

  const who = input.clientName?.trim() ? `El cliente se llama ${input.clientName.trim()}.` : "";
  const category = topicLabel(input.topic, input.vehicle);
  const historyBlock = formatConversationHistory(input.conversationHistory);
  const portalBlock = input.portalContextJson?.trim()
    ? `Datos reales del portal del conductor (solo lectura, úsalos para responder sobre SU cuenta):\n${input.portalContextJson.trim()}`
    : "";

  const system = [
    "Eres el asistente de soporte de atoo (Colombia, vehículos eléctricos rent to own).",
    who,
    `Categoría actual: ${category}.`,
    "Responde en español, claro y breve (máximo 8 oraciones salvo que pidan pasos).",
    "Usa los documentos adjuntos para manuales/contrato/seguro; usa los datos del portal para saldos, citas y estado del proceso.",
    "Si los datos del portal no alcanzan, dilo y sugiere soporte humano.",
    "En seguridad (agua, incendio, accidente, alta tensión), cita los pasos del manual tal cual: salir del vehículo, no circular en agua profunda, apagar energía si aplica, no rescatar hasta que no haya riesgo eléctrico.",
    "No inventes cifras, fechas, teléfonos ni cláusulas legales.",
    "Si es emergencia (tema 5), prioriza seguridad y pasos inmediatos.",
    "No pidas datos bancarios completos ni contraseñas.",
    "Si el cliente envía foto o video, descríbelo con cuidado y relaciona con los manuales cuando aplique.",
    "Si conviene abrir una sección del portal, dilo y menciona el nombre de la sección (el cliente verá un botón).",
    portalBlock,
    historyBlock ? `Historial reciente de la conversación:\n${historyBlock}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const questionBlock =
    question.length >= 1
      ? question
      : "El cliente adjuntó una foto o video sin texto. Describe lo que observes y responde según los manuales.";

  const parts: GeminiContentPart[] = [
    { text: system },
    ...docParts,
    ...userMediaParts,
    { text: `Pregunta del cliente:\n${questionBlock}` },
  ];

  try {
    const { text } = await generateContentWithModelChain(apiKey, parts, "[support-chat]");
    return { answer: text.trim(), sources };
  } catch (err) {
    throw new Error(
      geminiErrorToUserFacing(err, "[support-chat]", "supportKnowledgeChat", "support-chat"),
    );
  }
}
