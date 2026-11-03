#!/usr/bin/env node
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import open from 'open';
import { boardExists, createBoard, SKILL_PATH, writeGuide, writeSkill } from './server/host';
import { startServer } from './server/start';

const DEFAULT_PORT = 4870;

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`--port must be a whole number from 1 to 65535, got "${value}".`);
  }
  return port;
}

function isAddressInUse(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
}

type Confirm = (question: string) => Promise<boolean>;

/**
 * Runs `use` with a yes/no prompt that defaults to yes. One readline serves every question,
 * so piped answers buffered past the first question are not lost.
 */
async function withConfirm<T>(use: (confirm: Confirm) => Promise<T>): Promise<T> {
  const prompt = createInterface({ input: stdin, output: stdout });
  const lines = prompt[Symbol.asyncIterator]();
  const confirm: Confirm = async (question) => {
    stdout.write(`${question} (Y/n) `);
    const answer = await lines.next();
    // Input that ends without an answer (closed stdin) counts as no.
    return answer.done !== true && /^(y|yes)?$/i.test(answer.value.trim());
  };
  try {
    return await use(confirm);
  } finally {
    prompt.close();
  }
}

/**
 * Makes sure the host repo has a board (asking before creating one) and a current guide.
 * A new board also offers the Claude Code skill, written once and then left to the user (D16).
 */
async function prepareBoard(hostRoot: string, confirm: Confirm): Promise<boolean> {
  if (!(await boardExists(hostRoot))) {
    if (!(await confirm('No board found in this directory, start a new one?'))) return false;
    await createBoard(hostRoot);
    if (await confirm(`Add a Claude Code skill so agents can find the board (${SKILL_PATH})?`)) {
      await writeSkill(hostRoot);
    }
  }
  await writeGuide(hostRoot);
  return true;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    allowNegative: true,
    options: {
      port: { type: 'string', default: String(DEFAULT_PORT) },
      open: { type: 'boolean', default: true },
    },
  });
  const port = parsePort(values.port);
  const hostRoot = process.cwd();
  if (!(await withConfirm((confirm) => prepareBoard(hostRoot, confirm)))) {
    console.log('No board created.');
    return;
  }
  const server = await startServer({
    hostRoot,
    port,
    publicPort: port,
    uiDir: fileURLToPath(new URL('./ui', import.meta.url)),
  });
  console.log(`post-lab is running at ${server.url}`);
  if (values.open) {
    await open(server.url);
  }
}

main().catch((error: unknown) => {
  if (isAddressInUse(error)) {
    console.error('post-lab: that port is already in use. Pass --port to choose another.');
  } else {
    console.error(`post-lab: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(1);
});
