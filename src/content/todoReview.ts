// Review card: shows the action items found in a response; untick / edit / add, then save.

import type { ActionItem } from '../shared/actions';
import { ACCENT, type Overlay } from './overlay';

export interface ReviewedItem {
  text: string;
  note?: string;
}

const CSS = `
/* Above every other overlay piece (fold arrows, pinned bar, pill), whichever was added last. */
.review-backdrop { position: fixed; inset: 0; z-index: 10; display: none; pointer-events: auto; background: rgba(0,0,0,.18); }
.review-backdrop.show { display: block; }
.review {
  position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
  width: min(520px, 92vw); max-height: min(640px, 86vh); display: flex; flex-direction: column;
  box-sizing: border-box; border-radius: 14px; border: 1px solid var(--border);
  background: var(--bg); color: var(--fg); box-shadow: 0 16px 48px rgba(0,0,0,.25);
  font: 14px/1.45 system-ui, sans-serif; pointer-events: auto;
}
.review header { padding: 14px 16px 8px; }
.review h2 { margin: 0; font-size: 15px; }
.review .from { color: var(--muted); font-size: 12px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.review .tools { display: flex; gap: 8px; padding: 0 16px 6px; font-size: 12px; }
.review .tools button { border: 0; background: none; color: ${ACCENT}; cursor: pointer; padding: 0; font: inherit; }
.review ul { list-style: none; margin: 0; padding: 4px 10px; overflow: auto; flex: 1; }
.review li { display: grid; grid-template-columns: auto 1fr; gap: 0 8px; align-items: start; padding: 5px 6px; border-radius: 8px; }
.review li:hover { background: var(--hover); }
.review li input[type=checkbox] { margin-top: 4px; accent-color: ${ACCENT}; width: 16px; height: 16px; cursor: pointer; }
.review li .txt {
  width: 100%; box-sizing: border-box; border: 1px solid transparent; border-radius: 6px; padding: 2px 6px;
  background: transparent; color: inherit; font: inherit; resize: none; overflow: hidden; field-sizing: content;
}
.review li .txt:hover, .review li .txt:focus { border-color: var(--border); background: var(--bg); outline: none; }
.review li.off .txt { color: var(--muted); }
.review li .note { grid-column: 2; color: var(--muted); font-size: 12px; padding: 0 7px; }
.review .empty { color: var(--muted); padding: 10px 16px; font-size: 13px; }
.review .add { display: flex; gap: 6px; padding: 6px 16px; }
.review .add input {
  flex: 1; border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px;
  background: var(--bg); color: inherit; font: inherit;
}
.review footer { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px 14px; border-top: 1px solid var(--border); }
.review footer button { border-radius: 8px; padding: 7px 14px; font: inherit; cursor: pointer; }
.review .cancel { border: 1px solid var(--border); background: none; color: inherit; }
.review .save { border: 0; background: ${ACCENT}; color: #fff; font-weight: 600; }
.review .save:disabled { opacity: .5; cursor: default; }
.review button:focus-visible, .review input:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 1px; }
`;

interface Row {
  on: boolean;
  text: string;
  note?: string;
  depth: number;
}

export class TodoReview {
  private backdrop = document.createElement('div');
  private card = document.createElement('div');
  private rows: Row[] = [];
  private onSave: ((items: ReviewedItem[]) => void) | null = null;

  constructor(overlay: Overlay) {
    this.backdrop.className = 'review-backdrop';
    this.card.className = 'review';
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-modal', 'true');
    this.card.setAttribute('aria-label', 'Make todos');
    this.backdrop.append(this.card);
    overlay.mount(CSS, this.backdrop);

    this.backdrop.addEventListener('pointerdown', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    // Keep typing inside the card from reaching claude.ai's own shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress', 'input', 'paste']) {
      this.card.addEventListener(type, (e) => {
        if (type === 'keydown' && (e as KeyboardEvent).key === 'Escape') this.close();
        e.stopPropagation();
      });
    }
  }

