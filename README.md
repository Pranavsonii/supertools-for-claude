<img src="docs/media/logo.png" width="96" height="96" alt="Supertools for Claude logo">

# Supertools for Claude

**Long Claude chats, easy to come back to.**

Supertools for Claude is a Chrome extension for [claude.ai](https://claude.ai). You can:

- pin the answers you'll need again and jump back to them in one click
- turn a plan into a todo list
- fold a long chat down to just your questions

It works inside claude.ai, keeps everything in your browser and needs no account.

![Pinning an answer, then jumping back to it from the pinned bar](docs/media/pin-and-jump.webp)

Showcase: [pranavsoni.dev/supertools](https://pranavsoni.dev/supertools) · [Privacy policy](https://pranavsoni.dev/supertools/privacy/)

Not made by Anthropic. Claude is a trademark of Anthropic.

> The recordings were made with the real extension on a demo chat.

## What's inside

| Tool | What it does |
| --- | --- |
| [Pins](#pin-an-answer-jump-back-to-it) | Pin answers and jump back to them from a pinned bar |
| [Todos](#turn-an-answer-into-a-todo-list) | Turn an answer's lists and tables into a todo list |
| [Fold](#fold-the-chat-down-to-your-questions) | Fold a long chat down to just your questions |
| [Side panel](#every-pin-and-todo-in-one-side-panel) | Every pin and todo across your chats, in one place |

All four are in testing. More tools are on the way.

## Pin an answer, jump back to it

Long chats bury the one answer you needed. Pin it once and it's always a click away.

- **Pin:** use the pin button in the answer's own toolbar, next to Copy, or press <kbd>Alt</kbd> + <kbd>P</kbd> (Mac: <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>).
- **Pinned bar:** a bar under the chat title, like pinned messages in a group chat. Click it to jump to a pin, and click again for the next one.
  - Its list shows every pin in the chat.
  - Unpin any of them with the × that appears on hover.
- **Scrollbar ticks:** these show where every pin sits.
- **Reliable jumps:** they land even in chats with hundreds of messages, including answers that haven't loaded yet.

## Turn an answer into a todo list

When Claude hands you a plan, keep it. One click, or <kbd>Alt</kbd> + <kbd>T</kbd> (Mac: <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>T</kbd>) for the answer in the middle of the screen, turns the answer's lists, checklists and table rows into todos.

- Items under headings like "This week" or "Next steps" come pre-ticked.
- Untick, edit or add your own before saving. Nothing is saved until you say so.
- Tick todos off in the side panel. Each one links back to the answer it came from.
- Copy a chat's todos, or all of them, as a Markdown checklist to paste into Notion, GitHub, Obsidian or Todoist.
- No AI is involved: it reads the answer's own structure, so it's instant and works offline.

![Turning an answer into todos with the review card](docs/media/make-todos.webp)

## Fold the chat down to your questions

Scan a whole conversation like a table of contents, then open only the answer you want.

- One click in the pill above the reply box, or <kbd>Alt</kbd> + <kbd>C</kbd> (Mac: <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd>), folds every answer to a single line.
- The newest answer stays open, so you can keep chatting.
- Click a line to open that answer. Fold it again from the handle at its top left, which follows you down long answers.
- Folding is remembered for each chat.

![Folding every answer, opening one, and unfolding them all](docs/media/collapse.webp)

## Every pin and todo in one side panel

All your chats in one place, with the chat you have open at the top.

- Pins and todos are grouped by chat. Other chats stay folded until you open them.
- Search across every chat: pin titles, your notes, the whole text of each pinned answer, and chat names. When a word is only deep inside an answer, the card shows the sentence around it. Click a pin from another chat and it opens there, scrolled to the answer.
- Add a note to any pin ("use this for the launch post"). It shows under the pin's title and is searchable.
- Rename pins, copy an answer as Markdown, and clear finished todos.
- Turn each on-page piece on or off in settings. <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> (Mac: <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>O</kbd>) opens the panel.
- Back up every pin and todo to a JSON file, and import it again in another browser. Importing adds what's missing and keeps what's already there. A dot on the settings icon reminds you when your last backup is over 30 days old.
- If claude.ai changes its page and Supertools can't find the answers or add its buttons, the panel says so instead of failing silently.

<img src="docs/media/side-panel.webp" alt="The side panel: pins grouped by chat, the Todos tab and settings" width="360">

## Also in the box

- **Context and usage at a glance:** a small pill above the reply box shows roughly how much of the context window the chat uses and how much of your usage limit is left. Hover it to see reset times. At 90% of a limit you get a one-time heads-up with when it resets.
- **Knows about edits:** if you edit a message or regenerate an answer, the old pin says it's on another branch instead of jumping somewhere wrong.
- **Pin count on the icon:** the toolbar icon shows how many pins the open chat has.

## Keyboard shortcuts

| Windows / Linux | Mac | Action |
| --- | --- | --- |
| <kbd>Alt</kbd> + <kbd>P</kbd> | <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> | Pin or unpin the answer in the middle of the screen |
| <kbd>Alt</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | Previous or next pin |
| <kbd>Alt</kbd> + <kbd>T</kbd> | <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>T</kbd> | Make todos from the answer in the middle of the screen |
| <kbd>Alt</kbd> + <kbd>C</kbd> | <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd> | Fold or unfold all answers |
| <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> | <kbd>Control</kbd> + <kbd>Shift</kbd> + <kbd>O</kbd> | Open or close the side panel |

On Mac, Option would type characters (Option + C is "ç") and move through text, so the Mac keys use Control + Shift instead.

To change them, go to `chrome://extensions/shortcuts`.

## Your chats stay with you

Pins, todos and settings are saved in your browser's own storage (`chrome.storage.local`). The extension:

- only runs on claude.ai, and only talks to claude.ai, with your own login
- mostly reads the chat data the page already loads. It asks claude.ai itself only when it has to:
  - for your usage limits, while the usage pill is on (turn the pill off and it never asks)
  - for a chat's data, when the page hasn't loaded it
- has no analytics, no server and no account
- loads no remote code

## Install from source

The extension isn't on the Chrome Web Store yet. To try it, build it and load it unpacked:

```bash
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `dist/` folder.
3. Open a chat on claude.ai.

After pulling changes, run `npm run build` again. Then click reload on the extension's card and refresh the claude.ai tab.

## Development

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the extension into `dist/` |
| `npm run typecheck` | Type-checks with TypeScript |
| `npm test` | Runs the unit tests (Vitest) |

The extension is Manifest V3, written in TypeScript and built with Vite. Its parts:

| Path | Role |
| --- | --- |
| `src/content/` | The on-page UI: pin buttons, pinned bar, folding, todo review card, usage pill |
| `src/sidepanel/` | The side panel |
| `src/background/` | The service worker: badge, shortcuts, opening pins in other chats |
| `src/shared/` | Storage, settings, todo extraction and the types they share |
| `src/selectors.ts` | Every claude.ai selector. When claude.ai changes its markup, this is the file to update. |
| `scripts/demo-recorder/` | Re-records the GIFs above on a local demo chat. See its README. |

`TODO.md` tracks what's done, what still needs checking, and what's next.

## What's new

**Dec 15, 2026**

- **Renamed to Supertools for Claude:** a name of its own and a new icon, ready for the Chrome Web Store.
- **Notes and full search:** add your own note to a pin, and search the whole text of every pinned answer.
- **Mac shortcuts and faster long chats:** Control + Shift keys on Mac, and much less work on every page change.

**Dec 14, 2026**

- **Export / import:** back up all pins and todos to a file from settings, and merge them back in.
- **Unpin from the pinned list:** each pin in the pinned bar's list has an × to unpin it.
- **Renamed to Claude Tools:** one extension for all the claude.ai tools, with a side panel restyled to match Claude.
- **Fold answers:** fold one answer, or the whole chat down to your questions, with a handle that follows long answers.
- **Todos from answers:** turn lists and tables into todos, with a Todos tab in the side panel.
- **Side panel by chat:** pins and todos are grouped into one section per chat, with the open chat first.
- **Pinned bar, scrollbar markers and the usage pill:** plus settings to switch each one off.
- **First version:** pin answers, jump back to them, and find them all in the side panel.

---

Created by [Pranav Soni](https://pranavsoni.dev). Not affiliated with Anthropic.
