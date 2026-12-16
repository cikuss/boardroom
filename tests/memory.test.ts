import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createMemory,
  loadMemory,
  rememberMessage,
  saveMemory,
  selectUnseenMessages,
} from '../src/messaging/memory.js';
import { createBoardMessage } from '../src/types/message.js';

const toWriter = createBoardMessage({
  from: 'showrunner',
  to: 'dialogue-writer',
  type: 'task',
  payload: { round: 1 },
});

const toEditor = createBoardMessage({
  from: 'showrunner',
  to: 'continuity-editor',
  type: 'task',
  payload: { round: 1 },
});

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'boardroom-memory-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('agent memory', () => {
  it('selects only unseen messages addressed to the agent', () => {
    const memory = createMemory('dialogue-writer');
    expect(selectUnseenMessages([toWriter, toEditor], memory, 'dialogue-writer')).toEqual([
      toWriter,
    ]);
  });

  it('does not re-deliver seen messages', () => {
    const memory = rememberMessage(createMemory('dialogue-writer'), toWriter, {
      inbound: 'task',
      reply: 'done',
    });
    expect(selectUnseenMessages([toWriter], memory, 'dialogue-writer')).toEqual([]);
  });

  it('persists history and seen ids per agent file', async () => {
    const path = join(directory, 'dialogue-writer.json');
    const memory = rememberMessage(createMemory('dialogue-writer'), toWriter, {
      inbound: 'task',
      reply: 'drafted',
    });
    await saveMemory(path, memory);

    const loaded = await loadMemory(path, 'dialogue-writer');
    expect(loaded.seen).toContain(toWriter.id);
    expect(loaded.history).toHaveLength(2);
    expect(loaded.history[1]).toMatchObject({ role: 'assistant', content: 'drafted' });
  });

  it('replaces memory atomically without leaving temp files', async () => {
    const path = join(directory, 'dialogue-writer.json');
    await saveMemory(path, createMemory('dialogue-writer'));
    await saveMemory(
      path,
      rememberMessage(createMemory('dialogue-writer'), toWriter, {
        inbound: 'task',
        reply: 'drafted',
      }),
    );

    expect(await readdir(directory)).toEqual(['dialogue-writer.json']);
    expect((await loadMemory(path, 'dialogue-writer')).seen).toEqual([toWriter.id]);
  });

  it('creates empty memory when the file is absent', async () => {
    const loaded = await loadMemory(join(directory, 'missing.json'), 'worldbuilder');
    expect(loaded).toEqual({ agent: 'worldbuilder', seen: [], history: [] });
  });
});
