// Isolated-world content script: owns per-tab state, maps API messages to DOM responses,
// draws the pin UI, and performs jumps.

import { API, DOM, URLS } from '../selectors';
import { FROM_CONTENT, FROM_MAIN, type MainEvent } from '../shared/bridge';
import {
  branchPath,
  fetchConversation,
  parseConversation,
  resolveOrgId,
  type ApiMessage,
  type Conversation,
} from '../shared/conversation';
import { addTodos, getChatPins, PIN_PREFIX, removePin, renameChatInPins, replacePin, savePin, upsertChat } from '../shared/storage';
import { DEFAULT_SETTINGS, getSettings, onSettingsChanged, type Settings } from '../shared/settings';
import { pinStatus, STATUS_TEXT, type PinStatus } from '../shared/status';
import {
  JUMP_FAILURE_TEXT,
  type JumpResult,
  type JumpTarget,
  type PendingJump,
  type Pin,
  type PinStatusReport,
  type ToBackground,
  type ToContent,
} from '../shared/types';
import { contextWindowFor, estimateTokens, parseUsage, usageToWarn, USAGE_WARNED_KEY, usageWarning, warnId, type UsageWindow } from '../shared/usage';
import { chatIdFromPath, excerptOf, formatDate, markdownToPlain, sleep, textHash, titleFromMarkdown, titleFromText } from '../shared/util';
import { syncActionButtons } from './actionButton';
import { TodoReview } from './todoReview';
import { extractActions } from '../shared/actions';
import { Gauge, MarkerTrack, type Marker } from './extras';
import { applyFolds, emptyFold, expand, FoldHandles, isFolded, loadFold, onFoldedActivate, saveFold, toggleAll, toggleOne, type FoldState } from './fold';
import { estimateY, scrollTopFor, type Anchor } from './jumpmath';
import { cleanDomText, mapDomToApi, textsMatch } from './mapping';
import { Overlay } from './overlay';
import { isFoldAllKey, isTodosKey } from '../shared/keys';
import { HEALTH_GRACE_MS, healthProblems, type HealthProblem } from '../shared/health';

interface MsgInfo {
  /** Message UUID when mapped to the API, else "dom:<hash>". */
  id: string;
  mode: 'api' | 'dom';
  /** API index, or position among rendered responses. */
  index: number;
  domHash: string;
  domText: string;
  markdown?: string;
}

interface Entry {
  el: Element;
  info: MsgInfo;
}

const state = {
  chatId: null as string | null,
  orgId: undefined as string | undefined,
  conv: null as Conversation | null,
  branch: [] as ApiMessage[],
  /** Message uuid → position on the shown branch (human and assistant messages both count). */
  branchPos: new Map<string, number>(),
  /** pending: waiting for API data; api: have it; dom: gave up on the API for this chat. */
  mode: 'pending' as 'pending' | 'api' | 'dom',
  pins: [] as Pin[],
  entries: [] as Entry[],
  streaming: false,
  convVersion: 0,
  usage: [] as UsageWindow[],
  usageAt: 0,
  /** Problems that have lasted past the grace period (reported to the side panel). */
  health: [] as HealthProblem[],
};

const overlay = new Overlay({
  onToggle: (el) => guarded('pin this response', () => togglePin(el)),
  onBarJump: (id) => void jumpWithToast(id),
  onBarUnpin: (id) =>
    guarded('unpin', async () => {
      if (!state.chatId) return;
      await removePin(state.chatId, id);
      overlay.toast('Unpinned');
    }),
});
let settings: Settings = { ...DEFAULT_SETTINGS };
const track = new MarkerTrack(overlay, (id) => void jumpWithToast(id));
const gauge = new Gauge(overlay);
const review = new TodoReview(overlay);

// ---------- collapsed responses ----------

const handles = new FoldHandles(overlay);
let fold: FoldState = emptyFold();
let foldChat: string | null = null;

const isLatest = (e: Entry) => e === state.entries[state.entries.length - 1];
const foldedEntry = (e: Entry) => settings.foldButtons && isFolded(fold, e.info.id, isLatest(e));

const titleCache = new WeakMap<Element, { key: string; title: string }>();

function foldTitle(e: Entry): string {
  const pin = pinFor(e.info);
  if (pin) return pin.title;
  // The opening sentence says more than a section heading ("This week") would.
  const key = `${e.info.id}|${e.info.domHash}`;
  const hit = titleCache.get(e.el);
  if (hit?.key === key) return hit.title;
  const title = titleFromText(e.info.markdown ? markdownToPlain(e.info.markdown) : e.info.domText);
  titleCache.set(e.el, { key, title });
  return title;
}

function setFold(next: FoldState): void {
  fold = next;
  if (state.chatId) void saveFold(state.chatId, fold);
  renderPinned();
  updateGauge();
}

function toggleFold(el: Element): void {
  const e = entryFor(el);
  if (!e) return;
  const wasFolded = foldedEntry(e);
  setFold(toggleOne(fold, e.info.id, isLatest(e)));
  // Collapsing from the row at the bottom of a long answer: keep the summary line in view.
  if (!wasFolded && el.getBoundingClientRect().top < foldTopLimit()) el.scrollIntoView({ block: 'center' });
}

function toggleFoldAll(): void {
  if (!state.chatId || !settings.foldButtons) return;
  const anchor = entryNearestCenter();
  setFold(toggleAll(fold));
  overlay.toast(fold.all ? 'Responses collapsed — click one to open it' : 'All responses expanded', 2000);
  anchor?.el.scrollIntoView({ block: 'center' });
}

/** Open a collapsed response (before jumping to it). */
function unfold(el: Element): void {
  const e = entryFor(el);
  if (e && foldedEntry(e)) setFold(expand(fold, e.info.id, isLatest(e)));
}

onFoldedActivate((el) => unfold(el));
window.addEventListener(
  'keydown',
  (e) => {
    if (!isFoldAllKey(e) || !state.chatId || !settings.foldButtons) return;
    e.preventDefault();
    e.stopPropagation();
    toggleFoldAll();
  },
  true,
);
window.addEventListener(
  'keydown',
  (e) => {
    if (!isTodosKey(e) || !state.chatId) return;
    e.preventDefault();
    e.stopPropagation();
    refreshEntries();
    const entry = entryNearestCenter();
    if (entry) guarded('make todos', () => openTodoReview(entry.el));
    else overlay.toast('No response in view to make todos from');
  },
  true,
);

