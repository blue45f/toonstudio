'use strict';
/**
 * skill-router-context.cjs: Inverted Mini-CSR Virtual Gemini Catalog Compiler,
 * Leaf-Directory + Mtime-Cached 2KiB Active-File Content Import Probe, and Honest Uncached + Cached Microsecond Benchmark.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  GEMINI_VIRTUAL_CATALOG, BRAND_NAMESPACES, BIT_PHASE_SHIFT, BIT_PHASE_TAGGED,
  STACK_RULES, FILE_EXT_SIGNALS, FILE_CONTENT_SIGNALS, STOP_WORDS,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const { classifySkillPhaseBits } = require(path.join(__dirname, 'skill-router-plan.cjs'));
const {
  hash64, tokenizeDocumentZone, analyzeUnifiedDiffPatch, extractInlinePromptSignals,
  detectQueryDiagnostics, extractQueryNegations, analyzeQueryFacets,
} = require(path.join(__dirname, 'skill-router-nlp.cjs'));
function canReadFile(f) { try { fs.accessSync(f, fs.constants.R_OK); return fs.statSync(f).isFile(); } catch { return false; } }
function compileVirtualCatalog(idx, decodeFolderTupleFast, lookupTermFast) {
  if (idx.virtualCatalog) return idx.virtualCatalog;
  const onDisk = new Set();
  for (let i = 0; i < idx.N; i += 1) onDisk.add(decodeFolderTupleFast(idx, i)[0]);
  const vList = [];
  const termPostings = new Map();
  for (let i = 0; i < GEMINI_VIRTUAL_CATALOG.length; i += 1) {
    const [name, posDesc, negDesc] = GEMINI_VIRTUAL_CATALOG[i];
    if (onDisk.has(name)) continue;
    const zA = tokenizeDocumentZone(name.replace(/-/g, ' ') + ' ' + name, true);
    const zB = tokenizeDocumentZone(posDesc, true);
    const zN = tokenizeDocumentZone(negDesc || '', false);
    const weights = new Map();
    let sLo = 0, sHi = 0;
    for (const tok of new Set([...zA.keys(), ...zB.keys()])) {
      const [hi, lo] = hash64(tok);
      const tIdx = lookupTermFast(idx, hi, lo);
      const idf = tIdx >= 0 ? idx.termIdfQ[tIdx] / 1000 : 5.4;
      const inA = zA.get(tok) || 0, inB = zB.get(tok) || 0;
      let tfScore = 0;
      if (inA > 0) tfScore += 3.05 * ((inA * 2.3) / (inA + 0.91) + 0.30);
      if (inB > 0) tfScore += 2.05 * ((inB * 2.3) / (inB + 1.30) + 0.30);
      const w = tfScore * (0.35 + idf * 0.82);
      weights.set(tok, w);
      if (idf >= 2.1) {
        const bit = hi & 63;
        if (bit < 32) sLo |= (1 << bit); else sHi |= (1 << (bit - 32));
      }
    }
    for (const [tok, negTf] of zN.entries()) {
      if (weights.has(tok) || tok.includes('_')) continue;
      const [hi, lo] = hash64(tok);
      const tIdx = lookupTermFast(idx, hi, lo);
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
    flags |= BIT_PHASE_TAGGED | (classifySkillPhaseBits(name, posDesc) << BIT_PHASE_SHIFT);
    const vIdx = vList.length;
    const fSpace = fLow.includes('-') ? fLow.replace(/-/g, ' ') : null;
    vList.push({
      name, fLow, fSpace, cPref: fLow.split('-')[0], description: posDesc.slice(0, 150),
      weights, flags: flags >>> 0, sigLo: sLo >>> 0, sigHi: sHi >>> 0,
    });
    for (const [tok, w] of weights.entries()) {
      let arr = termPostings.get(tok);
      if (!arr) { arr = []; termPostings.set(tok, arr); }
      arr.push(vIdx, w);
    }
  }
  vList.termPostings = termPostings;
  idx.virtualCatalog = vList;
  return vList;
}
const filePeekBuf = Buffer.allocUnsafe(2048);
const fileSignalCache = new Map();
function probeActiveFileHeader(absPath) {
  let fd = -1;
  try {
    const st = fs.lstatSync(absPath);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.size === 0) return null;
    const hit = fileSignalCache.get(absPath);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
    fd = fs.openSync(absPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const bytes = fs.readSync(fd, filePeekBuf, 0, Math.min(2048, st.size), 0);
    fs.closeSync(fd);
    fd = -1;
    const sample = filePeekBuf.toString('utf8', 0, bytes);
    const sigs = [];
    let stackMask = 0;
    for (let i = 0; i < FILE_CONTENT_SIGNALS.length; i += 1) {
      const [rx, tokens, bit] = FILE_CONTENT_SIGNALS[i];
      if (rx.test(sample)) {
        stackMask |= bit;
        for (let t = 0; t < tokens.length; t += 1) sigs.push(tokens[t]);
      }
    }
    const entry = { mtimeMs: st.mtimeMs, size: st.size, sigs, stackMask };
    if (fileSignalCache.size > 256) fileSignalCache.clear();
    fileSignalCache.set(absPath, entry);
    return entry;
  } catch {
    if (fd >= 0) { try { fs.closeSync(fd); } catch {} }
    return null;
  }
}
const cwdSignalCache = new Map();
function probeCwdCached(cwd) {
  if (!cwd) return { brandMask: 0, stackMask: 0, branchTokens: [], leafTokens: [] };
  const now = Date.now();
  const hit = cwdSignalCache.get(cwd);
  if (hit && now - hit.ts < 3000) return hit;
  let brandMask = 0, stackMask = 0;
  const branchTokens = [];
  const leafTokenSet = new Set();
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
  if (segs.some((s) => s === 'vrm' || s === 'blender' || s === 'scene-3d')) stackMask |= (1 << 15);
  const isRepoOrMonorepoRoot = canReadFile(path.join(cwd, '.git', 'HEAD'))
    || canReadFile(path.join(cwd, 'pnpm-workspace.yaml'))
    || canReadFile(path.join(cwd, 'turbo.json'));
  if (!isRepoOrMonorepoRoot) {
    try {
      const dirents = fs.readdirSync(cwd, { withFileTypes: true });
      let probedCount = 0;
      for (let i = 0; i < dirents.length && probedCount < 4; i += 1) {
        const d = dirents[i];
        if (!d.isFile() || d.isSymbolicLink() || /\.(?:test|spec)\./i.test(d.name)) continue;
        if (/\.(?:wgsl|rs|sql)$/i.test(d.name)) {
          for (let r = 0; r < FILE_EXT_SIGNALS.length; r += 1) {
            if (FILE_EXT_SIGNALS[r][0].test(d.name)) {
              for (const sig of FILE_EXT_SIGNALS[r][1]) leafTokenSet.add(sig);
            }
          }
          probedCount += 1;
        } else if (/\.[cm]?[jt]sx?$/i.test(d.name)) {
          const p = probeActiveFileHeader(path.join(cwd, d.name));
          if (p && p.sigs.length > 0) {
            stackMask |= p.stackMask;
            for (let s = 0; s < p.sigs.length; s += 1) leafTokenSet.add(p.sigs[s]);
          }
          probedCount += 1;
        }
      }
    } catch {}
  }
  let dir = cwd, readGitHead = false;
  for (let depth = 0; depth < 5 && dir && dir !== '/'; depth += 1) {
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
  const leafTokens = Array.from(leafTokenSet).slice(0, 8).map((t) => [t, 0.44]);
  const entry = { ts: now, brandMask, stackMask, branchTokens, leafTokens };
  cwdSignalCache.set(cwd, entry);
  return entry;
}
function resolveContainedWorkspaceFile(cwd, filePath) {
  if (!cwd || typeof filePath !== 'string' || filePath.includes('\0')) return null;
  let root;
  try {
    root = fs.realpathSync(path.resolve(cwd));
  } catch {
    return null;
  }
  const candidate = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
  const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (!candidate.startsWith(rootPrefix)) return null;
  try {
    const parentReal = fs.realpathSync(path.dirname(candidate));
    if (parentReal !== root && !parentReal.startsWith(rootPrefix)) return null;
    return path.join(parentReal, path.basename(candidate));
  } catch {
    return null;
  }
}
function detectWorkspaceSignals(cwd, filesOpt, opts = {}) {
  if (!cwd && !filesOpt) return { brandMask: 0, stackMask: 0, contextTokens: null };
  const base = probeCwdCached(cwd);
  let stackMask = base.stackMask;
  if (!filesOpt && base.branchTokens.length === 0 && base.leafTokens.length === 0) {
    return { brandMask: base.brandMask, stackMask, contextTokens: null };
  }
  const contextTokenMap = new Map();
  for (let i = 0; i < base.branchTokens.length; i += 1) contextTokenMap.set(base.branchTokens[i][0], base.branchTokens[i][1]);
  if (!filesOpt) {
    for (let i = 0; i < base.leafTokens.length; i += 1) {
      const [tok, w] = base.leafTokens[i];
      if ((contextTokenMap.get(tok) || 0) < w) contextTokenMap.set(tok, w);
    }
  }
  const allowHeaderProbe = opts.probeFileHeaders !== false;
  if (filesOpt) {
    const fileList = Array.isArray(filesOpt) ? filesOpt : String(filesOpt).split(',').map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < Math.min(8, fileList.length); i += 1) {
      const f = fileList[i];
      for (let r = 0; r < FILE_EXT_SIGNALS.length; r += 1) {
        const [rx, sigs] = FILE_EXT_SIGNALS[r];
        if (rx.test(f)) {
          for (let s = 0; s < sigs.length; s += 1) if ((contextTokenMap.get(sigs[s]) || 0) < 0.54) contextTokenMap.set(sigs[s], 0.54);
          const joined = sigs.join(' ');
          for (let k = 0; k < STACK_RULES.length; k += 1) if (STACK_RULES[k][2].test(joined)) stackMask |= STACK_RULES[k][1];
        }
      }
      if (allowHeaderProbe && /\.[cm]?[jt]sx?$/i.test(f)) {
        const absPath = resolveContainedWorkspaceFile(cwd, f);
        if (absPath) {
          const probed = probeActiveFileHeader(absPath);
          if (probed && probed.sigs.length > 0) {
            stackMask |= probed.stackMask;
            for (let s = 0; s < probed.sigs.length; s += 1) {
              const tok = probed.sigs[s];
              if ((contextTokenMap.get(tok) || 0) < 0.58) contextTokenMap.set(tok, 0.58);
            }
          }
        }
      }
    }
  }
  return { brandMask: base.brandMask, stackMask, contextTokens: contextTokenMap.size > 0 ? Array.from(contextTokenMap.entries()) : null };
}
function detectQueryBrandMask(queryLow) {
  let mask = 0;
  for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
    const [, bit, triggers] = BRAND_NAMESPACES[i];
    for (let j = 0; j < triggers.length; j += 1) if (queryLow.includes(triggers[j])) { mask |= bit; break; }
  }
  return mask;
}
const priorParseRingKeys = new Array(16);
const priorParseRingVals = new Array(16);
let priorParseRingPtr = 0;

function parsePriorQueryCached(trimmed) {
  for (let i = 0; i < 16; i += 1) {
    if (priorParseRingKeys[i] === trimmed) return priorParseRingVals[i];
  }
  const pDiff = analyzeUnifiedDiffPatch(trimmed);
  const pPos = pDiff ? pDiff.positiveText : trimmed;
  const pInline = extractInlinePromptSignals(pPos, pDiff ? pDiff.diffFiles : null);
  const pDiag = detectQueryDiagnostics(pPos, Boolean(pDiff));
  const pNeg = extractQueryNegations(pPos, pDiff ? pDiff.removedTargets : null);
  const hasCode = Boolean(
    (pDiag?.astIds?.length || 0) + (pDiag?.fencedLangs?.length || 0) + (pDiag?.cliUrlIds?.length || 0),
  );
  const pFacets = analyzeQueryFacets(pNeg.cleanedQuery, null, pDiag ? pDiag.tokens : null, hasCode);
  const rawMap = new Map();
  const bumpRaw = (tok, weight) => {
    if (!tok || tok.length < 2 || STOP_WORDS.has(tok)) return;
    const w = Math.min(0.76, weight);
    if ((rawMap.get(tok) || 0) < w) rawMap.set(tok, w);
  };
  if (pInline.pkgTokens) {
    for (let i = 0; i < pInline.pkgTokens.length; i += 1) bumpRaw(pInline.pkgTokens[i][0], pInline.pkgTokens[i][1] * 0.85);
  }
  if (pDiag && pDiag.tokens) {
    for (let i = 0; i < pDiag.tokens.length; i += 1) bumpRaw(pDiag.tokens[i][0], pDiag.tokens[i][1] * 0.48);
  }
  for (let f = 0; f < pFacets.length; f += 1) {
    const fc = pFacets[f];
    if (fc.isBigram || fc.isModifier || fc.isContext) continue;
    const lim = Math.min(4, fc.tokens.length);
    for (let t = 0; t < lim; t += 1) bumpRaw(fc.tokens[t][0], fc.tokens[t][1] * 0.70);
  }
  const rawTokens = Array.from(rawMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 16);
  const top12 = rawTokens.slice(0, 12);
  const baseStackMask = pInline.stackMask | (pDiag ? pDiag.stackMask : 0);
  let fullStackMask = baseStackMask;
  if (top12.length > 0) {
    const joined = top12.map((x) => x[0]).join(' ');
    for (let s = 0; s < STACK_RULES.length; s += 1) if (STACK_RULES[s][2].test(joined)) fullStackMask |= STACK_RULES[s][1];
  }
  const brandMask = detectQueryBrandMask(pNeg.cleanedQuery.toLowerCase());
  const defaultSignal = top12.length > 0 ? { carryTokens: top12, stackMask: fullStackMask, brandMask } : null;
  const parsed = { rawTokens, baseStackMask, brandMask, defaultSignal };
  priorParseRingKeys[priorParseRingPtr] = trimmed;
  priorParseRingVals[priorParseRingPtr] = parsed;
  priorParseRingPtr = (priorParseRingPtr + 1) & 15;
  return parsed;
}

function extractPriorSessionSignals(priorQuery, currentNegWeights, currentNegRoots) {
  if (!priorQuery || typeof priorQuery !== 'string') return null;
  const trimmed = priorQuery.trim();
  if (trimmed.length < 3) return null;
  const parsed = parsePriorQueryCached(trimmed);
  if (parsed.rawTokens.length === 0) return null;
  const hasNeg = (currentNegWeights && currentNegWeights.size > 0) || (currentNegRoots && currentNegRoots.size > 0);
  if (!hasNeg) return parsed.defaultSignal;
  const negRootArr = [];
  if (currentNegRoots) for (const nr of currentNegRoots) if (nr.length >= 3) negRootArr.push(nr);
  const carryTokens = [];
  for (let i = 0; i < parsed.rawTokens.length && carryTokens.length < 12; i += 1) {
    const tok = parsed.rawTokens[i][0];
    if (currentNegWeights && currentNegWeights.has(tok)) continue;
    let rootHit = false;
    for (let r = 0; r < negRootArr.length; r += 1) if (tok.includes(negRootArr[r])) { rootHit = true; break; }
    if (!rootHit) carryTokens.push(parsed.rawTokens[i]);
  }
  if (carryTokens.length === 0) return null;
  let stackMask = parsed.baseStackMask;
  const joined = carryTokens.map((x) => x[0]).join(' ');
  for (let s = 0; s < STACK_RULES.length; s += 1) if (STACK_RULES[s][2].test(joined)) stackMask |= STACK_RULES[s][1];
  return { carryTokens, stackMask, brandMask: parsed.brandMask };
}
function runBuiltInBench({ loadBinaryIndex, compileVirtual, decodeFolderTupleFast, route }) {
  const idx = loadBinaryIndex();
  compileVirtual(idx);
  for (let i = 0; i < idx.N; i += 1) decodeFolderTupleFast(idx, i);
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
    '예비창업패키지 tkdjqrpghlrtj PSST 고도화',
  ];
  const jamoAndChoseongQueries = [
    'ㅇㅊㅍ 사엽계획서 PSST 재무모델 고도화',
    'ㅍㄹㅇㄹㅇㅌ 접근성 E2E 테스트',
    '파이어베이스에서 수파배이스드리쥴로 마이그레이션',
  ];
  const diffAndRetentionQueries = [
    'DB 스키마는 그대로 두고 메모리 누수 없이 WebGPU 스트로크 버퍼 재사용 고도화',
    '--- a/src/db.ts\n+++ b/src/db.ts\n@@ -1,2 +1,2 @@\n-import { PrismaClient } from "@prisma/client";\n+export const episodes = pgTable("episodes", {});',
  ];
  const sessionDeltaQueries = [
    ['방금 짠 거 렌더링 병목 점검하고 최적화해줘', { priorQuery: '웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 구현', alreadyLoadedSkills: ['webgpu-wgsl-compute-shaders'] }],
    ['```mermaid\nC4Container\n```\n거기에 아키텍처 다이어그램이랑 접근성 테스트 추가', { alreadyLoadedSkills: ['postgres-drizzle-migrations'] }],
    ['- [x] 수파베이스 드리즐 스키마 마이그레이션 완료\n- [ ] 바이브코딩 슬롭 정돈 및 접근성 검증', {}],
  ];
  for (let w = 0; w < 8; w += 1) {
    for (const q of [...exactQueries, ...fuzzyQueries, ...imeQueries, ...jamoAndChoseongQueries, ...diffAndRetentionQueries]) route(q, { topK: 3, noCache: true });
    for (const [q, o] of sessionDeltaQueries) route(q, { topK: 3, noCache: true, ...o });
  }
  const measure = (queries, iters, noCache) => {
    const samples = [];
    for (let iter = 0; iter < iters; iter += 1) {
      for (const item of queries) {
        const isPair = Array.isArray(item);
        const t0 = process.hrtime.bigint();
        if (isPair) route(item[0], { topK: 3, noCache, ...item[1] });
        else route(item, { topK: 3, noCache });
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
    engine: 'skill-router SKR4+ v5.8.0 (19-Format Envelopes + 60-AST/39-Diag/40-CLI + Realized-Speedup Crit-Work-Share LPT CPM WorkPackets)',
    indexedSkills: idx.N,
    virtualGeminiSkills: idx.virtualCatalog ? idx.virtualCatalog.length : 0,
    indexedTerms: idx.T,
    indexedPostings: idx.P,
    fuzzyVocabTerms: idx.V,
    uniqueTrigrams: idx.G,
    binaryBytes: idx.buf.length,
    uncachedExactRouteLatencyUs: measure(exactQueries, 150, true),
    uncachedFuzzyTypoRouteLatencyUs: measure(fuzzyQueries, 100, true),
    uncachedImeMistypeRouteLatencyUs: measure(imeQueries, 100, true),
    uncachedKoreanJamoAndChoseongLatencyUs: measure(jamoAndChoseongQueries, 100, true),
    uncachedDiffAndRetentionLatencyUs: measure(diffAndRetentionQueries, 100, true),
    uncachedSessionDeltaAndFenceLatencyUs: measure(sessionDeltaQueries, 100, true),
    cachedHotLoopLatencyUs: measure(exactQueries, 150, false),
  }, null, 2));
}
module.exports = { compileVirtualCatalog, detectWorkspaceSignals, detectQueryBrandMask, extractPriorSessionSignals, runBuiltInBench };
