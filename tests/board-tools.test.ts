import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTurnTools } from '../src/agents/board-tools.js';
import type { AgentRoleId } from '../src/agents/roles.js';
import type { AgentTool } from '../src/llm/runner.js';
import { appendMessage, readMessages } from '../src/messaging/board.js';
import type { BoardMessage } from '../src/types/message.js';

let directory: string;
let boardPath: string;
let inbound: BoardMessage;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'boardroom-tools-'));
  boardPath = join(directory, 'board.jsonl');
  inbound = await appendMessage(boardPath, {
    from: 'showrunner',
    to: 'dialogue-writer',
    type: 'task',
    payload: { body: 'Write the scene.' },
  });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function toolsFor(role: AgentRoleId, maxPostsPerTurn = 3) {
  return createTurnTools({ role, boardPath, inbound, maxPostsPerTurn });
}

function find(tools: AgentTool[], name: string): AgentTool {
  const found = tools.find((tool) => tool.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

describe('post_message', () => {
  it('appends a reply to the board and records it for memory', async () => {
    const turn = toolsFor('dialogue-writer');
    const outcome = await find(turn.tools, 'post_message').execute({
      to: 'worldbuilder',
      type: 'question',
      body: 'Is the lighthouse still lit?',
    });

    expect(outcome.isError).toBeFalsy();
    const posted = (await readMessages(boardPath)).at(-1);
    expect(posted).toMatchObject({
      from: 'dialogue-writer',
      to: 'worldbuilder',
      type: 'question',
      replyTo: inbound.id,
      payload: { body: 'Is the lighthouse still lit?', attachments: [] },
    });
    expect(turn.posts).toHaveLength(1);
  });

  it('rejects posting to yourself or an unknown agent', async () => {
    const post = find(toolsFor('dialogue-writer').tools, 'post_message');
    expect((await post.execute({ to: 'dialogue-writer', type: 'draft', body: 'x' })).isError).toBe(
      true,
    );
    expect((await post.execute({ to: 'producer', type: 'draft', body: 'x' })).isError).toBe(true);
    expect(await readMessages(boardPath)).toHaveLength(1);
  });

  it('only forwards messages the agent sent or received', async () => {
    const private_ = await appendMessage(boardPath, {
      from: 'worldbuilder',
      to: 'showrunner',
      type: 'draft',
      payload: { body: 'World bible' },
    });
    const post = find(toolsFor('dialogue-writer').tools, 'post_message');

    const refused = await post.execute({
      to: 'continuity-editor',
      type: 'draft',
      body: 'See attached',
      attachments: [private_.id],
    });
    expect(refused).toMatchObject({ isError: true });

    const allowed = await post.execute({
      to: 'continuity-editor',
      type: 'draft',
      body: 'See attached',
      attachments: [inbound.id],
    });
    expect(allowed.isError).toBeFalsy();
  });

  it('enforces the per-turn post limit', async () => {
    const post = find(toolsFor('dialogue-writer', 1).tools, 'post_message');
    await post.execute({ to: 'showrunner', type: 'draft', body: 'one' });
    const second = await post.execute({ to: 'showrunner', type: 'draft', body: 'two' });
    expect(second).toMatchObject({ isError: true, text: expect.stringMatching(/limit/) });
  });
});

describe('submit_final', () => {
  it('is offered only to the showrunner', () => {
    expect(toolsFor('dialogue-writer').tools.map((tool) => tool.name)).toEqual(['post_message']);
    expect(toolsFor('showrunner').tools.map((tool) => tool.name)).toContain('submit_final');
  });

  it('accepts only a draft addressed to the showrunner and ends the turn', async () => {
    const draft = await appendMessage(boardPath, {
      from: 'dialogue-writer',
      to: 'showrunner',
      type: 'draft',
      payload: { body: 'The scene.' },
    });
    const turn = toolsFor('showrunner');
    const submit = find(turn.tools, 'submit_final');

    expect((await submit.execute({ title: 'Salt', sceneMessageId: inbound.id })).isError).toBe(
      true,
    );
    expect(turn.finished()).toBe(false);

    expect((await submit.execute({ title: 'Salt', sceneMessageId: draft.id })).isError).toBeFalsy();
    expect(turn.finished()).toBe(true);
    expect((await readMessages(boardPath)).at(-1)).toMatchObject({
      to: 'supervisor',
      type: 'final',
      payload: { title: 'Salt', sceneMessageId: draft.id },
    });
  });
});