// ---------- DOM helpers ----------

let activeSelector = DOM.assistantMessage[0];

function assistantEls(): Element[] {
  for (const sel of DOM.assistantMessage) {
    const els = Array.from(document.querySelectorAll(sel));
    if (els.length) {
      activeSelector = sel;
      // Drop nested matches so one response counts once (walk up instead of comparing every
      // pair: that was 40,000 checks on each refresh of a 200-message chat).
      const set = new Set(els);
      return els.filter((el) => {
        for (let a = el.parentElement; a; a = a.parentElement) if (set.has(a)) return false;
        return true;
      });
    }
  }
  return [];
}

const isStreamingEl = (el: Element) => el.getAttribute(DOM.streamingAttr) === 'true';

/**
 * Each response's text, read once and kept until the response changes. Reading innerText
 * makes the browser lay the page out, so re-reading every response on every page change
 * (each pause while typing, in a 200-message chat) made typing lag. Collapsed responses keep
 * their last-read text, since their innerText is empty.
 */
const textCache = new WeakMap<Element, string>();
/** textHash of the cached text, kept alongside it. */
const hashCache = new WeakMap<Element, string>();
/** Responses whose content changed since their text was last read. */
const textDirty = new WeakSet<Element>();

function domTextOf(el: Element): string {
  const cached = textCache.get(el);
  if (cached !== undefined && (!textDirty.has(el) || el.hasAttribute('data-claude-pins-fold'))) return cached;
  textDirty.delete(el);
  let text: string | undefined;
  for (const sel of DOM.assistantBody) {
    const body = el.matches(sel) ? el : el.querySelector(sel);
    if (body) {
      text = cleanDomText((body as HTMLElement).innerText ?? body.textContent ?? '');
      break;
    }
  }
  text ??= cleanDomText((el as HTMLElement).innerText ?? el.textContent ?? '');
  textCache.set(el, text);
  hashCache.set(el, textHash(text));
  return text;
}

function domHashOf(el: Element, text: string): string {
  return hashCache.get(el) ?? textHash(text);
}

function scrollerFor(el: Element): Element {
  let cur = el.parentElement;
  while (cur && cur !== document.body) {
    const oy = getComputedStyle(cur).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 4) return cur;
    cur = cur.parentElement;
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Ask claude.ai to draw the real action row of responses that only have its stand-in, as it
 * does when the pointer comes over one, so every response gets our buttons. A pointer event
 * rather than focus, which would pull the cursor out of the reply box. Once per stand-in.
 */
const askedToDraw = new WeakMap<Element, number>();
function drawActionRows(els: Element[]): void {
  for (const el of els) askToDraw(el.querySelector(DOM.deferredActions));
}
/** A row just drawn may not listen yet: ask again a few times until the stand-in is replaced. */
function askToDraw(standIn: Element | null): void {
  if (!standIn?.isConnected || !standIn.matches(DOM.deferredActions)) return;
  const tries = askedToDraw.get(standIn) ?? 0;
  if (tries >= 4) return;
  askedToDraw.set(standIn, tries + 1);
  (standIn.querySelector('button') ?? standIn).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true }));
  setTimeout(() => askToDraw(standIn), 400 * (tries + 1));
}

// ---------- mapping ----------

function refreshEntries(): void {
  const els = assistantEls().filter((el) => !isStreamingEl(el));
  // While a response streams, the newest one may not carry the attribute yet: hold it back.
  if (state.streaming && els.length && !document.querySelector(`[${DOM.streamingAttr}]`)) els.pop();

  const domTexts = els.map(domTextOf);
  const apiMsgs = state.conv ? state.branch.filter((m) => m.sender === 'assistant') : [];
  let mapping: (number | null)[] = els.map(() => null);
  if (apiMsgs.length) {
    // Drawn messages carry their own id: use it. Text matching is only for those that don't
    // (older claude.ai markup), since only some messages are drawn and counting can't line them up.
    const byId = new Map(apiMsgs.map((m, j) => [m.uuid, j]));
    const ids = els.map((el) => byId.get(el.closest(`[${DOM.messageIdAttr}]`)?.getAttribute(DOM.messageIdAttr) ?? ''));
    mapping = ids.some((j) => j !== undefined)
      ? ids.map((j) => j ?? null)
      : mapDomToApi(domTexts, apiMsgs.map((m) => m.text));
  }

  drawActionRows(els);
  state.entries = els.map((el, i) => {
    const domText = domTexts[i];
    const domHash = domHashOf(el, domText);
    const j = mapping[i];
    const msg = j !== null ? apiMsgs[j] : undefined;
    const info: MsgInfo = msg
      ? { id: msg.uuid, mode: 'api', index: msg.index, domHash, domText, markdown: msg.text }
      : { id: `dom:${domHash}`, mode: 'dom', index: i, domHash, domText };
    return { el, info };
  });
  renderPinned();
}

/** Where the chat column is, for the pinned bar: below the chat header, centred on the messages. */
let scroller: Element | null = null;
/**
 * Bottom edge of whatever is pinned over the top of the chat (claude.ai's title / Share row).
 * Found from layout rather than a selector: probe a few points just inside the top of the
 * chat area and take the bottom of any sticky / fixed / absolute, wide, short ancestor.
 */
