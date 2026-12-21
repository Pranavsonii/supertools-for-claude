import { KEYS } from '../shared/keys';
// Everything we draw on claude.ai lives in one shadow root attached outside React's tree,
// so re-renders can't wipe or duplicate it. Positions are recomputed from the target
// elements on scroll / resize / hover.

export const ACCENT = '#d97757';

const PIN_SVG = (filled: boolean) => `
<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
  <path d="M15 3l6 6-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z"
    fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
</svg>`;

const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; font: 13px/1.4 system-ui, sans-serif; }
.btn, .badge {
  position: fixed; width: 30px; height: 30px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center; box-sizing: border-box;
}
.btn {
  pointer-events: auto; cursor: pointer; border: 1px solid var(--border);
  background: var(--bg); color: var(--fg); box-shadow: 0 1px 4px rgba(0,0,0,.15);
  transition: transform .1s ease;
}
.btn:hover { transform: scale(1.06); color: ${ACCENT}; }
.btn.pinned { color: ${ACCENT}; }
.btn:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; }
.badge { color: ${ACCENT}; opacity: .9; }
.toast {
  position: fixed; z-index: 20; left: 50%; bottom: 96px; transform: translateX(-50%);
  max-width: min(480px, 90vw); padding: 10px 14px; border-radius: 10px;
  background: var(--toast-bg); color: var(--toast-fg); box-shadow: 0 4px 16px rgba(0,0,0,.25);
  opacity: 0; transition: opacity .2s ease;
}
.toast.show { opacity: 1; }
/* ---- WhatsApp-style pinned bar ---- */
.bar {
  position: fixed; display: none; align-items: stretch; gap: 10px; box-sizing: border-box;
  pointer-events: auto; height: 48px; padding: 6px 6px 6px 10px; border-radius: 12px;
  background: var(--bar-bg); color: var(--fg); border: 1px solid var(--border);
  box-shadow: 0 2px 10px rgba(0,0,0,.08); backdrop-filter: blur(10px);
}
.bar.show { display: flex; }
.segs { display: flex; flex-direction: column; gap: 2px; width: 3px; padding: 2px 0; }
.seg { flex: 1; border-radius: 2px; background: var(--seg); }
.seg.on { background: ${ACCENT}; }
.bar-main {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; cursor: pointer;
  border: 0; background: none; color: inherit; font: inherit; text-align: left; padding: 0; border-radius: 8px;
}
.bar-main:focus-visible, .bar-list:focus-visible, .pop button:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; }
.bar-icon { color: ${ACCENT}; display: flex; flex: none; }
.bar-text { min-width: 0; display: flex; flex-direction: column; }
.bar-label { font-size: 12px; color: ${ACCENT}; font-weight: 600; }
.bar-title { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar-list {
  flex: none; width: 34px; border: 0; border-radius: 8px; background: none; color: var(--muted);
  cursor: pointer; display: flex; align-items: center; justify-content: center;
}
.bar-list:hover { background: var(--hover); color: var(--fg); }
.pop {
  position: fixed; display: none; pointer-events: auto; box-sizing: border-box;
  max-height: 50vh; overflow: auto; padding: 6px; border-radius: 12px;
  background: var(--bg); color: var(--fg); border: 1px solid var(--border);
  box-shadow: 0 8px 24px rgba(0,0,0,.18);
}
.pop.show { display: block; }
.pop .row { display: flex; align-items: center; border-radius: 8px; }
.pop .row:hover, .pop .row.on { background: var(--hover); }
.pop .jump {
  display: flex; flex: 1; min-width: 0; gap: 8px; align-items: baseline; text-align: left;
  border: 0; background: none; color: inherit; font: inherit; padding: 8px 4px 8px 10px; border-radius: 8px; cursor: pointer;
}
.pop .unpin {
  flex: none; width: 28px; height: 28px; margin-right: 4px; display: flex; align-items: center; justify-content: center;
  border: 0; background: none; color: var(--muted); border-radius: 6px; cursor: pointer; opacity: 0;
}
.pop .row:hover .unpin, .pop .row:focus-within .unpin { opacity: 1; }
.pop .unpin:hover { background: var(--hover); color: var(--fg); }
@media (hover: none) { .pop .unpin { opacity: 1; } }
.dim { opacity: .55; }
.pop .t { font-size: 14px; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pop .d { flex: none; font-size: 12px; color: var(--muted); }
.layer.light { --bg: #fff; --fg: #3d3d3a; --border: rgba(0,0,0,.12); --toast-bg: #2b2a27; --toast-fg: #f5f4ee;
  --bar-bg: rgba(255,255,255,.92); --seg: rgba(0,0,0,.15); --muted: #73726c; --hover: rgba(0,0,0,.05); }
.layer.dark  { --bg: #30302e; --fg: #e8e6dc; --border: rgba(255,255,255,.14); --toast-bg: #f5f4ee; --toast-fg: #2b2a27;
  --bar-bg: rgba(48,48,46,.92); --seg: rgba(255,255,255,.18); --muted: #a3a29b; --hover: rgba(255,255,255,.07); }
`;

/** Styles injected into the page itself (outside the shadow root): pinned accent + flash. */
const PAGE_CSS = `
[data-claude-pins="pinned"] { box-shadow: inset 3px 0 0 ${ACCENT}; border-radius: 4px; }
`;

const LIST_SVG = `
<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>
</svg>`;

export interface BarItem {
  id: string;
  title: string;
  date: string;
  /** Problem with this pin (e.g. "On another branch"); shown instead of being hidden. */
  note?: string;
}

export interface OverlayCallbacks {
  onToggle(el: Element): void;
  onBarJump(id: string): void;
  onBarUnpin(id: string): void;
}

/** Max segments drawn in the bar's left indicator (WhatsApp-style); more pins share them. */
const MAX_SEGS = 4;

export class Overlay {
  private host = document.createElement('div');
  private root = this.host.attachShadow({ mode: 'closed' });
  private layer = document.createElement('div');
  private btn = document.createElement('button');
  private toastEl = document.createElement('div');
  private badgeLayer = document.createElement('div');
  private hovered: Element | null = null;
  private pinnedEls: Element[] = [];
  private raf = 0;
  private toastTimer = 0;

  private bar = document.createElement('div');
  private segs = document.createElement('div');
  private barMain = document.createElement('button');
  private barLabel = document.createElement('span');
  private barTitle = document.createElement('span');
  private barList = document.createElement('button');
  private pop = document.createElement('div');
  private barItems: BarItem[] = [];
  private barActive = 0;
  private layoutHooks: (() => void)[] = [];
  private barFrameFn: (() => { top: number; left: number; width: number } | null) | null = null;

  constructor(private cb: OverlayCallbacks) {
    this.host.id = 'claude-pins-overlay';
    const style = document.createElement('style');
    style.textContent = CSS;
    this.layer.className = 'layer';
    this.btn.className = 'btn';
    this.btn.type = 'button';
    this.btn.style.display = 'none';
    this.toastEl.className = 'toast';
    this.toastEl.setAttribute('role', 'status');
    this.buildBar();
    this.layer.append(this.badgeLayer, this.btn, this.bar, this.pop, this.toastEl);
    this.root.append(style, this.layer);

    const pageStyle = document.createElement('style');
    pageStyle.id = 'claude-pins-page-style';
    pageStyle.textContent = PAGE_CSS;
    (document.head ?? document.documentElement).append(pageStyle);
    document.documentElement.append(this.host);

    this.btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.hovered) this.cb.onToggle(this.hovered);
    });

    const schedule = () => this.schedule();
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    this.updateTheme();
    new MutationObserver(() => this.updateTheme()).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-mode', 'data-theme', 'style'],
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.updateTheme());
  }

  private buildBar(): void {
    this.bar.className = 'bar';
    this.bar.setAttribute('role', 'region');
    this.bar.setAttribute('aria-label', 'Pinned responses');
    this.segs.className = 'segs';
    this.barMain.className = 'bar-main';
    this.barMain.type = 'button';
    const icon = document.createElement('span');
    icon.className = 'bar-icon';
    icon.innerHTML = PIN_SVG(true);
    const text = document.createElement('span');
    text.className = 'bar-text';
    this.barLabel.className = 'bar-label';
    this.barTitle.className = 'bar-title';
    text.append(this.barLabel, this.barTitle);
    this.barMain.append(icon, text);
    this.barList.className = 'bar-list';
    this.barList.type = 'button';
    this.barList.innerHTML = LIST_SVG;
    this.barList.title = 'All pins in this chat';
    this.barList.setAttribute('aria-label', 'All pins in this chat');
    this.barList.setAttribute('aria-expanded', 'false');
    this.bar.append(this.segs, this.barMain, this.barList);
    this.pop.className = 'pop';
    this.pop.setAttribute('role', 'menu');

    // Like WhatsApp: jump to the pin shown, then move the bar on to the previous one.
    this.barMain.addEventListener('click', () => {
      const item = this.barItems[this.barActive];
      if (!item) return;
      this.togglePop(false);
      this.cb.onBarJump(item.id);
      this.barActive = (this.barActive + 1) % this.barItems.length;
      this.renderBar();
    });
    this.barList.addEventListener('click', () => this.togglePop());
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.pop.classList.contains('show')) return;
        // The shadow root is closed, so from out here every click inside the overlay is seen
        // only as a click on the host: anything on the host counts as inside (list button and
        // list items handle their own clicks).
        if (e.composedPath().includes(this.host)) return;
        this.togglePop(false);
      },
      true,
    );
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.pop.classList.contains('show')) this.togglePop(false);
    });
  }

  /**
   * Pins for the bar, newest in the chat first. `frame` says where the chat column is
   * (recomputed on every layout so it follows scrolling, resizing and sidebar toggles).
   */
  setBar(items: BarItem[], frame: (() => { top: number; left: number; width: number } | null) | null): void {
    const activeId = this.barItems[this.barActive]?.id;
    this.barItems = items;
    const keep = activeId ? items.findIndex((i) => i.id === activeId) : -1;
    this.barActive = keep >= 0 ? keep : 0;
    this.barFrameFn = frame;
    if (!items.length) this.togglePop(false);
    this.renderBar();
    this.schedule();
  }

  private renderBar(): void {
    const n = this.barItems.length;
    const item = this.barItems[this.barActive];
    this.bar.classList.toggle('show', n > 0);
    if (!item) return;
    const label = n > 1 ? `Pinned · ${this.barActive + 1} of ${n}` : 'Pinned';
    this.barLabel.textContent = item.note ? `${label} · ${item.note}` : label;
    this.barTitle.textContent = item.title;
    this.barTitle.classList.toggle('dim', !!item.note);
    this.barMain.title = n > 1 ? 'Jump to this pin (click again for the previous one)' : 'Jump to this pin';

    const segCount = Math.min(n, MAX_SEGS);
    const on = n <= MAX_SEGS ? this.barActive : Math.floor((this.barActive / n) * MAX_SEGS);
    this.segs.replaceChildren(
      ...Array.from({ length: segCount }, (_, i) => {
        const s = document.createElement('span');
        s.className = i === on ? 'seg on' : 'seg';
        return s;
      }),
    );
    this.segs.style.visibility = n > 1 ? 'visible' : 'hidden';
    if (this.pop.classList.contains('show')) this.renderPop();
  }

  private renderPop(): void {
    this.pop.replaceChildren(
      ...this.barItems.map((item, i) => {
        const row = document.createElement('div');
        row.className = i === this.barActive ? 'row on' : 'row';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'jump';
        b.setAttribute('role', 'menuitem');
        const t = document.createElement('span');
        t.className = 't';
        t.textContent = item.title;
        const d = document.createElement('span');
        d.className = 'd';
        d.textContent = item.note ?? item.date;
        if (item.note) t.classList.add('dim');
        b.append(t, d);
        b.addEventListener('click', () => {
          this.barActive = i;
          this.togglePop(false);
          this.renderBar();
          this.cb.onBarJump(item.id);
        });
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'unpin';
        x.title = 'Unpin';
        x.setAttribute('aria-label', `Unpin: ${item.title}`);
        x.innerHTML =
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        // The list stays open; setBar() redraws it once the pin is gone.
        x.addEventListener('click', () => this.cb.onBarUnpin(item.id));
        row.append(b, x);
        return row;
      }),
    );
  }

  private togglePop(force?: boolean): void {
    const show = force ?? !this.pop.classList.contains('show');
    if (show && !this.barItems.length) return;
    this.pop.classList.toggle('show', show);
    this.barList.setAttribute('aria-expanded', String(show));
    if (show) this.renderPop();
    this.schedule();
  }

  /** Add another component (with its own CSS) to the shared shadow root and theme. */
  mount(css: string, ...els: HTMLElement[]): void {
    if (css) {
      const style = document.createElement('style');
      style.textContent = css;
      this.root.append(style);
    }
    this.layer.append(...els);
  }

  /** Run `fn` on every layout pass (scroll, resize, hover, data changes). */
  onLayout(fn: () => void): void {
    this.layoutHooks.push(fn);
  }

  requestLayout(): void {
    this.schedule();
  }

  /** Keep the host attached if the app ever replaces <html> children. */
  ensureAttached(): void {
    if (!this.host.isConnected) document.documentElement.append(this.host);
  }

  setHover(el: Element | null, pinned: boolean): void {
    // Called on every refresh: only touch the button when something changed.
    if (el === this.hovered && pinned === this.btn.classList.contains('pinned') && this.btn.firstChild) return;
    this.hovered = el;
    this.btn.classList.toggle('pinned', pinned);
    this.btn.innerHTML = PIN_SVG(pinned);
    this.btn.title = pinned ? `Unpin response (${KEYS.pin})` : `Pin response (${KEYS.pin})`;
    this.btn.setAttribute('aria-label', this.btn.title);
    this.schedule();
  }

  get hoveredElement(): Element | null {
    return this.hovered;
  }

  isOverlayEvent(e: Event): boolean {
    return e.composedPath().includes(this.host);
  }

  setPinned(els: Element[]): void {
    for (const el of this.pinnedEls) if (!els.includes(el)) el.removeAttribute('data-claude-pins');
    for (const el of els) el.setAttribute('data-claude-pins', 'pinned');
    this.pinnedEls = els;
    this.schedule();
  }

  flash(el: Element): void {
    (el as HTMLElement).animate(
      [
        { boxShadow: `0 0 0 3px ${ACCENT}`, backgroundColor: 'rgba(217,119,87,.14)' },
        { boxShadow: '0 0 0 3px rgba(217,119,87,0)', backgroundColor: 'rgba(217,119,87,0)' },
      ],
      { duration: 1500, easing: 'ease-out' },
    );
  }

  toast(text: string, ms = 3500): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  private schedule(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => ((this.raf = 0), this.layout()));
  }

  /** Corner position for an element, kept on-screen while a long response scrolls past. */
  private anchor(el: Element): { top: number; left: number } | null {
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.height === 0) return null;
    const top = Math.min(Math.max(r.top + 6, 64), r.bottom - 36);
    return { top, left: r.right - 36 };
  }

  private layout(): void {
    const hov = this.hovered && this.hovered.isConnected ? this.anchor(this.hovered) : null;
    if (hov) {
      Object.assign(this.btn.style, { display: 'flex', top: `${hov.top}px`, left: `${hov.left}px` });
    } else {
      this.btn.style.display = 'none';
    }

    const frag = document.createDocumentFragment();
    for (const el of this.pinnedEls) {
      if (el === this.hovered || !el.isConnected) continue;
      const a = this.anchor(el);
      if (!a) continue;
      const b = document.createElement('div');
      b.className = 'badge';
      b.innerHTML = PIN_SVG(true);
      b.style.top = `${a.top}px`;
      b.style.left = `${a.left}px`;
      frag.append(b);
    }
    this.badgeLayer.replaceChildren(frag);

    const frame = this.barItems.length && this.barFrameFn ? this.barFrameFn() : null;
    if (frame) {
      Object.assign(this.bar.style, { top: `${frame.top}px`, left: `${frame.left}px`, width: `${frame.width}px` });
      Object.assign(this.pop.style, { top: `${frame.top + 54}px`, left: `${frame.left}px`, width: `${frame.width}px` });
      this.bar.classList.add('show');
    } else {
      this.bar.classList.remove('show');
      this.pop.classList.remove('show');
    }
    for (const fn of this.layoutHooks) fn();
  }

  private updateTheme(): void {
    const html = document.documentElement;
    const mode = html.dataset.mode ?? html.dataset.theme;
    const dark =
      html.classList.contains('dark') ||
      mode === 'dark' ||
      (mode !== 'light' && !html.classList.contains('light') && matchMedia('(prefers-color-scheme: dark)').matches);
    this.layer.classList.toggle('dark', dark);
    this.layer.classList.toggle('light', !dark);
  }
}
