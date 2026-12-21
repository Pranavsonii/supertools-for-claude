import type { ChatMeta, Pin, Todo } from './types';
import { CHATS_KEY, PIN_PREFIX, TODO_PREFIX } from './storage';

// A backup is one JSON file with every pin, todo and known chat. Importing merges by id:
// anything already here is kept as it is (so local renames and ticks win), the rest is added.

export const BACKUP_APP = 'supertools-for-claude';
/** Backups made before the rename to Supertools for Claude. */
const OLD_BACKUP_APPS = ['claude-tools'];
export const BACKUP_VERSION = 1;
/** chrome.storage.local holds about 10 MB; a bigger file can't be a real backup. */
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  chats: Record<string, ChatMeta>;
  pins: Record<string, Pin[]>;
  todos: Record<string, Todo[]>;
}

export interface MergeResult {
  /** Keys to write to chrome.storage.local (only the ones that change). */
  writes: Record<string, unknown>;
  pinsAdded: number;
  todosAdded: number;
  /** Already here, so kept as they are. */
  duplicates: number;
  /** Not shaped like a pin or todo, so left out. */
  skipped: number;
}

type Snapshot = Record<string, unknown>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
/** claude.ai chat ids are UUIDs; anything else would open some other claude.ai page. */
const CHAT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isPin(v: unknown): v is Pin {
  return (
    isObj(v) && str(v.id) && str(v.title) && num(v.messageIndex) && typeof v.textHash === 'string' &&
    (v.mode === 'api' || v.mode === 'dom') && typeof (v.excerpt ?? '') === 'string'
  );
}

function isTodo(v: unknown): v is Todo {
  return isObj(v) && str(v.id) && str(v.text) && typeof v.done === 'boolean' && isObj(v.source) && str(v.source.id);
}

/** Everything worth backing up, from a full chrome.storage.local snapshot. */
export function buildBackup(all: Snapshot, now = new Date()): Backup {
  const pins: Record<string, Pin[]> = {};
  const todos: Record<string, Todo[]> = {};
  for (const [k, v] of Object.entries(all)) {
    if (!Array.isArray(v) || !v.length) continue;
    if (k.startsWith(PIN_PREFIX)) pins[k.slice(PIN_PREFIX.length)] = v as Pin[];
    else if (k.startsWith(TODO_PREFIX)) todos[k.slice(TODO_PREFIX.length)] = v as Todo[];
  }
  const chats = isObj(all[CHATS_KEY]) ? (all[CHATS_KEY] as Record<string, ChatMeta>) : {};
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), chats, pins, todos };
}