function headerBottom(r: DOMRect): number {
  let top = Math.max(r.top, 0);
  const isHeaderLike = (el: Element): DOMRect | null => {
    const pos = getComputedStyle(el).position;
    if (pos !== 'sticky' && pos !== 'fixed' && pos !== 'absolute') return null;
    const hr = el.getBoundingClientRect();
    if (hr.height < 20 || hr.height > 160 || hr.width < r.width * 0.5) return null;
    return hr;
  };
  for (let pass = 0; pass < 3; pass++) {
    const before = top;
    for (const x of [r.left + r.width / 2, r.left + 48, r.right - 64]) {
      for (const hit of document.elementsFromPoint(x, top + 4)) {
        if (hit.id === 'claude-pins-overlay') continue;
        for (let a: Element | null = hit; a && a !== document.documentElement; a = a.parentElement) {
          const hr = isHeaderLike(a);
          if (hr && hr.top <= top + 8 && hr.bottom > top) {
            top = hr.bottom;
            break;
          }
        }
      }
    }
    // Selector hint as a second source (cheap, and right if claude.ai uses <header>).
    for (const h of document.querySelectorAll(DOM.chatHeader)) {
      const hr = h.getBoundingClientRect();
      if (hr.height && hr.height < 160 && hr.top <= top + 8 && hr.bottom > top && hr.right > r.left && hr.left < r.right) top = hr.bottom;
    }
    if (top === before) break; // stacked bars: repeat until nothing new sits at the edge
  }
  return top;
}

/** The chat's scroll area (cached until it leaves the DOM). */
function chatScroller(): Element | null {
  if (!scroller?.isConnected) {
    const first = state.entries[0]?.el ?? assistantEls()[0];
    if (!first) return null;
    scroller = scrollerFor(first);
  }
  return scroller;
}

const isWhole = (el: Element) => el === document.scrollingElement || el === document.documentElement;

function scrollerRect(): DOMRect | null {
  const sc = chatScroller();
  if (!sc) return null;
  const r = isWhole(sc) ? new DOMRect(0, 0, innerWidth, innerHeight) : sc.getBoundingClientRect();
  return r.width ? r : null;
}

let headerCache = { at: 0, key: '', top: 0 };
function barFrame(): { top: number; left: number; width: number } | null {
  const r = scrollerRect();
  if (!r) return null;
  // Layout probing is cheap but not free: reuse it while the chat area hasn't moved.
  const key = `${r.top}|${r.left}|${r.width}`;
  if (key !== headerCache.key || Date.now() - headerCache.at > 1000) {
    headerCache = { at: Date.now(), key, top: headerBottom(r) };
  }
  const width = Math.max(240, Math.min(r.width - 32, 880));
  return { top: headerCache.top + 8, left: r.left + (r.width - width) / 2, width };
}

/**
 * The row for branch position `pos` in claude.ai's list of messages: the message itself when
 * it's drawn, otherwise the blank spacer standing in for it (same place, same height). Null
 * when the page has no such list.
 */
function rowAt(pos: number): Element | null {
  const list = document.querySelector(DOM.transcriptRows);
  if (!list) return null;
  const rows = list.children;
  // Line positions up with any drawn row, which carries its own position.
  let offset = 0;
  for (let k = 0; k < rows.length; k++) {
    const at = rows[k].getAttribute(DOM.rowIndexAttr);
    if (at !== null) {
      offset = k - Number(at);
      break;
    }
  }
  return rows[pos + offset] ?? null;
}

function pinFor(info: MsgInfo): Pin | undefined {
  return state.pins.find((p) => p.id === info.id) ?? state.pins.find((p) => p.textHash === info.domHash);
}

function statuses(): Record<string, PinStatus> {
  const out: Record<string, PinStatus> = {};
  for (const p of state.pins) out[p.id] = pinStatus(p, state.conv, state.branchPos);
  return out;
}

/** Where each findable pin sits along the scrollbar, 0…1. */
function markers(status: Record<string, PinStatus>): Marker[] {
  const sc = chatScroller();
  if (!sc || !state.pins.length) return [];
  const height = sc.scrollHeight;
  if (!height) return [];
  const originTop = isWhole(sc) ? 0 : sc.getBoundingClientRect().top;
  let anchors: Anchor[] | null = null;
  const out: Marker[] = [];
  for (const p of state.pins) {
    if (status[p.id] === 'other-branch' || status[p.id] === 'missing') continue;
    let y: number | null = null;
    const el = findPinned(p);
    const pos = p.mode === 'api' ? state.branchPos.get(p.id) : undefined;
    const row = el ?? (pos !== undefined ? rowAt(pos) : null);
    if (row) y = row.getBoundingClientRect().top - originTop + sc.scrollTop;
    else if (pos !== undefined) {
      anchors ??= anchorsIn(sc);
      y = estimateY(anchors, pos);
    }
    if (y !== null) out.push({ id: p.id, title: p.title, frac: Math.min(1, Math.max(0, y / height)) });
  }
  return out.sort((a, b) => a.frac - b.frac);
}

let lastBadge = -1;
let lastReport = '';
function report(status: Record<string, PinStatus>): void {
  const count = state.chatId && settings.badge ? state.pins.length : 0;
  if (count !== lastBadge) {
    lastBadge = count;
    chrome.runtime.sendMessage({ type: 'badge', count } satisfies ToBackground).catch(() => undefined);
  }
  const msg: PinStatusReport = { type: 'pin-status', chatId: state.chatId, statuses: status, health: state.health };
  const key = JSON.stringify(msg);
  if (key !== lastReport) {
    lastReport = key;
    chrome.runtime.sendMessage(msg).catch(() => undefined);
  }
}

function renderPinned(): void {
  if (
    applyFolds(
      state.chatId && foldChat === state.chatId
        ? state.entries.map((e) => {
            const folded = foldedEntry(e);
            // Only collapsed lines show a title; working it out for every response was costly.
            return { el: e.el, folded, title: folded ? foldTitle(e) : '', pinned: !!pinFor(e.info) };
          })
        : [],
    )
  ) {
    overlay.requestLayout();
  }
  handles.set(
    settings.foldButtons && state.chatId ? state.entries.filter((e) => !foldedEntry(e)).map((e) => e.el) : [],
    (el) => toggleFold(el),
    foldTopLimit,
  );
  overlay.setPinned(state.entries.filter((e) => pinFor(e.info)).map((e) => e.el));
  const placed = syncActionButtons(
    state.chatId ? state.entries.map((e) => ({ el: e.el, pinned: !!pinFor(e.info), folded: foldedEntry(e) })) : null,
    activeSelector,
    {
      onPin: settings.actionButton ? (el) => guarded('pin this response', () => togglePin(el)) : null,
      onTodos: settings.todoButton ? (el) => guarded('make todos', () => openTodoReview(el)) : null,
      onFold: settings.foldButtons ? (el) => toggleFold(el) : null,
    },
  );
  const status = statuses();
  const items = [...state.pins]
    .sort((a, b) => b.messageIndex - a.messageIndex)
    .map((p) => {
      const st = status[p.id];
      const note = st === 'other-branch' || st === 'missing' ? STATUS_TEXT[st] : undefined;
      return { id: p.id, title: p.title, date: formatDate(p.createdAt), note };
    });
  checkHealth(placed);
  overlay.setBar(settings.pinnedBar ? items : [], state.chatId ? barFrame : null);
  track.set(state.chatId && settings.scrollMarkers ? markers(status) : [], scrollerRect);
  report(status);
  const hov = overlay.hoveredElement;
  if (hov) {
    const entry = state.entries.find((e) => e.el === hov);
    overlay.setHover(entry ? hov : null, entry ? !!pinFor(entry.info) : false);
  }
}

