import { KEYS } from '../shared/keys';
// Buttons inside each response's own action row (next to Copy / 👍 / 👎), styled like their
// neighbours: 📌 pin / unpin and ☑ make todos. React owns that row and may re-render it, so
// buttons are re-added whenever the page changes (sync runs from the mutation handler).

import { DOM } from '../selectors';
import { ACCENT } from './overlay';

const ATTR = 'data-claude-pins-action';
/** Which response each injected button acts on (rows can be reused by React). */
const ownerOf = new WeakMap<Element, Element>();

const PIN_ICON = (filled: boolean) => `
<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style="display:block">
  <path d="M15 3l6 6-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z"
    fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
</svg>`;

const TODO_ICON = `
<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style="display:block" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <rect x="3.5" y="4" width="6" height="6" rx="1.5"/><path d="M5 7l1.2 1.2L8.5 5.8"/>
  <rect x="3.5" y="14" width="6" height="6" rx="1.5"/>
  <path d="M13 7h7.5M13 17h7.5"/>
</svg>`;

const FOLD_ICON = (folded: boolean) => `
<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style="display:block" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  ${folded ? '<path d="M7 9l5 5 5-5"/><path d="M7 15l5 5 5-5" opacity=".45"/>' : '<path d="M7 15l5-5 5 5"/><path d="M7 9l5-5 5 5" opacity=".45"/>'}
</svg>`;

/**
 * Is this Copy button part of a code block (its header sits next to a <pre>), rather than the
 * response's own action row? Code blocks have their own Copy button and must be left alone.
 */
function inCodeBlock(c: Element, el: Element): boolean {
  if (c.closest('pre')) return true;
  const body = DOM.assistantBody.join(',');
  for (let a = c.parentElement, i = 0; a && i < 3 && a !== el; a = a.parentElement, i++) {
    if (a.querySelector('pre') && !a.querySelector(body) && !a.matches(body)) return true;
  }
  return false;
}

/**
 * The Copy button of this response's action row: inside it, or in a container just around it
 * that holds no other response (claude.ai sometimes renders the row as a sibling). Selectors are
 * tried most-specific first; among plain "Copy" buttons the last one wins, because the action
 * row comes after the response text (and any code blocks with their own Copy buttons).
 */
function copyButtonFor(el: Element, responseSelector: string): HTMLElement | null {
  let scope: Element | null = el;
  for (let depth = 0; scope && depth < 4; depth++, scope = scope.parentElement) {
    if (depth > 0 && scope.querySelectorAll(responseSelector).length > 1) break;
    for (const sel of DOM.actionCopyButton) {
      const owned: HTMLElement[] = [];
      let following: HTMLElement | null = null;
      for (const c of scope.querySelectorAll<HTMLElement>(sel)) {
        if (c.hasAttribute(ATTR) || inCodeBlock(c, el)) continue;
        const owner = c.closest(responseSelector);
        if (owner === el) owned.push(c);
        else if (!owner && !following && el.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) following = c;
      }
      const hit = owned[owned.length - 1] ?? following;
      if (hit) return hit;
    }
  }
  return null;
}

export interface ActionTarget {
  el: Element;
  pinned: boolean;
  folded: boolean;
}

export interface ActionHandlers {
  /** null = no pin button. */
  onPin: ((el: Element) => void) | null;
  /** null = no todo button. */
  onTodos: ((el: Element) => void) | null;
  /** null = no collapse button. */
  onFold: ((el: Element) => void) | null;
}

function makeButton(kind: 'pin' | 'todo' | 'fold', copy: HTMLElement, handler: (el: Element) => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute(ATTR, kind);
  // Borrow the Copy button's classes so size, hover and colours match the row.
  btn.className = copy.className;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const owner = ownerOf.get(e.currentTarget as Element);
    if (owner) handler(owner);
  });
  if (kind === 'todo') {
    btn.innerHTML = TODO_ICON;
    btn.title = `Make todos from this response (${KEYS.todos})`;
    btn.setAttribute('aria-label', btn.title);
  }
  return btn;
}

/** Add / update / remove the row buttons. Returns how many responses have them. */
export function syncActionButtons(targets: ActionTarget[] | null, responseSelector: string, handlers: ActionHandlers): number {
  if (!targets || (!handlers.onPin && !handlers.onTodos && !handlers.onFold)) {
    document.querySelectorAll(`[${ATTR}]`).forEach((b) => b.remove());
    return 0;
  }
  if (!handlers.onPin) document.querySelectorAll(`[${ATTR}="pin"]`).forEach((b) => b.remove());
  if (!handlers.onTodos) document.querySelectorAll(`[${ATTR}="todo"]`).forEach((b) => b.remove());
  if (!handlers.onFold) document.querySelectorAll(`[${ATTR}="fold"]`).forEach((b) => b.remove());

  let placed = 0;
  for (const { el, pinned, folded } of targets) {
    const copy = copyButtonFor(el, responseSelector);
    if (!copy) continue;
    // If each action is wrapped (e.g. for a tooltip), the row is further up.
    let item: Element = copy;
    for (let i = 0; i < 3 && item.parentElement && item.parentElement.children.length < 2; i++) item = item.parentElement;
    const row = item.parentElement;
    if (!row) continue;
    placed++;
    // Drop buttons left somewhere else for this response (e.g. in a code block's header by an older version).
    for (const stray of el.querySelectorAll(`[${ATTR}]`)) if (stray.parentElement !== row) stray.remove();

    // After the last of the row's own actions (before the timestamp text).
    const ownActions = Array.from(row.children).filter((c) => !c.hasAttribute(ATTR) && (c.matches('button') || c.querySelector('button')));
    let anchor: Element = ownActions[ownActions.length - 1] ?? item;

    if (handlers.onPin) {
      let pin = row.querySelector<HTMLButtonElement>(`:scope > [${ATTR}="pin"]`);
      if (!pin) {
        pin = makeButton('pin', copy, handlers.onPin);
        anchor.after(pin);
      }
      ownerOf.set(pin, el);
      const state = pinned ? 'on' : 'off';
      if (pin.dataset.state !== state) {
        pin.dataset.state = state;
        pin.innerHTML = PIN_ICON(pinned);
        pin.style.color = pinned ? ACCENT : '';
        const label = pinned ? `Unpin response (${KEYS.pin})` : `Pin response (${KEYS.pin})`;
        pin.title = label;
        pin.setAttribute('aria-label', label);
        pin.setAttribute('aria-pressed', String(pinned));
      }
      anchor = pin;
    }

    if (handlers.onTodos) {
      let todo = row.querySelector<HTMLButtonElement>(`:scope > [${ATTR}="todo"]`);
      if (!todo) {
        todo = makeButton('todo', copy, handlers.onTodos);
        anchor.after(todo);
      }
      ownerOf.set(todo, el);
      anchor = todo;
    }

    if (handlers.onFold) {
      let fold = row.querySelector<HTMLButtonElement>(`:scope > [${ATTR}="fold"]`);
      if (!fold) {
        fold = makeButton('fold', copy, handlers.onFold);
        anchor.after(fold);
      }
      ownerOf.set(fold, el);
      const state = folded ? 'on' : 'off';
      if (fold.dataset.state !== state) {
        fold.dataset.state = state;
        fold.innerHTML = FOLD_ICON(folded);
        const label = folded ? 'Expand response' : 'Collapse response';
        fold.title = label;
        fold.setAttribute('aria-label', label);
        fold.setAttribute('aria-expanded', String(!folded));
      }
    }
  }
  return placed;
}
