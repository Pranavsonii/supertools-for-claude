// Every claude.ai-specific hook lives here: DOM selectors, API paths and JSON field names.
// When claude.ai changes, this should be the only file to fix.

export const DOM = {
  /** Candidate selectors for one assistant response, tried in order; the first that matches anything wins. */
  assistantMessage: ['div[data-is-streaming]', '.font-claude-response', '.font-claude-message'],
  /** Inner element holding the rendered response text (used for text matching / fallback copy). */
  assistantBody: ['.font-claude-response', '.font-claude-message'],
  /** Attribute claude.ai sets on a response wrapper while it is streaming ("true" / "false"). */
  streamingAttr: 'data-is-streaming',
  /** The chat's top bar (title / Share); the pinned bar sits just below it. */
  chatHeader: 'header, [data-testid="chat-header"]',
  /** The message input; the usage / context gauge sits just above its box. */
  composer: ['div.ProseMirror[contenteditable="true"]', 'div[contenteditable="true"]', 'textarea'],
  /**
   * Text claude.ai puts at the start of a response for screen readers (visually hidden, but
   * included in innerText). Stripped before matching, hashing and titles.
   */
  hiddenPrefixes: [/^\s*Claude responded:\s*/i],
  /**
   * The Copy button in a response's action row (copy / read aloud / 👍 / 👎); our pin button
   * is added to the same row, after its last button.
   */
  actionCopyButton: ['[data-testid="action-bar-copy"]', 'button[aria-label="Copy"]', 'button[aria-label^="Copy" i]'],
  /**
   * claude.ai draws only the messages near the screen; the rest of the chat is blank spacers.
   * Each drawn message sits inside an element carrying its message id in this attribute.
   */
  messageIdAttr: 'data-of',
  /** The list of rows, one per message of the shown branch, in order (a blank spacer until drawn). */
  transcriptRows: '[data-rocksteady-sizer]',
  /** A drawn row's position in the shown branch (0 = first message). */
  rowIndexAttr: 'data-index',
  /**
   * Older responses get only a stand-in for their action row (Copy, 👍, …) until the pointer
   * comes over it; then claude.ai draws the real row, which our buttons join.
   */
  deferredActions: '[data-testid="message-actions"][data-deferred]',
  /** Headings used for auto titles when only the DOM is available. */
  headings: 'h1, h2, h3, h4',
};

const UUID = '[0-9a-f-]{36}';

export const API = {
  /** GET of one conversation. Groups: org id, chat id. */
  conversationPath: new RegExp(`/api/organizations/(${UUID})/chat_conversations/(${UUID})(?:\\?|$)`, 'i'),
  /** POST that streams a new / regenerated response. Groups: org id, chat id. */
  completionPath: new RegExp(`/api/organizations/(${UUID})/chat_conversations/(${UUID})/(?:completion|retry_completion)`, 'i'),
  /** Any org-scoped API call (used to learn the org id). Group: org id. */
  orgPath: new RegExp(`/api/organizations/(${UUID})/`, 'i'),
  /**
   * Text claude.ai puts in place of a tool step (web search, …) when the data is fetched
   * without render_all_tools; not part of the answer.
   */
  unsupportedBlock: /^\s*(?:```\s*)?This block is not supported on your current device yet\.?\s*(?:```)?\s*$/i,
  conversationUrl: (orgId: string, chatId: string) =>
    `/api/organizations/${orgId}/chat_conversations/${chatId}?tree=True&rendering_mode=messages&render_all_tools=true`,
  organizationsUrl: '/api/organizations',
  /** GET of the plan's usage limits. Group: org id. */
  usagePath: new RegExp(`/api/organizations/(${UUID})/usage(?:\\?|$)`, 'i'),
  usageUrl: (orgId: string) => `/api/organizations/${orgId}/usage`,
  usageFields: { utilization: 'utilization', resetsAt: 'resets_at' },
  usageOrder: ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'],
  usageLabels: {
    five_hour: '5-hour',
    seven_day: 'Weekly',
    seven_day_opus: 'Weekly · Opus',
    seven_day_sonnet: 'Weekly · Sonnet',
  } as Record<string, string>,
  /** Context window by model name; first match wins. */
  contextWindows: [[/\[1m\]|-1m\b|1m-context/i, 1_000_000]] as [RegExp, number][],
  defaultContextWindow: 200_000,
  orgCookie: 'lastActiveOrg',

  /** JSON field names of the conversation payload. */
  fields: {
    name: 'name',
    messages: 'chat_messages',
    leaf: 'current_leaf_message_uuid',
    uuid: 'uuid',
    parent: 'parent_message_uuid',
    index: 'index',
    sender: 'sender',
    text: 'text',
    content: 'content',
    createdAt: 'created_at',
    model: 'model',
  },
  assistantSender: 'assistant',
  /** Sentinel parent uuid claude.ai uses for the first message. */
  rootParent: '00000000-0000-4000-8000-000000000000',
};

export const URLS = {
  chatPath: new RegExp(`^/chat/(${UUID})`, 'i'),
  /** The empty new-chat page (the usage pill shows there too, before you start). */
  newChatPath: /^\/new\/?$/,
  chatUrl: (chatId: string) => `https://claude.ai/chat/${chatId}`,
  /** Suffix claude.ai appends to document.title. */
  titleSuffix: / [-–] Claude$/,
};
