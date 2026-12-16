# Boardroom

Boardroom is an autonomous writers' room. Five agents run as separate processes, each with its own context window, conversation history and memory file. They never call each other directly and never share memory. The only coordination channel is a single append-only message board at `shared/board.jsonl`.

A supervisor seeds one kickoff message, starts the workers, and waits for a final message. Nothing else is scripted: each agent is a model with two board tools, and it decides for itself whom to message, when to ask a question and when to deliver work.

## Try it locally

Use Node.js 24 and run these commands from the repository root. The demo uses a scripted local model and requires no credentials.

```sh
npm ci
npm run demo
npm run check
```

Browse [sample results](examples/) or [the demo implementation](demo/). The check command runs formatting checks, lint, type checking, compilation and tests. Keep real credentials in a local `.env` file and keep generated runs under `output/`. Review outputs before sharing them because they can contain prompts and source material.

## Architecture

```mermaid
flowchart TD
    S[Supervisor] -->|kickoff task| B[(shared/board.jsonl)]
    B -->|final| S
    subgraph W[Worker process - one per role]
        L[Agent loop] -->|unseen messages addressed to me| T[Model turn]
        M[(memory/role.json)] -->|own history| T
        T -->|post_message / submit_final| B
        T -->|exchange| M
    end
    B -->|poll| L
```

The five roles run the same worker code. A role only changes the system prompt and, for the showrunner, adds a `submit_final` tool. A typical run looks like this on the board, but the order is the models' choice, not code:

```text
supervisor      -> showrunner        task      logline, genre, revision budget
showrunner      -> worldbuilder      task      "Build the world"
worldbuilder    -> showrunner        draft     world bible
showrunner      -> character-lead    task      attaches the world bible
character-lead  -> showrunner        draft     cast
showrunner      -> dialogue-writer   task      attaches world + cast
dialogue-writer -> worldbuilder      question  "Is the lamp still lit?"
worldbuilder    -> dialogue-writer   answer    answered from its own memory
dialogue-writer -> showrunner        draft     scene
showrunner      -> continuity-editor task      attaches the draft
continuity-editor -> showrunner      review    "VERDICT: accept ..."
showrunner      -> supervisor        final     title + id of the accepted draft
```

## Isolation model

Each worker process gets:

- its own memory file under `memory/<role>.json`, holding the ids it has seen and every exchange it has had
- its own conversation history: each turn sends the agent's earlier exchanges to the model (most recent first, up to `HISTORY_CHAR_BUDGET` characters), so the worldbuilder can answer a question late in the run from the world it wrote earlier
- its own model, from environment variables

No worker reads another worker's memory file. An agent only receives messages addressed to it. To pass material along, it attaches the id of a message it sent or received; the recipient's loop inlines that message's text. The tool refuses to forward a message the agent was not party to, so isolation is enforced in code rather than in the prompt.

## Tools

| Tool                                         | Who         | What it does                                                                                                                                                                                      |
| -------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `post_message(to, type, body, attachments?)` | every agent | Appends a message to the board as a reply to the message being handled. Rejects posting to yourself, unknown recipients, foreign attachments, and more than `MAX_POSTS_PER_TURN` posts in a turn. |
| `submit_final(title, sceneMessageId)`        | showrunner  | Names the accepted draft and ends the run. The supervisor reads the scene from that draft, so the final text is exactly what the writer wrote.                                                    |

Tool errors go back to the model as error results, so it can correct itself instead of crashing the worker.

## Message schema

Every line in `shared/board.jsonl` is a JSON object:

```json
{
  "id": "3f0c...",
  "from": "showrunner",
  "to": "dialogue-writer",
  "type": "task",
  "payload": { "body": "Write the scene.", "attachments": ["8a1d...", "91be..."] },
  "createdAt": "2026-01-01T12:00:00.000Z",
  "replyTo": "77c2..."
}
```

`type` is one of `task`, `question`, `answer`, `draft`, `review`, `final`, `status`, `shutdown`. `replyTo` is nullable and points at the message being answered.

## Concurrency safety

Appends use an exclusive file lock (`proper-lockfile`) around `appendFile`. That keeps concurrent writers from interleaving partial lines. The board is append-only; agents never rewrite history.

## Roles and models

| Agent             | Job                                                                  | Suggested model tier |
| ----------------- | -------------------------------------------------------------------- | -------------------- |
| Showrunner        | Commissions work, decides on revisions, closes the room              | strong               |
| Worldbuilder      | Setting, rules, physical constraints, motif; answers world questions | strong               |
| Character Lead    | Cast, wants, flaws, secrets, voice; answers character questions      | strong               |
| Dialogue Writer   | Writes and revises the scene                                         | strong               |
| Continuity Editor | Reviews drafts against world and cast                                | cheap and fast       |

## Model providers

