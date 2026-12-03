import type { SummaryState } from './summarizer';

/** Runtime port name used by the summary UI for a tab. */
export const portName = (tabId: number) => `summary:${tabId}`;

export function parsePortName(name: string): number | null {
  const match = /^summary:(\d+)$/.exec(name);
  return match ? Number(match[1]) : null;
}

export type UiToBackground = { type: 'start'; force: boolean } | { type: 'ask'; question: string };
export type BackgroundToUi = { type: 'state'; state: SummaryState };

/** Broadcast with runtime.sendMessage when a summary starts outside a UI port (an icon click), so a
 * side panel whose port died with the suspended service worker reconnects. */
export type SummaryStartedBroadcast = { type: 'summary-started'; tabId: number };

/**
 * Sent by the summary view right after it asks for an API's address (inside the Save click): the
 * background finishes the setup, so it survives a popup the permission prompt closes, and then
 * summarizes the tab.
 */
export type ApiSetupRequest = {
  type: 'api-setup';
  id: 'anthropic' | 'openai' | 'compatible';
  input: { key: string; baseUrl?: string; model?: string };
  tabId?: number;
};

export function isApiSetupRequest(msg: unknown): msg is ApiSetupRequest {
  const m = msg as Partial<ApiSetupRequest> | null;
  if (!m || m.type !== 'api-setup' || !['anthropic', 'openai', 'compatible'].includes(m.id as string)) return false;
  const input = m.input as Record<string, unknown> | undefined;
  if (!input || typeof input.key !== 'string') return false;
  if (input.baseUrl !== undefined && typeof input.baseUrl !== 'string') return false;
  if (input.model !== undefined && typeof input.model !== 'string') return false;
  return m.tabId === undefined || Number.isInteger(m.tabId);
}
