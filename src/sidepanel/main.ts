import { KEYS } from '../shared/keys';
import { DOM, URLS } from '../selectors';
import { extractActions } from '../shared/actions';
import { backupDue, backupFileName, buildBackup, describeMerge, LAST_BACKUP_KEY, lastBackupText, MAX_BACKUP_BYTES, mergeBackup, parseBackup } from '../shared/backup';
import { todoOrder, todosChecklist } from '../shared/checklist';
import { healthText, type HealthProblem } from '../shared/health';
import { DEFAULT_SETTINGS, getSettings, onSettingsChanged, setSetting, SETTING_LABELS, type Settings } from '../shared/settings';
import { STATUS_TEXT, type PinStatus } from '../shared/status';
import {
  addTodos,
  CHATS_KEY,
  getAllPins,
  getAllTodos,
  getChats,
  PIN_PREFIX,
  removePin,
  removeTodos,
  TODO_PREFIX,
  updatePin,
  updateTodo,
} from '../shared/storage';
import {
  JUMP_FAILURE_TEXT,
  type ChatMeta,
  type JumpResult,
  type JumpTarget,
  type PendingJump,
  type Pin,
  type PinStatusReport,
  type Todo,
  type ToContent,
  type ToPanel,
} from '../shared/types';
import { highlight, matchesAll, searchTerms, snippetFor, type Part } from '../shared/search';
import { chatIdFromUrl, formatDate, markdownToPlain } from '../shared/util';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tabPins = $<HTMLButtonElement>('tab-pins');
const tabTodos = $<HTMLButtonElement>('tab-todos');
const tabSettings = $<HTMLButtonElement>('tab-settings');
const search = $<HTMLInputElement>('search');
const list = $<HTMLElement>('list');
const statusEl = $<HTMLElement>('status');

type View = 'pins' | 'todos' | 'settings';

const ui = {
  view: 'pins' as View,
  settings: { ...DEFAULT_SETTINGS } as Settings,
  query: '',
  tab: undefined as chrome.tabs.Tab | undefined,
  pins: {} as Record<string, Pin[]>,
  todos: {} as Record<string, Todo[]>,
  chats: {} as Record<string, ChatMeta>,
  /** Per-pin message from the last failed jump. */
  flags: new Map<string, string>(),
  /** An inline editor is open: don't re-render under it. */
  editing: false,
  /** Live pin statuses (and page problems) reported by the open chat's tab. */
  status: { chatId: null as string | null, map: {} as Record<string, PinStatus>, health: [] as HealthProblem[] },
  /** When the last export was made. */
  lastBackup: undefined as number | undefined,
  /** Sections the user opened / closed, per view ("pins:<chatId>"). Unset = default. */
  expanded: new Map<string, boolean>(),
};

// ---------- data ----------

async function loadData(): Promise<void> {
  let got: Record<string, unknown>;
  [ui.pins, ui.todos, ui.chats, got] = await Promise.all([getAllPins(), getAllTodos(), getChats(), chrome.storage.local.get(LAST_BACKUP_KEY)]);
  const last = got[LAST_BACKUP_KEY];
  ui.lastBackup = typeof last === 'number' ? last : undefined;
}

/** When the oldest pin or todo was saved (undefined if there is none). */
function oldestSaved(): number | undefined {
  let oldest: number | undefined;
  for (const list of [...Object.values(ui.pins), ...Object.values(ui.todos)]) {
    for (const item of list) if (oldest === undefined || item.createdAt < oldest) oldest = item.createdAt;
  }
  return oldest;
}

const isBackupDue = () => backupDue(ui.lastBackup, oldestSaved());

