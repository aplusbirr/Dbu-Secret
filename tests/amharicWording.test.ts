import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('Amharic wording in the Mini App and the bot', () => {
  it('calls a confession ምስጢር everywhere, never ኑዛዜ', () => {
    const offenders = ['apps/miniapp/src', 'apps/bot/src']
      .flatMap((dir) => sourceFiles(join(root, dir)))
      .filter((file) => readFileSync(file, 'utf8').includes('ኑዛዜ'))
      .map((file) => relative(root, file).split('\\').join('/'));
    expect(offenders).toEqual([]);
  });
});
