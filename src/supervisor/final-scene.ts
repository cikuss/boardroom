import type { BoardMessage } from '../types/message.js';
import { agentMessagePayloadSchema, finalPayloadSchema } from '../types/payloads.js';
import { RunFailedError } from './wait-for-final.js';

export interface FinalScene {
  title: string;
  scene: string;
  author: string;
}

/** Looks up the draft the showrunner accepted, so the scene is exactly what the writer wrote. */
export function resolveFinalScene(final: BoardMessage, board: BoardMessage[]): FinalScene {
  const { title, sceneMessageId } = finalPayloadSchema.parse(final.payload);
  const draft = board.find((message) => message.id === sceneMessageId);
  if (!draft) {
    throw new RunFailedError(`The accepted draft ${sceneMessageId} is not on the board`);
  }
  const { body } = agentMessagePayloadSchema.parse(draft.payload);
  return { title, scene: body, author: draft.from };
}
