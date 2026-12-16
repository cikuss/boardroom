import { z } from 'zod';
import { postJson } from './http.js';
import {
  RunnerError,
  toJsonSchema,
  type AgentRunner,
  type AgentTool,
  type TurnRequest,
  type TurnResult,
} from './runner.js';
import { executeToolCall } from './tool-call.js';

const toolCallSchema = z.object({
  id: z.string(),
  type: z.literal('function'),
  function: z.object({ name: z.string(), arguments: z.string() }),
});

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable(),
          tool_calls: z.array(toolCallSchema).nullish(),
        }),
      }),
    )
    .min(1),
});

type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: z.infer<typeof toolCallSchema>[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/** Chat Completions tool loop, for OpenAI and any OpenAI-compatible endpoint. */
export class OpenAiRunner implements AgentRunner {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly maxSteps: number,
  ) {}

  async runTurn(request: TurnRequest): Promise<TurnResult> {
    const messages: ChatMessage[] = [
      { role: 'system', content: request.system },
      ...request.history,
      { role: 'user', content: request.prompt },
    ];

    for (let step = 0; step < this.maxSteps; step += 1) {
      const raw = await postJson(
        `${this.baseUrl}/chat/completions`,
        { authorization: `Bearer ${this.apiKey}` },
        { model: request.model, messages, tools: describeTools(request.tools) },
      );
      const message = responseSchema.parse(raw).choices[0]?.message;
      if (!message) {
        throw new RunnerError('Chat completion returned no choices');
      }

      const calls = message.tool_calls ?? [];
      if (calls.length === 0) {
        return { text: message.content ?? '' };
      }

      messages.push({ role: 'assistant', content: message.content, tool_calls: calls });
      for (const call of calls) {
        const outcome = await executeToolCall(
          request.tools,
          call.function.name,
          call.function.arguments,
        );
        messages.push({ role: 'tool', tool_call_id: call.id, content: outcome.text });
      }
    }
    throw new RunnerError(`Turn did not finish within ${this.maxSteps} model steps`);
  }
}

function describeTools(tools: AgentTool[]) {
  return tools.length === 0
    ? undefined
    : tools.map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: toJsonSchema(tool.schema),
        },
      }));
}