/** Parse a backup file's text; throws an Error with a message fit to show the person. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a Supertools for Claude backup (it isn't JSON).");
  }
  if (!isObj(data) || (data.app !== BACKUP_APP && !OLD_BACKUP_APPS.includes(String(data.app)))) throw new Error("This file isn't a Supertools for Claude backup.");
  if (!num(data.version) || data.version > BACKUP_VERSION) {
    throw new Error('This backup is from a newer version of Supertools for Claude. Update the extension, then import it.');
  }
  return {
    app: BACKUP_APP,
    version: data.version,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    chats: isObj(data.chats) ? (data.chats as Record<string, ChatMeta>) : {},
    pins: isObj(data.pins) ? (data.pins as Record<string, Pin[]>) : {},
    todos: isObj(data.todos) ? (data.todos as Record<string, Todo[]>) : {},
  };
}

/** Merge a backup into what's stored now. Pure: returns the keys to write and what happened. */
export function mergeBackup(current: Snapshot, backup: Backup): MergeResult {
  const res: MergeResult = { writes: {}, pinsAdded: 0, todosAdded: 0, duplicates: 0, skipped: 0 };
  const chats = isObj(current[CHATS_KEY]) ? { ...(current[CHATS_KEY] as Record<string, ChatMeta>) } : {};
  let chatsChanged = false;

  const noteChat = (chatId: string, title: string, orgId?: string) => {
    if (chats[chatId]) return;
    const meta = isObj(backup.chats[chatId]) ? backup.chats[chatId] : undefined;
    chats[chatId] = {
      chatId,
      title: str(meta?.title) ? meta.title : title || 'Untitled chat',
      ...(str(meta?.orgId) ? { orgId: meta.orgId } : orgId ? { orgId } : {}),
      updatedAt: num(meta?.updatedAt) ? meta.updatedAt : Date.now(),
    };
    chatsChanged = true;
  };

  for (const [chatId, list] of Object.entries(backup.pins)) {
    if (!Array.isArray(list)) continue;
    if (!CHAT_ID.test(chatId)) { res.skipped += list.length; continue; }
    const key = PIN_PREFIX + chatId;
    const have = Array.isArray(current[key]) ? (current[key] as Pin[]) : [];
    const ids = new Set(have.map((p) => p.id));
    const fresh: Pin[] = [];
    for (const p of list) {
      if (!isPin(p)) { res.skipped++; continue; }
      if (ids.has(p.id)) { res.duplicates++; continue; }
      ids.add(p.id);
      if (p.note !== undefined && typeof p.note !== 'string') delete (p as { note?: unknown }).note;
      fresh.push({ ...p, chatId, chatTitle: str(p.chatTitle) ? p.chatTitle : 'Untitled chat', excerpt: p.excerpt ?? '', createdAt: num(p.createdAt) ? p.createdAt : Date.now() });
    }
    if (!fresh.length) continue;
    res.pinsAdded += fresh.length;
    res.writes[key] = [...have, ...fresh].sort((a, b) => a.messageIndex - b.messageIndex);
    noteChat(chatId, fresh[0].chatTitle, fresh[0].orgId);
  }

  for (const [chatId, list] of Object.entries(backup.todos)) {
    if (!Array.isArray(list)) continue;
    if (!CHAT_ID.test(chatId)) { res.skipped += list.length; continue; }
    const key = TODO_PREFIX + chatId;
    const have = Array.isArray(current[key]) ? (current[key] as Todo[]) : [];
    const ids = new Set(have.map((t) => t.id));
    const same = new Set(have.map((t) => `${t.source.id}|${t.text.toLowerCase()}`));
    const fresh: Todo[] = [];
    for (const t of list) {
      if (!isTodo(t)) { res.skipped++; continue; }
      const sig = `${t.source.id}|${t.text.toLowerCase()}`;
      if (ids.has(t.id) || same.has(sig)) { res.duplicates++; continue; }
      ids.add(t.id);
      same.add(sig);
      fresh.push({
        ...t,
        chatId,
        chatTitle: str(t.chatTitle) ? t.chatTitle : 'Untitled chat',
        createdAt: num(t.createdAt) ? t.createdAt : Date.now(),
        source: { ...t.source, title: typeof t.source.title === 'string' ? t.source.title : '' },
      });
    }
    if (!fresh.length) continue;
    res.todosAdded += fresh.length;
    res.writes[key] = [...have, ...fresh];
    noteChat(chatId, fresh[0].chatTitle);
  }

  if (chatsChanged) res.writes[CHATS_KEY] = chats;
  return res;
}

export function backupFileName(now = new Date()): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `supertools-backup-${d}.json`;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "Imported 3 pins and 2 todos. 4 were already here." */
export function describeMerge(r: MergeResult): string {
  const added = [r.pinsAdded && plural(r.pinsAdded, 'pin'), r.todosAdded && plural(r.todosAdded, 'todo')].filter(Boolean);
  let msg = added.length ? `Imported ${added.join(' and ')}.` : 'Nothing new to import.';
  if (r.duplicates) msg += ` ${r.duplicates} ${r.duplicates === 1 ? 'was' : 'were'} already here.`;
  if (r.skipped) msg += ` ${plural(r.skipped, 'item')} couldn't be read and ${r.skipped === 1 ? 'was' : 'were'} left out.`;
  return msg;
}

// ---------- reminder ----------

/** chrome.storage.local: when the last export was made (ms). */
export const LAST_BACKUP_KEY = 'lastBackup';
export const BACKUP_EVERY_DAYS = 30;
const DAY = 86_400_000;

/**
 * Time to export again? Yes when the last export is over BACKUP_EVERY_DAYS old, or there has
 * never been one and the oldest thing saved is. Nothing saved, nothing to remind about.
 */
export function backupDue(lastBackup: number | undefined, oldestSaved: number | undefined, now = Date.now()): boolean {
  if (oldestSaved === undefined) return false;
  const since = lastBackup ?? oldestSaved;
  return now - since > BACKUP_EVERY_DAYS * DAY;
}

export function lastBackupText(lastBackup: number | undefined, now = Date.now()): string {
  if (!lastBackup) return 'No backup yet.';
  const days = Math.floor((now - lastBackup) / DAY);
  return `Last backup: ${days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}.`;
}
