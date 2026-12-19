'use strict';
/**
 * skill-router-context.cjs: Virtual Gemini Cloud Catalog Compiler, Cached Workspace/Git/File Signal Detector,
 * and Deterministic Microsecond Latency Benchmark Runner for SKR4+.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  GEMINI_VIRTUAL_CATALOG, BRAND_NAMESPACES, STACK_RULES, FILE_EXT_SIGNALS, STOP_WORDS,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const { hash64, tokenizeDocumentZone } = require(path.join(__dirname, 'skill-router-nlp.cjs'));
function canReadFile(f) { try { fs.accessSync(f, fs.constants.R_OK); return fs.statSync(f).isFile(); } catch { return false; } }
function compileVirtualCatalog(idx, decodeFolderFast, binarySearchTerm) {
  if (idx.virtualCatalog) return idx.virtualCatalog;
  const onDisk = new Set();
  for (let i = 0; i < idx.N; i += 1) onDisk.add(decodeFolderFast(idx, i));
  const vList = [];
  for (let i = 0; i < GEMINI_VIRTUAL_CATALOG.length; i += 1) {
    const [name, posDesc, negDesc] = GEMINI_VIRTUAL_CATALOG[i];
    if (onDisk.has(name)) continue;
    const zA = tokenizeDocumentZone(name.replace(/-/g, ' ') + ' ' + name, true);
    const zB = tokenizeDocumentZone(posDesc, true);
    const zN = tokenizeDocumentZone(negDesc || '', false);
    const weights = new Map();
    let sLo = 0;
    let sHi = 0;
    for (const tok of new Set([...zA.keys(), ...zB.keys()])) {
      const [hi, lo] = hash64(tok);
      const tIdx = binarySearchTerm(idx, hi, lo);
      const idf = tIdx >= 0 ? idx.termIdfQ[tIdx] / 1000 : 5.4;
      const inA = zA.get(tok) || 0;
      const inB = zB.get(tok) || 0;
      let tfScore = 0;
      if (inA > 0) tfScore += 3.05 * ((inA * 2.3) / (inA + 0.91) + 0.30);
      if (inB > 0) tfScore += 2.05 * ((inB * 2.3) / (inB + 1.30) + 0.30);
      weights.set(tok, tfScore * (0.35 + idf * 0.82));
      if (idf >= 2.1) {
        const bit = hi & 63;
        if (bit < 32) sLo |= (1 << bit); else sHi |= (1 << (bit - 32));
      }
    }
    for (const [tok, negTf] of zN.entries()) {
      if (weights.has(tok) || tok.includes('_')) continue;
      const [hi, lo] = hash64(tok);
      const tIdx = binarySearchTerm(idx, hi, lo);
      const idf = tIdx >= 0 ? idx.termIdfQ[tIdx] / 1000 : 4.2;
      weights.set(tok, -(1.6 + Math.min(1.5, negTf * 0.4)) * idf);
    }
    let flags = 1;
    const fLow = name.toLowerCase();
    for (let b = 0; b < BRAND_NAMESPACES.length; b += 1) {
      const [prefix, bit] = BRAND_NAMESPACES[b];
      if (fLow.startsWith(prefix + '-') || fLow === prefix) flags |= bit;
    }
    const comb = (name + ' ' + posDesc).toLowerCase();
    for (let s = 0; s < STACK_RULES.length; s += 1) if (STACK_RULES[s][2].test(comb)) flags |= STACK_RULES[s][1];
    vList.push({ name, description: posDesc.slice(0, 150), weights, flags: flags >>> 0, sigLo: sLo >>> 0, sigHi: sHi >>> 0 });
  }
  idx.virtualCatalog = vList;
  return vList;
}
const cwdSignalCache = new Map();
function probeCwdCached(cwd) {
  if (!cwd) return { brandMask: 0, stackMask: 0, branchTokens: [] };
  const now = Date.now();
  const hit = cwdSignalCache.get(cwd);
  if (hit && now - hit.ts < 3000) return hit;
  let brandMask = 0;
  let stackMask = 0;
  const branchTokens = [];
  const cwdLow = cwd.toLowerCase();
  for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
    const [, bit, triggers] = BRAND_NAMESPACES[i];
    if (triggers.some((t) => cwdLow.includes(t))) brandMask |= bit;
  }
  const segs = cwdLow.split('/');
  if (segs.some((s) => s === 'crates' || s === 'rust' || s === 'src-tauri')) stackMask |= (1 << 10);
  if (segs.some((s) => s === 'shaders' || s === 'wgsl' || s === 'gpu')) stackMask |= (1 << 11);
  if (segs.some((s) => s === 'e2e' || s === 'playwright')) stackMask |= (1 << 14);
  if (segs.some((s) => s === 'drizzle' || s === 'migrations')) stackMask |= (1 << 13);
  let dir = cwd;
  let readGitHead = false;
  for (let depth = 0; depth < 4 && dir && dir !== '/'; depth += 1) {
    try {
      if (canReadFile(path.join(dir, 'Cargo.toml'))) stackMask |= (1 << 10);
      if (canReadFile(path.join(dir, 'pyproject.toml')) || canReadFile(path.join(dir, 'requirements.txt'))) stackMask |= (1 << 16);
      if (canReadFile(path.join(dir, 'playwright.config.ts')) || canReadFile(path.join(dir, 'playwright.config.js'))) stackMask |= (1 << 14);
      if (canReadFile(path.join(dir, 'drizzle.config.ts')) || canReadFile(path.join(dir, 'drizzle.config.js'))) stackMask |= (1 << 13);
      const pkgPath = path.join(dir, 'package.json');
      if (canReadFile(pkgPath)) {
        const pkg = fs.readFileSync(pkgPath, 'utf8').slice(0, 4096).toLowerCase();
        if (pkg.includes('"react"')) stackMask |= (1 << 12);
        if (pkg.includes('three') || pkg.includes('webgpu') || pkg.includes('pixi') || pkg.includes('konva')) stackMask |= (1 << 11);
        if (pkg.includes('drizzle') || pkg.includes('pg') || pkg.includes('supabase') || pkg.includes('sqlite')) stackMask |= (1 << 13);
        if (pkg.includes('@playwright/test') || pkg.includes('vitest')) stackMask |= (1 << 14);
      }
      if (!readGitHead && canReadFile(path.join(dir, '.git', 'HEAD'))) {
        readGitHead = true;
        const headRaw = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim().toLowerCase();
        if (headRaw.startsWith('ref: refs/heads/')) {
          const branchName = headRaw.slice(16);
          const bParts = branchName.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !['main', 'master', 'feat', 'fix', 'perf', 'chore', 'refactor', 'extreme'].includes(w));
          for (let b = 0; b < bParts.length && branchTokens.length < 6; b += 1) branchTokens.push([bParts[b], 0.30]);
        }
      }
    } catch {}
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const entry = { ts: now, brandMask, stackMask, branchTokens };
  cwdSignalCache.set(cwd, entry);
  return entry;
}
function detectWorkspaceSignals(cwd, filesOpt) {
  const base = probeCwdCached(cwd);
  let stackMask = base.stackMask;
  const contextTokenMap = new Map();
  for (let i = 0; i < base.branchTokens.length; i += 1) {
    const [tok, w] = base.branchTokens[i];
    contextTokenMap.set(tok, w);
  }
  if (filesOpt) {
    const fileList = Array.isArray(filesOpt) ? filesOpt : String(filesOpt).split(',').map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < fileList.length; i += 1) {
      const f = fileList[i];
      for (let r = 0; r < FILE_EXT_SIGNALS.length; r += 1) {
        const [rx, sigs] = FILE_EXT_SIGNALS[r];
        if (rx.test(f)) {
          for (let s = 0; s < sigs.length; s += 1) if ((contextTokenMap.get(sigs[s]) || 0) < 0.54) contextTokenMap.set(sigs[s], 0.54);
          const joined = sigs.join(' ');
          for (let k = 0; k < STACK_RULES.length; k += 1) if (STACK_RULES[k][2].test(joined)) stackMask |= STACK_RULES[k][1];
        }
      }
    }
  }
  return { brandMask: base.brandMask, stackMask, contextTokens: Array.from(contextTokenMap.entries()) };
}
function detectQueryBrandMask(queryLow) {
  let mask = 0;
  for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
    const [, bit, triggers] = BRAND_NAMESPACES[i];
    if (triggers.some((t) => queryLow.includes(t))) mask |= bit;
  }
  return mask;
}
function runBuiltInBench({ loadBinaryIndex, compileVirtual, decodeFolderFast, route }) {
  const idx = loadBinaryIndex();
  compileVirtual(idx);
  for (let i = 0; i < idx.N; i += 1) decodeFolderFast(idx, i);
  const exactQueries = [
    '브러시를 웹어셈블리랑 WebGPU 컴퓨트 셰이더로 극한까지 고도화해줘',
    '예비창업패키지 사업계획서 PSST 양식이랑 TAM SAM SOM 재무모델 고도화해줘',
    'React 컴포넌트 리팩토링하고 바이브코딩 AI 티 나는 UI 정돈하고 Playwright 접근성 테스트 추가해줘',
    '수파베이스포스트그레스드리즐마이그레이션최적화',
    '오늘 저녁 메뉴로 김치찌개 먹을까 삼겹살 구워 먹을까 배고프다',
  ];
  const fuzzyQueries = [
    'playwirght e2e accessibilty verification',
    'posgresql drizle schema migration',
    'blneder vrm character rigging',
  ];
  const imeQueries = [
    'ㅈ듀헤ㅕ 컴퓨트 셰이더 렌더링 최적화',
    'ㅔㅣ묮갸홋 모바일 뷰포트 접근성 테스트',
    '예비창업패키지 tkdjqrPghlrtj PSST 고도화',
  ];
  for (const q of [...exactQueries, ...fuzzyQueries, ...imeQueries]) route(q, { topK: 3 });
  const measure = (queries, iters) => {
    const samples = [];
    for (let iter = 0; iter < iters; iter += 1) {
      for (const q of queries) {
        const t0 = process.hrtime.bigint();
        route(q, { topK: 3 });
        samples.push(Number(process.hrtime.bigint() - t0) / 1000);
      }
    }
    samples.sort((a, b) => a - b);
    return {
      p50: Number(samples[Math.floor(samples.length * 0.5)].toFixed(1)),
      p95: Number(samples[Math.floor(samples.length * 0.95)].toFixed(1)),
      mean: Number((samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(1)),
    };
  };
  console.log(JSON.stringify({
    engine: 'skill-router SKR4+ (Zero-Alloc SoA + Nanosecond Digest + 2-Beolsik IME Transducer + Trigram Fuzzy CSR + Negation Gate + Hybrid MMR)',
    indexedSkills: idx.N,
    virtualGeminiSkills: idx.virtualCatalog ? idx.virtualCatalog.length : 0,
    indexedTerms: idx.T,
    indexedPostings: idx.P,
    fuzzyVocabTerms: idx.V,
    uniqueTrigrams: idx.G,
    binaryBytes: idx.buf.length,
    exactRouteLatencyUs: measure(exactQueries, 120),
    fuzzyTypoRouteLatencyUs: measure(fuzzyQueries, 80),
    imeMistypeRouteLatencyUs: measure(imeQueries, 80),
  }, null, 2));
}
module.exports = { compileVirtualCatalog, detectWorkspaceSignals, detectQueryBrandMask, runBuiltInBench };
