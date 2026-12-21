// Default shortcuts, per platform. On Mac, Chrome's "Alt" is the Option key, which types
// characters (Option+C is "ç") and moves through text (Option+↑/↓), so Mac uses Control+Shift.
// The command keys themselves are in manifest.json; people can change them at
// chrome://extensions/shortcuts, so these are the defaults shown in tooltips and hints.

const nav = typeof navigator === 'undefined' ? undefined : navigator;
export const IS_MAC = /Mac/i.test(
  (nav as (Navigator & { userAgentData?: { platform?: string } }) | undefined)?.userAgentData?.platform ?? nav?.platform ?? nav?.userAgent ?? '',
);

export const KEYS = IS_MAC
  ? { pin: '⌃⇧P', fold: '⌃⇧C', todos: '⌃⇧T', prevNext: '⌃⇧↑ / ↓', panel: '⌃⇧O' }
  : { pin: 'Alt+P', fold: 'Alt+C', todos: 'Alt+T', prevNext: 'Alt+↑ / ↓', panel: 'Alt+Shift+P' };

// Chrome lets an extension give only four commands a default key, and pin, previous / next and
// the side panel use them; these in-page shortcuts are matched here instead.
type KeyLike = Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'shiftKey' | 'metaKey'>;

function isPageKey(e: KeyLike, code: string, mac = IS_MAC): boolean {
  if (e.code !== code || e.metaKey) return false;
  return mac ? e.ctrlKey && e.shiftKey && !e.altKey : e.altKey && !e.ctrlKey && !e.shiftKey;
}

/** Fold or unfold every answer: Alt+C (Mac: Control+Shift+C). */
export const isFoldAllKey = (e: KeyLike, mac = IS_MAC) => isPageKey(e, 'KeyC', mac);

/** Make todos from the answer in the middle of the screen: Alt+T (Mac: Control+Shift+T). */
export const isTodosKey = (e: KeyLike, mac = IS_MAC) => isPageKey(e, 'KeyT', mac);
