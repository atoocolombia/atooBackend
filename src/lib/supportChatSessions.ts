import { randomBytes } from "node:crypto";
import type { SupportChatMessage, SupportChatSession } from "@prisma/client";
import { SupportChatSessionStatus } from "@prisma/client";
import { classifySupportTopic } from "./supportAssistantTopicClassifier.js";
import { prisma } from "./prisma.js";
import { detectSupportHumanRequest } from "./detectSupportHumanRequest.js";
import { sendSupportHandoffEmail } from "./supportHandoffEmail.js";
import { SUPPORT_TOPICS } from "./supportKnowledgePaths.js";
import { buildClientName } from "./mapVehicleDelivery.js";
import { createUserNotification } from "./userNotifications.js";
import { supportChatAttachmentKind } from "./supportChatUpload.js";
import {
  ATOO_BUSINESS_HOURS_NOTE,
  BOGOTA_EMERGENCY_CONTACTS,
  EMERGENCY_SAFETY_STEPS,
} from "./supportEmergencyContent.js";
import { sendSupportEmergencyReportEmail } from "./supportEmergencyEmail.js";

const SUPPORT_CHAT_PUSH_URL = "/dashboard?openSupportChat=1";

function supportMessagePreview(text: string): string {
  return text.replace(/^\[[^\]]+\]\s/, "").trim().slice(0, 180);
}

function notifyClientSupportChatReply(userId: string, messageText: string): void {
  const preview = supportMessagePreview(messageText);
  if (!preview) return;
  void createUserNotification({
    userId,
    type: "support_chat_reply",
    title: "Nuevo mensaje de soporte",
    message: preview,
    pushUrl: SUPPORT_CHAT_PUSH_URL,
    metadata: { source: "support_chat" },
  }).catch((err) => {
    console.warn("[support-chat] No se pudo crear aviso push al cliente:", err);
  });
}

function newId(): string {
  return randomBytes(12).toString("hex");
}

const OPEN_STATUSES: SupportChatSessionStatus[] = [
  SupportChatSessionStatus.AI,
  SupportChatSessionStatus.HUMAN_REQUESTED,
  SupportChatSessionStatus.HUMAN_ACTIVE,
];

/** Cola humana sin respuesta del equipo → vuelve a IA. */
const HANDOFF_QUEUE_EXPIRY_MS = 48 * 60 * 60 * 1000;

const RETURN_TO_AI_MANUAL_MSG =
  "Volviste al **asistente automático**. ¿En qué más te ayudo?";

const RETURN_TO_AI_AFTER_AGENT_MSG =
  "El equipo ya respondió. Volviste al **asistente automático**; puedes seguir escribiendo aquí.";

const RETURN_TO_AI_AFTER_EXPIRED_MSG =
  "Pasó el tiempo de espera sin respuesta del equipo. Volviste al **asistente automático**; intenta de nuevo o escríbenos más tarde.";

const RETURN_TO_AI_AFTER_CLOSED_MSG =
  "Esta atención humana finalizó. Volviste al **asistente automático**.";

export type SupportChatAttachmentDto = {
  url: string;
  mimeType: string;
  kind: "image" | "video";
};

export type SupportChatMessageDto = {
  id: string;
  role: "user" | "bot" | "agent";
  text: string;
  createdAt: string;
  attachment?: SupportChatAttachmentDto | null;
};

function mapAttachment(message: SupportChatMessage): SupportChatAttachmentDto | null {
  if (!message.attachmentStoredPath?.trim() || !message.attachmentMimeType?.trim()) {
    return null;
  }
  const kind = supportChatAttachmentKind(message.attachmentMimeType);
  if (!kind) return null;
  return {
    url: `/api/v1/support/chat/messages/${message.id}/attachment`,
    mimeType: message.attachmentMimeType,
    kind,
  };
}

export type SupportChatSessionDto = {
  id: string;
  status: "ai" | "human_requested" | "human_active" | "closed";
  topic: number | null;
  messages: SupportChatMessageDto[];
  updatedAt: string;
  emergencyReported?: boolean;
};

