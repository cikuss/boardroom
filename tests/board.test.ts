import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendMessage, readMessages } from '../src/messaging/board.js';

let directory: string;
let boardPath: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'boardroom-board-'));
  boardPath = join(directory, 'shared', 'board.jsonl');
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('board', () => {
  it('returns no messages before the file exists', async () => {
    expect(await readMessages(boardPath)).toEqual([]);
  });

  it('survives concurrent atomic appends', async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        appendMessage(boardPath, {
          from: `agent-${index % 4}`,
          to: 'showrunner',
          type: 'status',
          payload: { index },
        }),
      ),
    );

    const messages = await readMessages(boardPath);
    expect(messages).toHaveLength(20);
    expect(new Set(messages.map((message) => message.id)).size).toBe(20);
    expect(messages.every((message) => message.replyTo === null)).toBe(true);
  });

  it('preserves reply links and typed payloads', async () => {
    const first = await appendMessage(boardPath, {
      from: 'supervisor',
      to: 'showrunner',
      type: 'task',
      payload: { logline: 'A test.' },
    });
    await appendMessage(boardPath, {
      from: 'showrunner',
      to: 'worldbuilder',
      type: 'question',
      payload: { about: 'setting' },
      replyTo: first.id,
    });

    const messages = await readMessages(boardPath);
    expect(messages[1]?.replyTo).toBe(first.id);
    expect(messages[1]?.type).toBe('question');
  });

  it('rejects corrupted lines', async () => {
    await appendMessage(boardPath, {
      from: 'supervisor',
      to: 'showrunner',
      type: 'status',
      payload: {},
    });
    const raw = await readFile(boardPath, 'utf8');
    await writeFile(boardPath, `${raw}{"broken":true}\n`, 'utf8');
    await expect(readMessages(boardPath)).rejects.toThrow(/Invalid board message/);
  });

  it('rejects lines that are not JSON with the line number', async () => {
    await appendMessage(boardPath, {
      from: 'supervisor',
      to: 'showrunner',
      type: 'status',
      payload: {},
    });
    const raw = await readFile(boardPath, 'utf8');
    await writeFile(boardPath, `${raw}not json\n`, 'utf8');
    await expect(readMessages(boardPath)).rejects.toThrow(/line 2/);
  });

  it('ignores a trailing line that another writer has not finished', async () => {
    const first = await appendMessage(boardPath, {
      from: 'supervisor',
      to: 'showrunner',
      type: 'task',
      payload: { logline: 'A test.' },
    });
    const raw = await readFile(boardPath, 'utf8');
    await writeFile(boardPath, `${raw}{"id":"half-writ`, 'utf8');

    const messages = await readMessages(boardPath);
    expect(messages.map((message) => message.id)).toEqual([first.id]);
  });
});
