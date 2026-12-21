// Todos as a Markdown checklist, to paste into Notion, GitHub, Todoist, Obsidian and the like.

import type { Todo } from './types';

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Open todos first (in the order they were added), done ones after, as in the side panel. */
export const todoOrder = (a: Todo, b: Todo) => Number(a.done) - Number(b.done) || a.createdAt - b.createdAt;

export function checklistLine(t: Todo): string {
  const note = t.note ? ` (${oneLine(t.note)})` : '';
  return `- [${t.done ? 'x' : ' '}] ${oneLine(t.text)}${note}`;
}

/** One chat's todos as a plain list, or several chats with a heading each. */
export function todosChecklist(groups: { title: string; todos: Todo[] }[]): string {
  const filled = groups.filter((g) => g.todos.length);
  const list = (todos: Todo[]) => [...todos].sort(todoOrder).map(checklistLine).join('\n');
  if (filled.length === 1) return list(filled[0].todos) + '\n';
  return filled.map((g) => `## ${oneLine(g.title)}\n\n${list(g.todos)}`).join('\n\n') + '\n';
}
