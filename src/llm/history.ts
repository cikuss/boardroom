import type { ConversationTurn } from './runner.js';

/**
 * Keeps the most recent whole user/assistant pairs that fit the character budget. Dropping
 * whole pairs keeps roles alternating, which the Messages API requires.
 */
export function trimHistory(history: ConversationTurn[], charBudget: number): ConversationTurn[] {
  const kept: ConversationTurn[] = [];
  let used = 0;
  for (let end = history.length; end >= 2; end -= 2) {
    const pair = history.slice(end - 2, end);
    const size = pair.reduce((total, turn) => total + turn.content.length, 0);
    if (used + size > charBudget) {
      break;
    }
    kept.unshift(...pair);
    used += size;
  }
  return kept;
}

/** For runners that take a single prompt string rather than a message list. */
export function renderTranscript(history: ConversationTurn[], prompt: string): string {
  if (history.length === 0) {
    return prompt;
  }
  const earlier = history
    .map((turn) => `<${turn.role}>\n${turn.content}\n</${turn.role}>`)
    .join('\n');
  return `Your earlier turns in this room, oldest first:\n<history>\n${earlier}\n</history>\n\nNew message:\n${prompt}`;
}
