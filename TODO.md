# Supertools for Claude — TODO

(Renamed from Claude Pins on Dec 14, 2026, then to Claude Tools, and to Supertools for Claude on Dec 15, 2026.)

Status key: `[x]` done · `[~]` built, needs live check on claude.ai · `[ ]` not started

Approach: read claude.ai's own conversation JSON by intercepting `fetch` in the page (A),
fetch it ourselves only when that misses (B), and fall back to DOM-only (text hash + index)
when the API shape doesn't match. All selectors / endpoints live in `src/selectors.ts`.

## 0. Setup
- [x] Git repo (`main` = MVP baseline)
- [x] Vite + TypeScript project, MV3 manifest, build script (IIFE content scripts, ES module background)
- [x] Unit tests for the pure logic (parsing, branch path, DOM↔API mapping, titles, jump estimate, pin status, usage, todo extraction, collapse state, backup merge) — 64 passing
- [x] Work directly on `main` (no feature branches)

## 1. Conversation data layer
- [x] MAIN-world script wraps `fetch`, forwards conversation JSON to the content script (pins and the context gauge work live)
- [~] Detect stream start / end from the `/completion` request
- [~] Replay cached conversation when the content script starts late
- [~] Fallback B: fetch the conversation ourselves (org id from traffic, cookie or `/api/organizations`)
- [~] Validate response shape; drop to DOM-only mode if it doesn't match
- [~] Mark chat "unavailable" on 403/404

## 2. Pin button on responses
- [~] One floating 📌 button (shadow root) over the hovered assistant response
- [~] Filled badge + left accent stays on pinned responses
- [~] No button on a response that is still streaming
- [~] Follow SPA navigation between chats

## 2a. Pin button in the response's action row
- [~] 📌 after Copy / 👍 / 👎 in each response's row, borrowing the Copy button's styling; filled + orange when pinned
- [~] Re-added when React re-renders the row; not shown while a response streams
- [~] Setting "Pin button under responses" (on); floating hover button now off by default
- [ ] Confirm `DOM.actionCopyButton` finds the Copy button on live claude.ai

## 2b. Pinned bar (WhatsApp-style)
- [x] Bar under the chat header: latest pin first, click → jump, then shows the previous pin
- [x] Segment indicator on the left + "n of N"; list button opens all pins in this chat
- [x] Placement on real claude.ai (below the header, found from layout)

## 2c. Branch status, markers, badge
- [x] Pin status computed when the chat loads: ok / on another branch / edited or deleted
- [x] Shown in the pinned bar, its list, and the side panel (stale pins dimmed)
- [x] Scrollbar markers: a tick per pin along the chat's scrollbar (unloaded pins placed by estimate); click → jump
- [x] Toolbar badge: pin count for the chat open in that tab

## 2d. Usage + context gauge
- [x] Small pill just above the reply box (right edge): context ring + ≈tokens, usage ring + % of the first limit window
- [x] Hover / focus → card with context ≈used / window and every usage window with reset time
- [x] Usage from claude.ai's `/api/organizations/{org}/usage` (read when the app loads it; else fetched ourselves at most once a minute, after each reply, and every 5 min while visible)
- [x] Confirm the usage endpoint path and fields on live claude.ai
- [x] Confirm the reply-box detection (`DOM.composer`) places the pill correctly
- Context is an estimate (text only, ~4 chars/token); window is 200k unless the model name says 1M

## 2e. Settings
- [~] Gear button in the side panel → toggles for: pin button, todo button, collapse responses, hover pin button, pinned bar, scrollbar markers, usage & context gauge, toolbar badge
- [~] Applied live in every claude.ai tab; gauge off = no usage fetches

## 3. Side panel — Pins tab (per-chat accordions; open chat first and expanded)
- [x] Pins / Todos tabs + ⚙ replace "This chat" / "All pins" (seen live)
- [~] Pins for the open chat, in chat order; title + pinned date
- [~] Click → scroll + 1.5s highlight flash
- [~] Rename, unpin, copy as Markdown (raw Markdown from API)

