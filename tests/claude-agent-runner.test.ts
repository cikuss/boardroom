import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../src/llm/runner.js';

interface FakeSdkTool {
  name: string;
  handler: (args: unknown) => Promise<{ content: Array<{ text: string }>; isError: boolean }>;
}

const captured: { options?: Record<string, unknown>; prompt?: unknown } = {};

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  tool: (name: string, _description: string, _shape: unknown, handler: FakeSdkTool['handler']) => ({
    name,
    handler,
  }),
  createSdkMcpServer: (config: { tools: FakeSdkTool[] }) => config,
  query: ({ prompt, options }: { prompt: unknown; options: Record<string, unknown> }) => {
    captured.prompt = prompt;
    captured.options = options;
    return (async function* () {
      // Behave like the SDK: the model calls the board tool, then finishes.
      const servers = options.mcpServers as Record<string, { tools: FakeSdkTool[] }>;
      const post = servers.board?.tools.find((candidate) => candidate.name === 'post_message');
      const outcome = await post?.handler({ to: 'showrunner', body: 'World bible' });
      yield {
        type: 'result',
        subtype: 'success',
        result: `tool said: ${outcome?.content[0]?.text}`,
      };
    })();
  },
}));

const { ClaudeAgentRunner } = await import('../src/llm/claude-agent-runner.js');

describe('ClaudeAgentRunner', () => {
  it('exposes board tools as an in-process MCP server with built-in tools disabled', async () => {
    const posted: unknown[] = [];
    const post = defineTool(
      'post_message',
      'Post a message',
      z.object({ to: z.string(), body: z.string() }),
      async (args) => {
        posted.push(args);
        return { text: 'Posted.' };
      },
    );

    const result = await new ClaudeAgentRunner(6).runTurn({
      model: 'claude-test',
      system: 'You are the worldbuilder.',
      history: [
        { role: 'user', content: 'earlier task' },
        { role: 'assistant', content: 'earlier bible' },
      ],
      prompt: 'Build the world.',
      tools: [post],
    });

    expect(result.text).toBe('tool said: Posted.');
    expect(posted).toEqual([{ to: 'showrunner', body: 'World bible' }]);
    expect(captured.options).toMatchObject({
      model: 'claude-test',
      systemPrompt: 'You are the worldbuilder.',
      maxTurns: 6,
      tools: [],
      allowedTools: ['mcp__board__post_message'],
      persistSession: false,
      settingSources: [],
    });

    const messages = [];
    for await (const message of captured.prompt as AsyncIterable<{
      message: { content: string };
    }>) {
      messages.push(message);
    }
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message.content).toContain('earlier bible');
    expect(messages[0]?.message.content).toContain('Build the world.');
  });
});
