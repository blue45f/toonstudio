#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const fontDirectory = path.join(root, 'tests/corpus/text/fonts');

export function verifyFont(bytes, source) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== source.bytes || sha256 !== source.sha256) {
    throw new Error(`한글 검증 폰트 무결성이 다릅니다: ${bytes.length}B / SHA-256 ${sha256}`);
  }
  return sha256;
}

export async function prepareFont({ check = false } = {}) {
  const source = JSON.parse(await readFile(path.join(fontDirectory, 'noto-sans-kr-source.json'), 'utf8'));
  const target = path.join(fontDirectory, source.filename);
  await readFile(path.join(fontDirectory, source.licenseFile), 'utf8');
  let bytes;
  try {
    bytes = await readFile(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (check) throw new Error('한글 검증 폰트가 없습니다. node scripts/prepare-vello-text-font.mjs를 실행하세요.', { cause: error });
    const response = await fetch(source.url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`고정된 한글 폰트를 받지 못했습니다: HTTP ${response.status}`, { cause: error });
    bytes = Buffer.from(await response.arrayBuffer());
    verifyFont(bytes, source);
    await writeFile(target, bytes, { flag: 'wx' });
  }
  return { filename: source.filename, bytes: bytes.length, sha256: verifyFont(bytes, source), license: source.license };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.some((arg) => arg !== '--check')) throw new Error('사용법: node scripts/prepare-vello-text-font.mjs [--check]');
    console.log(JSON.stringify(await prepareFont({ check: args.includes('--check') }), null, 2));
  } catch (error) {
    console.error(`Vello 한글 검증 폰트 준비 실패: ${error.message}`);
    process.exitCode = 1;
  }
}
