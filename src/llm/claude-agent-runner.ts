import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk';
import { renderTranscript } from './history.js';
import {
  RunnerError,
  type AgentRunner,
  type AgentTool,
  type TurnRequest,
  type TurnResult,
} from './runner.js';

const SERVER_NAME = 'board';
const TURN_TIMEOUT_MS = 180_000;

/**
 * Runs a turn through the Claude Agent SDK. Board tools are exposed as an in-process MCP server,
 * Claude Code's built-in tools are switched off, and sessions are not persisted: the agent's
 * memory file, not ~/.claude, is the only place its history lives.
 */
export class ClaudeAgentRunner implements AgentRunner {
  constructor(private readonly maxSteps: number) {}

  async runTurn(request: TurnRequest): Promise<TurnResult> {
    const server = createSdkMcpServer({
      name: SERVER_NAME,
      version: '1.0.0',
      tools: request.tools.map(toSdkTool),
    });

    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), TURN_TIMEOUT_MS);
    try {
      for await (const message of query({
        prompt: singleMessage(renderTranscript(request.history, request.prompt)),
        options: {
          model: request.model,
          systemPrompt: request.system,
          maxTurns: this.maxSteps,
          tools: [],
          mcpServers: { [SERVER_NAME]: server },
          allowedTools: request.tools.map((board) => `mcp__${SERVER_NAME}__${board.name}`),
          settingSources: [],
          persistSession: false,
          abortController,
        },
      })) {
        if (message.type === 'result') {
          if (message.subtype !== 'success') {
            throw new RunnerError(`Claude Agent SDK finished with ${message.subtype}`);
          }
          return { text: message.result };
        }
      }
      throw new RunnerError('Claude Agent SDK returned no result');
    } finally {
      clearTimeout(timeout);
    }
  }
}

function toSdkTool(board: AgentTool) {
  return tool(board.name, board.description, board.schema.shape, async (args) => {
    const outcome = await board.execute(args);
    return { content: [{ type: 'text', text: outcome.text }], isError: outcome.isError ?? false };
  });
}

// In-process MCP tools need streaming input mode, so the prompt is sent as a one-message stream.
async function* singleMessage(text: string) {
  yield {
    type: 'user' as const,
    message: { role: 'user' as const, content: text },
    parent_tool_use_id: null,
  };
}
