import { preparePaths, workerCommand, writeReport } from './supervisor/run-files.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Command } from 'commander';
import { loadConfig } from './config/env.js';
import { appendMessage, readMessages } from './messaging/board.js';
import { waitForFinal } from './supervisor/wait-for-final.js';
import { AGENT_ROLES } from './agents/roles.js';
import { resolveFinalScene } from './supervisor/final-scene.js';
import { SUPERVISOR, type KickoffPayload } from './types/payloads.js';

interface CliOptions {
  logline: string;
  genre: string;
  out?: string;
  rounds?: string;
  timeout?: string;
}

function killChildren(children: ChildProcess[]): void {
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
}

async function main(): Promise<void> {
  const program = new Command();
  program
    .name('boardroom')
    .description('Run an autonomous writers room coordinated through a shared message board.')
    .requiredOption('-l, --logline <text>', 'one-line story premise')
    .option('-g, --genre <text>', 'genre', 'literary fiction')
    .option('-o, --out <directory>', 'output directory')
    .option('-r, --rounds <number>', 'maximum revision rounds', '2')
    .option('-t, --timeout <milliseconds>', 'run timeout in milliseconds')
    .parse(process.argv);

  const options = program.opts<CliOptions>();
  const config = loadConfig();
  const maxRounds = Number(options.rounds);
  if (!Number.isInteger(maxRounds) || maxRounds < 0 || maxRounds > 3) {
    throw new Error('--rounds must be an integer between 0 and 3');
  }
  const timeoutMs = options.timeout === undefined ? config.runTimeoutMs : Number(options.timeout);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 10_000) {
    throw new Error('--timeout must be an integer of at least 10000 ms');
  }

  const paths = preparePaths(options.out ?? config.outputDir);
  await mkdir(paths.memoryDir, { recursive: true });
  await appendMessage(paths.boardPath, {
    from: SUPERVISOR,
    to: 'showrunner',
    type: 'task',
    payload: {
      logline: options.logline,
      genre: options.genre,
      maxRounds,
    } satisfies KickoffPayload,
  });

  const children: ChildProcess[] = [];
  const workerFailure = new AbortController();
  let finished = false;
  const startedAt = Date.now();

  try {
    for (const role of AGENT_ROLES) {
      const { entry, args } = workerCommand(role, paths);
      const child = spawn(process.execPath, args, {
        stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
        cwd: process.cwd(),
      });
      child.once('error', (error) => workerFailure.abort(error));
      child.on('exit', (code, signal) => {
        if (finished || code === 0) {
          return;
        }
        const reason = `${role} exited unexpectedly (${signal ?? `code ${code ?? 'unknown'}`})`;
        console.error(`[supervisor] ${reason}`);
        workerFailure.abort(new Error(reason));
      });
      children.push(child);
      console.log(`[supervisor] started ${role} (${entry})`);
    }

    const final = await waitForFinal(paths.boardPath, {
      timeoutMs,
      maxMessages: config.maxBoardMessages,
      signal: workerFailure.signal,
    });
    finished = true;
    const result = resolveFinalScene(final, await readMessages(paths.boardPath));
    const scenePath = join(paths.runDir, 'scene.md');
    await writeFile(scenePath, `# ${result.title}\n\n${result.scene}\n`, 'utf8');
    const reportPath = await writeReport(paths, result.title, startedAt);

    console.log(`[supervisor] final: ${result.title}`);
    console.log(`[supervisor] scene: ${scenePath}`);
    console.log(`[supervisor] report: ${reportPath}`);
  } finally {
    finished = true;
    killChildren(children);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`boardroom failed: ${message}`);
  process.exitCode = 1;
});
