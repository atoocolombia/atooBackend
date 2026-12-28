import { UserType } from "@prisma/client";
import type { IncomingMessage } from "node:http";
import type { Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { parseCookie } from "cookie";
import WebSocket, { WebSocketServer } from "ws";
import { AUTH_COOKIE_NAME, verifyAuthToken } from "./authTokens.js";
import { buildSupportAssistantLiveSystemInstruction } from "./supportAssistantLiveSystemPrompt.js";
import type { SupportChatNavigateAction } from "./supportAssistantNavigation.js";
import {
  PORTAL_TOOL_NAMES,
  runPortalReadTool,
  type PortalToolName,
} from "./supportAssistantPortalTools.js";
import { SUPPORT_ASSISTANT_FUNCTION_DECLARATIONS } from "./supportAssistantToolDeclarations.js";
import {
  buildGeminiLiveUpstreamWebSocketUrl,
  GEMINI_LIVE_INPUT_AUDIO_MIME,
  getGeminiLivePublicConfig,
  isGeminiLiveProxyEnabled,
  resolveGeminiLiveIdleMs,
  resolveGeminiLiveLanguageCode,
  resolveGeminiLiveMaxSessionMs,
  resolveGeminiLiveVoiceName,
  SUPPORT_VOICE_LIVE_WS_PATH,
} from "./geminiLiveConfig.js";
import {
  isGeminiLiveModelUnavailableSignal,
  resolveGeminiLiveModelChain,
} from "./geminiModels.js";

const LOG = "[gemini-live-proxy]";

type ClientEnvelope =
  | { type: "start" }
  | { type: "audio"; data: string }
  | { type: "stop" };

type JsonRecord = Record<string, unknown>;

function toModelResource(model: string): string {
  const m = model.trim();
  return m.startsWith("models/") ? m : `models/${m}`;
}

function readAuthFromUpgrade(req: IncomingMessage): { userId: string; email: string } | null {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const cookies = parseCookie(req.headers.cookie ?? "");
    const fromCookie = cookies[AUTH_COOKIE_NAME]?.trim();
    const fromQuery = url.searchParams.get("token")?.trim();
    const token = fromCookie || fromQuery;
    if (!token) return null;
    const payload = verifyAuthToken(token);
    if (payload.userType !== UserType.USER) return null;
    return { userId: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  const body = message;
  socket.write(
    `HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : "Forbidden"}\r\n` +
      "Content-Type: text/plain\r\n" +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      "\r\n" +
      body,
  );
  socket.destroy();
}

function sendClient(ws: WebSocket, payload: JsonRecord): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function extractFunctionCalls(msg: JsonRecord): Array<JsonRecord> {
  const direct = asRecord(msg.toolCall);
  if (direct?.functionCalls && Array.isArray(direct.functionCalls)) {
    return direct.functionCalls.filter((fc) => asRecord(fc)) as JsonRecord[];
  }
  return [];
}

function extractModelAudioParts(msg: JsonRecord): string[] {
  const chunks: string[] = [];
  const serverContent = asRecord(msg.serverContent);
  if (!serverContent) return chunks;
  const modelTurn = asRecord(serverContent.modelTurn);
  const parts = modelTurn?.parts;
  if (!Array.isArray(parts)) return chunks;
  for (const part of parts) {
    const p = asRecord(part);
    const inline = asRecord(p?.inlineData);
    const mime = String(inline?.mimeType ?? "");
    const data = inline?.data;
    if (typeof data === "string" && data && mime.includes("audio")) {
      chunks.push(data);
    }
  }
  return chunks;
}

function isTurnComplete(msg: JsonRecord): boolean {
  const serverContent = asRecord(msg.serverContent);
  return serverContent?.turnComplete === true;
}

function buildSetupMessage(model: string): string {
  const voiceName = resolveGeminiLiveVoiceName();
  const languageCode = resolveGeminiLiveLanguageCode();
  const systemText = buildSupportAssistantLiveSystemInstruction({
    categoryLabel: "Asistente del portal conductor",
  });

  const speechConfig: JsonRecord = { languageCode };
  if (voiceName) {
    speechConfig.voiceConfig = { prebuiltVoiceConfig: { voiceName } };
  }

  const setup: JsonRecord = {
    model: toModelResource(model),
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig,
    },
    systemInstruction: {
      parts: [{ text: systemText }],
    },
    tools: [{ functionDeclarations: SUPPORT_ASSISTANT_FUNCTION_DECLARATIONS }],
  };

  return JSON.stringify({ setup });
}

async function handleToolCalls(
  userId: string,
  calls: JsonRecord[],
  upstream: WebSocket,
  client: WebSocket,
): Promise<void> {
  const functionResponses: JsonRecord[] = [];

  for (const fc of calls) {
    const id = typeof fc.id === "string" ? fc.id : undefined;
    const name = String(fc.name ?? "");
    const args = asRecord(fc.args) ?? {};

    if (!PORTAL_TOOL_NAMES.includes(name as PortalToolName)) {
      functionResponses.push({
        id,
        name,
        response: { error: "Herramienta no permitida" },
      });
      continue;
    }

    try {
      const { result, navigationActions } = await runPortalReadTool(
        name as PortalToolName,
        args,
        userId,
      );
      functionResponses.push({
        id,
        name,
        response: result as JsonRecord,
      });
      if (navigationActions?.length) {
        for (const nav of navigationActions) {
          emitNavigate(client, nav);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`${LOG} tool ${name} failed:`, msg);
      functionResponses.push({
        id,
        name,
        response: { error: msg },
      });
    }
  }

  if (upstream.readyState === WebSocket.OPEN) {
    upstream.send(JSON.stringify({ toolResponse: { functionResponses } }));
  }
}

function emitNavigate(client: WebSocket, action: SupportChatNavigateAction): void {
  if (action.type !== "navigate") return;
  sendClient(client, {
    type: "navigate",
    href: action.href,
    label: action.label ?? null,
  });
}

type LiveSession = {
  userId: string;
  client: WebSocket;
  upstream: WebSocket | null;
  modelIndex: number;
  upstreamSetupComplete: boolean;
  /** Evita tratar un cierre intencional (fallback de modelo) como fin de sesión. */
  suppressUpstreamCloseOnce: boolean;
  startedAt: number;
  lastActivityAt: number;
  maxTimer: ReturnType<typeof setTimeout> | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  closing: boolean;
};

function tryAdvanceLiveModel(session: LiveSession, cause: string): boolean {
  const chain = resolveGeminiLiveModelChain(LOG);
  const current = chain[session.modelIndex];
  if (session.modelIndex + 1 >= chain.length) return false;
  session.modelIndex += 1;
  const next = chain[session.modelIndex];
  console.warn(`${LOG} modelo ${current} no disponible (${cause}); probando ${next}`);
  session.suppressUpstreamCloseOnce = true;
  session.upstreamSetupComplete = false;
  try {
    session.upstream?.close();
  } catch {
    // ignore
  }
  session.upstream = null;
  connectUpstream(session);
  return true;
}

function touchActivity(session: LiveSession): void {
  session.lastActivityAt = Date.now();
  if (session.idleTimer) clearTimeout(session.idleTimer);
  const idleMs = resolveGeminiLiveIdleMs();
  session.idleTimer = setTimeout(() => {
    endSession(session, "idle_timeout");
  }, idleMs);
}

function endSession(session: LiveSession, reason: string, detail?: string): void {
  if (session.closing) return;
  session.closing = true;
  if (session.maxTimer) clearTimeout(session.maxTimer);
  if (session.idleTimer) clearTimeout(session.idleTimer);
  sendClient(session.client, {
    type: "ended",
    reason,
    ...(detail?.trim() ? { detail: detail.trim() } : {}),
  });
  try {
    session.upstream?.close();
  } catch {
    // ignore
  }
  try {
    if (session.client.readyState === WebSocket.OPEN) {
      session.client.close(1000, reason);
    }
  } catch {
    // ignore
  }
}

function connectUpstream(session: LiveSession): void {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    sendClient(session.client, {
      type: "error",
      code: "config",
      message: "El asistente por voz no está configurado en el servidor.",
    });
    endSession(session, "no_api_key");
    return;
  }

  const chain = resolveGeminiLiveModelChain(LOG);
  const model = chain[session.modelIndex];
  if (!model) {
    sendClient(session.client, {
      type: "error",
      code: "model",
      message: "No hay modelo Live disponible. Revisa GEMINI_LIVE_MODEL.",
    });
    endSession(session, "no_model");
    return;
  }

  let url: string;
  try {
    url = buildGeminiLiveUpstreamWebSocketUrl(apiKey);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    sendClient(session.client, { type: "error", code: "config", message: msg });
    endSession(session, "config");
    return;
  }

  const upstream = new WebSocket(url);
  session.upstream = upstream;
  session.upstreamSetupComplete = false;

  upstream.on("open", () => {
    upstream.send(buildSetupMessage(model));
  });

  upstream.on("message", (data) => {
    touchActivity(session);
    const text = typeof data === "string" ? data : data.toString("utf8");
    let msg: JsonRecord;
    try {
      msg = JSON.parse(text) as JsonRecord;
    } catch {
      return;
    }

    if (msg.setupComplete != null) {
      session.upstreamSetupComplete = true;
      sendClient(session.client, {
        type: "session",
        status: "active",
        model,
      });
      sendClient(session.client, { type: "status", phase: "listening" });
      return;
    }

    if (msg.error) {
      const detail = asRecord(msg.error);
      const message = String(detail?.message ?? "Error del proveedor de voz.");
      console.warn(`${LOG} upstream error on ${model}:`, message);
      if (
        !session.upstreamSetupComplete &&
        isGeminiLiveModelUnavailableSignal({ message }) &&
        tryAdvanceLiveModel(session, message)
      ) {
        return;
      }
      sendClient(session.client, { type: "error", code: "upstream", message });
      endSession(session, "upstream_error", message);
      return;
    }

    const toolCalls = extractFunctionCalls(msg);
    if (toolCalls.length > 0) {
      void handleToolCalls(session.userId, toolCalls, upstream, session.client);
    }

    const audioChunks = extractModelAudioParts(msg);
    if (audioChunks.length > 0) {
      sendClient(session.client, { type: "status", phase: "speaking" });
      for (const chunk of audioChunks) {
        sendClient(session.client, { type: "audio", data: chunk });
      }
    }

    if (isTurnComplete(msg)) {
      sendClient(session.client, { type: "status", phase: "listening" });
    }

    const transcript = asRecord(msg.serverContent);
    const outputTranscription = asRecord(transcript?.outputTranscription);
    if (typeof outputTranscription?.text === "string" && outputTranscription.text.trim()) {
      sendClient(session.client, {
        type: "transcript",
        role: "model",
        text: outputTranscription.text.trim(),
      });
    }
  });

  upstream.on("close", (code, reasonBuf) => {
    if (session.closing) return;
    if (session.suppressUpstreamCloseOnce) {
      session.suppressUpstreamCloseOnce = false;
      return;
    }
    const reasonStr = reasonBuf?.toString?.() ?? "";
    if (
      !session.upstreamSetupComplete &&
      isGeminiLiveModelUnavailableSignal({ closeCode: code, message: reasonStr }) &&
      tryAdvanceLiveModel(session, `${code} ${reasonStr}`.trim())
    ) {
      return;
    }
    if (!session.upstreamSetupComplete) {
      const detail =
        reasonStr.trim() ||
        (code ? `Proveedor de voz cerró la conexión (código ${code}).` : undefined);
      sendClient(session.client, {
        type: "error",
        code: "upstream",
        message:
          detail ??
          "No se pudo iniciar la sesión de voz con Gemini Live. Revisa GEMINI_LIVE_MODEL.",
      });
      endSession(session, "upstream_error", detail);
      return;
    }
    endSession(session, "upstream_closed", reasonStr.trim() || undefined);
  });

  upstream.on("error", (err) => {
    console.error(`${LOG} upstream socket error:`, err);
    sendClient(session.client, {
      type: "error",
      code: "upstream",
      message: "Conexión de voz interrumpida. Intenta de nuevo.",
    });
    endSession(session, "upstream_socket");
  });
}

function onClientMessage(session: LiveSession, raw: WebSocket.RawData): void {
  const text = typeof raw === "string" ? raw : raw.toString("utf8");
  let parsed: ClientEnvelope;
  try {
    parsed = JSON.parse(text) as ClientEnvelope;
  } catch {
    return;
  }

  if (parsed.type === "stop") {
    endSession(session, "client_stop");
    return;
  }

  if (parsed.type === "start") {
    if (!session.upstream) {
      connectUpstream(session);
    }
    return;
  }

  if (parsed.type === "audio") {
    if (!session.upstream || session.upstream.readyState !== WebSocket.OPEN) return;
    if (!parsed.data?.trim()) return;
    touchActivity(session);
    session.upstream.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            mimeType: GEMINI_LIVE_INPUT_AUDIO_MIME,
            data: parsed.data,
          },
        },
      }),
    );
    sendClient(session.client, { type: "status", phase: "listening" });
  }
}

