import {
  lastUserText,
  messageText,
  systemText,
  type ChatRequest,
  type Responder,
} from './stub-server.js';

/**
 * Scripted replies for boardroom. The writer asks the worldbuilder a question mid-task, and the
 * editor asks for one revision before accepting, so a demo run shows both. Each agent's turn is
 * a single tool call. Nothing here was written by a model.
 */

const WORLD =
  'WORLD: a northern lighthouse cut off by the tide. Letters arrive only at low tide. The lamp is amber, and it has not been dark in forty years.';
const CAST = 'CAST: Mara Voss, the keeper, who schedules her grief; Tobin, her lost brother.';
const DRAFT_ONE =
  'Mara found the letter dry on the wet step. She did not read it. She polished the brass until the tide had gone back out.';
const DRAFT_TWO =
  'Mara found the letter dry on the wet step, sealed with tar the way the Meridian’s crew did it. She knew the hand at once. She did not read it; she polished the amber lamp until the tide had gone back out, and then she read it anyway.';

type Reply = ReturnType<Responder>;

function post(args: { to: string; type: string; body: string; attachments?: string[] }): Reply {
  return { tool: { name: 'post_message', args } };
}

/** The most recent id of a message from `from` of `type` anywhere in the conversation. */
function lastId(request: ChatRequest, from: string, type: string): string[] {
  const text = request.messages.map(messageText).join('\n');
  const pattern = new RegExp(`\\[message (\\S+) \\| from ${from} \\| type ${type}`, 'g');
  const id = [...text.matchAll(pattern)].at(-1)?.[1];
  return id ? [id] : [];
}

export const respond: Responder = (request) => {
  const system = systemText(request);
  const prompt = lastUserText(request);
  const header = /\| from (\S+) \| type (\S+)/.exec(prompt);
  const from = header?.[1];
  const type = header?.[2];
  const alreadyActed = request.messages.some((message) => message.role === 'tool');
  if (alreadyActed) {
    return { text: 'Done for this turn.' };
  }

  if (system.includes('You are the Showrunner')) {
    return showrunner(request, prompt, from);
  }
  if (system.includes('You are the Worldbuilder')) {
    return type === 'question'
      ? post({
          to: 'dialogue-writer',
          type: 'answer',
          body: 'The lamp is amber, as in my bible, and it has never been dark.',
        })
      : post({ to: 'showrunner', type: 'draft', body: WORLD });
  }
  if (system.includes('You are the Character Lead')) {
    return post({ to: 'showrunner', type: 'draft', body: CAST });
  }
  if (system.includes('You are the Dialogue Writer')) {
    if (prompt.includes('VERDICT: revise')) {
      return post({ to: 'showrunner', type: 'draft', body: DRAFT_TWO });
    }
    return type === 'task'
      ? post({
          to: 'worldbuilder',
          type: 'question',
          body: 'What colour is the lamp, and has it ever gone dark?',
        })
      : post({ to: 'showrunner', type: 'draft', body: DRAFT_ONE });
  }
  // The second draft is attached inline to the editor's task, so its wording marks the re-review.
  const accepted = prompt.includes('sealed with tar');
  return post({
    to: 'showrunner',
    type: 'review',
    body: accepted
      ? 'VERDICT: accept\nThe seed for the handwriting is now on the page.'
      : 'VERDICT: revise\nShow how Mara recognises the handwriting; it is asserted, not seeded.',
  });
};

function showrunner(request: ChatRequest, prompt: string, from: string | undefined): Reply {
  switch (from) {
    case 'supervisor':
      return post({ to: 'worldbuilder', type: 'task', body: 'Build the world for this brief.' });
    case 'worldbuilder':
      return post({
        to: 'character-lead',
        type: 'task',
        body: 'Design the cast for this world.',
        attachments: lastId(request, 'worldbuilder', 'draft'),
      });
    case 'character-lead':
      return post({
        to: 'dialogue-writer',
        type: 'task',
        body: 'Write the scene.',
        attachments: [
          ...lastId(request, 'worldbuilder', 'draft'),
          ...lastId(request, 'character-lead', 'draft'),
        ],
      });
    case 'dialogue-writer':
      return post({
        to: 'continuity-editor',
        type: 'task',
        body: 'Review this draft against the world and cast.',
        attachments: lastId(request, 'dialogue-writer', 'draft'),
      });
    default:
      return prompt.includes('VERDICT: revise')
        ? post({
            to: 'dialogue-writer',
            type: 'task',
            body: 'Revise the scene to resolve the editor’s notes.',
            attachments: lastId(request, 'continuity-editor', 'review'),
          })
        : {
            tool: {
              name: 'submit_final',
              args: {
                title: 'Low Tide',
                sceneMessageId: lastId(request, 'dialogue-writer', 'draft')[0],
              },
            },
          };
  }
}
