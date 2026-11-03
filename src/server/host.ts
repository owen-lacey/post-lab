import { mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import { BOARD_DIR } from '../shared/board';
import { isMissing } from './fs-utils';
import { renderGuide, renderSkill } from './guide';

/** Where the Claude Code skill lives in the host repo (D16). */
export const SKILL_PATH = '.claude/skills/post-lab/SKILL.md';

/** Whether the host repo already has a board folder. */
export async function boardExists(hostRoot: string): Promise<boolean> {
  try {
    return (await stat(join(hostRoot, BOARD_DIR))).isDirectory();
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** Starts an empty board in the host repo. */
export async function createBoard(hostRoot: string): Promise<void> {
  await mkdir(join(hostRoot, BOARD_DIR, 'items'), { recursive: true });
}

/** Rewrites the agent guide, `.post-lab/README.md` (D11). */
export async function writeGuide(hostRoot: string): Promise<void> {
  await writeFileAtomic(join(hostRoot, BOARD_DIR, 'README.md'), renderGuide());
}

/** Writes the Claude Code skill (D16), creating its folders. Only done once, when asked. */
export async function writeSkill(hostRoot: string): Promise<void> {
  const path = join(hostRoot, SKILL_PATH);
  await mkdir(dirname(path), { recursive: true });
  await writeFileAtomic(path, renderSkill());
}
