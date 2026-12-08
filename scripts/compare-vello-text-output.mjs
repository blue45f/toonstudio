#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const inputKeys = ['mode', 'font', 'fontBytes', 'fontSha256', 'text', 'fontSizePx', 'maxExtentPx', 'canvas'];
const pathCoordinates = { M: ['x', 'y'], L: ['x', 'y'], Q: ['cx', 'cy', 'x', 'y'], C: ['c1x', 'c1y', 'c2x', 'c2y', 'x', 'y'], Z: [] };

function checkReport(report) {
  if (report?.schemaVersion !== 1 || !Array.isArray(report.cases) || report.cases.length === 0) {
    throw new Error('비어 있거나 지원하지 않는 텍스트 검증 결과입니다.');
  }
  const ids = new Set();
  for (const item of report.cases) {
    if (!/^[a-z0-9-]+$/.test(item.id) || ids.has(item.id)) throw new Error('텍스트 사례 이름이 잘못되었거나 중복되었습니다.');
    ids.add(item.id);
    if (!Array.isArray(item.output?.glyphs) || item.output.glyphs.length === 0) throw new Error(`${item.id}: 글리프 결과가 없습니다.`);
    if (!/^[a-f0-9]{64}$/.test(item.fontSha256)) throw new Error(`${item.id}: 실제 폰트 SHA-256이 없습니다.`);
    if (![item.output.width, item.output.height].every((value) => Number.isFinite(value) && value > 0)) {
      throw new Error(`${item.id}: 글리프 배치 크기가 유효하지 않습니다.`);
    }
    for (const glyph of item.output.glyphs) {
      if (!Number.isSafeInteger(glyph.id) || glyph.id <= 0 || !Number.isFinite(glyph.x) || !Number.isFinite(glyph.y) || !Array.isArray(glyph.path?.verbs)) {
        throw new Error(`${item.id}: 글리프 ID·위치·윤곽이 유효하지 않습니다.`);
      }
      for (const verb of glyph.path.verbs) {
        if (!verb || !Object.hasOwn(pathCoordinates, verb.v) || !pathCoordinates[verb.v].every((key) => Number.isFinite(verb[key]))) {
          throw new Error(`${item.id}: 글리프 경로 좌표가 유효하지 않습니다.`);
        }
      }
    }
    if (!item.output.glyphs.some((glyph) => glyph.path.verbs.length > 0)) throw new Error(`${item.id}: 실제 글리프 윤곽이 없습니다.`);
    const { width, height } = item.canvas ?? {};
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width > 4096 || height > 4096) {
      throw new Error(`${item.id}: 유효하지 않은 RGBA 크기입니다.`);
    }
    if (item.pixelsFile !== `${item.id}.rgba`) throw new Error(`${item.id}: RGBA 파일 이름이 일치하지 않습니다.`);
  }
}

