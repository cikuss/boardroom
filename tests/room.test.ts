import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAgentHandler } from '../src/agents/agent.js';
import { runAgentLoop } from '../src/agents/loop.js';
import { AGENT_ROLES, type AgentRoleId } from '../src/agents/roles.js';
import type { AgentRunner, TurnRequest } from '../src/llm/runner.js';
import { appendMessage, readMessages } from '../src/messaging/board.js';
import { resolveFinalScene } from '../src/supervisor/final-scene.js';
import { waitForFinal } from '../src/supervisor/wait-for-final.js';

/**
 * A whole room with scripted models. Each script only sees what a real model would see: its
 * prompt, its own history and its tools. Message ids are recovered from the rendered text,
 * exactly as a model would have to.
 */
type Script = (request: TurnRequest) => Promise<string>;

function lastId(request: TurnRequest, from: string, type: string): string {
  const text = [...request.history.map((turn) => turn.content), request.prompt].join('\n');
  const ids = [
    ...text.matchAll(new RegExp(`\\[message (\\S+) \\| from ${from} \\| type ${type}`, 'g')),
  ];
  const id = ids.at(-1)?.[1];
  if (!id) {
    throw new Error(`no ${type} from ${from} in context`);
  }
  return id;
}

async function call(request: TurnRequest, name: string, args: unknown): Promise<void> {
  const tool = request.tools.find((candidate) => candidate.name === name);
  const outcome = await tool?.execute(args);
  if (!outcome || outcome.isError) {
    throw new Error(`${name} failed: ${outcome?.text ?? 'missing tool'}`);
  }
}

const seenByWorldbuilderOnQuestion: TurnRequest[] = [];
const seenByWriterOnTask: TurnRequest[] = [];

const scripts: Record<AgentRoleId, Script> = {
  showrunner: async (request) => {
    const from = /\| from (\S+) \| type (\S+)/.exec(request.prompt)?.slice(1) ?? [];
    const [sender] = from;
    if (sender === 'supervisor') {
      await call(request, 'post_message', { to: 'worldbuilder', type: 'task', body: 'Build it.' });
    } else if (sender === 'worldbuilder') {
      await call(request, 'post_message', {
        to: 'character-lead',
        type: 'task',
        body: 'Cast it.',
        attachments: [lastId(request, 'worldbuilder', 'draft')],
      });
    } else if (sender === 'character-lead') {
      await call(request, 'post_message', {
        to: 'dialogue-writer',
        type: 'task',
        body: 'Write it.',
        attachments: [
          lastId(request, 'worldbuilder', 'draft'),
          lastId(request, 'character-lead', 'draft'),
        ],
      });
    } else if (sender === 'dialogue-writer') {
      await call(request, 'post_message', {
        to: 'continuity-editor',
        type: 'task',
        body: 'Review it.',
        attachments: [lastId(request, 'dialogue-writer', 'draft')],
      });
    } else if (sender === 'continuity-editor') {
      await call(request, 'submit_final', {
        title: 'Amber Light',
        sceneMessageId: lastId(request, 'dialogue-writer', 'draft'),
      });
    }
    return 'ok';
  },
  worldbuilder: async (request) => {
    if (request.prompt.includes('| type question')) {
      seenByWorldbuilderOnQuestion.push(request);
      const remembersLamp = request.history.some((turn) => turn.content.includes('lamp is amber'));
      await call(request, 'post_message', {
        to: 'dialogue-writer',
        type: 'answer',
        body: remembersLamp ? 'Per my bible, the lamp is amber.' : 'I do not remember.',
      });
    } else {
      await call(request, 'post_message', {
        to: 'showrunner',
        type: 'draft',
        body: 'WORLD: a drowned coast; the lamp is amber.',
      });
    }
    return 'ok';
  },
  'character-lead': async (request) => {
    await call(request, 'post_message', {
      to: 'showrunner',
      type: 'draft',
      body: 'CAST: Mara, keeper.',
    });
    return 'ok';
  },
  'dialogue-writer': async (request) => {
    if (request.prompt.includes('| type task')) {
      seenByWriterOnTask.push(request);
      await call(request, 'post_message', {
        to: 'worldbuilder',
        type: 'question',
        body: 'What colour is the lamp?',
      });
    } else {
      await call(request, 'post_message', {
        to: 'showrunner',
        type: 'draft',
        body: 'Mara trims the amber lamp and waits for the ship.',
      });
    }
    return 'ok';
  },
  'continuity-editor': async (request) => {
    await call(request, 'post_message', {
      to: 'showrunner',
      type: 'review',
      body: 'VERDICT: accept',
    });
    return 'ok';
  },
};

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'boardroom-room-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('writers room', () => {
  it('reaches a final scene through agent-chosen messages only', async () => {
    const boardPath = join(directory, 'shared', 'board.jsonl');
    const lifetime = new AbortController();
    await appendMessage(boardPath, {
      from: 'supervisor',
      to: 'showrunner',
      type: 'task',
      payload: { logline: 'A keeper and a ghost ship.', genre: 'ghost story', maxRounds: 1 },
    });

    const loops = AGENT_ROLES.map((role) => {
      const runner: AgentRunner = {
        runTurn: async (request) => ({ text: await scripts[role](request) }),
      };
      return runAgentLoop({
        role,
        boardPath,
        memoryPath: join(directory, 'memory', `${role}.json`),
        handle: createAgentHandler({
          role,
          boardPath,
          runner,
          model: 'scripted',
          historyCharBudget: 50_000,
          maxPostsPerTurn: 3,
        }),
        pollIntervalMs: 5,
        signal: lifetime.signal,
        log: () => undefined,
      });
    });

    const final = await waitForFinal(boardPath, { timeoutMs: 10_000, pollIntervalMs: 5 });
    lifetime.abort();
    await Promise.all(loops);

    const board = await readMessages(boardPath);
    expect(resolveFinalScene(final, board)).toEqual({
      title: 'Amber Light',
      scene: 'Mara trims the amber lamp and waits for the ship.',
      author: 'dialogue-writer',
    });

    // The writer received the world and cast by reference, inlined into its prompt.
    expect(seenByWriterOnTask[0]?.prompt).toContain('WORLD: a drowned coast');
    expect(seenByWriterOnTask[0]?.prompt).toContain('CAST: Mara');
    // The worldbuilder answered the question from its own memory, not from the board.
    expect(board.find((message) => message.type === 'answer')?.payload.body).toBe(
      'Per my bible, the lamp is amber.',
    );
    expect(seenByWorldbuilderOnQuestion[0]?.history.length).toBeGreaterThan(0);
  });
});
