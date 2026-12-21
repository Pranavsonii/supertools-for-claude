// Usage limits (from claude.ai's usage endpoint) and a context-size estimate for the open chat.

import { API } from '../selectors';
import type { ApiMessage } from './conversation';

export interface UsageWindow {
  key: string;
  label: string;
  /** 0–100 */
  pct: number;
  resetsAt?: number;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Tolerant parse: any top-level field whose value has a numeric `utilization` is a limit
 * window (e.g. five_hour, seven_day, seven_day_opus). Unknown shapes yield [].
 */
export function parseUsage(raw: unknown): UsageWindow[] {
  if (!isObj(raw)) return [];
  const out: UsageWindow[] = [];
  for (const [key, v] of Object.entries(raw)) {
    if (!isObj(v) || typeof v[API.usageFields.utilization] !== 'number') continue;
    const pct = Math.max(0, Math.min(100, v[API.usageFields.utilization] as number));
    const resets = v[API.usageFields.resetsAt];
    const resetsAt = typeof resets === 'string' ? Date.parse(resets) : NaN;
    out.push({ key, label: usageLabel(key), pct, resetsAt: Number.isFinite(resetsAt) ? resetsAt : undefined });
  }
  const order = (k: string) => {
    const i = API.usageOrder.indexOf(k);
    return i < 0 ? API.usageOrder.length : i;
  };
  return out.sort((a, b) => order(a.key) - order(b.key));
}

export function usageLabel(key: string): string {
  return API.usageLabels[key] ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/** Rough token count: ~4 characters per token, plus a small per-message overhead. */
export function estimateTokens(messages: ApiMessage[]): number {
  let chars = 0;
  for (const m of messages) chars += m.text.length;
  return Math.ceil(chars / 4) + messages.length * 8;
}

export function contextWindowFor(model?: string): number {
  if (model) {
    for (const [pattern, size] of API.contextWindows) if (pattern.test(model)) return size;
  }
  return API.defaultContextWindow;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

export function formatReset(at: number | undefined, now = Date.now()): string {
  if (!at) return '';
  const mins = Math.round((at - now) / 60_000);
  if (mins <= 0) return 'resets now';
  if (mins < 60) return `resets in ${mins}m`;
  if (mins < 24 * 60) return `resets in ${Math.floor(mins / 60)}h ${mins % 60}m`;
  return `resets ${new Date(at).toLocaleDateString(undefined, { weekday: 'short' })} ${new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

/** 'ok' under 70%, 'warn' to 90%, 'high' above. */
export const level = (pct: number): 'ok' | 'warn' | 'high' => (pct >= 90 ? 'high' : pct >= 70 ? 'warn' : 'ok');

// ---------- nearly-used warning ----------

/** Warn once a limit reaches this much. */
export const WARN_AT = 90;
/** chrome.storage.local: limit key → which reset period we already warned about. */
export const USAGE_WARNED_KEY = 'usageWarned';

/** Which period of a limit this is: its reset time to the minute (or "open" if none is given). */
export const warnId = (w: UsageWindow): string => (w.resetsAt ? String(Math.round(w.resetsAt / 60_000)) : 'open');

/** The first limit at or above WARN_AT that hasn't been warned about in this period. */
export function usageToWarn(usage: UsageWindow[], warned: Record<string, string>): UsageWindow | undefined {
  return usage.find((w) => w.pct >= WARN_AT && warned[w.key] !== warnId(w));
}

export function usageWarning(w: UsageWindow, now = Date.now()): string {
  const reset = formatReset(w.resetsAt, now);
  const limit = /^weekly/i.test(w.label) ? w.label.replace(/^Weekly/, 'weekly') : w.label;
  return `Heads up: ${Math.round(w.pct)}% of your ${limit} limit is used${reset ? `. It ${reset}` : ''}.`;
}