export function compareTextReports(baseline, candidate, baselinePixels, candidatePixels) {
  checkReport(baseline);
  checkReport(candidate);
  const before = new Map(baseline.cases.map((item) => [item.id, item]));
  const after = new Map(candidate.cases.map((item) => [item.id, item]));
  const missingCases = [...before.keys()].filter((id) => !after.has(id));
  const addedCases = [...after.keys()].filter((id) => !before.has(id));
  const results = [];
  for (const [id, oldCase] of before) {
    const newCase = after.get(id);
    if (!newCase) continue;
    const changedInputs = inputKeys.filter((key) => !isDeepStrictEqual(oldCase[key], newCase[key]));
    const oldPixels = baselinePixels.get(id);
    const newPixels = candidatePixels.get(id);
    for (const [item, pixels] of [[oldCase, oldPixels], [newCase, newPixels]]) {
      if (!Buffer.isBuffer(pixels) || pixels.length !== item.canvas.width * item.canvas.height * 4) {
        throw new Error(`${id}: RGBA 데이터가 없거나 길이가 맞지 않습니다.`);
      }
      let hasInk = false;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] < 200 && pixels[index + 3] === 255) { hasInk = true; break; }
      }
      if (!hasInk) throw new Error(`${id}: RGBA에 실제 글리프가 그려지지 않았습니다.`);
    }
    let changedChannels = 0;
    let maxChannelDelta = 0;
    const equalDimensions = isDeepStrictEqual(oldCase.canvas, newCase.canvas);
    if (equalDimensions) {
      for (let index = 0; index < oldPixels.length; index += 1) {
        const delta = Math.abs(oldPixels[index] - newPixels[index]);
        if (delta !== 0) changedChannels += 1;
        maxChannelDelta = Math.max(maxChannelDelta, delta);
      }
    }
    const glyphOutputEqual = isDeepStrictEqual(oldCase.output, newCase.output);
    const pixelsEqual = equalDimensions && oldPixels.equals(newPixels);
    results.push({
      id,
      passed: changedInputs.length === 0 && glyphOutputEqual && pixelsEqual,
      changedInputs,
      glyphOutputEqual,
      pixelsEqual,
      changedChannels: equalDimensions ? changedChannels : null,
      maxChannelDelta: equalDimensions ? maxChannelDelta : null,
      before: { width: oldCase.output.width, height: oldCase.output.height, lines: oldCase.output.lineCount ?? oldCase.output.columnCount, glyphs: oldCase.output.glyphs.length },
      after: { width: newCase.output.width, height: newCase.output.height, lines: newCase.output.lineCount ?? newCase.output.columnCount, glyphs: newCase.output.glyphs.length },
    });
  }
  return {
    schemaVersion: 1,
    passed: missingCases.length === 0 && addedCases.length === 0 && results.every((item) => item.passed),
    baseline: { sourceCommit: baseline.sourceCommit, worktreeDirty: baseline.worktreeDirty, versions: baseline.versions },
    candidate: { sourceCommit: candidate.sourceCommit, worktreeDirty: candidate.worktreeDirty, versions: candidate.versions },
    comparedCases: results.length,
    missingCases,
    addedCases,
    changedCases: results.filter((item) => !item.passed),
    results,
  };
}

async function readEvidence(directory) {
  const report = JSON.parse(await readFile(path.join(directory, 'text-compatibility.json'), 'utf8'));
  checkReport(report);
  const pixels = new Map(await Promise.all(report.cases.map(async (item) => [item.id, await readFile(path.join(directory, item.pixelsFile))])));
  return { report, pixels };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const options = {};
    for (let index = 0; index < args.length; index += 2) {
      const option = args[index];
      if (!['--baseline', '--candidate', '--output'].includes(option) || !args[index + 1] || options[option]) {
        throw new Error('사용법: node scripts/compare-vello-text-output.mjs --baseline <이전 결과 폴더> --candidate <갱신 결과 폴더> [--output <JSON 파일>]');
      }
      options[option] = path.resolve(args[index + 1]);
    }
    if (!options['--baseline'] || !options['--candidate']) throw new Error('이전 결과와 갱신 결과 폴더를 모두 지정하세요.');
    if (options['--baseline'] === options['--candidate']) throw new Error('같은 폴더를 전후 결과로 비교할 수 없습니다.');
    const [baseline, candidate] = await Promise.all([readEvidence(options['--baseline']), readEvidence(options['--candidate'])]);
    const comparison = compareTextReports(baseline.report, candidate.report, baseline.pixels, candidate.pixels);
    const serialized = `${JSON.stringify(comparison, null, 2)}\n`;
    if (options['--output']) await writeFile(options['--output'], serialized);
    console.log(serialized);
    if (!comparison.passed) {
      console.error('Vello 텍스트 결과가 달라졌습니다. JSON과 RGBA를 검토하고 원인을 해결한 뒤 다시 검증하세요.');
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`Vello 텍스트 비교 실패: ${error.message}`);
    process.exitCode = 1;
  }
}