function mapRole(role: SupportChatMessage["role"]): SupportChatMessageDto["role"] {
  switch (role) {
    case "USER":
      return "user";
    case "AGENT":
      return "agent";
    default:
      return "bot";
  }
}

function mapStatus(status: SupportChatSession["status"]): SupportChatSessionDto["status"] {
  switch (status) {
    case "HUMAN_REQUESTED":
      return "human_requested";
    case "HUMAN_ACTIVE":
      return "human_active";
    case "CLOSED":
      return "closed";
    default:
      return "ai";
  }
}

function lastMessageIndexByRole(
  messages: SupportChatMessage[],
  role: SupportChatMessage["role"],
): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === role) return i;
  }
  return -1;
}

function hasAgentReply(messages: SupportChatMessage[]): boolean {
  return messages.some((m) => m.role === "AGENT");
}

/**
 * Cierra handoff automáticamente: sesión cerrada, cola expirada o equipo ya respondió.
 */
async function syncClientHandoffState(
  session: SupportChatSession & { messages: SupportChatMessage[] },
): Promise<SupportChatSession & { messages: SupportChatMessage[] }> {
  if (session.status === SupportChatSessionStatus.AI) return session;

  if (session.status === SupportChatSessionStatus.CLOSED) {
    const reopened = await prisma.supportChatSession.update({
      where: { id: session.id },
      data: { status: SupportChatSessionStatus.AI, updatedAt: new Date() },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    await appendMessage(session.id, "BOT", RETURN_TO_AI_AFTER_CLOSED_MSG);
    return prisma.supportChatSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
  }

  if (session.status === SupportChatSessionStatus.HUMAN_REQUESTED) {
    const handoffAt = session.handoffAt?.getTime() ?? session.updatedAt.getTime();
    const expired = Date.now() - handoffAt >= HANDOFF_QUEUE_EXPIRY_MS && !hasAgentReply(session.messages);
    if (expired) {
      await prisma.supportChatSession.update({
        where: { id: session.id },
        data: { status: SupportChatSessionStatus.AI, updatedAt: new Date() },
      });
      await appendMessage(session.id, "BOT", RETURN_TO_AI_AFTER_EXPIRED_MSG);
      return prisma.supportChatSession.findUniqueOrThrow({
        where: { id: session.id },
        include: { messages: { orderBy: { createdAt: "asc" } } },
      });
    }
    return session;
  }

  if (session.status === SupportChatSessionStatus.HUMAN_ACTIVE) {
    const lastAgentIdx = lastMessageIndexByRole(session.messages, "AGENT");
    const lastUserIdx = lastMessageIndexByRole(session.messages, "USER");
    if (lastAgentIdx >= 0 && lastAgentIdx > lastUserIdx) {
      await prisma.supportChatSession.update({
        where: { id: session.id },
        data: { status: SupportChatSessionStatus.AI, updatedAt: new Date() },
      });
      await appendMessage(session.id, "BOT", RETURN_TO_AI_AFTER_AGENT_MSG);
      return prisma.supportChatSession.findUniqueOrThrow({
        where: { id: session.id },
        include: { messages: { orderBy: { createdAt: "asc" } } },
      });
    }
  }

  return session;
}

function mapSession(
  session: SupportChatSession & { messages: SupportChatMessage[] },
): SupportChatSessionDto {
  return {
    id: session.id,
    status: mapStatus(session.status),
    topic: session.topic,
    updatedAt: session.updatedAt.toISOString(),
    emergencyReported: Boolean(session.emergencyReportedAt),
    messages: session.messages.map((m) => ({
      id: m.id,
      role: mapRole(m.role),
      text: m.text,
      createdAt: m.createdAt.toISOString(),
      attachment: mapAttachment(m),
    })),
  };
}

export type SupportChatSessionSummaryDto = {
  id: string;
  status: SupportChatSessionDto["status"];
  topic: number | null;
  topicLabel?: string;
  updatedAt: string;
  createdAt: string;
  preview: string;
  messageCount: number;
};

export async function listUserSupportChatSessions(
  userId: string,
  take = 40,
): Promise<SupportChatSessionSummaryDto[]> {
  const rows = await prisma.supportChatSession.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take,
    include: {
      messages: { orderBy: { createdAt: "desc" }, take: 1 },
      _count: { select: { messages: true } },
    },
  });
  return rows.map((row) => {
    const previewRaw = row.messages[0]?.text ?? "";
    return {
      id: row.id,
      status: mapStatus(row.status),
      topic: row.topic,
      topicLabel: topicLabel(row.topic),
      updatedAt: row.updatedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      preview: supportMessagePreview(previewRaw) || "Sin mensajes",
      messageCount: row._count.messages,
    };
  });
}