// ---------- health check ----------

/** When each problem was first seen; it is only reported once it has lasted HEALTH_GRACE_MS. */
const healthSince = new Map<HealthProblem, number>();
let healthTimer = 0;

function checkHealth(buttonsPlaced: number): void {
  const now = Date.now();
  const seen = healthProblems({
    onChat: !!state.chatId,
    apiAnswers: state.conv && state.chatId === state.conv.chatId ? state.branch.filter((m) => m.sender === 'assistant').length : 0,
    drawnAnswers: state.entries.length,
    streaming: state.streaming,
    buttonsWanted: settings.actionButton || settings.todoButton || settings.foldButtons,
    buttonsPlaced,
  });
  for (const p of [...healthSince.keys()]) if (!seen.includes(p)) healthSince.delete(p);
  for (const p of seen) if (!healthSince.has(p)) healthSince.set(p, now);
  const lasting = seen.filter((p) => now - healthSince.get(p)! >= HEALTH_GRACE_MS);
  // Look again once the newest problem's grace period is over, even if the page stays still.
  clearTimeout(healthTimer);
  if (lasting.length < seen.length) healthTimer = window.setTimeout(() => renderPinned(), HEALTH_GRACE_MS + 100);
  if (lasting.join() !== state.health.join()) {
    if (lasting.length) console.warn('[Supertools] claude.ai page changed:', lasting.join(', '));
    state.health = lasting;
  }
}

/** Handles stay below the chat header and the pinned bar. */
function foldTopLimit(): number {
  const f = state.chatId ? barFrame() : null;
  if (!f) return scrollerRect()?.top ?? 0;
  return settings.pinnedBar && state.pins.length ? f.top + 48 : f.top;
}

const entryFor = (el: Element) => state.entries.find((e) => e.el === el);

// ---------- pin / unpin ----------

function chatTitle(): string {
  if (state.conv?.name && state.conv.name !== 'Untitled chat') return state.conv.name;
  return document.title.replace(URLS.titleSuffix, '').trim() || 'Untitled chat';
}

/**
 * After the extension is reloaded or updated, tabs that were already open keep this old copy
 * of the script: its buttons still show, but it can no longer save anything.
 */
function extensionGone(): boolean {
  try {
    return !chrome.runtime?.id;
  } catch {
    return true;
  }
}

const REFRESH_MSG = 'Supertools for Claude was updated. Refresh this tab to keep using it.';

/** Run a button's action; say what went wrong instead of failing silently. */
function guarded(what: string, fn: () => void | Promise<void>): void {
  if (extensionGone()) {
    overlay.toast(REFRESH_MSG, 6000);
    return;
  }
  Promise.resolve()
    .then(fn)
    .catch((err: unknown) => {
      console.warn(`[Supertools] ${what} failed`, err);
      overlay.toast(extensionGone() || /context invalidated/i.test(String(err)) ? REFRESH_MSG : `Couldn't ${what}. Try again, or refresh the tab.`, 6000);
    });
}

async function togglePin(el: Element): Promise<void> {
  if (!state.chatId) {
    overlay.toast("Couldn't tell which chat this is yet. Try again in a moment.");
    return;
  }
  const entry = entryFor(el);
  if (!entry) {
    overlay.toast("Couldn't read this response yet. Try again in a moment.");
    return;
  }
  const existing = pinFor(entry.info);
  if (existing) {
    await removePin(state.chatId, existing.id);
    overlay.toast('Unpinned');
    return;
  }

  const { info } = entry;
  const markdown = info.markdown ?? info.domText;
  const domHeading = el.querySelector(DOM.headings)?.textContent?.trim();
  const title = info.markdown ? titleFromMarkdown(info.markdown) : domHeading ? titleFromText(domHeading) : titleFromText(info.domText);

  const pin: Pin = {
    id: info.id,
    chatId: state.chatId,
    orgId: state.orgId,
    chatTitle: chatTitle(),
    messageIndex: info.index,
    textHash: info.domHash,
    title,
    excerpt: excerptOf(info.markdown ? markdownToPlain(info.markdown) : info.domText),
    markdown,
    mode: info.mode,
    createdAt: Date.now(),
  };
  await upsertChat({ chatId: state.chatId, title: pin.chatTitle, orgId: state.orgId, unavailable: false });
  await savePin(pin);
  overlay.toast('Pinned');
}

// ---------- todos ----------

/**
 * Markdown-ish text rebuilt from the rendered response, for text-only responses (innerText
 * drops list markers and table pipes, which the extractor relies on).
 */
