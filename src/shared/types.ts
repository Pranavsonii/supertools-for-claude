import type { HealthProblem } from './health';
import type { PinStatus } from './status';

export type PinMode = 'api' | 'dom';

export interface Pin {
  /** Message UUID (api mode) or "dom:<hash>" (DOM-only mode). */
  id: string;
  chatId: string;
  orgId?: string;
  chatTitle: string;
  /** api: the message's `index` in the conversation; dom: position among assistant responses. */
  messageIndex: number;
  /** Hash of the first 300 chars of the rendered text — matches pins when the UUID can't be used. */
  textHash: string;
  title: string;
  customTitle?: boolean;
  /** Your own note on the pin ("use this for the Q3 deck"); searchable. */
  note?: string;
  /** First 500 chars of plain text. */
  excerpt: string;
  /** Full response as Markdown (raw from the API, or rendered text in DOM mode). */
  markdown?: string;
  mode: PinMode;
  createdAt: number;
}

/** Enough to find a response on the page again (a pin is one; a todo's source is another). */
export interface JumpTarget {
  /** Message UUID, or "dom:<hash>". */
  id: string;
  mode: PinMode;
  textHash: string;
  /** Start of the response text, for fuzzy matching when the id can't be used. */
  text: string;
}

export interface Todo {
  id: string;
  chatId: string;
  chatTitle: string;
  text: string;
  /** Extra detail, e.g. other cells of a table row ("8-10 hrs"). */
  note?: string;
  done: boolean;
  createdAt: number;
  /** The response it came from. */
  source: JumpTarget & { title: string };
}

export interface ChatMeta {
  chatId: string;
  title: string;
  orgId?: string;
  unavailable?: boolean;
  updatedAt: number;
}

export type JumpFailure = 'not-found' | 'other-branch' | 'timeout' | 'no-chat';
export type JumpResult = { ok: true } | { ok: false; reason: JumpFailure };

/** Messages sent to the content script. */
export type ToContent =
  | { type: 'jump'; pinId: string }
  | { type: 'jump-target'; target: JumpTarget }
  | { type: 'make-todos'; pinId: string }
  | { type: 'toggle-pin-center' }
  | { type: 'step-pin'; dir: 1 | -1 }
  | { type: 'get-pin-status' };

/** Pin statuses for the chat open in a tab (content script → side panel). */
export interface PinStatusReport {
  type: 'pin-status';
  chatId: string | null;
  statuses: Record<string, PinStatus>;
  /** What looks broken on the page (claude.ai changed its markup); empty when all is well. */
  health?: HealthProblem[];
}

/** Messages sent to the background service worker. */
export type ToBackground =
  | { type: 'consume-pending-jump'; chatId: string }
  | { type: 'badge'; count: number };

/** Messages the background sends to the side panel over its port. */
export type ToPanel = { type: 'close' };

export interface PendingJump {
  chatId: string;
  pinId?: string;
  target?: JumpTarget;
  ts: number;
}

export const JUMP_FAILURE_TEXT: Record<JumpFailure, string> = {
  'not-found': "Couldn't find this message (it may have been edited or deleted)",
  'other-branch': 'This response is on a different branch of the chat (it was regenerated or edited)',
  timeout: "Couldn't find this message (it may have been edited or deleted)",
  'no-chat': 'Open the chat on claude.ai first',
};