function attachClient(ws: WebSocket, userId: string): void {
  const session: LiveSession = {
    userId,
    client: ws,
    upstream: null,
    modelIndex: 0,
    upstreamSetupComplete: false,
    suppressUpstreamCloseOnce: false,
    startedAt: Date.now(),
    lastActivityAt: Date.now(),
    maxTimer: null,
    idleTimer: null,
    closing: false,
  };

  const maxMs = resolveGeminiLiveMaxSessionMs();
  session.maxTimer = setTimeout(() => {
    sendClient(ws, {
      type: "error",
      code: "max_duration",
      message: "Se alcanzó el tiempo máximo de la llamada por voz.",
    });
    endSession(session, "max_duration");
  }, maxMs);

  touchActivity(session);

  ws.on("message", (data) => onClientMessage(session, data));
  ws.on("close", () => {
    endSession(session, "client_closed");
  });

  sendClient(ws, {
    type: "hello",
    maxSessionMs: maxMs,
    idleMs: resolveGeminiLiveIdleMs(),
    inputMimeType: GEMINI_LIVE_INPUT_AUDIO_MIME,
  });
}

export function attachGeminiLiveWebSocketProxy(server: HttpServer): void {
  if (!isGeminiLiveProxyEnabled()) {
    return;
  }

  const cfg = getGeminiLivePublicConfig();
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== SUPPORT_VOICE_LIVE_WS_PATH) {
      return;
    }

    if (!cfg.proxyReady) {
      rejectUpgrade(socket, 503, "Voice proxy not ready");
      return;
    }

    const auth = readAuthFromUpgrade(req);
    if (!auth) {
      rejectUpgrade(socket, 401, "Unauthorized");
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
      attachClient(ws, auth.userId);
    });
  });

  console.log(`${LOG} WebSocket activo en ${SUPPORT_VOICE_LIVE_WS_PATH}`, {
    primaryModel: cfg.primaryModel,
    maxSessionMs: resolveGeminiLiveMaxSessionMs(),
    idleMs: resolveGeminiLiveIdleMs(),
  });
}