function markdownFromDom(el: Element): string {
  const out: string[] = [];
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName;
      if (/^H[1-6]$/.test(tag)) out.push(`## ${(child as HTMLElement).innerText.trim()}`);
      else if (tag === 'P') {
        const t = (child as HTMLElement).innerText.trim();
        const strongOnly = child.children.length === 1 && child.firstElementChild?.tagName === 'STRONG' && child.firstElementChild.textContent?.trim() === child.textContent?.trim();
        out.push(strongOnly ? `**${t}**` : t);
      } else if (tag === 'LI') {
        let depth = 0;
        for (let a = child.parentElement; a && a !== el; a = a.parentElement) if (a.tagName === 'LI') depth++;
        const own = Array.from(child.childNodes)
          .filter((n) => !(n instanceof Element && (n.tagName === 'UL' || n.tagName === 'OL')))
          .map((n) => (n instanceof HTMLElement ? n.innerText : n.textContent ?? ''))
          .join(' ')
          .trim();
        out.push(`${'  '.repeat(depth)}- ${own}`);
        walk(child);
      } else if (tag === 'TR') {
        const cellsText = Array.from(child.children).map((c) => (c as HTMLElement).innerText.trim().replace(/\|/g, '/'));
        const isHead = child.parentElement?.tagName === 'THEAD' || child.querySelector('th');
        out.push(`| ${cellsText.join(' | ')} |`);
        if (isHead) out.push(`|${cellsText.map(() => '---').join('|')}|`);
      } else if (tag === 'PRE') {
        continue;
      } else walk(child);
    }
  };
  walk(el);
  return out.join('\n');
}

/** Review todos for a rendered response (`el`), or for a pin that isn't rendered right now. */
function openTodoReview(el: Element | null, fromPin?: Pin): void {
  if (!state.chatId) return;
  if (el) unfold(el); // its text has to be rendered to be read
  const entry = el ? entryFor(el) : undefined;
  const pin = fromPin ?? (entry ? pinFor(entry.info) : undefined);
  const markdown = entry?.info.markdown ?? (pin?.mode === 'api' ? pin.markdown : undefined) ?? (el ? markdownFromDom(el) : (pin?.markdown ?? ''));
  const title = pin?.title ?? titleFromText(markdownToPlain(markdown));
  const chatId = state.chatId;
  const info = entry?.info;
  review.open(extractActions(markdown), title, (items) => {
    const now = Date.now();
    const source = {
      id: info?.id ?? pin?.id ?? `dom:${textHash(markdown)}`,
      mode: info?.mode ?? pin?.mode ?? ('dom' as const),
      textHash: info?.domHash ?? pin?.textHash ?? textHash(markdown),
      text: (info?.markdown ?? info?.domText ?? pin?.markdown ?? markdown).slice(0, 300),
      title,
    };
    void addTodos(
      chatId,
      items.map((it, i) => ({
        id: crypto.randomUUID(),
        chatId,
        chatTitle: chatTitle(),
        text: it.text,
        note: it.note,
        done: false,
        createdAt: now + i,
        source,
      })),
    ).then(() => overlay.toast(`Added ${items.length} todo${items.length > 1 ? 's' : ''} — see Todos in the side panel`));
  });
}

function entryNearestCenter(): Entry | undefined {
  const mid = innerHeight / 2;
  let best: Entry | undefined;
  let bestDist = Infinity;
  for (const e of state.entries) {
    const r = e.el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) continue;
    const dist = r.top <= mid && r.bottom >= mid ? 0 : Math.min(Math.abs(r.top - mid), Math.abs(r.bottom - mid));
    if (dist < bestDist) [best, bestDist] = [e, dist];
  }
  return best;
}

// ---------- jump ----------

let jumpToken = 0;

/** What jumps and lookups need from a pin (todo sources provide the same). */
type Findable = Pick<Pin, 'id' | 'mode' | 'textHash' | 'excerpt'> & { markdown?: string };

const targetToFindable = (t: JumpTarget): Findable => ({ id: t.id, mode: t.mode, textHash: t.textHash, excerpt: t.text, markdown: t.text });

function findPinned(pin: Findable): Element | undefined {
  const exact = state.entries.find((e) => e.info.id === pin.id) ?? state.entries.find((e) => e.info.domHash === pin.textHash);
  if (exact) return exact.el;
  // Text-only pins: the rendered text may have shifted slightly (thinking summary expanded,
  // label changes), so fall back to a fuzzy text match.
  if (pin.mode !== 'dom') return undefined;
  const text = cleanDomText(pin.markdown ?? pin.excerpt);
  return state.entries.find((e) => textsMatch(e.info.domText, text))?.el;
}

function land(el: Element): JumpResult {
  unfold(el);
  // Smooth scrolling across a 200-message chat is slow; jump instantly when it's far away.
  const r = el.getBoundingClientRect();
  const far = r.bottom < -innerHeight * 2 || r.top > innerHeight * 3;
  el.scrollIntoView({ block: 'center', behavior: far ? 'auto' : 'smooth' });
  setTimeout(() => overlay.flash(el), far ? 60 : 350);
  return { ok: true };
}

async function jump(pinId: string): Promise<JumpResult> {
  if (!state.chatId) return { ok: false, reason: 'no-chat' };
  const pin = state.pins.find((p) => p.id === pinId) ?? (await getChatPins(state.chatId)).find((p) => p.id === pinId);
  if (!pin) return { ok: false, reason: 'not-found' };
  return jumpTo(pin);
}

