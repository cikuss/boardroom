# Sample output

These files were produced by `npm run demo`, which runs the real CLI against a **scripted local endpoint**, not a language model. The text was written by hand in `demo/responder.ts`.

They show what the project writes and how the agents hand work to each other. They say nothing about output quality, which depends on the model you configure.

`shared/board.jsonl` is the whole conversation. Look for the dialogue writer's `question` to the worldbuilder and the worldbuilder's `answer`, and for the continuity editor's first `VERDICT: revise` before the accepted second draft. `memory/*.json` are each agent's own history.

Regenerate them with:

```bash
npm run demo -- examples/demo-run
```
