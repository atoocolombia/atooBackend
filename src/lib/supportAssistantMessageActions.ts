import type { SupportChatNavigateAction } from "./supportAssistantNavigation.js";

export type SupportChatAction = SupportChatNavigateAction;

const MARKER = "\n<!--atoo-actions:";
const MARKER_INLINE = "<!--atoo-actions:";
const MARKER_REGEX = /<!--atoo-actions:[\s\S]*?-->/g;

export function stripSupportChatActionMarkers(text: string): string {
  return text.replace(MARKER_REGEX, "").trimEnd();
}

export function appendSupportChatActions(answer: string, actions: SupportChatAction[]): string {
  if (!actions.length) return stripSupportChatActionMarkers(answer);
  const payload = encodeURIComponent(JSON.stringify(actions));
  return `${stripSupportChatActionMarkers(answer)}${MARKER}${payload}-->`;
}

export function parseSupportChatActions(text: string): { text: string; actions: SupportChatAction[] } {
  const markerIdx = text.lastIndexOf(MARKER);
  const inlineIdx = text.lastIndexOf(MARKER_INLINE);
  const idx = Math.max(markerIdx, inlineIdx);
  if (idx === -1) {
    return { text: stripSupportChatActionMarkers(text), actions: [] };
  }
  const markerLen =
    markerIdx >= 0 && markerIdx === idx ? MARKER.length : MARKER_INLINE.length;
  const end = text.indexOf("-->", idx);
  if (end === -1) {
    return { text: stripSupportChatActionMarkers(text), actions: [] };
  }
  const encoded = text.slice(idx + markerLen, end);
  const visible = stripSupportChatActionMarkers(text.slice(0, idx));
  try {
    const parsed = JSON.parse(decodeURIComponent(encoded)) as SupportChatAction[];
    if (!Array.isArray(parsed)) return { text: visible, actions: [] };
    const actions = parsed.filter(
      (a) => a && a.type === "navigate" && typeof a.href === "string" && typeof a.label === "string",
    );
    return { text: visible, actions };
  } catch {
    return { text: visible, actions: [] };
  }
}