async function loadTab(): Promise<void> {
  [ui.tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = ui.tab?.id;
  if (tabId === undefined || !currentChatId()) return;
  try {
    const rep = await chrome.tabs.sendMessage<ToContent, PinStatusReport>(tabId, { type: 'get-pin-status' });
    if (rep) ui.status = { chatId: rep.chatId, map: rep.statuses, health: rep.health ?? [] };
  } catch {
    /* content script not ready yet; it reports when it is */
  }
}

function statusOf(pin: Pin): PinStatus {
  return ui.status.chatId === pin.chatId ? (ui.status.map[pin.id] ?? 'unknown') : 'unknown';
}

const currentChatId = () => chatIdFromUrl(ui.tab?.url);

/** Plain text of each pin's whole answer, for search (worked out once per answer). */
const plainCache = new Map<string, { md: string; plain: string }>();
function plainOf(pin: Pin): string {
  const md = pin.markdown ?? '';
  const hit = plainCache.get(pin.id);
  if (hit && hit.md === md) return hit.plain;
  const plain = clean(markdownToPlain(md));
  plainCache.set(pin.id, { md, plain });
  return plain;
}

/** Text with the searched words marked. */
function marked(parts: Part[]): (Node | string)[] {
  return parts.map((p) => (p.hit ? el('mark', { textContent: p.text }) : p.text));
}

function chatTitleOf(chatId: string, fallback?: string): string {
  return ui.chats[chatId]?.title || fallback || 'Untitled chat';
}

// ---------- status line ----------

let statusTimer = 0;
function setStatus(text: string, kind: 'warn' | 'info' = 'warn', ms = 6000): void {
  statusEl.textContent = text;
  statusEl.className = kind;
  clearTimeout(statusTimer);
  if (text) statusTimer = window.setTimeout(() => (statusEl.textContent = ''), ms);
}

// ---------- navigation / jumps ----------

async function openInChat(chatId: string, msg: ToContent, pending: Omit<PendingJump, 'chatId' | 'ts'>): Promise<JumpResult | undefined> {
  const tab = ui.tab;
  if (tab?.id !== undefined && currentChatId() === chatId) {
    try {
      return await chrome.tabs.sendMessage<ToContent, JumpResult>(tab.id, msg);
    } catch {
      setStatus('Reload the claude.ai tab so Supertools can connect to it.');
      return undefined;
    }
  }
  // Another chat: remember the target, navigate, and let the content script jump once loaded.
  await chrome.storage.session.set({ pendingJump: { chatId, ts: Date.now(), ...pending } satisfies PendingJump });
  const url = URLS.chatUrl(chatId);
  if (tab?.id !== undefined && tab.url?.startsWith('https://claude.ai/')) await chrome.tabs.update(tab.id, { url });
  else await chrome.tabs.create({ url });
  setStatus('Opening chat…', 'info', 3000);
  return undefined;
}

async function openPin(pin: Pin): Promise<void> {
  const res = await openInChat(pin.chatId, { type: 'jump', pinId: pin.id }, { pinId: pin.id });
  if (res?.ok) ui.flags.delete(pin.id);
  else if (res) ui.flags.set(pin.id, JUMP_FAILURE_TEXT[res.reason]);
  render();
}

async function openTodoSource(todo: Todo): Promise<void> {
  const target: JumpTarget = { id: todo.source.id, mode: todo.source.mode, textHash: todo.source.textHash, text: todo.source.text };
  const res = await openInChat(todo.chatId, { type: 'jump-target', target }, { target });
  if (res && !res.ok) setStatus(JUMP_FAILURE_TEXT[res.reason]);
}

// ---------- pin actions ----------

async function copyMarkdown(pin: Pin): Promise<void> {
  try {
    await navigator.clipboard.writeText(pin.markdown ?? pin.excerpt);
    setStatus(pin.markdown ? 'Copied as Markdown' : 'Copied excerpt (full text unavailable)', 'info', 2500);
  } catch {
    setStatus('Copy failed — click inside the panel and try again.');
  }
}

/** In the open chat: review on the page. Elsewhere: add the suggested items directly. */
async function makeTodos(pin: Pin): Promise<void> {
  const tabId = ui.tab?.id;
  if (tabId !== undefined && currentChatId() === pin.chatId) {
    try {
      const opened = await chrome.tabs.sendMessage<ToContent, boolean>(tabId, { type: 'make-todos', pinId: pin.id });
      if (opened) return;
    } catch {
      /* fall through to direct add */
    }
  }
  const items = extractActions(pin.markdown ?? pin.excerpt).filter((i) => i.suggested);
  if (!items.length) return setStatus('No list items found in this response. Open the chat and use ☑ to add your own.', 'info');
  const now = Date.now();
  await addTodos(
    pin.chatId,
    items.map((it, i) => ({
      id: crypto.randomUUID(),
      chatId: pin.chatId,
      chatTitle: pin.chatTitle,
      text: it.text,
      note: it.note,
      done: false,
      createdAt: now + i,
      source: { id: pin.id, mode: pin.mode, textHash: pin.textHash, text: (pin.markdown ?? pin.excerpt).slice(0, 300), title: pin.title },
    })),
  );
  setStatus(`Added ${items.length} todo${items.length > 1 ? 's' : ''}`, 'info', 3000);
}

/** Swap a text node for an input; Enter / blur saves, Escape cancels. */
function inlineEdit(target: HTMLElement, value: string, label: string, save: (v: string) => Promise<void>): void {
  ui.editing = true;
  const input = document.createElement('input');
  input.className = 'rename-input';
  input.value = value;
  input.setAttribute('aria-label', label);
  target.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (ok: boolean) => {
    if (done) return;
    done = true;
    ui.editing = false;
    const v = input.value.trim();
    if (ok && v && v !== value) await save(v);
    else render();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void finish(true);
    if (e.key === 'Escape') void finish(false);
  });
  input.addEventListener('blur', () => void finish(true));
}