## 4. Reliable jump
- [~] Map pins to DOM by message UUID, fall back to text hash
- [~] Estimate the target's scroll position from rendered messages and go straight there, re-estimating as older messages load (DOM-only mode: two screens per step); 10s timeout message
- [~] "On another branch" vs "not found" when a pin isn't on the shown branch

## 4b. Long-chat fix (Dec 14)
- [x] Cause: rendered text included a hidden "Claude responded:" label and the thinking summary, so responses didn't match the chat data; pins fell back to text-only and the jump scrolled to the top and gave up
- [~] Matching looks for the answer's opening word pairs within the first ~250 rendered words; hidden label stripped
- [~] Existing text-only pins are upgraded to their message id when the chat data loads (title/excerpt refreshed unless renamed)
- [~] Text-only pins also found by fuzzy text match; far jumps scroll instantly instead of smoothly
- [ ] Re-test: the "Do flags pehle" pin in the 200-message chat

## 5. Other chats in the Pins tab
- [~] Collapsed section per chat (remembers open/closed), "chat unavailable" label; search expands all
- [~] Click pin from another chat → open chat, auto-jump once loaded

## 5b. Todos from responses (Dec 14)
- [x] `extractActions(markdown)`: list items, `- [ ]` checkboxes, table rows (other cells → note); skips code; items under action headings ("Next steps", "Is hafte se shuru kijiye", …) pre-ticked — tests in `tests/actions.test.ts`
- [~] ☑ button in the response action row → review card (untick, edit, add your own) → save
- [~] ☑ on a pin in the side panel: opens the review on the page if that chat is open, else adds the suggested items directly
- [~] Todos tab: per-chat accordions, done checkbox (done sink to bottom), edit, delete, "Clear n done", ↗ jump back to the source response (works for unpinned responses, and across chats)
- [~] Setting "Todo button under responses"
- [x] Branding: "Created by Pranav Soni · pranavsoni.dev" footer in the side panel; manifest description + homepage_url

## 5c. Collapse responses (Dec 14)
- [~] Collapse button in each action row (next to 📌 ☑); collapsed response shows a one-line summary (pin title or first line), orange edge if pinned; click / Enter expands
- [x] Collapse-all toggle in the gauge pill: questions + summary lines only; newest response stays open (works live)
- [~] Alt+C shortcut for collapse-all
- [~] ▾ handle at the top-left of each open response (left gutter); sticks below the header / pinned bar while a long response scrolls past; after collapsing, the summary line is kept in view
- [~] Remembered per chat (`fold:<chatId>`); jumps (pins, todos, bar, markers) expand the target first
- [~] Setting "Collapse responses"
- [x] Collapsed responses keep their last-read text, so pin matching doesn't break while they're hidden

## 5d. Look and name (Dec 14)
- [x] Renamed the extension to Claude Tools (manifest name, toolbar title, side panel)
- [~] Side panel restyled after claude.ai's sidebar: Pins / Todos switch, borderless rows that tint on hover, hover-only line icons, toggle switches; light + dark
- [x] Old pin titles no longer show claude.ai's hidden "Claude responded:" label
- [~] Unpin × on each row of the pinned bar's list (list stays open)
- [~] Code blocks keep their own Copy button: our buttons go only in the answer's action row
- [x] Showcase page at pranavsoni.dev/claude-tools (portfolio/claude-tools), recordings made with `scripts/demo-recorder`

