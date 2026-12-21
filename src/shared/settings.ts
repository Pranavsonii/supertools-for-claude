import { KEYS } from './keys';
// User preferences: which on-page pieces are shown. Stored in chrome.storage.local so every
// claude.ai tab and the side panel see changes immediately.

export interface Settings {
  /** 📌 in each response's action row, next to Copy / 👍 / 👎. */
  actionButton: boolean;
  /** ☑ in each response's action row: make todos from the response. */
  todoButton: boolean;
  /** Collapse button per response + "collapse all" toggle in the gauge pill. */
  foldButtons: boolean;
  /** Floating 📌 when hovering a response (pinning still works with the shortcut). */
  hoverButton: boolean;
  /** WhatsApp-style bar under the chat header. */
  pinnedBar: boolean;
  /** Pin ticks along the chat's scrollbar. */
  scrollMarkers: boolean;
  /** Context + usage pill above the reply box. */
  gauge: boolean;
  /** Pin count on the toolbar icon. */
  badge: boolean;
}

export const SETTINGS_KEY = 'settings';

export const DEFAULT_SETTINGS: Settings = {
  actionButton: true,
  todoButton: true,
  foldButtons: true,
  hoverButton: false,
  pinnedBar: true,
  scrollMarkers: true,
  gauge: true,
  badge: true,
};

export const SETTING_LABELS: { key: keyof Settings; label: string; hint: string }[] = [
  { key: 'actionButton', label: 'Pin button under responses', hint: 'Next to Copy, 👍 and 👎' },
  { key: 'todoButton', label: 'Todo button under responses', hint: `Turns a response’s lists and tables into todos (${KEYS.todos} for the one in the middle of the screen)` },
  { key: 'foldButtons', label: 'Collapse responses', hint: `Collapse one response, or all of them so only your questions show (${KEYS.fold})` },
  { key: 'hoverButton', label: 'Floating pin button on hover', hint: `${KEYS.pin} pins either way` },
  { key: 'pinnedBar', label: 'Pinned bar', hint: 'Bar under the chat title, like WhatsApp' },
  { key: 'scrollMarkers', label: 'Scrollbar markers', hint: 'A tick per pin along the scrollbar' },
  { key: 'gauge', label: 'Usage & context gauge', hint: 'Small pill above the reply box' },
  { key: 'badge', label: 'Pin count on toolbar icon', hint: '' },
];

/** Fill in defaults for missing or malformed values (older installs, new settings). */
export function normalizeSettings(raw: unknown): Settings {
  const out = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      const v = (raw as Record<string, unknown>)[key];
      if (typeof v === 'boolean') out[key] = v;
    }
  }
  return out;
}

export async function getSettings(): Promise<Settings> {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(got[SETTINGS_KEY]);
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  const current = await getSettings();
  await chrome.storage.local.set({ [SETTINGS_KEY]: { ...current, [key]: value } });
}

export function onSettingsChanged(cb: (s: Settings) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SETTINGS_KEY]) cb(normalizeSettings(changes[SETTINGS_KEY].newValue));
  });
}
