// Health check: notice when claude.ai's page has changed so much that the extension can't find
// the answers, or can't add its buttons under them, and say so instead of failing silently.

export type HealthProblem = 'answers' | 'actions';

export interface HealthInput {
  /** A chat is open. */
  onChat: boolean;
  /** Answers the conversation data says the shown branch has (0 if we have no data). */
  apiAnswers: number;
  /** Answers found on the page. */
  drawnAnswers: number;
  /** A response is still being written (its action row isn't there yet). */
  streaming: boolean;
  /** At least one of the row buttons (pin / todo / fold) is switched on. */
  buttonsWanted: boolean;
  /** Answers that got their row buttons. */
  buttonsPlaced: number;
}

/** What looks broken right now. The caller only reports it once it has lasted a while. */
export function healthProblems(i: HealthInput): HealthProblem[] {
  if (!i.onChat) return [];
  if (i.apiAnswers > 0 && i.drawnAnswers === 0) return ['answers'];
  if (i.buttonsWanted && !i.streaming && i.drawnAnswers > 0 && i.buttonsPlaced === 0) return ['actions'];
  return [];
}

/** How long a problem has to last before it is reported (pages draw in steps). */
export const HEALTH_GRACE_MS = 10_000;

export function healthText(problem: HealthProblem, pinKey: string): string {
  return problem === 'answers'
    ? "claude.ai has changed its page, so Supertools can't find the answers in this chat. Your pins and todos are safe. An update is on the way."
    : `claude.ai has changed its page, so the pin and todo buttons can't be added under answers. Your pins and todos are safe, and ${pinKey} still pins. An update is on the way.`;
}
