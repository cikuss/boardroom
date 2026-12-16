import { describe, expect, it } from 'vitest';
import { renderTranscript, trimHistory } from '../src/llm/history.js';
import { renderInbound } from '../src/messaging/render.js';
import { createBoardMessage } from '../src/types/message.js';

describe('trimHistory', () => {
  const history = [
    { role: 'user' as const, content: 'aaaa' },
    { role: 'assistant' as const, content: 'bbbb' },
    { role: 'user' as const, content: 'cccc' },
    { role: 'assistant' as const, content: 'dddd' },
  ];

  it('keeps the most recent whole pairs within the budget', () => {
    expect(trimHistory(history, 10)).toEqual(history.slice(2));
    expect(trimHistory(history, 16)).toEqual(history);
    expect(trimHistory(history, 3)).toEqual([]);
  });

  it('renders history ahead of the new prompt for single-prompt runners', () => {
    expect(renderTranscript([], 'hello')).toBe('hello');
    expect(renderTranscript(history.slice(0, 2), 'hello')).toMatch(/aaaa[\s\S]*bbbb[\s\S]*hello$/);
  });
});

describe('renderInbound', () => {
  it('inlines forwarded messages and falls back to JSON for structured payloads', () => {
    const world = createBoardMessage({
      from: 'worldbuilder',
      to: 'showrunner',
      type: 'draft',
      payload: { body: 'WORLD: salt flats' },
    });
    const task = createBoardMessage({
      from: 'showrunner',
      to: 'dialogue-writer',
      type: 'task',
      payload: { body: 'Write the scene.', attachments: [world.id] },
    });
    const kickoff = createBoardMessage({
      from: 'supervisor',
      to: 'showrunner',
      type: 'task',
      payload: { logline: 'A test.' },
    });

    const rendered = renderInbound(task, [world, task]);
    expect(rendered).toContain(`[message ${task.id} | from showrunner | type task]`);
    expect(rendered).toContain('Write the scene.');
    expect(rendered).toContain('WORLD: salt flats');
    expect(renderInbound(kickoff, [kickoff])).toContain('"logline": "A test."');
  });
});
