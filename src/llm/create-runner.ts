import type { BoardroomConfig } from '../config/env.js';
import { AnthropicRunner } from './anthropic-runner.js';
import { ClaudeAgentRunner } from './claude-agent-runner.js';
import { OpenAiRunner } from './openai-runner.js';
import type { AgentRunner } from './runner.js';

export function createRunner(config: BoardroomConfig): AgentRunner {
  switch (config.provider) {
    case 'claude-agent':
      return new ClaudeAgentRunner(config.maxToolSteps);
    case 'anthropic':
      return new AnthropicRunner(config.baseUrl, config.apiKey, config.maxToolSteps);
    case 'openai':
    case 'openai-compatible':
      return new OpenAiRunner(config.baseUrl, config.apiKey, config.maxToolSteps);
  }
}
