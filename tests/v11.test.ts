import { describe, expect, it } from 'vitest';
import { backupDue, lastBackupText } from '../src/shared/backup';
import { checklistLine, todosChecklist } from '../src/shared/checklist';
import { healthProblems, type HealthInput } from '../src/shared/health';
import { isFoldAllKey, isTodosKey } from '../src/shared/keys';
import { usageToWarn, usageWarning, warnId, type UsageWindow } from '../src/shared/usage';
import type { Todo } from '../src/shared/types';

const DAY = 86_400_000;

const todo = (text: string, extra: Partial<Todo> = {}): Todo => ({
  id: text,
  chatId: 'c',
  chatTitle: 'Chat',
  text,
  done: false,
  createdAt: 0,
  source: { id: 'm', mode: 'api', textHash: '', text: '', title: '' },
  ...extra,
});

describe('todosChecklist', () => {
  it('writes a task list, open first, notes in brackets, one line each', () => {
    const md = todosChecklist([
      {
        title: 'Plan',
        todos: [todo('Ship', { done: true, createdAt: 1 }), todo('Write\n tests', { createdAt: 2, note: '2 hrs' }), todo('Read', { createdAt: 3 })],
      },
    ]);
    expect(md).toBe('- [ ] Write tests (2 hrs)\n- [ ] Read\n- [x] Ship\n');
  });

  it('gives each chat a heading when there are several', () => {
    const md = todosChecklist([
      { title: 'A', todos: [todo('one')] },
      { title: 'Empty', todos: [] },
      { title: 'B', todos: [todo('two')] },
    ]);
    expect(md).toBe('## A\n\n- [ ] one\n\n## B\n\n- [ ] two\n');
  });

  it('marks done items with x', () => {
    expect(checklistLine(todo('a', { done: true }))).toBe('- [x] a');
  });
});

describe('healthProblems', () => {
  const ok: HealthInput = { onChat: true, apiAnswers: 3, drawnAnswers: 3, streaming: false, buttonsWanted: true, buttonsPlaced: 3 };
  it('is quiet when everything is found', () => expect(healthProblems(ok)).toEqual([]));
  it('is quiet off a chat', () => expect(healthProblems({ ...ok, onChat: false, drawnAnswers: 0 })).toEqual([]));
  it('notices answers the data has but the page does not show', () =>
    expect(healthProblems({ ...ok, drawnAnswers: 0, buttonsPlaced: 0 })).toEqual(['answers']));
  it('is quiet for a new chat with no answers yet', () =>
    expect(healthProblems({ ...ok, apiAnswers: 0, drawnAnswers: 0, buttonsPlaced: 0 })).toEqual([]));
  it('notices when no answer gets its buttons', () => expect(healthProblems({ ...ok, buttonsPlaced: 0 })).toEqual(['actions']));
  it('waits while an answer is being written, and when buttons are off', () => {
    expect(healthProblems({ ...ok, buttonsPlaced: 0, streaming: true })).toEqual([]);
    expect(healthProblems({ ...ok, buttonsPlaced: 0, buttonsWanted: false })).toEqual([]);
  });
});

describe('page shortcuts', () => {
  const key = (code: string, mods: Partial<Record<'altKey' | 'ctrlKey' | 'shiftKey' | 'metaKey', boolean>>) => ({
    code,
    altKey: false,
    ctrlKey: false,
    shiftKey: false,
    metaKey: false,
    ...mods,
  });
  it('Alt+T, or Control+Shift+T on Mac', () => {
    expect(isTodosKey(key('KeyT', { altKey: true }), false)).toBe(true);
    expect(isTodosKey(key('KeyT', { altKey: true, shiftKey: true }), false)).toBe(false);
    expect(isTodosKey(key('KeyT', { ctrlKey: true, shiftKey: true }), true)).toBe(true);
    expect(isTodosKey(key('KeyT', { altKey: true }), true)).toBe(false);
    expect(isTodosKey(key('KeyC', { altKey: true }), false)).toBe(false);
  });
  it('Alt+C still folds', () => expect(isFoldAllKey(key('KeyC', { altKey: true }), false)).toBe(true));
});

describe('usage warning', () => {
  const now = Date.UTC(2026, 11, 21, 10, 0);
  const w = (key: string, pct: number, resetsAt?: number): UsageWindow => ({ key, label: key === 'seven_day' ? 'Weekly' : '5-hour', pct, resetsAt });

  it('warns at 90% once per limit and reset', () => {
    const five = w('five_hour', 92, now + 90 * 60_000);
    expect(usageToWarn([w('five_hour', 89)], {})).toBeUndefined();
    expect(usageToWarn([five], {})).toBe(five);
    expect(usageToWarn([five], { five_hour: warnId(five) })).toBeUndefined();
    // a new period warns again
    expect(usageToWarn([{ ...five, resetsAt: now + 6 * 3600_000 }], { five_hour: warnId(five) })).toBeDefined();
  });

  it('says how much is used and when it resets', () => {
    expect(usageWarning(w('five_hour', 92.4, now + 90 * 60_000), now)).toBe('Heads up: 92% of your 5-hour limit is used. It resets in 1h 30m.');
    expect(usageWarning(w('seven_day', 95), now)).toBe('Heads up: 95% of your weekly limit is used.');
  });
});

describe('backup reminder', () => {
  const now = 100 * DAY;
  it('stays quiet with nothing saved', () => expect(backupDue(undefined, undefined, now)).toBe(false));
  it('waits 30 days from the first save when there was never a backup', () => {
    expect(backupDue(undefined, now - 29 * DAY, now)).toBe(false);
    expect(backupDue(undefined, now - 31 * DAY, now)).toBe(true);
  });
  it('counts from the last backup', () => {
    expect(backupDue(now - 10 * DAY, now - 90 * DAY, now)).toBe(false);
    expect(backupDue(now - 31 * DAY, now - 90 * DAY, now)).toBe(true);
  });
  it('says when the last backup was', () => {
    expect(lastBackupText(undefined, now)).toBe('No backup yet.');
    expect(lastBackupText(now - 3600_000, now)).toBe('Last backup: today.');
    expect(lastBackupText(now - DAY, now)).toBe('Last backup: yesterday.');
    expect(lastBackupText(now - 12 * DAY, now)).toBe('Last backup: 12 days ago.');
  });
});
