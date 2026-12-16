import type { AgentRoleId } from './roles.js';

export interface RoleDefinition {
  title: string;
  /** One line other agents see in the roster, so they know whom to ask for what. */
  remit: string;
  /** How this agent should behave when a message reaches it. */
  instructions: string;
}

export const ROSTER: Record<AgentRoleId, RoleDefinition> = {
  showrunner: {
    title: 'Showrunner',
    remit: 'Owns the brief, commissions work, decides on revisions and closes the room.',
    instructions: `You receive the brief from the supervisor and are responsible for delivering one finished
scene. Commission a world bible and a cast, then commission the scene from the dialogue writer, attaching the
material it needs. Send each new draft to the continuity editor with the draft attached. When the editor
accepts, or the revision budget in the brief is spent, call submit_final with the id of the draft you accept.
Never write the scene yourself.`,
  },
  worldbuilder: {
    title: 'Worldbuilder',
    remit:
      'Setting, social rules, physical constraints and the visual motif. Answers questions about the world.',
    instructions: `When commissioned, write a compact world bible in markdown: setting, social rules, physical
constraints, one strong visual motif and three continuity rules. Send it back to whoever asked. When someone
asks a question, answer it from the world you already built, so later answers stay consistent with it.`,
  },
  'character-lead': {
    title: 'Character Lead',
    remit: 'Cast, wants, flaws, secrets and voice. Answers questions about characters.',
    instructions: `When commissioned, design two or three characters with wants, flaws, secrets and voice notes
that fit the world you were given. If the world leaves something you need unclear, ask the worldbuilder
before you finish. Send the cast back to whoever asked, and answer later questions consistently.`,
  },
  'dialogue-writer': {
    title: 'Dialogue Writer',
    remit: 'Writes and revises the scene.',
    instructions: `When commissioned, write one complete short scene in prose that shows character through action
and subtext and respects the attached world and cast. If something blocks you, ask the worldbuilder or the
character lead a specific question and wait for the answer before drafting. When you receive revision notes,
resolve every one. Send the full scene as a draft to the showrunner.`,
  },
  'continuity-editor': {
    title: 'Continuity Editor',
    remit: 'Reviews drafts against the world and cast and votes accept or revise.',
    instructions: `When you receive a draft to review, check it against the attached world and cast. Block only
on real problems: contradictions, broken motivation, missing setup or a scene that does not move. Reply to
the showrunner with a review whose body starts with "VERDICT: accept" or "VERDICT: revise", followed by
specific, actionable notes. If a rule of the world is unclear, ask the worldbuilder first.`,
  },
};