// ---------- rendering helpers ----------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Thin line icons in the style of claude.ai's own UI. */
const ICONS = {
  todos: '<path d="M4 6.5l1.5 1.5L8.5 5M4 15.5l1.5 1.5 3-3M12 7h8M12 16h8"/>',
  edit: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3zM14.5 7.5l3 3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  note: '<path d="M5 4h14v10l-6 6H5z"/><path d="M13 20v-6h6M8.5 9h7M8.5 12.5h4"/>',
};
type IconName = keyof typeof ICONS;

function icon(name: IconName, size = 16): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

/** Old pins may carry claude.ai's hidden screen-reader label ("Claude responded: …"). */
function clean(text: string): string {
  let t = text;
  for (const re of DOM.hiddenPrefixes) t = t.replace(re, '');
  return t;
}

function actionBtn(label: string, iconName: IconName, onClick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', title: label, innerHTML: icon(iconName) });
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function empty(text: string): HTMLElement {
  return el('div', { className: 'empty', textContent: text });
}

/**
 * One collapsible section per chat. The open chat comes first and starts expanded; others
 * start collapsed (all expand while searching). Remembers what the user toggles.
 */
function section(view: 'pins' | 'todos', chatId: string, title: string, count: string, body: HTMLElement, flag?: string): HTMLElement {
  const key = `${view}:${chatId}`;
  const isCurrent = chatId === currentChatId();
  const open = ui.query.trim() ? true : (ui.expanded.get(key) ?? isCurrent);
  const details = el('details', { className: isCurrent ? 'group current' : 'group' });
  details.open = open;
  const summary = el(
    'summary',
    {},
    el('span', { className: 'chev', innerHTML: icon('chevron', 14) }),
    el('span', { className: 'gtitle', textContent: title }),
  );
  if (isCurrent) summary.append(el('span', { className: 'here', textContent: 'This chat' }));
  if (flag) summary.append(el('span', { className: 'flag', textContent: flag }));
  summary.append(el('span', { className: 'count', textContent: count }));
  details.append(summary, body);
  details.addEventListener('toggle', () => ui.expanded.set(key, details.open));
  return details;
}

/** Chats ordered: open chat first, then most recent activity. */
function orderChats(ids: string[], latest: (id: string) => number): string[] {
  const cur = currentChatId();
  return [...ids].sort((a, b) => (a === cur ? -1 : b === cur ? 1 : latest(b) - latest(a)));
}

// ---------- Pins view ----------

/** Edit a pin's note in place: a small text box; empty removes the note. */
function noteEdit(target: HTMLElement, pin: Pin): void {
  ui.editing = true;
  const box = document.createElement('textarea');
  box.className = 'note-input';
  box.value = pin.note ?? '';
  box.maxLength = 1000;
  box.rows = 2;
  box.placeholder = 'Why this answer matters, what to do with it…';
  box.setAttribute('aria-label', 'Note on this pin');
  const fit = () => {
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + 2}px`;
  };
  box.addEventListener('input', fit);
  target.replaceWith(box);
  fit();
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
  let done = false;
  const finish = async (ok: boolean) => {
    if (done) return;
    done = true;
    ui.editing = false;
    const v = box.value.trim();
    if (ok && v !== (pin.note ?? '')) await updatePin(pin.chatId, pin.id, { note: v || undefined });
    else render();
  };
  box.addEventListener('keydown', (e) => {
    // Enter saves; Shift+Enter starts a new line.
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void finish(true);
    }
    if (e.key === 'Escape') void finish(false);
  });
  box.addEventListener('blur', () => void finish(true));
}

function pinItem(pin: Pin, terms: string[]): HTMLLIElement {
  const li = el('li', { className: 'pin' });
  const shownTitle = clean(pin.title);
  const title = el('button', { className: 'title', type: 'button', title: 'Jump to this response' }, ...marked(highlight(shownTitle, terms)));
  title.addEventListener('click', () => void openPin(pin));

  // The note sits under the title; click it to edit. Without one, "Add note" in the actions.
  const note = pin.note
    ? el('button', { className: 'pnote', type: 'button', title: 'Edit note' }, ...marked(highlight(pin.note, terms)))
    : null;
  const editNote = () => {
    if (note) return noteEdit(note, pin);
    const slot = el('div', { className: 'pnote' });
    title.after(slot);
    noteEdit(slot, pin);
  };
  note?.addEventListener('click', editNote);

  const actions = el(
    'div',
    { className: 'actions' },
    actionBtn(pin.note ? 'Edit note' : 'Add note', 'note', editNote),
    actionBtn('Make todos', 'todos', () => void makeTodos(pin)),
    actionBtn('Rename', 'edit', () =>
      inlineEdit(title, shownTitle, 'Pin title', (v) => updatePin(pin.chatId, pin.id, { title: v, customTitle: true })),
    ),
    actionBtn('Copy as Markdown', 'copy', () => void copyMarkdown(pin)),
    actionBtn('Unpin', 'close', () => void removePin(pin.chatId, pin.id).then(() => ui.flags.delete(pin.id))),
  );

  const meta = el('div', { className: 'meta' }, `Pinned ${formatDate(pin.createdAt)}`);
  const st = statusOf(pin);
  const stale = st === 'other-branch' || st === 'missing';
  const flag = stale ? STATUS_TEXT[st] : ui.flags.get(pin.id);
  if (flag) meta.append(el('span', { className: 'flag', textContent: flag }));
  if (stale) li.classList.add('stale');

  // While searching, a word found only deep in the answer shows a snippet around it instead.
  const excerptText = clean(pin.excerpt);
  const snippet = terms.length ? snippetFor(plainOf(pin), `${shownTitle}\n${pin.note ?? ''}\n${excerptText}`, terms) : null;
  const excerpt = el('div', { className: snippet ? 'excerpt snippet' : 'excerpt' }, ...marked(snippet ?? highlight(excerptText, terms)));

  li.append(title, actions);
  if (note) li.append(note);
  li.append(excerpt, meta);
  return li;
}

function renderPins(q: string): void {
  const terms = searchTerms(q);
  const groups = Object.entries(ui.pins)
    .map(([chatId, pins]) => ({
      chatId,
      pins: pins.filter((p) => matchesAll([clean(p.title), p.note, clean(p.excerpt), plainOf(p), chatTitleOf(chatId, p.chatTitle)], terms)),
    }))
    .filter((g) => g.pins.length);
  const byId = new Map(groups.map((g) => [g.chatId, g]));
  const ids = orderChats([...byId.keys()], (id) => Math.max(...byId.get(id)!.pins.map((p) => p.createdAt)));

  const cur = currentChatId();
  const nodes: HTMLElement[] = [];
  if (cur && !byId.has(cur) && !q) {
    nodes.push(empty(`No pins in this chat yet. Click 📌 under a response, or press ${KEYS.pin}.`));
  }
  for (const chatId of ids) {
    const { pins } = byId.get(chatId)!;
    const sorted = [...pins].sort((a, b) => a.messageIndex - b.messageIndex);
    const body = el('ul', {}, ...sorted.map((p) => pinItem(p, terms)));
    nodes.push(
      section('pins', chatId, chatTitleOf(chatId, pins[0].chatTitle), String(pins.length), body, ui.chats[chatId]?.unavailable ? 'chat unavailable' : undefined),
    );
  }
  if (!ids.length && (q || !cur)) nodes.push(empty(q ? 'No pins match your search.' : 'No pins yet. Open a chat on claude.ai and click 📌 under a response.'));
  list.replaceChildren(...nodes);
}

// ---------- Todos view ----------

function todoItem(todo: Todo, terms: string[]): HTMLLIElement {
  const li = el('li', { className: todo.done ? 'todo done' : 'todo' });
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = todo.done;
  cb.setAttribute('aria-label', 'Done');
  cb.addEventListener('change', () => void updateTodo(todo.chatId, todo.id, { done: cb.checked }));

  const text = el('span', { className: 'ttext' }, ...marked(highlight(todo.text, terms)));
  const body = el('div', { className: 'tbody' }, text);
  if (todo.note) body.append(el('span', { className: 'tnote' }, ...marked(highlight(todo.note, terms))));
  const src = el('button', { className: 'tsrc', type: 'button', textContent: `↗ ${clean(todo.source.title)}`, title: 'Jump to the response this came from' });
  src.addEventListener('click', () => void openTodoSource(todo));
  body.append(src);

  const actions = el(
    'div',
    { className: 'actions' },
    actionBtn('Edit', 'edit', () => inlineEdit(text, todo.text, 'Todo text', (v) => updateTodo(todo.chatId, todo.id, { text: v }))),
    actionBtn('Delete', 'trash', () => void removeTodos(todo.chatId, [todo.id])),
  );
  li.append(cb, body, actions);
  return li;
}

function renderTodos(q: string): void {
  const terms = searchTerms(q);
  const groups = Object.entries(ui.todos)
    .map(([chatId, todos]) => ({
      chatId,
      todos: todos.filter((t) => matchesAll([t.text, t.note, clean(t.source.title), chatTitleOf(chatId, t.chatTitle)], terms)),
    }))
    .filter((g) => g.todos.length);
  const byId = new Map(groups.map((g) => [g.chatId, g]));
  const ids = orderChats([...byId.keys()], (id) => Math.max(...byId.get(id)!.todos.map((t) => t.createdAt)));

  const nodes: HTMLElement[] = [];
  for (const chatId of ids) {
    const { todos } = byId.get(chatId)!;
    // Open first (in the order they were added), done at the bottom.
    const sorted = [...todos].sort(todoOrder);
    const doneCount = todos.filter((t) => t.done).length;
    const title = chatTitleOf(chatId, todos[0].chatTitle);
    const foot = el('div', { className: 'todo-foot' }, linkBtn('Copy as checklist', () => void copyChecklist([{ title, todos }])));
    if (doneCount) foot.append(linkBtn(`Clear ${doneCount} done`, () => void removeTodos(chatId, todos.filter((t) => t.done).map((t) => t.id))));
    const body = el('div', {}, el('ul', {}, ...sorted.map((t) => todoItem(t, terms))), foot);
    nodes.push(section('todos', chatId, title, `${doneCount}/${todos.length}`, body));
  }
  if (ids.length > 1) {
    const all = ids.map((id) => ({ title: chatTitleOf(id, byId.get(id)!.todos[0].chatTitle), todos: byId.get(id)!.todos }));
    const n = all.reduce((sum, g) => sum + g.todos.length, 0);
    nodes.unshift(el('div', { className: 'list-tools' }, linkBtn(q ? `Copy ${n} shown as a checklist` : 'Copy all as a checklist', () => void copyChecklist(all))));
  }
  if (!ids.length) {
    nodes.push(empty(q ? 'No todos match your search.' : 'No todos yet. Click ☑ under a response to turn its lists and tables into todos.'));
  }
  list.replaceChildren(...nodes);
}

/** A small text button (under a chat's todos, above the list). */
function linkBtn(text: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { className: 'link-btn', type: 'button', textContent: text });
  b.addEventListener('click', onClick);
  return b;
}

async function copyChecklist(groups: { title: string; todos: Todo[] }[]): Promise<void> {
  const n = groups.reduce((sum, g) => sum + g.todos.length, 0);
  try {
    await navigator.clipboard.writeText(todosChecklist(groups));
    setStatus(`Copied ${n} todo${n === 1 ? '' : 's'} as a Markdown checklist.`, 'info', 3500);
  } catch {
    setStatus("Couldn't copy to the clipboard. Try again.");
  }
}

/** A note at the top of the list when the open chat's page couldn't be read properly. */
function healthNote(): HTMLElement | null {
  const cur = currentChatId();
  const problem = cur && ui.status.chatId === cur ? ui.status.health[0] : undefined;
  return problem ? el('div', { className: 'health', role: 'alert', textContent: healthText(problem, KEYS.pin) }) : null;
}

// ---------- Settings view ----------

// ---------- backup ----------

async function exportBackup(): Promise<void> {
  const backup = buildBackup(await chrome.storage.local.get(null));
  const pins = Object.values(backup.pins).reduce((n, l) => n + l.length, 0);
  const todos = Object.values(backup.todos).reduce((n, l) => n + l.length, 0);
  if (!pins && !todos) {
    setStatus('Nothing to export yet: pin an answer or save some todos first.', 'info');
    return;
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const a = el('a', { href: url, download: backupFileName() });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  await chrome.storage.local.set({ [LAST_BACKUP_KEY]: Date.now() });
  setStatus(`Exported ${pins} pin${pins === 1 ? '' : 's'} and ${todos} todo${todos === 1 ? '' : 's'}.`, 'info');
}

async function importBackup(file: File): Promise<void> {
  if (file.size > MAX_BACKUP_BYTES) {
    setStatus("This file is too big to be a Supertools for Claude backup.");
    return;
  }
  try {
    const backup = parseBackup(await file.text());
    const result = mergeBackup(await chrome.storage.local.get(null), backup);
    if (Object.keys(result.writes).length) await chrome.storage.local.set(result.writes);
    setStatus(describeMerge(result), 'info', 9000);
  } catch (e) {
    setStatus(e instanceof Error ? e.message : "This backup couldn't be imported.");
  }
}

function backupRow(): HTMLElement {
  const file: HTMLInputElement = document.createElement('input');
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.hidden = true;
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    if (f) void importBackup(f);
    file.value = '';
  });
  const exp = el('button', { type: 'button', className: 'btn', textContent: 'Export' });
  exp.addEventListener('click', () => void exportBackup());
  const imp = el('button', { type: 'button', className: 'btn', textContent: 'Import' });
  imp.addEventListener('click', () => file.click());
  const due = isBackupDue();
  const last = el('span', { className: due ? 'hint due' : 'hint', textContent: lastBackupText(ui.lastBackup) });
  if (due) last.append(' Everything is saved only in this browser, so export a copy now and then.');
  return el(
    'div',
    { className: 'backup' },
    el('span', { className: 'hint', textContent: 'Save all pins and todos to a file, or add them back from one. Importing keeps what is already here.' }),
    last,
    el('div', { className: 'btns' }, exp, imp, file),
  );
}

function renderSettings(): void {
  const rows = SETTING_LABELS.map(({ key, label, hint }) => {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = ui.settings[key];
    input.setAttribute('role', 'switch');
    input.addEventListener('change', () => void setSetting(key, input.checked));
    const row = el('label', { className: 'setting' }, el('span', { className: 'name', textContent: label }), input);
    if (hint) row.append(el('span', { className: 'hint', textContent: hint }));
    return row;
  });
  list.replaceChildren(
    el(
      'div',
      { className: 'settings' },
      el('h2', { textContent: 'Show on claude.ai' }),
      ...rows,
      el('h2', { textContent: 'Backup' }),
      backupRow(),
      el('p', { className: 'about', textContent: 'Pins, todos and settings stay in this browser. Shortcuts can be changed at chrome://extensions/shortcuts.' }),
    ),
  );
}

// ---------- render ----------

function render(): void {
  if (ui.editing) return; // don't clobber an open inline editor
  tabPins.setAttribute('aria-selected', String(ui.view === 'pins'));
  tabTodos.setAttribute('aria-selected', String(ui.view === 'todos'));
  tabSettings.setAttribute('aria-pressed', String(ui.view === 'settings'));
  const due = isBackupDue();
  tabSettings.classList.toggle('nudge', due);
  tabSettings.title = tabSettings.ariaLabel = due ? 'Settings (time to back up your pins and todos)' : 'Settings';
  (search.parentElement as HTMLElement).hidden = ui.view === 'settings';
  search.placeholder = ui.view === 'todos' ? 'Search todos' : 'Search pins, notes and answers';
  const q = ui.query.trim().toLowerCase();
  if (ui.view === 'settings') renderSettings();
  else if (ui.view === 'todos') renderTodos(q);
  else renderPins(q);
  const note = ui.view === 'settings' ? null : healthNote();
  if (note) list.prepend(note);
}

// ---------- wiring ----------

let lastListView: 'pins' | 'todos' = 'pins';
const show = (v: View) => {
  if (v !== 'settings') lastListView = v;
  ui.view = v;
  render();
};
tabPins.addEventListener('click', () => show('pins'));
tabTodos.addEventListener('click', () => show('todos'));
tabSettings.addEventListener('click', () => show(ui.view === 'settings' ? lastListView : 'settings'));
search.addEventListener('input', () => ((ui.query = search.value), render()));

onSettingsChanged((s) => {
  ui.settings = s;
  if (ui.view === 'settings') render();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (Object.keys(changes).some((k) => k.startsWith(PIN_PREFIX) || k.startsWith(TODO_PREFIX) || k === CHATS_KEY || k === LAST_BACKUP_KEY)) {
    void loadData().then(render);
  }
});

const refreshTab = () => void loadTab().then(render);

// The open chat's tab reports pin statuses whenever its conversation data changes.
chrome.runtime.onMessage.addListener((msg: PinStatusReport, sender) => {
  if (msg?.type !== 'pin-status' || sender.tab?.id !== ui.tab?.id) return;
  ui.status = { chatId: msg.chatId, map: msg.statuses, health: msg.health ?? [] };
  render();
});
chrome.tabs.onActivated.addListener(refreshTab);
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (tab.active && (info.url || info.status === 'complete')) refreshTab();
});
chrome.windows.onFocusChanged.addListener(refreshTab);

// Let the background know this panel is open (for Alt+Shift+P toggle).
void chrome.windows.getCurrent().then((w) => {
  const port = chrome.runtime.connect({ name: `sidepanel:${w.id}` });
  port.onMessage.addListener((msg: ToPanel) => {
    if (msg.type === 'close') window.close();
  });
});

void Promise.all([loadData(), loadTab(), getSettings().then((s) => (ui.settings = s))]).then(render);
