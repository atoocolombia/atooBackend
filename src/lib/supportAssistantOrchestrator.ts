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
import {
  inferNavigationActionsFromText,
} from "./supportAssistantNavigation.js";
import {
  assistantToolsErrorMessage,
  runSupportAssistantGemini,
} from "./supportAssistantGemini.js";
import {
  buildPortalContextBundle,
  detectPortalToolsForFallback,
} from "./supportAssistantPortalTools.js";

const LOG_PREFIX = "[support-chat-assistant]";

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

  const { docParts, sources, userMediaParts } = await buildSupportKnowledgeBundle({
    topic: input.topic,
    vehicle: input.vehicle,
    question,
    userMedia: input.userMedia,
  });
  const knowledgeAndMediaParts: GeminiContentPart[] = [...docParts, ...userMediaParts];

  let answer = "";
  let navigationActions: SupportChatAction[] = [];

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
      `${LOG_PREFIX} Respuesta con herramientas (usedTools=${toolResult.usedTools}, nav=${navigationActions.length})`,
    );
  } catch (toolsErr) {
    console.warn(
      `${LOG_PREFIX} Fallback sin function calling:`,
      toolsErr instanceof Error ? toolsErr.message : toolsErr,
    );
    const toolNames = detectPortalToolsForFallback(question, input.topic);
    const portalContextJson = await buildPortalContextBundle(input.userId, toolNames);
    const kb = await answerSupportKnowledgeQuestion({
      topic: input.topic,
      vehicle: input.vehicle,
      question,
      clientName: input.clientName,
      userMedia: input.userMedia,
      conversationHistory: input.conversationHistory,
      portalContextJson,
    });
    answer = kb.answer;
    navigationActions = inferNavigationActionsFromText(`${question}\n${answer}`);
  }

  if (!navigationActions.length) {
    navigationActions = inferNavigationActionsFromText(`${question}\n${answer}`);
  }

  const stored = appendSupportChatActions(answer, navigationActions);
  return { answer: stored, sources, actions: navigationActions };
}

export function wrapAssistantError(err: unknown): string {
  return assistantToolsErrorMessage(err);
}