export async function getSupportChatSessionForUser(
  userId: string,
  sessionId: string,
): Promise<SupportChatSessionDto | null> {
  const session = await prisma.supportChatSession.findFirst({
    where: { id: sessionId, userId },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!session) return null;
  const synced = await syncClientHandoffState(session);
  return mapSession(synced);
}

export async function resumeSupportChatSession(
  userId: string,
  sessionId: string,
): Promise<SupportChatSessionDto> {
  const target = await prisma.supportChatSession.findFirst({
    where: { id: sessionId, userId },
  });
  if (!target) {
    throw new Error("Conversación no encontrada");
  }

  await prisma.supportChatSession.updateMany({
    where: {
      userId,
      status: { in: OPEN_STATUSES },
      id: { not: sessionId },
    },
    data: { status: SupportChatSessionStatus.CLOSED },
  });

  let reopened =
    target.status === SupportChatSessionStatus.CLOSED
      ? await prisma.supportChatSession.update({
          where: { id: sessionId },
          data: { status: SupportChatSessionStatus.AI, updatedAt: new Date() },
          include: { messages: { orderBy: { createdAt: "asc" } } },
        })
      : await prisma.supportChatSession.findUniqueOrThrow({
          where: { id: sessionId },
          include: { messages: { orderBy: { createdAt: "asc" } } },
        });

  reopened = await syncClientHandoffState(reopened);
  return mapSession(reopened);
}

export async function createFreshSupportChatSession(userId: string): Promise<SupportChatSessionDto> {
  await prisma.supportChatSession.updateMany({
    where: { userId, status: { in: OPEN_STATUSES } },
    data: { status: SupportChatSessionStatus.CLOSED },
  });
  const created = await prisma.supportChatSession.create({
    data: { id: newId(), userId },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return mapSession(created);
}

export async function getActiveSupportChatSession(userId: string): Promise<SupportChatSessionDto | null> {
  const session = await prisma.supportChatSession.findFirst({
    where: { userId, status: { in: OPEN_STATUSES } },
    orderBy: { updatedAt: "desc" },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!session) return null;
  const synced = await syncClientHandoffState(session);
  return mapSession(synced);
}

export async function returnSupportChatToAssistant(input: {
  userId: string;
  sessionId?: string;
  newConversation?: boolean;
}): Promise<SupportChatSessionDto> {
  if (input.newConversation) {
    return createFreshSupportChatSession(input.userId);
  }

  const session = await getOrCreateSupportChatSession(input.userId, input.sessionId);
  if (session.status === SupportChatSessionStatus.AI) {
    return mapSession(session);
  }

  await prisma.supportChatSession.update({
    where: { id: session.id },
    data: { status: SupportChatSessionStatus.AI, updatedAt: new Date() },
  });
  await appendMessage(session.id, "BOT", RETURN_TO_AI_MANUAL_MSG);
  const refreshed = await prisma.supportChatSession.findUniqueOrThrow({
    where: { id: session.id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return mapSession(refreshed);
}

export async function getOrCreateSupportChatSession(
  userId: string,
  sessionId?: string,
): Promise<SupportChatSession & { messages: SupportChatMessage[] }> {
  if (sessionId) {
    const existing = await prisma.supportChatSession.findFirst({
      where: { id: sessionId, userId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (existing) {
      if (existing.status === SupportChatSessionStatus.CLOSED) {
        await prisma.supportChatSession.updateMany({
          where: { userId, status: { in: OPEN_STATUSES }, id: { not: sessionId } },
          data: { status: SupportChatSessionStatus.CLOSED },
        });
        return prisma.supportChatSession.update({
          where: { id: sessionId },
          data: { status: SupportChatSessionStatus.AI, updatedAt: new Date() },
          include: { messages: { orderBy: { createdAt: "asc" } } },
        });
      }
      if (OPEN_STATUSES.includes(existing.status)) return existing;
    }
  }

  const active = await prisma.supportChatSession.findFirst({
    where: { userId, status: { in: OPEN_STATUSES } },
    orderBy: { updatedAt: "desc" },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (active) return active;

  return prisma.supportChatSession.create({
    data: { id: newId(), userId },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
}

export async function setSupportChatSessionTopic(
  userId: string,
  sessionId: string | undefined,
  topic: number,
): Promise<SupportChatSessionDto> {
  if (![1, 2, 3, 4, 5].includes(topic)) {
    throw new Error("Tema inválido");
  }
  const session = await getOrCreateSupportChatSession(userId, sessionId);
  const updated = await prisma.supportChatSession.update({
    where: { id: session.id },
    data: { topic },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return mapSession(updated);
}

async function appendMessage(
  sessionId: string,
  role: SupportChatMessage["role"],
  text: string,
  attachment?: { storedPath: string; mimeType: string },
): Promise<void> {
  await prisma.$transaction([
    prisma.supportChatMessage.create({
      data: {
        id: newId(),
        sessionId,
        role,
        text,
        attachmentStoredPath: attachment?.storedPath ?? null,
        attachmentMimeType: attachment?.mimeType ?? null,
      },
    }),
    prisma.supportChatSession.update({
      where: { id: sessionId },
      data: { updatedAt: new Date() },
    }),
  ]);
}

function topicLabel(topic: number | null | undefined): string | undefined {
  if (!topic) return undefined;
  return SUPPORT_TOPICS.find((t) => t.id === topic)?.label;
}

async function loadUserForHandoff(userId: string): Promise<{ email: string; clientName: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { identityExtraction: true },
  });
  if (!user) throw new Error("Usuario no encontrado");
  return {
    email: user.email,
    clientName: buildClientName(user.identityExtraction, user.email),
  };
}

export async function requestHumanHandoff(input: {
  userId: string;
  sessionId: string;
  triggerMessage: string;
  fallbackClientEmail?: string;
}): Promise<{ notified: boolean }> {
  const session = await prisma.supportChatSession.findFirst({
    where: { id: input.sessionId, userId: input.userId },
  });
  if (!session) {
    throw new Error("Sesión no encontrada");
  }

  const now = new Date();
  /** Evita ráfagas por doble clic; si vuelven a pedir humano después, sí reenvía correo. */
  const HANDOFF_EMAIL_DEBOUNCE_MS = 3 * 60 * 1000;
  const lastNotifiedMs = session.humanNotifiedAt?.getTime() ?? 0;
  const needsEmail =
    !session.humanNotifiedAt || now.getTime() - lastNotifiedMs >= HANDOFF_EMAIL_DEBOUNCE_MS;

  await prisma.supportChatSession.update({
    where: { id: session.id },
    data: {
      status: SupportChatSessionStatus.HUMAN_REQUESTED,
      handoffAt: session.handoffAt ?? now,
      humanNotifiedAt: needsEmail ? now : session.humanNotifiedAt,
    },
  });

  if (!needsEmail) return { notified: false };

  let clientEmail = input.fallbackClientEmail?.trim().toLowerCase() ?? "";
  let clientName = clientEmail.split("@")[0] || "Cliente";
  try {
    const loaded = await loadUserForHandoff(input.userId);
    clientEmail = loaded.email;
    clientName = loaded.clientName;
  } catch (err) {
    console.warn("[support-chat] No se pudo cargar perfil para correo de escalamiento:", err);
  }

  void sendSupportHandoffEmail({
    sessionId: session.id,
    clientEmail,
    clientName,
    lastUserMessage: input.triggerMessage,
    topicLabel: topicLabel(session.topic),
    reminder: Boolean(session.humanNotifiedAt),
  }).catch((err) => {
    console.error("[support-chat] No se pudo enviar correo de escalamiento:", err);
  });

  return { notified: true };
}

const EMERGENCY_MENU_INTRO = [
  "🆘 **Emergencia**",
  "",
  "**Primero:** protege tu vida y la de quienes estén contigo. Si hay peligro inmediato, llama al **123**.",
  "",
  "Puedes pedir la guía de seguridad, reportar a atoo o preguntar al manual de emergencia.",
].join("\n");

const HANDOFF_ACK =
  "Entendido. Un miembro del equipo de atoo revisará esta conversación y te responderá aquí mismo en breve. Puedes seguir escribiendo tu consulta.";

const HUMAN_QUEUE_ACK =
  "Tu mensaje fue recibido. Estamos en cola para atención humana; te responderemos pronto en este chat.";

export async function handleSupportChatUserMessage(input: {
  userId: string;
  sessionId?: string;
  topic?: number;
  question: string;
  requestHuman?: boolean;
  fallbackClientEmail?: string;
  attachment?: { storedPath: string; mimeType: string };
}): Promise<{
  session: SupportChatSessionDto;
  answer: string;
  handoff: boolean;
  skipAi: boolean;
}> {
  const question = input.question.trim();
  if (question.length < 1 && !input.attachment) {
    throw new Error("Escribe un mensaje o adjunta una foto o video");
  }

  let session = await getOrCreateSupportChatSession(input.userId, input.sessionId);
  const resolvedTopic =
    input.topic && [1, 2, 3, 4, 5].includes(input.topic)
      ? input.topic
      : classifySupportTopic(question, session.topic);
  if (session.topic !== resolvedTopic) {
    session = await prisma.supportChatSession.update({
      where: { id: session.id },
      data: { topic: resolvedTopic },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
  }

  const userText =
    question.length >= 1
      ? question
      : input.attachment
        ? input.attachment.mimeType.startsWith("video/")
          ? "(Video adjunto)"
          : "(Foto adjunta)"
        : "";

  await appendMessage(session.id, "USER", userText, input.attachment);

  const withMessages = await prisma.supportChatSession.findUniqueOrThrow({
    where: { id: session.id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });

  const userMessageCount = withMessages.messages.filter((m) => m.role === "USER").length;
  if (
    resolvedTopic === 5 &&
    userMessageCount === 1 &&
    !withMessages.emergencyReportedAt &&
    !detectSupportHumanRequest(userText) &&
    !input.requestHuman
  ) {
    await appendMessage(session.id, "BOT", EMERGENCY_MENU_INTRO);
    const refreshed = await prisma.supportChatSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    return {
      session: mapSession(refreshed),
      answer: EMERGENCY_MENU_INTRO,
      handoff: false,
      skipAi: true,
    };
  }

  const current = await prisma.supportChatSession.findUniqueOrThrow({
    where: { id: session.id },
  });

  if (detectSupportHumanRequest(userText) || input.requestHuman) {
    await requestHumanHandoff({
      userId: input.userId,
      sessionId: session.id,
      triggerMessage: userText,
      fallbackClientEmail: input.fallbackClientEmail,
    });
    await appendMessage(session.id, "BOT", HANDOFF_ACK);
    const refreshed = await prisma.supportChatSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    return {
      session: mapSession(refreshed),
      answer: HANDOFF_ACK,
      handoff: true,
      skipAi: true,
    };
  }

  const allowAiDuringEmergencyFollowUp =
    session.topic === 5 &&
    current.emergencyReportedAt != null &&
    current.status === SupportChatSessionStatus.HUMAN_REQUESTED;

  if (current.status !== SupportChatSessionStatus.AI && !allowAiDuringEmergencyFollowUp) {
    await appendMessage(session.id, "BOT", HUMAN_QUEUE_ACK);
    const refreshed = await prisma.supportChatSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    return {
      session: mapSession(refreshed),
      answer: HUMAN_QUEUE_ACK,
      handoff: true,
      skipAi: true,
    };
  }

  const refreshed = await prisma.supportChatSession.findUniqueOrThrow({
    where: { id: session.id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return {
    session: mapSession(refreshed),
    answer: "",
    handoff: false,
    skipAi: false,
  };
}

export async function appendBotAnswer(sessionId: string, answer: string): Promise<SupportChatSessionDto> {
  await appendMessage(sessionId, "BOT", answer);
  const refreshed = await prisma.supportChatSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return mapSession(refreshed);
}

export async function listSupportChatSessionsForAdmin(statusFilter?: string) {
  const openStatuses: SupportChatSessionStatus[] = [
    SupportChatSessionStatus.HUMAN_REQUESTED,
    SupportChatSessionStatus.HUMAN_ACTIVE,
  ];
  const allListed: SupportChatSessionStatus[] = [
    ...openStatuses,
    SupportChatSessionStatus.CLOSED,
  ];
  const where =
    statusFilter === "closed"
      ? { status: SupportChatSessionStatus.CLOSED }
      : statusFilter === "all"
        ? { status: { in: allListed } }
        : { status: { in: openStatuses } };

  const rows = await prisma.supportChatSession.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: {
      user: { include: { identityExtraction: true } },
      messages: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    status: mapStatus(row.status),
    topic: row.topic,
    topicLabel: topicLabel(row.topic),
    emergencyReported: Boolean(row.emergencyReportedAt),
    updatedAt: row.updatedAt.toISOString(),
    clientEmail: row.user.email,
    clientName: buildClientName(row.user.identityExtraction, row.user.email),
    lastMessage: row.messages[0]
      ? {
          role: mapRole(row.messages[0].role),
          text: row.messages[0].text,
          createdAt: row.messages[0].createdAt.toISOString(),
        }
      : null,
  }));
}

export async function getSupportChatSessionForAdmin(sessionId: string) {
  const row = await prisma.supportChatSession.findUnique({
    where: { id: sessionId },
    include: {
      user: { include: { identityExtraction: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!row) return null;
  return {
    ...mapSession(row),
    clientEmail: row.user.email,
    clientName: buildClientName(row.user.identityExtraction, row.user.email),
    topicLabel: topicLabel(row.topic),
  };
}

export async function postAgentSupportMessage(sessionId: string, text: string, agentEmail: string) {
  const trimmed = text.trim();
  if (trimmed.length < 1) throw new Error("Escribe un mensaje");

  const session = await prisma.supportChatSession.findUnique({ where: { id: sessionId } });
  if (!session) throw new Error("Sesión no encontrada");
  if (session.status === SupportChatSessionStatus.CLOSED) {
    throw new Error("Esta conversación está cerrada");
  }

  const prefix = `[${agentEmail.split("@")[0]}] `;
  const agentText = `${prefix}${trimmed}`;
  await appendMessage(sessionId, "AGENT", agentText);
  notifyClientSupportChatReply(session.userId, agentText);

  if (session.status === SupportChatSessionStatus.HUMAN_REQUESTED) {
    await prisma.supportChatSession.update({
      where: { id: sessionId },
      data: { status: SupportChatSessionStatus.HUMAN_ACTIVE },
    });
  }

  return getSupportChatSessionForAdmin(sessionId);
}

const EMERGENCY_SITUATION_LABELS: Record<string, string> = {
  accidente: "Accidente de tránsito",
  falla: "Falla del vehículo / no arranca",
  incendio: "Incendio o humo / riesgo de fuego",
  agua: "Inundación / agua profunda",
  otro: "Otra emergencia",
};

function formatEmergencySafetyMessage(): string {
  const steps = EMERGENCY_SAFETY_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n");
  const phones = BOGOTA_EMERGENCY_CONTACTS.map(
    (c) => `• **${c.name}:** ${c.number} — ${c.detail}`,
  ).join("\n");
  return [
    "🆘 **Prioridad: tu salud y la de los demás**",
    "",
    steps,
    "",
    "**Contactos de emergencia (Bogotá / Colombia):**",
    phones,
    "",
    ATOO_BUSINESS_HOURS_NOTE,
  ].join("\n");
}

export async function registerSupportEmergencyReport(input: {
  userId: string;
  sessionId?: string;
  situation: string;
  location: string;
  description: string;
  clientSafe: boolean;
  fallbackClientEmail?: string;
  vehicleLabel?: string;
}): Promise<SupportChatSessionDto> {
  const location = input.location.trim();
  const description = input.description.trim();
  if (location.length < 3) {
    throw new Error("Indica la ubicación (barrio, dirección o punto de referencia).");
  }
  if (description.length < 10) {
    throw new Error("Describe qué ocurrió con al menos 10 caracteres.");
  }

  const situationKey = input.situation.trim().toLowerCase();
  const situationLabel = EMERGENCY_SITUATION_LABELS[situationKey] ?? input.situation.trim();

  let session = await getOrCreateSupportChatSession(input.userId, input.sessionId);
  session = await prisma.supportChatSession.update({
    where: { id: session.id },
    data: {
      topic: 5,
      status: SupportChatSessionStatus.HUMAN_REQUESTED,
      handoffAt: session.handoffAt ?? new Date(),
      emergencyReportedAt: new Date(),
    },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });

  const userSummary = [
    `[Reporte de emergencia] ${situationLabel}`,
    `Ubicación: ${location}`,
    input.clientSafe ? "Estado: a salvo" : "Estado: NO confirmó estar a salvo",
    description,
  ].join("\n");

  await appendMessage(session.id, "USER", userSummary);

  let clientEmail = input.fallbackClientEmail?.trim().toLowerCase() ?? "";
  let clientName = clientEmail.split("@")[0] || "Cliente";
  try {
    const loaded = await loadUserForHandoff(input.userId);
    clientEmail = loaded.email;
    clientName = loaded.clientName;
  } catch {
    // fallback email del token
  }

  void sendSupportEmergencyReportEmail({
    sessionId: session.id,
    clientEmail,
    clientName,
    location,
    description,
    situationLabel,
    clientSafe: input.clientSafe,
    vehicleLabel: input.vehicleLabel?.trim() || undefined,
  }).catch((err) => {
    console.error("[support-chat] No se pudo enviar correo de emergencia:", err);
  });

  const ack = [
    "Recibimos tu reporte. **Ya avisamos al equipo atoo** por correo.",
    "",
    "Los trámites con la empresa (seguro, grúa, documentos) se atienden en **horario laboral** (lun–vie 8:00–18:00, Colombia).",
    "",
    "Mientras tanto, **puedes seguir preguntando a la IA** sobre seguridad o el manual de emergencia.",
    "",
    formatEmergencySafetyMessage(),
  ].join("\n");

  await appendMessage(session.id, "BOT", ack);

  const refreshed = await prisma.supportChatSession.findUniqueOrThrow({
    where: { id: session.id },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  return mapSession(refreshed);
}

export function getSupportEmergencyInfoPayload() {
  return {
    safetySteps: [...EMERGENCY_SAFETY_STEPS],
    contacts: [...BOGOTA_EMERGENCY_CONTACTS],
    businessHoursNote: ATOO_BUSINESS_HOURS_NOTE,
  };
}

export async function getSupportChatMessageAttachmentForDownload(input: {
  messageId: string;
  userId: string;
  isAdmin: boolean;
}): Promise<{ storedPath: string; mimeType: string } | null> {
  const row = await prisma.supportChatMessage.findUnique({
    where: { id: input.messageId },
    include: { session: { select: { userId: true } } },
  });
  if (!row?.attachmentStoredPath?.trim() || !row.attachmentMimeType?.trim()) {
    return null;
  }
  if (!input.isAdmin && row.session.userId !== input.userId) {
    throw new Error("No autorizado");
  }
  return {
    storedPath: row.attachmentStoredPath.trim(),
    mimeType: row.attachmentMimeType.trim(),
  };
}

export async function updateSupportChatSessionStatus(
  sessionId: string,
  status: "HUMAN_ACTIVE" | "CLOSED",
) {
  const prismaStatus =
    status === "CLOSED"
      ? SupportChatSessionStatus.CLOSED
      : SupportChatSessionStatus.HUMAN_ACTIVE;
  await prisma.supportChatSession.update({
    where: { id: sessionId },
    data: { status: prismaStatus },
  });
  return getSupportChatSessionForAdmin(sessionId);
}
