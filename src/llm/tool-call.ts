import type { AgentTool, ToolOutcome } from './runner.js';

/** Runs one model-requested tool call. Bad names or arguments go back to the model as errors. */
export async function executeToolCall(
  tools: AgentTool[],
  name: string,
  rawArgs: string | unknown,
): Promise<ToolOutcome> {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) {
    return { text: `Unknown tool: ${name}`, isError: true };
  }

  let args: unknown = rawArgs;
  if (typeof rawArgs === 'string') {
    try {
      args = rawArgs.trim() === '' ? {} : JSON.parse(rawArgs);
    } catch {
      return { text: 'Tool arguments were not valid JSON', isError: true };
    }
  }
  return tool.execute(args);
}
