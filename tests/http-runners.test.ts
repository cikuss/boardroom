import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AnthropicRunner } from '../src/llm/anthropic-runner.js';
import { OpenAiRunner } from '../src/llm/openai-runner.js';
import { defineTool, type TurnRequest } from '../src/llm/runner.js';

function recordingTool() {
  const calls: unknown[] = [];
  const tool = defineTool(
    'post_message',
    'Post a message',
    z.object({ to: z.string(), body: z.string() }),
    async (args) => {
      calls.push(args);
      return { text: 'Posted.' };
    },
  );
  return { tool, calls };
}

function request(tool: TurnRequest['tools'][number]): TurnRequest {
  return {
    model: 'test-model',
    system: 'You are the worldbuilder.',
    history: [
      { role: 'user', content: 'earlier task' },
      { role: 'assistant', content: 'earlier world bible' },
    ],
    prompt: 'What colour is the lamp?',
    tools: [tool],
  };
}

/** Queues JSON responses and keeps every request body for inspection. */
function stubFetch(responses: unknown[]) {
  const bodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return new Response(JSON.stringify(responses.shift()), { status: 200 });
    }),
  );
  return bodies;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OpenAiRunner', () => {
  it('runs tool calls until the model answers in text, sending history as messages', async () => {
    const { tool, calls } = recordingTool();
    const bodies = stubFetch([
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'post_message', arguments: '{"to":"writer","body":"Amber."}' },
                },
              ],
            },
          },
        ],
      },
      { choices: [{ message: { content: 'Answered the writer.' } }] },
    ]);

    const result = await new OpenAiRunner('https://example.test/v1', 'key', 4).runTurn(
      request(tool),
    );

    expect(result.text).toBe('Answered the writer.');
    expect(calls).toEqual([{ to: 'writer', body: 'Amber.' }]);
    expect(bodies[0]?.messages).toEqual([
      { role: 'system', content: 'You are the worldbuilder.' },
      { role: 'user', content: 'earlier task' },
      { role: 'assistant', content: 'earlier world bible' },
      { role: 'user', content: 'What colour is the lamp?' },
    ]);
    expect(bodies[1]?.messages).toContainEqual({
      role: 'tool',
      tool_call_id: 'call_1',
      content: 'Posted.',
    });
  });

  it('reports invalid tool arguments back to the model instead of throwing', async () => {
    const { tool, calls } = recordingTool();
    const bodies = stubFetch([
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'post_message', arguments: '{"to":"writer"}' },
                },
              ],
            },
          },
        ],
      },
      { choices: [{ message: { content: 'Gave up.' } }] },
    ]);

    await new OpenAiRunner('https://example.test/v1', 'key', 4).runTurn(request(tool));

    expect(calls).toEqual([]);
    const toolMessage = (bodies[1]?.messages as Array<Record<string, unknown>>).at(-1);
    expect(String(toolMessage?.content)).toMatch(/Invalid arguments/);
  });

  it('fails when the model never stops calling tools', async () => {
    const { tool } = recordingTool();
    const looping = {
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                id: 'c',
                type: 'function',
                function: { name: 'post_message', arguments: '{"to":"a","body":"b"}' },
              },
            ],
          },
        },
      ],
    };
    stubFetch([looping, looping]);
    await expect(
      new OpenAiRunner('https://example.test/v1', 'key', 2).runTurn(request(tool)),
    ).rejects.toThrow(/2 model steps/);
  });
});

describe('AnthropicRunner', () => {
  it('echoes tool_use blocks and returns tool_result blocks', async () => {
    const { tool, calls } = recordingTool();
    const bodies = stubFetch([
      {
        content: [
          { type: 'text', text: 'Let me answer.' },
          {
            type: 'tool_use',
            id: 'tu_1',
            name: 'post_message',
            input: { to: 'writer', body: 'Amber.' },
          },
        ],
      },
      { content: [{ type: 'text', text: 'Done.' }] },
    ]);

    const result = await new AnthropicRunner('https://example.test/v1', 'key', 4).runTurn(
      request(tool),
    );

    expect(result.text).toBe('Done.');
    expect(calls).toEqual([{ to: 'writer', body: 'Amber.' }]);
    expect(bodies[0]).toMatchObject({ system: 'You are the worldbuilder.' });
    expect(bodies[0]?.tools).toEqual([
      expect.objectContaining({ name: 'post_message', input_schema: expect.any(Object) }),
    ]);
    const followUp = bodies[1]?.messages as Array<Record<string, unknown>>;
    expect(followUp.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'Posted.' }],
    });
  });
});
