import { z } from 'zod';
import { appendMessage, readMessages } from '../messaging/board.js';
import { defineTool, type AgentTool } from '../llm/runner.js';
import type { BoardMessage } from '../types/message.js';
import { SUPERVISOR } from '../types/payloads.js';
import { AGENT_ROLES, type AgentRoleId } from './roles.js';

const POSTABLE_TYPES = ['task', 'question', 'answer', 'draft', 'review'] as const;

export interface PostRecord {
  to: string;
  type: string;
  body: string;
  attachments: string[];
}

export interface TurnTools {
  tools: AgentTool[];
  /** What the agent posted during the turn, for its own memory. */
  posts: PostRecord[];
  /** Set once the showrunner has submitted the final scene. */
  finished(): boolean;
}

export interface TurnToolOptions {
  role: AgentRoleId;
  boardPath: string;
  inbound: BoardMessage;
  maxPostsPerTurn: number;
}

/**
 * Builds the tools for one turn. The rules that keep agents isolated live here, in code, so a
 * model cannot talk its way around them: no posting to yourself, no forwarding a message you
 * were not party to, and a per-turn cap on posts.
 */
export function createTurnTools(options: TurnToolOptions): TurnTools {
  const { role, boardPath, inbound, maxPostsPerTurn } = options;
  const posts: PostRecord[] = [];
  let finished = false;
  const recipients = AGENT_ROLES.filter((other) => other !== role);

  const postMessage = defineTool(
    'post_message',
    'Post a message to another agent on the shared board. This is the only way to reach them.',
    z.object({
      to: z.enum(recipients as [AgentRoleId, ...AgentRoleId[]]).describe('Recipient agent'),
      type: z.enum(POSTABLE_TYPES).describe('task, question, answer, draft or review'),
      body: z.string().min(1).describe('The message text'),
      attachments: z
        .array(z.string())
        .default([])
        .describe('Ids of messages you sent or received to forward with this one'),
    }),
    async (args) => {
      if (posts.length >= maxPostsPerTurn) {
        return { text: `Post limit of ${maxPostsPerTurn} per turn reached.`, isError: true };
      }
      const problem = await checkAttachments(boardPath, role, args.attachments);
      if (problem) {
        return { text: problem, isError: true };
      }
      const posted = await appendMessage(boardPath, {
        from: role,
        to: args.to,
        type: args.type,
        payload: { body: args.body, attachments: args.attachments },
        replyTo: inbound.id,
      });
      posts.push({ to: args.to, type: args.type, body: args.body, attachments: args.attachments });
      return { text: `Posted message ${posted.id} to ${args.to}.` };
    },
  );

  const tools = [postMessage];
  if (role === 'showrunner') {
    tools.push(
      defineTool(
        'submit_final',
        'Close the room by naming the accepted draft. Ends the run.',
        z.object({
          title: z.string().min(1).describe('Title for the finished scene'),
          sceneMessageId: z.string().describe('Id of the draft message you accept'),
        }),
        async (args) => {
          if (finished) {
            return { text: 'The final scene was already submitted.', isError: true };
          }
          const draft = (await readMessages(boardPath)).find(
            (message) => message.id === args.sceneMessageId,
          );
          if (!draft || draft.type !== 'draft' || draft.to !== role) {
            return { text: 'sceneMessageId must be a draft that was sent to you.', isError: true };
          }
          await appendMessage(boardPath, {
            from: role,
            to: SUPERVISOR,
            type: 'final',
            payload: { title: args.title, sceneMessageId: draft.id },
            replyTo: inbound.id,
          });
          finished = true;
          posts.push({ to: SUPERVISOR, type: 'final', body: args.title, attachments: [draft.id] });
          return { text: 'Final scene submitted. The room is closed.' };
        },
      ),
    );
  }

  return { tools, posts, finished: () => finished };
}

async function checkAttachments(
  boardPath: string,
  role: string,
  attachments: string[],
): Promise<string | undefined> {
  if (attachments.length === 0) {
    return undefined;
  }
  const board = await readMessages(boardPath);
  for (const id of attachments) {
    const message = board.find((candidate) => candidate.id === id);
    if (!message) {
      return `Attachment ${id} does not exist on the board.`;
    }
    if (message.from !== role && message.to !== role) {
      return `You can only forward messages you sent or received; ${id} was not yours.`;
    }
  }
  return undefined;
}