| `MODEL_PROVIDER`              | Runner                        | How tools work                                                                                                                                                                        |
| ----------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-agent` (default)      | Claude Agent SDK              | Board tools are an in-process MCP server (`createSdkMcpServer`). Claude Code's built-in tools are disabled and sessions are not persisted, so the memory file stays the only history. |
| `anthropic`                   | Messages API over `fetch`     | Native `tool_use` / `tool_result` loop.                                                                                                                                               |
| `openai`, `openai-compatible` | Chat Completions over `fetch` | Native `tool_calls` loop.                                                                                                                                                             |

All three implement one `AgentRunner` interface, and the agent code does not know which one it is using.

## Requirements

- Node.js 22.13+, 24.x or 26.x
- An Anthropic API key for the default `claude-agent` provider, or an OpenAI/OpenAI-compatible key for the HTTP fallback

## Setup

```bash
npm install
cp .env.example .env
```

Default provider:

```dotenv
MODEL_PROVIDER=claude-agent
ANTHROPIC_API_KEY=...
```

`claude-agent` uses the Claude Agent SDK. The other values (`openai`, `anthropic`, `openai-compatible`) use the HTTP runner, so the project can still run when you want a different provider. For `openai-compatible`, set `MODEL_BASE_URL`.

## Run

```bash
npm run dev -- --logline "A lighthouse keeper receives letters from a ship that sank twenty years ago." --genre "literary ghost story" --rounds 2
```

The run creates a timestamped directory under `output/`:

```text
output/<run-id>/
  shared/board.jsonl
  memory/showrunner.json
  memory/worldbuilder.json
  memory/character-lead.json
  memory/dialogue-writer.json
  memory/continuity-editor.json
  scene.md
  run-report.json
```

`scene.md` is the final artifact. `run-report.json` records message counts, duration and the board path.

## Try it without an API key

```bash
npm run demo
```

The demo starts all five worker processes and runs the real board, tools and supervisor. Mid-run the dialogue writer asks the worldbuilder a question, and the continuity editor sends the first draft back once. It talks to a small scripted server on localhost (`demo/stub-server.ts`, replies in `demo/responder.ts`) instead of a model, so it needs no key and no network. The wording in the output is hand-written; what the demo checks is that the code, tools, files and message flow work end to end.

Sample output from a run is in [`examples/`](examples/README.md).

## Development

```bash
npm run build
npm run lint
npm run typecheck
npm run format:check
npm test
```

Tests need no API key. They cover the board (concurrent appends, partial lines, corruption), memory, the agent loop (long waits, shutdown, failure reports, history), the board tools' isolation rules, the tool loops of all three runners against mocked APIs, and a full five-agent run with scripted models in which the writer asks the worldbuilder a question and the worldbuilder answers from its own memory.

## Design decisions and trade-offs

**A file, not a broker.** A single JSONL file is easy to inspect, replay and diff. It is also a deliberate constraint: it forces the protocol to be explicit. The trade-off is that a file board will not scale to hundreds of agents; a queue or database would be the next step.

**Agents choose the flow; code enforces the rules.** Who talks to whom is the models' decision, which is what makes the room autonomous and lets an agent ask a colleague a question mid-task. The things that must always hold are not left to prompts: recipients, forwarding rights, posts per turn, total board messages (`MAX_BOARD_MESSAGES`) and who can close the room are checked in the tool code and the supervisor. The trade-off is less predictable runs than a hard-coded pipeline; the board transcript shows exactly what happened.

**Forward by reference, not by copy.** Agents attach message ids instead of retyping a world bible, and the final names a draft instead of reprinting it. That saves output tokens and removes a class of copying errors.

**Locking around append, not around the whole run.** The lock is held only for the append itself, so agents can read and reason in parallel.

**Per-agent memory files instead of a shared database.** Isolation is the point of the project. Each worker keeps its own seen set and history and sends that history with every turn. The trade-off is that history grows with the run; `HISTORY_CHAR_BUDGET` keeps the most recent whole exchanges and drops the oldest.

**Polling instead of direct calls.** Polling is simple, process-safe and easy to test. The trade-off is latency and wasted reads. `POLL_INTERVAL_MS` controls the cost. Workers have no idle limit, because downstream agents can wait minutes for upstream model calls; they stop on a `shutdown` message, when their handler says so, or when the supervisor exits and its IPC channel closes.

**Fail fast instead of waiting out the timeout.** If a handler throws, the agent posts a `status` message with an `error` payload to the supervisor and exits non-zero. The supervisor stops the run on the first such report or unexpected worker exit and prints the agent's error. The trade-off is that one transient model error ends the run; retries per message would be the next step.

**Readers tolerate a half-written last line.** Appends are locked, but reads are not, so a reader can see a message another process is still writing. Writers always terminate a message with a newline, so the reader ignores an unterminated final line and picks it up on the next poll. Memory files are written to a temp file and renamed, so a crash cannot leave a truncated memory file.

**Bounded runs.** The revision budget is in the showrunner's brief, and `MAX_BOARD_MESSAGES` is a hard cap enforced by the supervisor, so a disagreement between agents cannot loop forever. The trade-off is that a run can end on a known weakness; the board transcript makes that visible.

**Claude Agent SDK with HTTP fallbacks.** The default path uses the Claude Agent SDK's agent loop with board tools as an in-process MCP server. The HTTP runners implement the same tool loop by hand for the Messages and Chat Completions APIs, which keeps the project portable and shows what the SDK does for you. The SDK takes a single prompt per query, so the Claude runner renders history as a transcript, while the HTTP runners send it as real prior messages.

## Possible next steps

- Replace the file board with Redis Streams or NATS while keeping the message schema.
- Add a dead-letter queue for messages an agent fails to process.
- Add a human observer that can post `question` messages mid-run.
- Retry a failed turn once before failing the run.
- Summarise old history instead of dropping it when it exceeds the budget.
- Add structured tracing around each model call.
- Add a replay tool that reconstructs the run from `board.jsonl`.
