import type { BoardroomConfig } from '../config/env.js';

export const AGENT_ROLES = [
  'showrunner',
  'worldbuilder',
  'character-lead',
  'dialogue-writer',
  'continuity-editor',
] as const;

export type AgentRoleId = (typeof AGENT_ROLES)[number];

export function isAgentRole(value: string): value is AgentRoleId {
  return (AGENT_ROLES as readonly string[]).includes(value);
}

export function modelForRole(config: BoardroomConfig, role: AgentRoleId): string {
  switch (role) {
    case 'showrunner':
      return config.models.showrunner;
    case 'worldbuilder':
      return config.models.worldbuilder;
    case 'character-lead':
      return config.models.character;
    case 'dialogue-writer':
      return config.models.writer;
    case 'continuity-editor':
      return config.models.editor;
  }
}
