import { z } from 'zod';

export const SUPERVISOR = 'supervisor';

export const agentErrorPayloadSchema = z.object({
  error: z.string().min(1),
});

export const kickoffPayloadSchema = z.object({
  logline: z.string().min(1),
  genre: z.string().min(1),
  maxRounds: z.number().int().min(0).max(3),
});

/** What agents post to each other: free text plus messages forwarded by reference. */
export const agentMessagePayloadSchema = z.object({
  body: z.string().min(1),
  attachments: z.array(z.string().uuid()).default([]),
});

/** The showrunner names the accepted draft instead of retyping it. */
export const finalPayloadSchema = z.object({
  title: z.string().min(1),
  sceneMessageId: z.string().uuid(),
});

export type KickoffPayload = z.infer<typeof kickoffPayloadSchema>;
export type AgentMessagePayload = z.infer<typeof agentMessagePayloadSchema>;
export type FinalPayload = z.infer<typeof finalPayloadSchema>;