async function jumpTo(pin: Findable): Promise<JumpResult> {
  const token = ++jumpToken;
  if (!state.chatId) return { ok: false, reason: 'no-chat' };

  refreshEntries();
  const direct = findPinned(pin);
  if (direct) return land(direct);

  // With API data we can tell "deleted" and "other branch" apart without scrolling.
  if (state.conv && pin.mode === 'api') {
    const msg = state.conv.byUuid.get(pin.id);
    if (!msg) return { ok: false, reason: 'not-found' };
    if (!state.branch.some((m) => m.uuid === pin.id)) return { ok: false, reason: 'other-branch' };
  }

  // Not rendered yet. With API data we know where the message sits in the chat, so estimate
  // its scroll position from the messages that are rendered and go straight there; repeat as
  // older messages load in (each pass learns from more anchors). Without API data, scroll up
  // two screens at a time. Gives up after 10s, or once the top stops loading anything new.
  const deadline = Date.now() + 10_000;
  const first = state.entries[0]?.el ?? assistantEls()[0];
  if (!first) return { ok: false, reason: 'not-found' };
  const scroller = scrollerFor(first);
  const back = rememberPlace(scroller);
  const fail = (reason: 'not-found' | 'timeout'): JumpResult => {
    // The search scrolled up through the chat: put the reader back where they were.
    if (token === jumpToken) back();
    return { ok: false, reason };
  };
  const targetPos = pin.mode === 'api' ? state.branchPos.get(pin.id) : undefined;

  // claude.ai keeps a blank spacer where each undrawn message goes: scroll it into view and
  // wait for the message to be drawn there.
  const row = targetPos !== undefined ? rowAt(targetPos) : null;
  if (row) {
    row.scrollIntoView({ block: 'center' });
    for (let i = 0; i < 8; i++) {
      await waitForChange(scroller, 300);
      if (token !== jumpToken) return { ok: false, reason: 'timeout' };
      refreshEntries();
      const el = findPinned(pin);
      if (el) return land(el);
    }
  }
  let stuckSince = 0;
  let stalls = 0;

  while (Date.now() < deadline) {
    if (token !== jumpToken) return { ok: false, reason: 'timeout' }; // superseded by a newer jump: it owns the scroll now
    const view = scroller.clientHeight;
    const maxScroll = scroller.scrollHeight - view;
    const before = scroller.scrollTop;

    let next = before - view * 2;
    if (targetPos !== undefined) {
      const y = estimateY(anchorsIn(scroller), targetPos);
      if (y !== null) next = scrollTopFor(y, view, maxScroll);
      // Estimate landed where we already are and it's still not there: nudge upward.
      if (Math.abs(next - before) < 4) next = before - view * (++stalls > 2 ? 2 : 1);
    }
    next = Math.min(Math.max(0, next), Math.max(0, maxScroll));
    scroller.scrollTop = next;

    await waitForChange(scroller, 450);
    refreshEntries();
    const el = findPinned(pin);
    if (el) return land(el);

    if (scroller.scrollTop === 0 && before === 0) {
      // At the top: give lazy loading a moment, then stop if nothing new appears.
      stuckSince ||= Date.now();
      if (Date.now() - stuckSince > 2000) return fail('not-found');
    } else {
      stuckSince = 0;
    }
  }
  return fail('timeout');
}

/**
 * Remember what the reader is looking at, to come back to it. Older messages load in above
 * while searching, so a raw scrollTop would land somewhere else: anchor on the response in
 * view, falling back to the distance from the bottom (which loading above doesn't change).
 */
function rememberPlace(scroller: Element): () => void {
  const anchor = entryNearestCenter()?.el;
  const anchorTop = anchor?.getBoundingClientRect().top ?? 0;
  const fromBottom = scroller.scrollHeight - scroller.scrollTop;
  return () => {
    if (anchor?.isConnected) {
      scroller.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    } else {
      scroller.scrollTop = scroller.scrollHeight - fromBottom;
    }
  };
}

/** Rendered messages with a known branch position, in the scroller's content coordinates. */
function anchorsIn(scroller: Element): Anchor[] {
  const whole = scroller === document.scrollingElement || scroller === document.documentElement;
  const originTop = whole ? 0 : scroller.getBoundingClientRect().top;
  const anchors: Anchor[] = [];
  for (const e of state.entries) {
    if (e.info.mode !== 'api') continue;
    const pos = state.branchPos.get(e.info.id);
    if (pos === undefined) continue;
    anchors.push({ pos, y: e.el.getBoundingClientRect().top - originTop + scroller.scrollTop });
  }
  return anchors;
}

/** Resolve shortly after the scroller's content changes (older messages loading), or after `ms`. */
function waitForChange(scroller: Element, ms: number): Promise<void> {
  return new Promise((resolve) => {
    let settle = 0;
    const done = () => {
      obs.disconnect();
      clearTimeout(timer);
      clearTimeout(settle);
      resolve();
    };
    const obs = new MutationObserver(() => {
      clearTimeout(settle);
      settle = window.setTimeout(done, 120);
    });
    obs.observe(scroller, { childList: true, subtree: true });
    const timer = window.setTimeout(done, ms);
  });
}

async function jumpWithToast(pinId: string | JumpTarget): Promise<JumpResult> {
  const res = typeof pinId === 'string' ? await jump(pinId) : await jumpTo(targetToFindable(pinId));
  if (!res.ok) overlay.toast(JUMP_FAILURE_TEXT[res.reason], 5000);
  return res;
}

async function stepPin(dir: 1 | -1): Promise<void> {
  if (!state.pins.length) return overlay.toast('No pins in this chat');
  const cur = entryNearestCenter()?.info.index ?? (dir === 1 ? -Infinity : Infinity);
  const sorted = [...state.pins].sort((a, b) => a.messageIndex - b.messageIndex);
  const target = dir === 1 ? sorted.find((p) => p.messageIndex > cur) : [...sorted].reverse().find((p) => p.messageIndex < cur);
  if (!target) return overlay.toast(dir === 1 ? 'No later pins' : 'No earlier pins');
  await jumpWithToast(target.id);
}

// ---------- conversation data ----------

function setConversation(conv: Conversation): void {
  state.conv = conv;
  state.branch = branchPath(conv);
  state.branchPos = new Map(state.branch.map((m, i) => [m.uuid, i]));
  state.mode = 'api';
  state.orgId = conv.orgId ?? state.orgId;
  state.convVersion++;
  void upsertChat({ chatId: conv.chatId, title: conv.name, orgId: state.orgId, unavailable: false }).catch(() => undefined);
  if (state.pins.length) void renameChatInPins(conv.chatId, conv.name).catch(() => undefined);
  refreshEntries();
  updateGauge();
  void upgradeTextPins(conv);
}

/**
 * Pins saved in text-only mode (when the page couldn't be matched to the chat data) get
 * their message id once the data is here, so later jumps don't depend on page text.
 */
async function upgradeTextPins(conv: Conversation): Promise<void> {
  const textPins = state.pins.filter((p) => p.mode === 'dom');
  if (!textPins.length) return;
  const assistants = conv.messages.filter((m) => m.sender === 'assistant');
  const taken = new Set(state.pins.filter((p) => p.mode === 'api').map((p) => p.id));
  for (const pin of textPins) {
    if (state.chatId !== conv.chatId) return;
    const text = pin.markdown ?? pin.excerpt;
    const hits = assistants.filter((m) => !taken.has(m.uuid) && textsMatch(text, m.text));
    // Prefer the branch being shown; give up when it's ambiguous.
    const onBranch = hits.filter((m) => state.branchPos.has(m.uuid));
    const msg = onBranch.length === 1 ? onBranch[0] : hits.length === 1 ? hits[0] : undefined;
    if (!msg) continue;
    taken.add(msg.uuid);
    await replacePin(conv.chatId, pin.id, {
      ...pin,
      id: msg.uuid,
      mode: 'api',
      messageIndex: msg.index,
      markdown: msg.text,
      title: pin.customTitle ? pin.title : titleFromMarkdown(msg.text),
      excerpt: excerptOf(markdownToPlain(msg.text)),
    });
  }
}

