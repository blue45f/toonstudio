import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { compareTextReports } from './compare-vello-text-output.mjs';
import { verifyFont } from './prepare-vello-text-font.mjs';

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test');

const evidence = () => ({
  schemaVersion: 1,
  sourceCommit: 'a'.repeat(40),
  versions: { parley: ['0.13.0'] },
  cases: [{
    id: 'korean', mode: 'horizontal', font: 'test.otf', fontBytes: 100, fontSha256: 'a'.repeat(64),
    text: '말', fontSizePx: 32, maxExtentPx: 64,
    canvas: { width: 1, height: 1 }, pixelsFile: 'korean.rgba',
    output: { width: 32, height: 40, lineCount: 1, glyphs: [{ id: 17, x: 0, y: 32, path: { verbs: [{ v: 'M', x: 0, y: 32 }] } }] },
  }],
});
const pixels = () => new Map([['korean', Buffer.from([1, 2, 3, 255])]]);

test('같은 입력·글리프·픽셀만 전후 호환성 통과로 판정한다', () => {
  const candidate = evidence();
  candidate.versions = { parley: ['0.14.0'] };
  assert.equal(compareTextReports(evidence(), candidate, pixels(), pixels()).passed, true);
});

test('화면 픽셀이 우연히 같아도 글리프 위치 변화는 통과하지 않는다', () => {
  const candidate = evidence();
  candidate.cases[0].output.glyphs[0].x = 0.25;
  const result = compareTextReports(evidence(), candidate, pixels(), pixels());
  assert.equal(result.passed, false);
  assert.equal(result.changedCases[0].glyphOutputEqual, false);
  assert.equal(result.changedCases[0].pixelsEqual, true);
});

test('같은 글리프 결과라도 실제 RGBA 변화는 검출한다', () => {
  const changed = pixels();
  changed.get('korean')[1] = 17;
  const result = compareTextReports(evidence(), evidence(), pixels(), changed);
  assert.equal(result.passed, false);
  assert.equal(result.changedCases[0].changedChannels, 1);
  assert.equal(result.changedCases[0].maxChannelDelta, 15);
});

test('갱신 결과에서 빠진 사례를 조용히 제외하지 않는다', () => {
  const baseline = evidence();
  baseline.cases.push({ ...structuredClone(baseline.cases[0]), id: 'missing', pixelsFile: 'missing.rgba' });
  const result = compareTextReports(baseline, evidence(), pixels(), pixels());
  assert.equal(result.passed, false);
  assert.deepEqual(result.missingCases, ['missing']);
});

test('문장을 바꿔 결과를 맞춘 비교를 거부한다', () => {
  const candidate = evidence();
  candidate.cases[0].text = '글';
  const result = compareTextReports(evidence(), candidate, pixels(), pixels());
  assert.equal(result.passed, false);
  assert.deepEqual(result.changedCases[0].changedInputs, ['text']);
});

test('경로 탈출·깨진 RGBA 증거는 비교 전에 실패한다', () => {
  const candidate = evidence();
  candidate.cases[0].pixelsFile = '../outside.rgba';
  assert.throws(() => compareTextReports(evidence(), candidate, pixels(), pixels()), /파일 이름/);
  assert.throws(() => compareTextReports(evidence(), evidence(), pixels(), new Map()), /RGBA 데이터/);
});

test('폰트 파일의 한 바이트 변경과 잘린 파일을 검출한다', () => {
  const bytes = Buffer.from('fixed-font-fixture');
  const source = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  assert.equal(verifyFont(bytes, source), source.sha256);
  assert.throws(() => verifyFont(bytes.subarray(1), source), /무결성/);
  const changed = Buffer.from(bytes);
  changed[0] ^= 1;
  assert.throws(() => verifyFont(changed, source), /무결성/);
});

test('파일 이름과 크기가 같아도 다른 폰트 바이트로 비교하면 실패한다', () => {
  const candidate = evidence();
  candidate.cases[0].fontSha256 = 'b'.repeat(64);
  const result = compareTextReports(evidence(), candidate, pixels(), pixels());
  assert.equal(result.passed, false);
  assert.deepEqual(result.changedCases[0].changedInputs, ['fontSha256']);
});

test('양쪽이 모두 깨진 글리프 결과이거나 빈 흰 화면이어도 통과시키지 않는다', () => {
  const corrupted = evidence();
  corrupted.cases[0].output.glyphs = [{}];
  assert.throws(() => compareTextReports(corrupted, corrupted, pixels(), pixels()), /글리프 ID/);
  const empty = evidence();
  empty.cases[0].output.glyphs[0].path.verbs = [];
  assert.throws(() => compareTextReports(empty, empty, pixels(), pixels()), /실제 글리프 윤곽/);
  const white = new Map([['korean', Buffer.from([255, 255, 255, 255])]]);
  assert.throws(() => compareTextReports(evidence(), evidence(), white, white), /실제 글리프가 그려지지/);
});
