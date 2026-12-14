import { FunctionCallingConfigMode, GoogleGenAI, type Content, type Part } from "@google/genai";
import type { GeminiContentPart } from "./geminiChainedContent.js";
import {
  classifyGeminiError,
  extractGeminiErrorDetails,
  geminiErrorToUserFacing,
  GeminiModelChainError,
  type GeminiModelAttempt,
} from "./geminiChainedContent.js";
import { resolveGeminiModelChain } from "./geminiModels.js";
import { listSupportNavForPrompt, type SupportChatNavigateAction } from "./supportAssistantNavigation.js";
import {
  PORTAL_TOOL_NAMES,
  runPortalReadTool,
  type PortalToolName,
} from "./supportAssistantPortalTools.js";

const LOG_PREFIX = "[support-chat-assistant]";

function partsFromGeminiContent(parts: GeminiContentPart[]): Part[] {
  return parts.map((p) => {
    if ("text" in p) return { text: p.text };
    return {
      inlineData: {
        mimeType: p.inlineData.mimeType,
        data: p.inlineData.data,
      },
    };
  });
}

function historyToContents(
  history: Array<{ role: "user" | "bot" | "agent"; text: string }>,
): Content[] {
  const sliced = history.slice(-14);
  return sliced.map((m) => ({
    role: m.role === "user" ? ("user" as const) : ("model" as const),
    parts: [{ text: m.text }],
  }));
}

const FUNCTION_DECLARATIONS = [
  {
    name: "get_portal_process_state",
    description:
      "Estado del proceso del conductor en atoo (solicitud, prueba práctica, entrega, dashboard).",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_vehicle_and_contract_summary",
    description:
      "Vehículo asignado, plan cliente, contrato de flota y entrega (solo lectura).",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_payments_snapshot",
    description:
      "Cartera/pagos: saldo pendiente, facturas abiertas, movimientos recientes y resumen legacy del portal.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_inspections_snapshot",
    description: "Citas de revisión próximas e historial reciente de inspecciones.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_application_snapshot",
    description: "Estado de la solicitud de ingreso a atoo.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_practical_test_snapshot",
    description: "Prueba práctica: si puede agendar y cita actual.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "suggest_navigation",
    description:
      "Sugiere abrir una pantalla del portal (el cliente verá un botón; no redirige solo).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        destinationId: {
          type: "string",
          description: "ID de destino permitido",
        },
        label: {
          type: "string",
          description: "Texto corto del botón en español",
        },
      },
      required: ["destinationId"],
    },
  },
];

export type AssistantGeminiResult = {
  answer: string;
  navigationActions: SupportChatNavigateAction[];
  usedTools: boolean;
};

export async function runSupportAssistantGemini(input: {
  apiKey: string;
  knowledgeAndMediaParts: GeminiContentPart[];
  question: string;
  conversationHistory: Array<{ role: "user" | "bot" | "agent"; text: string }>;
  userId: string;
  clientName?: string;
  categoryLabel: string;
}): Promise<AssistantGeminiResult> {
  const ai = new GoogleGenAI({ apiKey: input.apiKey });
  const chain = resolveGeminiModelChain(LOG_PREFIX);
  const navigationActions: SupportChatNavigateAction[] = [];
  const usedToolNames = new Set<string>();

  const navList = listSupportNavForPrompt();
  const baseInstructions = [
    "Eres el asistente de soporte de atoo (Colombia, vehículos eléctricos rent to own).",
    input.clientName?.trim() ? `El cliente se llama ${input.clientName.trim()}.` : "",
    `Categoría actual de la conversación: ${input.categoryLabel}.`,
    "Responde en español, claro y breve (máximo 10 oraciones salvo pasos).",
    "Usa los documentos adjuntos para temas de manuales/contrato/seguro; usa las herramientas para datos de SU cuenta en la plataforma.",
    "NUNCA inventes cifras, fechas ni estados: consulta herramientas si hace falta.",
    "Para llevar al usuario a una sección del portal, llama suggest_navigation con un destinationId permitido.",
    "Destinos de navegación permitidos:",
    navList,
    "No des URLs largas en el texto; el botón de navegación se muestra aparte.",
    "No pidas contraseñas ni datos bancarios completos.",
    "No agendes citas ni modifiques datos; solo informa y sugiere navegación.",
  ]
    .filter(Boolean)
    .join("\n");

  const contents: Content[] = [
    ...historyToContents(input.conversationHistory),
    {
      role: "user",
      parts: [
        { text: baseInstructions },
        ...partsFromGeminiContent(input.knowledgeAndMediaParts),
        { text: `Pregunta actual del cliente:\n${input.question}` },
      ],
    },
  ];

  const attempts: GeminiModelAttempt[] = [];
  for (const modelName of chain) {
    const localContents: Content[] = contents.map((c) => ({
      role: c.role,
      parts: c.parts ? [...c.parts] : [],
    }));
    try {
      for (let round = 0; round < 6; round++) {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: localContents,
          config: {
            temperature: 0.25,
            maxOutputTokens: 2048,
            tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
            toolConfig: {
              functionCallingConfig: {
                mode: FunctionCallingConfigMode.AUTO,
              },
            },
          },
        });

        const calls = response.functionCalls;
        if (calls?.length) {
          const modelParts: Part[] = calls.map((call) => ({
            functionCall: {
              name: call.name,
              args: call.args,
            },
          }));
          localContents.push({ role: "model", parts: modelParts });

          const responseParts: Part[] = [];
          for (const call of calls) {
            const toolName = String(call.name ?? "");
            if (!PORTAL_TOOL_NAMES.includes(toolName as PortalToolName)) {
              responseParts.push({
                functionResponse: {
                  name: toolName,
                  response: { error: "Herramienta no permitida" },
                },
              });
              continue;
            }
            usedToolNames.add(toolName);
            const args = (call.args ?? {}) as Record<string, unknown>;
            try {
              const { result, navigationActions: nav } = await runPortalReadTool(
                toolName,
                args,
                input.userId,
              );
              if (nav?.length) navigationActions.push(...nav);
              responseParts.push({
                functionResponse: {
                  name: toolName,
                  response: result as Record<string, unknown>,
                },
              });
            } catch (toolErr) {
              const msg = toolErr instanceof Error ? toolErr.message : String(toolErr);
              console.error(`${LOG_PREFIX} Tool ${toolName} falló:`, msg);
              responseParts.push({
                functionResponse: {
                  name: toolName,
                  response: { error: msg },
                },
              });
            }
          }
          localContents.push({ role: "user", parts: responseParts });
          continue;
        }

        const text = response.text?.trim() ?? "";
        if (text) {
          return {
            answer: text,
            navigationActions,
            usedTools: usedToolNames.size > 0,
          };
        }
        throw new Error("Empty model response");
      }
      throw new Error("Demasiadas llamadas a herramientas");
    } catch (err) {
      const details = extractGeminiErrorDetails(err);
      const kind = classifyGeminiError(details.summary);
      attempts.push({ model: modelName, kind, details });
      console.error(`${LOG_PREFIX} Fallo asistente con herramientas en "${modelName}" (${kind})`, {
        httpStatus: details.httpStatus,
        googleStatus: details.googleStatus,
        googleCode: details.googleCode,
        reason: details.reason,
        message: details.googleMessage ?? details.summary,
      });
    }
  }

  throw attempts.length
    ? new GeminiModelChainError(attempts)
    : new Error("Asistente con herramientas no disponible");
}

export function assistantToolsErrorMessage(err: unknown): string {
  return geminiErrorToUserFacing(err, LOG_PREFIX, "supportAssistantGemini", "support-chat");
}