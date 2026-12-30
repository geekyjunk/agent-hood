import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const text = (data) => `${JSON.stringify(data, null, 2)}\n`;

/** Reads a JSON file, or gives back `missing` if there isn't one yet. */
export async function readJsonFile(file, missing) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return missing;
    throw error;
  }
}

/** Replaces a JSON file in one go, so a crash never leaves half of one. */
export async function writeJsonFile(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, text(data), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

/** The same, for when the program is about to end. */
export function writeJsonFileNow(file, data) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.now.tmp`, text(data), { mode: 0o600 });
  renameSync(`${file}.now.tmp`, file);
}
