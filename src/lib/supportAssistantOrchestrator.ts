import type { GeminiContentPart } from "./geminiChainedContent.js";
import {
  answerSupportKnowledgeQuestion,
  buildSupportKnowledgeBundle,
  topicLabel,
} from "./supportKnowledgeChat.js";
import type { SupportTopicId, SupportVehicle } from "./supportKnowledgePaths.js";
import {
  appendSupportChatActions,
  type SupportChatAction,
} from "./supportAssistantMessageActions.js";
import { inferNavigationActionsFromText } from "./supportAssistantNavigation.js";
import { runSupportAssistantGemini } from "./supportAssistantGemini.js";
import {
  buildPortalContextBundle,
  detectPortalToolsForFallback,
} from "./supportAssistantPortalTools.js";
import { logSupportChatPipelineError } from "./supportChatPipelineLog.js";

const LOG_PREFIX = "[support-chat-assistant]";

function knowledgeTopicForBundle(
  topic: SupportTopicId,
  vehicle?: SupportVehicle,
): SupportTopicId {
  if ((topic === 1 || topic === 5) && !vehicle) {
    return 3;
  }
  return topic;
}

async function loadKnowledgeParts(input: {
  topic: SupportTopicId;
  vehicle?: SupportVehicle;
  question: string;
  userMedia?: { absolutePath: string; mimeType: string };
}): Promise<{ parts: GeminiContentPart[]; sources: string[] }> {
  const topic = knowledgeTopicForBundle(input.topic, input.vehicle);
  try {
    const { docParts, sources, userMediaParts } = await buildSupportKnowledgeBundle({
      topic,
      vehicle: input.vehicle,
      question: input.question,
      userMedia: input.userMedia,
    });
    return { parts: [...docParts, ...userMediaParts], sources };
  } catch (err) {
    logSupportChatPipelineError("knowledge-bundle", err, { topic });
    return { parts: [], sources: [] };
  }
}

async function runLegacyKnowledgeAnswer(input: {
  topic: SupportTopicId;
  vehicle?: SupportVehicle;
  question: string;
  clientName?: string;
  userMedia?: { absolutePath: string; mimeType: string };
  conversationHistory: Array<{ role: "user" | "bot" | "agent"; text: string }>;
  portalContextJson?: string;
}): Promise<{ answer: string; sources: string[] }> {
  const topic = knowledgeTopicForBundle(input.topic, input.vehicle);
  return answerSupportKnowledgeQuestion({
    topic,
    vehicle: input.vehicle,
    question: input.question,
    clientName: input.clientName,
    userMedia: input.userMedia,
    conversationHistory: input.conversationHistory,
    portalContextJson: input.portalContextJson,
  });
}

export async function answerSupportAssistantQuestion(input: {
  userId: string;
  topic: SupportTopicId;
  vehicle?: SupportVehicle;
  question: string;
  clientName?: string;
  userMedia?: { absolutePath: string; mimeType: string };
  conversationHistory: Array<{ role: "user" | "bot" | "agent"; text: string }>;
}): Promise<{ answer: string; sources: string[]; actions: SupportChatAction[] }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("El asistente no está configurado (falta GEMINI_API_KEY).");
  }

  const question = input.question.trim();
  const category = topicLabel(input.topic, input.vehicle);
  const { parts: knowledgeAndMediaParts, sources } = await loadKnowledgeParts({
    topic: input.topic,
    vehicle: input.vehicle,
    question,
    userMedia: input.userMedia,
  });

  let answer = "";
  let navigationActions: SupportChatAction[] = [];

  // 1) Gemini + function calling (si hay documentos o solo datos de portal)
  try {
    const toolResult = await runSupportAssistantGemini({
      apiKey,
      knowledgeAndMediaParts,
      question,
      conversationHistory: input.conversationHistory,
      userId: input.userId,
      clientName: input.clientName,
      categoryLabel: category,
    });
    answer = toolResult.answer;
    navigationActions = toolResult.navigationActions;
    console.info(
      `${LOG_PREFIX} OK herramientas usedTools=${toolResult.usedTools} nav=${navigationActions.length}`,
    );
  } catch (toolsErr) {
    logSupportChatPipelineError("gemini-tools", toolsErr, {
      userId: input.userId,
      topic: input.topic,
      questionLen: question.length,
    });

    // 2) generateContent clásico + contexto de portal inyectado
    try {
      const toolNames = detectPortalToolsForFallback(question, input.topic);
      let portalContextJson = "";
      try {
        portalContextJson = await buildPortalContextBundle(input.userId, toolNames);
      } catch (portalErr) {
        logSupportChatPipelineError("portal-bundle", portalErr, { userId: input.userId });
      }
      const kb = await runLegacyKnowledgeAnswer({
        ...input,
        portalContextJson: portalContextJson || undefined,
      });
      answer = kb.answer;
      navigationActions = inferNavigationActionsFromText(`${question}\n${answer}`);
      console.info(`${LOG_PREFIX} OK fallback knowledge+portal`);
    } catch (knowledgeErr) {
      logSupportChatPipelineError("knowledge-portal-fallback", knowledgeErr, {
        userId: input.userId,
        topic: input.topic,
      });

      // 3) Solo knowledge histórico (sin portal), como antes del orquestador
      try {
        const kb = await runLegacyKnowledgeAnswer(input);
        answer = kb.answer;
        navigationActions = inferNavigationActionsFromText(`${question}\n${answer}`);
        console.info(`${LOG_PREFIX} OK fallback knowledge-only`);
      } catch (legacyErr) {
        logSupportChatPipelineError("knowledge-only-fallback", legacyErr, {
          userId: input.userId,
          topic: input.topic,
        });
        const msg =
          legacyErr instanceof Error
            ? legacyErr.message
            : "No pudimos consultar el asistente en este momento.";
        answer = msg;
        navigationActions = [];
      }
    }
  }

  if (!navigationActions.length) {
    navigationActions = inferNavigationActionsFromText(`${question}\n${answer}`);
  }

  const stored = appendSupportChatActions(answer, navigationActions);
  return { answer: stored, sources, actions: navigationActions };
}