// ---------- usage + context gauge ----------

let composerCache = { at: 0, rect: null as DOMRect | null };
/** The reply box: walk up from the editor to the first wide, bordered / shadowed container. */
function composerRect(): DOMRect | null {
  if (Date.now() - composerCache.at < 300) return composerCache.rect;
  let editor: Element | null = null;
  for (const sel of DOM.composer) if ((editor = document.querySelector(sel))) break;
  let rect: DOMRect | null = null;
  if (editor) {
    let box: Element = editor;
    for (let a = editor.parentElement, i = 0; a && i < 8; a = a.parentElement, i++) {
      const r = a.getBoundingClientRect();
      const cs = getComputedStyle(a);
      if (r.width >= 300 && (parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none')) {
        box = a;
        break;
      }
    }
    const r = box.getBoundingClientRect();
    rect = r.width && r.bottom > 0 && r.top < innerHeight ? r : null;
  }
  composerCache = { at: Date.now(), rect };
  return rect;
}

/** The pill belongs in a chat or on the new-chat page, not over a project's or another page's text box. */
const gaugePage = () => !!state.chatId || URLS.newChatPath.test(location.pathname);

function updateGauge(): void {
  const foldCtl = settings.foldButtons && state.chatId ? { all: fold.all, onToggle: toggleFoldAll } : null;
  if (!gaugePage() || (!settings.gauge && !foldCtl)) return gauge.set({ usage: [] }, null);
  const context =
    settings.gauge && state.conv && state.chatId === state.conv.chatId
      ? { used: estimateTokens(state.branch), window: contextWindowFor(state.conv.model) }
      : undefined;
  gauge.set({ context, usage: settings.gauge ? state.usage : [] }, composerRect, foldCtl);
}

let usageInFlight = false;
/** Fetch usage limits ourselves (fallback B) unless we have fresh numbers. */
async function refreshUsage(force = false): Promise<void> {
  if (!settings.gauge || !gaugePage()) return; // nothing shows usage: don't fetch it
  if (usageInFlight || (!force && Date.now() - state.usageAt < 60_000)) return;
  usageInFlight = true;
  try {
    const orgId = await resolveOrgId(state.orgId);
    if (!orgId) return;
    const res = await fetch(API.usageUrl(orgId), { credentials: 'include' });
    if (res.ok) setUsage(await res.json());
  } catch {
    /* offline or endpoint changed: the gauge just shows context */
  } finally {
    usageInFlight = false;
  }
}

function setUsage(raw: unknown): void {
  const usage = parseUsage(raw);
  state.usageAt = Date.now();
  if (!usage.length && state.usage.length) return; // keep last good numbers on a bad response
  state.usage = usage;
  void warnAboutUsage(usage);
  updateGauge();
}

setInterval(() => {
  if (document.visibilityState === 'visible') void refreshUsage();
}, 5 * 60_000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refreshUsage();
});

/** A one-time heads-up when a usage limit is nearly used (once per limit and reset, across tabs). */
async function warnAboutUsage(usage: UsageWindow[]): Promise<void> {
  if (!settings.gauge || extensionGone()) return;
  const got = await chrome.storage.local.get(USAGE_WARNED_KEY);
  const warned = (got[USAGE_WARNED_KEY] ?? {}) as Record<string, string>;
  const w = usageToWarn(usage, warned);
  if (!w) return;
  await chrome.storage.local.set({ [USAGE_WARNED_KEY]: { ...warned, [w.key]: warnId(w) } });
  overlay.toast(usageWarning(w), 8000);
}

async function fallbackFetch(chatId: string): Promise<void> {
  const out = await fetchConversation(chatId, state.orgId);
  if (state.chatId !== chatId) return;
  if (out.kind === 'ok') setConversation(out.conv);
  else if (out.kind === 'unavailable') {
    await upsertChat({ chatId, unavailable: true });
    state.mode = 'dom';
  } else if (state.mode === 'pending') {
    state.mode = 'dom';
    refreshEntries();
  }
}

let streamEndTimer = 0;

window.addEventListener('message', (e: MessageEvent<MainEvent>) => {
  if (e.source !== window || e.data?.source !== FROM_MAIN) return;
  const ev = e.data;
  switch (ev.type) {
    case 'org':
      state.orgId = ev.orgId;
      break;
    case 'usage':
      setUsage(ev.data);
      break;
    case 'conversation': {
      if (ev.status === 404 || ev.status === 403) {
        void upsertChat({ chatId: ev.chatId, unavailable: true });
        break;
      }
      if (ev.chatId !== state.chatId) break;
      const conv = parseConversation(ev.data, ev.chatId, ev.orgId);
      if (conv) setConversation(conv);
      else if (state.mode === 'pending') state.mode = 'dom';
      break;
    }
    case 'stream-start':
      if (ev.chatId === state.chatId) {
        state.streaming = true;
        refreshEntries();
      }
      break;
    case 'stream-end':
      if (ev.chatId !== state.chatId) break;
      state.streaming = false;
      // The app may refetch the conversation itself; if not, fetch it ourselves (fallback B).
      {
        const version = state.convVersion;
        const chatId = ev.chatId;
        clearTimeout(streamEndTimer);
        streamEndTimer = window.setTimeout(() => {
          if (state.chatId === chatId && state.convVersion === version) void fallbackFetch(chatId);
        }, 1500);
        // A reply just used some of the limits.
        window.setTimeout(() => void refreshUsage(true), 2500);
      }
      refreshEntries();
      break;
  }
});

// ---------- chat lifecycle ----------

let dataTimer = 0;

