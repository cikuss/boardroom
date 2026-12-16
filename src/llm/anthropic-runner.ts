import { z } from 'zod';
import { postJson } from './http.js';
import {
  RunnerError,
  toJsonSchema,
  type AgentRunner,
  type TurnRequest,
  type TurnResult,
} from './runner.js';
import { executeToolCall } from './tool-call.js';

const contentBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('tool_use'),
    id: z.string(),
    name: z.string(),
    input: z.unknown(),
  }),
]);

// Other block types (thinking, for example) are kept so they can be echoed back verbatim.
const responseSchema = z.object({
  content: z.array(z.looseObject({ type: z.string() })),
});

type ContentBlock = z.infer<typeof contentBlockSchema>;

interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

type ApiMessage =
  | { role: 'user' | 'assistant'; content: string }
  | { role: 'assistant'; content: unknown[] }
  | { role: 'user'; content: ToolResultBlock[] };

/** Messages API tool loop, used when MODEL_PROVIDER=anthropic. */
export class AnthropicRunner implements AgentRunner {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly maxSteps: number,
  ) {}

  async runTurn(request: TurnRequest): Promise<TurnResult> {
    const messages: ApiMessage[] = [...request.history, { role: 'user', content: request.prompt }];
    const tools = request.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: toJsonSchema(tool.schema),
    }));

    for (let step = 0; step < this.maxSteps; step += 1) {
      const raw = await postJson(
        `${this.baseUrl}/messages`,
        { 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
        { model: request.model, max_tokens: 4096, system: request.system, messages, tools },
      );
      const { content } = responseSchema.parse(raw);
      const blocks = content.filter(isKnownBlock);
      const toolUses = blocks.filter((block) => block.type === 'tool_use');

      if (toolUses.length === 0) {
        return {
          text: blocks
            .map((block) => (block.type === 'text' ? block.text : ''))
            .join('')
            .trim(),
        };
      }

      // The assistant turn must be echoed back unchanged so tool_use ids line up.
      messages.push({ role: 'assistant', content });
      const results: ToolResultBlock[] = [];
      for (const use of toolUses) {
        const outcome = await executeToolCall(request.tools, use.name, use.input);
        results.push({
          type: 'tool_result',
          tool_use_id: use.id,
          content: outcome.text,
          ...(outcome.isError ? { is_error: true } : {}),
        });
      }
      messages.push({ role: 'user', content: results });
    }
    throw new RunnerError(`Turn did not finish within ${this.maxSteps} model steps`);
  }
}

function isKnownBlock(block: unknown): block is ContentBlock {
  return contentBlockSchema.safeParse(block).success;
}