## 5e. Review fixes (Dec 15)
- [x] README / showcase privacy wording: "only talks to claude.ai, with your own login" (it does ask claude.ai itself for usage and for chat data the page didn't load)
- [x] Long chats: each response's text is read once and kept until it changes; typing in the reply box no longer triggers a refresh; nested-match check, titles and hashes no longer redone for every response. 200-answer demo: ~22 ms → ~7.5 ms per refresh (`scripts/demo-recorder/perftest.py`)
- [x] A failed jump puts you back where you were reading (`failjump.py`)
- [x] Hover pin button no longer blinks when the cursor is on it (event read a frame late; `blinktest.py`)
- [x] Mac shortcuts: Control+Shift+P / ↑ / ↓ / C, Control+Shift+O for the panel (Option types characters on Mac); labels follow the platform
- [x] Import only accepts real (UUID) chat ids
- [x] `unlimitedStorage` permission, so many long pins can't hit Chrome's ~10 MB cap

## 5f. Live test on real claude.ai (Dec 16)

claude.ai now draws only the messages near the screen (blank spacers for the rest), and older
answers get only a stand-in for their action row. Tested end to end on a real 16-message chat:
20/20 checks pass, twice in a row.
- [x] Match drawn answers to messages by their own id (`data-of`), not by counting (counting pinned the wrong answer)
- [x] Jumps and scrollbar markers use the row spacers, so far, undrawn pins land exactly
- [x] Ask claude.ai to draw older answers' action rows (a pointerover on the stand-in, retried), so every answer gets pin / todo / fold
- [x] Drop "This block is not supported on your current device yet." placeholders from answer text (it became a todo card's title)
- [x] The demo chat in `scripts/demo-recorder` uses the new layout too (drawn rows + spacers, message ids, action-row stand-ins); all scenes and check scripts pass on it

## 6. Search
- [~] Instant filter over title + excerpt

## 7. Keyboard shortcuts
- [~] Alt+P pin/unpin nearest viewport centre
- [~] Alt+↑ / Alt+↓ previous / next pin
- [~] Alt+Shift+P open / close side panel

## 8. Storage & sync
- [~] `chrome.storage.local`, one key per chat + chat metadata key
- [~] Live updates across tabs and side panel (`storage.onChanged`)

## 9. Styling
- [~] Light + dark mode (page overlay and side panel)

## Verification (needs you signed in to claude.ai)
- [ ] Recon: confirm conversation endpoint + fields (`chat_messages`, `uuid`, `parent_message_uuid`, `index`, `current_leaf_message_uuid`, `content[]`)
- [ ] Recon: confirm assistant message selector (`div[data-is-streaming]`) and whether old messages lazy-load
- [ ] Pin/unpin on a 200+ message chat
- [ ] Jump to a pin at the top of a 200+ message chat within 10s
- [ ] Pins survive a browser restart
- [ ] Regenerate a pinned response → old pin reports "other branch", no crash
- [ ] Two claude.ai tabs stay in sync
- [ ] Collapse-all in a 200-message chat; Alt+C; jump to a pin inside a collapsed response
- [ ] ▾ handle sits in the gutter on live claude.ai (not over the sidebar) and sticks while scrolling
- [ ] Clicking an item in the pinned bar's list jumps (fix for the closed shadow root)
- [ ] ☑ appears next to 📌 in the action row; review card saves; ↗ in Todos jumps to the right response
- [ ] An answer with a code block: 📌 ☑ ⌃ sit in the bottom action row, and the code block's own Copy still works
- [ ] Unpin × in the pinned bar's list removes the pin and the list stays open
- [ ] Side panel restyle looks right next to claude.ai's sidebar, light and dark
- [ ] Export, then import in a fresh Chrome profile: pins and todos come back and jumps still work

## How to load
1. `npm run build`
2. chrome://extensions → Developer mode → Load unpacked → select `dist/`
3. Open a chat on claude.ai, click the toolbar icon for the side panel
4. Shortcuts can be changed at chrome://extensions/shortcuts (Chrome may skip one if it clashes)

## Self-test: quick checks in DevTools (on a claude.ai chat)
Run these in the page console (top frame, default context):
1. Conversation API, in the Network tab: filter `chat_conversations` and open the GET for the chat.
   Check the response has `name`, `current_leaf_message_uuid`, and `chat_messages[]` with
   `uuid`, `parent_message_uuid`, `index`, `sender`, `content[]` (blocks with `type: "text"`).
2. Response selector: `document.querySelectorAll('div[data-is-streaming]').length` should equal
   the number of Claude responses on screen (not counting your messages).
3. Lazy loading: in a 200+ message chat, scroll to the top and see whether the count in step 2
   grows as you scroll (lazy) or is already the full count (all rendered).
4. Stream end: send a message; in the Network tab, the `/completion` request should stream and
   finish, and `data-is-streaming` should flip from `"true"` to `"false"`.
5. Account ID: `document.cookie.includes('lastActiveOrg')` (used only by the fallback fetch).

If something doesn't match, fix the selector / field name in `src/selectors.ts` and rebuild.

## Known gaps / decisions
- Conversation + usage endpoints confirmed live; remaining selectors (action row Copy button, lazy loading) still to confirm (see Verification).
- Collapsing hides a response with an attribute + page stylesheet (no nodes inserted into claude.ai's messages); if the action row is inside the response it hides too — expand from the summary line.
- "Chat unavailable" is set from a 403/404 on load; it isn't re-checked in the background.

## Nice-to-have (later)
- [ ] Delete the local `backup/before-author-fix` branch (old history with the company email, never pushed)
- [x] Extension icons: `public/icons/` made from `docs/media/logo.png` (the 128 px one has 16 px clear on each side, as the store asks)
- [~] Export / import pins + todos as JSON (⚙ settings → Backup), merge by id: what's already here wins, broken items skipped, newer-version files refused — tests in `tests/backup.test.ts`
- [x] Chrome Web Store listing assets (screenshots, promo tile, video, privacy text) — see Roadmap → Shipping

## 10. v1.1 (Dec 21, 2026) — tested live on claude.ai
- [x] Health check: if the answers or the action row can't be found for 10 s, the side panel says so (`src/shared/health.ts`)
- [x] Copy todos as a Markdown checklist, per chat or all (`src/shared/checklist.ts`)
- [x] Alt+T (Mac: Control+Shift+T): make todos from the answer in the middle of the screen; an in-page key like Alt+C, since Chrome allows only four default command keys
- [x] Usage warning: a one-time heads-up at 90% of a limit, with the reset time; once per limit and reset period, across tabs
- [x] Backup reminder: a dot on ⚙ and a line under Backup when the last backup (or, with none, the oldest pin / todo) is over 30 days old
- [x] Make todos card drawn above the fold arrows
- [~] Notes on pins and full search (shipped in 1.0; not yet re-checked live)
- Checks: `tests/v11.test.ts`, `scripts/demo-recorder/v11test.py`

## Roadmap (planned Dec 21, 2026)
Rough order: most useful for the least work first. Every feature stays local-only, with no backend and no analytics.

### v1.2 — find your way around a chat
- [ ] Account usage in the side panel: show what claude.ai itself reports for the account (from `/api/organizations/{org}/usage`), nothing estimated. Every limit window it returns (5-hour, weekly, weekly per model) with % used and reset time, plus the extra fields when present (`used_dollars` / `limit_dollars` / `remaining_dollars`, `locked_reason`). Also on the usage pill's hover card. Fields seen live Dec 21, 2026: `utilization`, `utilization_precise`, `resets_at`, `limit_dollars`, `used_dollars`, `remaining_dollars`, `locked_reason`
- [ ] Chat outline: every question (and the headings in each answer) as a clickable table of contents in the side panel; pairs with folding
- [ ] Pin a passage: select text in an answer → pin just that part, highlighted on jump
- [ ] Code blocks tab: every code block in the chat, with language and copy, jump to where it came from

### v1.3 — reuse and take things out
- [ ] Prompt library: save prompts you reuse and insert them into the reply box from the panel or a shortcut
- [ ] Export a chat (or only its pinned answers) as a Markdown file

### v1.4 — organise
- [ ] Tags and folders for pins and chats, with filtering in the side panel
- [ ] Star chats, so important ones stay at the top
- [ ] Bulk archive / delete for pins and todos

### Later
- [ ] Side thread: ask a quick follow-up about one answer without adding it to the main chat
- [ ] Edge (and other Chromium browsers) listing
- [ ] Sync across devices: Google sign-in (chrome.identity) + Drive appDataFolder, opt-in

### Shipping
- [ ] Chrome Web Store listing for 1.1.0 (zip in `release/`), then a "Get it" link on the showcase page and README
- [ ] Showcase page "What's new" entry for 1.1 (portfolio repo)
- [ ] Update `docs/store/listing.md` with Alt+T and the v1.1 features
