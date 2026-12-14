import type { SupportChatNavigateAction } from "./supportAssistantNavigation.js";

export type SupportChatAction = SupportChatNavigateAction;

const MARKER = "\n<!--atoo-actions:";

export function appendSupportChatActions(answer: string, actions: SupportChatAction[]): string {
  if (!actions.length) return answer;
  const payload = encodeURIComponent(JSON.stringify(actions));
  return `${answer.trimEnd()}${MARKER}${payload}-->`;
}

export function parseSupportChatActions(text: string): { text: string; actions: SupportChatAction[] } {
  const idx = text.lastIndexOf(MARKER);
  if (idx === -1) return { text, actions: [] };
  const end = text.indexOf("-->", idx);
  if (end === -1) return { text, actions: [] };
  const encoded = text.slice(idx + MARKER.length, end);
  const visible = text.slice(0, idx).trimEnd();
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