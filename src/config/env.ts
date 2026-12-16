import 'dotenv/config';
import { z } from 'zod';

export const providerSchema = z.enum(['claude-agent', 'openai', 'anthropic', 'openai-compatible']);
export type Provider = z.infer<typeof providerSchema>;

export interface RoleModels {
  showrunner: string;
  worldbuilder: string;
  character: string;
  writer: string;
  editor: string;
}

export interface BoardroomConfig {
  provider: Provider;
  apiKey: string;
  baseUrl: string;
  models: RoleModels;
  pollIntervalMs: number;
  runTimeoutMs: number;
  historyCharBudget: number;
  maxPostsPerTurn: number;
  maxToolSteps: number;
  maxBoardMessages: number;
  outputDir: string;
}

export class BoardroomConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BoardroomConfigurationError';
  }
}

const envSchema = z.object({
  MODEL_PROVIDER: providerSchema.default('claude-agent'),
  MODEL_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  MODEL_BASE_URL: z.string().url().optional(),
  SHOWRUNNER_MODEL: z.string().min(1).optional(),
  WORLDBUILDER_MODEL: z.string().min(1).optional(),
  CHARACTER_MODEL: z.string().min(1).optional(),
  WRITER_MODEL: z.string().min(1).optional(),
  EDITOR_MODEL: z.string().min(1).optional(),
  POLL_INTERVAL_MS: z.coerce.number().int().min(100).max(10_000).default(400),
  RUN_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(600_000),
  HISTORY_CHAR_BUDGET: z.coerce.number().int().min(1_000).max(1_000_000).default(60_000),
  MAX_POSTS_PER_TURN: z.coerce.number().int().min(1).max(10).default(3),
  MAX_TOOL_STEPS: z.coerce.number().int().min(2).max(30).default(8),
  MAX_BOARD_MESSAGES: z.coerce.number().int().min(10).max(1_000).default(60),
  OUTPUT_DIR: z.string().min(1).default('output'),
});

const defaults: Record<Provider, RoleModels> = {
  'claude-agent': {
    showrunner: 'claude-sonnet-5-5',
    worldbuilder: 'claude-sonnet-5-5',
    character: 'claude-sonnet-5-5',
    writer: 'claude-sonnet-5-5',
    editor: 'claude-haiku-5-5',
  },
  openai: {
    showrunner: 'gpt-4.1',
    worldbuilder: 'gpt-4.1',
    character: 'gpt-4.1',
    writer: 'gpt-4.1',
    editor: 'gpt-4.1-mini',
  },
  anthropic: {
    showrunner: 'claude-sonnet-5-5',
    worldbuilder: 'claude-sonnet-5-5',
    character: 'claude-sonnet-5-5',
    writer: 'claude-sonnet-5-5',
    editor: 'claude-haiku-5-5',
  },
  'openai-compatible': {
    showrunner: 'gpt-4.1',
    worldbuilder: 'gpt-4.1',
    character: 'gpt-4.1',
    writer: 'gpt-4.1',
    editor: 'gpt-4.1-mini',
  },
};

const baseUrls: Record<Provider, string> = {
  'claude-agent': '',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  'openai-compatible': '',
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BoardroomConfig {
  const parsed = envSchema.parse(env);
  const provider = parsed.MODEL_PROVIDER;
  const providerKey =
    provider === 'anthropic' || provider === 'claude-agent'
      ? parsed.ANTHROPIC_API_KEY
      : parsed.OPENAI_API_KEY;
  const apiKey = parsed.MODEL_API_KEY ?? providerKey;
  if (!apiKey) {
    throw new BoardroomConfigurationError(
      'No API key found. Set ANTHROPIC_API_KEY (Claude Agent SDK) or MODEL_API_KEY/OPENAI_API_KEY.',
    );
  }

  const baseUrl = parsed.MODEL_BASE_URL ?? baseUrls[provider];
  if (provider === 'openai-compatible' && !baseUrl) {
    throw new BoardroomConfigurationError(
      'MODEL_BASE_URL is required for openai-compatible providers.',
    );
  }

  const modelDefaults = defaults[provider];
  return {
    provider,
    apiKey,
    baseUrl: baseUrl.replace(/\/$/, ''),
    models: {
      showrunner: parsed.SHOWRUNNER_MODEL ?? modelDefaults.showrunner,
      worldbuilder: parsed.WORLDBUILDER_MODEL ?? modelDefaults.worldbuilder,
      character: parsed.CHARACTER_MODEL ?? modelDefaults.character,
      writer: parsed.WRITER_MODEL ?? modelDefaults.writer,
      editor: parsed.EDITOR_MODEL ?? modelDefaults.editor,
    },
    pollIntervalMs: parsed.POLL_INTERVAL_MS,
    runTimeoutMs: parsed.RUN_TIMEOUT_MS,
    historyCharBudget: parsed.HISTORY_CHAR_BUDGET,
    maxPostsPerTurn: parsed.MAX_POSTS_PER_TURN,
    maxToolSteps: parsed.MAX_TOOL_STEPS,
    maxBoardMessages: parsed.MAX_BOARD_MESSAGES,
    outputDir: parsed.OUTPUT_DIR,
  };
}