async function onChatChange(chatId: string | null): Promise<void> {
  state.chatId = chatId;
  state.conv = null;
  state.branch = [];
  state.branchPos = new Map();
  state.mode = 'pending';
  state.streaming = false;
  state.entries = [];
  state.pins = [];
  fold = emptyFold();
  foldChat = null;
  scroller = null;
  overlay.setPinned([]);
  overlay.setBar([], null);
  overlay.setHover(null, false);
  clearTimeout(dataTimer);
  renderPinned();
  updateGauge();
  void refreshUsage();
  if (!chatId) return;

  [state.pins, fold] = await Promise.all([getChatPins(chatId), loadFold(chatId).catch(emptyFold)]);
  if (state.chatId !== chatId) return;
  foldChat = chatId;
  renderPinned();
  updateGauge();
  window.postMessage({ source: FROM_CONTENT, type: 'replay', chatId }, location.origin);
  dataTimer = window.setTimeout(() => {
    if (state.chatId === chatId && state.mode === 'pending') void fallbackFetch(chatId);
  }, 2500);

  void runPendingJump(chatId);
}

/** After "open chat from All pins", the background holds the pin to jump to. */
async function runPendingJump(chatId: string): Promise<void> {
  let pending: PendingJump | null = null;
  try {
    pending = await chrome.runtime.sendMessage<ToBackground, PendingJump | null>({ type: 'consume-pending-jump', chatId });
  } catch {
    return;
  }
  const what = pending?.pinId ?? pending?.target;
  if (!what) return;
  // Wait for API data (or the DOM-only decision) and for responses to render.
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && state.chatId === chatId && (state.mode === 'pending' || !assistantEls().length)) {
    await sleep(250);
  }
  if (state.chatId !== chatId) return;
  await sleep(300);
  await jumpWithToast(what);
}

// SPA navigation: claude.ai changes the URL without a reload.
let lastPath = '';
function checkUrl(): void {
  if (location.pathname === lastPath) return;
  lastPath = location.pathname;
  const id = chatIdFromPath(location.pathname);
  if (id !== state.chatId) void onChatChange(id);
  else {
    // e.g. New chat → a project page: no chat either way, but the pill may now belong or not
    updateGauge();
    void refreshUsage();
  }
}
setInterval(checkUrl, 500);
window.addEventListener('popstate', checkUrl);

// New / re-rendered messages.
let mutTimer = 0;
const composerSel = DOM.composer.join(',');
new MutationObserver((records) => {
  let relevant = false;
  for (const r of records) {
    const node = r.target instanceof Element ? r.target : r.target.parentElement;
    if (!node || node.id === 'claude-pins-overlay') continue;
    // Typing in the reply box changes nothing we draw.
    if (node.closest(composerSel)) continue;
    relevant = true;
    // Mark the response this change happened in, so its text is read again.
    for (const sel of DOM.assistantMessage) {
      const owner = node.closest(sel);
      if (owner) textDirty.add(owner);
    }
  }
  if (!relevant) return;
  clearTimeout(mutTimer);
  mutTimer = window.setTimeout(() => {
    overlay.ensureAttached();
    if (state.chatId) refreshEntries();
  }, 200);
}).observe(document.body, {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: [DOM.streamingAttr],
});

// Hover → show the pin button.
// Read the event while it's being dispatched: afterwards composedPath() is empty, so a check
// made a frame later can't tell the cursor is on our own button and hides it (then the page
// underneath gets the mouse, the button comes back, and it blinks).
let hoverRaf = 0;
let hoverTarget: EventTarget | null = null;
let hoverOnOverlay = false;
document.addEventListener(
  'mousemove',
  (e) => {
    hoverOnOverlay = overlay.isOverlayEvent(e);
    hoverTarget = e.target;
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      if (hoverOnOverlay || !settings.hoverButton) return;
      const target = hoverTarget instanceof Element ? hoverTarget.closest(activeSelector) : null;
      const entry = target ? entryFor(target) : undefined;
      if (entry?.el === overlay.hoveredElement) return;
      overlay.setHover(entry ? entry.el : null, entry ? !!pinFor(entry.info) : false);
    });
  },
  { passive: true },
);

// Pins changed (this tab, another tab, or the side panel).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !state.chatId) return;
  const change = changes[PIN_PREFIX + state.chatId];
  if (!change) return;
  state.pins = (change.newValue as Pin[] | undefined) ?? [];
  renderPinned();
});

// Commands from the side panel / background.
chrome.runtime.onMessage.addListener((msg: ToContent, _sender, sendResponse) => {
  switch (msg.type) {
    case 'jump':
      void jumpWithToast(msg.pinId).then(sendResponse);
      return true;
    case 'jump-target':
      void jumpWithToast(msg.target).then(sendResponse);
      return true;
    case 'make-todos': {
      const pin = state.pins.find((p) => p.id === msg.pinId);
      if (!pin) {
        sendResponse(false);
        return false;
      }
      refreshEntries();
      const el = findPinned(pin);
      if (el) openTodoReview(el, pin);
      else if (pin.markdown) openTodoReview(null, pin);
      sendResponse(!!(el || pin.markdown));
      return false;
    }
    case 'toggle-pin-center': {
      refreshEntries();
      const entry = entryNearestCenter();
      if (entry) guarded('pin this response', () => togglePin(entry.el));
      else overlay.toast('No response in view to pin');
      sendResponse(true);
      return false;
    }
    case 'step-pin':
      void stepPin(msg.dir).then(() => sendResponse(true));
      return true;
    case 'get-pin-status':
      sendResponse({ type: 'pin-status', chatId: state.chatId, statuses: statuses(), health: state.health } satisfies PinStatusReport);
      return false;
  }
  return false;
});

// Settings: apply live in every tab.
function applySettings(next: Settings): void {
  const gaugeTurnedOn = next.gauge && !settings.gauge;
  settings = next;
  if (!settings.hoverButton) overlay.setHover(null, false);
  renderPinned();
  updateGauge();
  if (gaugeTurnedOn) void refreshUsage(true);
}
onSettingsChanged(applySettings);
// Read settings before starting on the chat, so a disabled gauge never fetches usage.
void getSettings()
  .then(applySettings, () => undefined)
  .finally(checkUrl);