  get isOpen(): boolean {
    return this.backdrop.classList.contains('show');
  }

  open(items: ActionItem[], from: string, onSave: (items: ReviewedItem[]) => void): void {
    this.rows = items.map((i) => ({ on: i.suggested, text: i.text, note: i.note, depth: i.depth }));
    this.onSave = onSave;
    this.render(from);
    this.backdrop.classList.add('show');
    (this.card.querySelector('.save') as HTMLElement | null)?.focus();
  }

  close(): void {
    this.backdrop.classList.remove('show');
    this.onSave = null;
  }

  private render(from: string): void {
    const header = document.createElement('header');
    const h2 = document.createElement('h2');
    h2.textContent = 'Make todos';
    const fromEl = document.createElement('div');
    fromEl.className = 'from';
    fromEl.textContent = `From: ${from}`;
    header.append(h2, fromEl);

    const tools = document.createElement('div');
    tools.className = 'tools';
    const all = this.toolBtn('Select all', () => this.setAll(true));
    const none = this.toolBtn('Select none', () => this.setAll(false));
    tools.append(all, none);

    const list = document.createElement('ul');
    const save = document.createElement('button');

    const updateSave = () => {
      const n = this.rows.filter((r) => r.on && r.text.trim()).length;
      save.textContent = n ? `Save ${n} todo${n > 1 ? 's' : ''}` : 'Save';
      save.disabled = !n;
    };

    const drawRows = () => {
      list.replaceChildren(
        ...this.rows.map((r) => {
          const li = document.createElement('li');
          li.classList.toggle('off', !r.on);
          li.style.paddingLeft = `${6 + r.depth * 18}px`;
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = r.on;
          cb.setAttribute('aria-label', 'Include');
          cb.addEventListener('change', () => {
            r.on = cb.checked;
            li.classList.toggle('off', !r.on);
            updateSave();
          });
          const txt = document.createElement('textarea');
          txt.className = 'txt';
          txt.rows = 1;
          txt.value = r.text;
          txt.setAttribute('aria-label', 'Todo text');
          txt.addEventListener('input', () => {
            r.text = txt.value;
            updateSave();
          });
          li.append(cb, txt);
          if (r.note) {
            const note = document.createElement('span');
            note.className = 'note';
            note.textContent = r.note;
            li.append(note);
          }
          return li;
        }),
      );
      tools.hidden = this.rows.length < 2;
      updateSave();
    };
    this.redraw = drawRows;

    const emptyEl = document.createElement('div');
    emptyEl.className = 'empty';
    emptyEl.textContent = 'No list items found in this response. Add your own below.';

    const add = document.createElement('div');
    add.className = 'add';
    const addInput = document.createElement('input');
    addInput.placeholder = 'Add a todo and press Enter';
    addInput.setAttribute('aria-label', 'Add a todo');
    addInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !addInput.value.trim()) return;
      e.preventDefault();
      this.rows.push({ on: true, text: addInput.value.trim(), depth: 0 });
      addInput.value = '';
      emptyEl.remove();
      drawRows();
    });
    add.append(addInput);

    const footer = document.createElement('footer');
    const cancel = document.createElement('button');
    cancel.className = 'cancel';
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => this.close());
    save.className = 'save';
    save.type = 'button';
    save.addEventListener('click', () => {
      const picked = this.rows.filter((r) => r.on && r.text.trim()).map((r) => ({ text: r.text.trim(), note: r.note }));
      const cb = this.onSave;
      this.close();
      if (picked.length && cb) cb(picked);
    });
    footer.append(cancel, save);

    this.card.replaceChildren(header, tools, ...(this.rows.length ? [] : [emptyEl]), list, add, footer);
    drawRows();
  }

  private redraw: () => void = () => undefined;

  private setAll(on: boolean): void {
    for (const r of this.rows) r.on = on;
    this.redraw();
  }

  private toolBtn(label: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  }
}
