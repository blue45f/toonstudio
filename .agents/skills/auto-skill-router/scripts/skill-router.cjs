#!/usr/bin/env node
'use strict';
/**
 * skill-router (SKR4): Zero-Parse Binary CSR + Trigram Fuzzy Recovery + Query Negation Gate +
 * Korean Phonetic Loanword Lattice + Hybrid Gemini Virtual Bridge + Submodular Facet-MMR + IPC Daemon.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SHARED_TMP_BIN = '/tmp/skill-router-index.csr.bin';
const SHARED_TMP_JSON = '/tmp/skill-router-index.slim.json';
const SHARED_TMP_CACHE = '/tmp/skill-router-parse-cache.json';
const HOST_HOME = '/Users/hjunkim';
const REAL_DIR = path.dirname(fs.realpathSync(__filename));
const {
  GEMINI_VIRTUAL_CATALOG, BRAND_NAMESPACES, BIT_GENERIC_BRAND_META, ALL_BRAND_MASK,
  STACK_RULES, FILE_EXT_SIGNALS, MODIFIER_ANCHORS, STOP_WORDS, KO_SUFFIXES,
  KO_CONCEPT_MAP, QUERY_NEGATION_PATTERNS, NON_NEGATED_NOUNS, RAW_WORD_RE,
} = require(path.join(REAL_DIR, 'skill-router-lexicon.cjs'));
const {
  createIndexer, extractTrigrams, MAGIC_SKR, SCHEMA_CSR,
} = require(path.join(REAL_DIR, 'skill-router-indexer.cjs'));
function canReadDir(d) { try { fs.accessSync(d, fs.constants.R_OK); return fs.statSync(d).isDirectory(); } catch { return false; } }
function canReadFile(f) { try { fs.accessSync(f, fs.constants.R_OK); return fs.statSync(f).isFile(); } catch { return false; } }
function align4(n) { return (n + 3) & ~3; }
function resolvePaths() {
  const envHome = os.homedir();
  const homes = envHome === HOST_HOME ? [HOST_HOME] : [HOST_HOME, envHome];
  let skillsDir = null;
  for (const h of homes) {
    const candidate = path.join(h, '.agents', 'skills');
    if (canReadDir(candidate)) { skillsDir = candidate; break; }
  }
  const primaryAgentsDir = skillsDir ? path.dirname(skillsDir) : path.join(envHome, '.agents');
  return {
    skillsDir,
    canScan: Boolean(skillsDir),
    primaryBinPath: path.join(primaryAgentsDir, 'skill-index.csr.bin'),
    sandboxBinPath: envHome !== HOST_HOME ? path.join(envHome, '.agents', 'skill-index.csr.bin') : null,
    primaryJsonPath: path.join(primaryAgentsDir, 'skill-index.json'),
    sandboxJsonPath: envHome !== HOST_HOME ? path.join(envHome, '.agents', 'skill-index.json') : null,
    primaryCachePath: path.join(primaryAgentsDir, 'skill-parse-cache.json'),
    binCandidates: [
      SHARED_TMP_BIN,
      path.join(HOST_HOME, '.agents', 'skill-index.csr.bin'),
      path.join(envHome, '.agents', 'skill-index.csr.bin'),
    ],
  };
}
const { hash64, popcount32, lightEnglishStem, tokenizeDocumentZone, expandConceptTokens, extractQueryNegations, analyzeQueryFacets, fuzzyRecoverTerm, readCapsuleOnDemand } = require(path.join(REAL_DIR, 'skill-router-nlp.cjs'));
function mountBinaryIndex(rawBuf) {
  if (!rawBuf || rawBuf.length < 48) return null;
  const buf = (rawBuf.byteOffset & 3) === 0 ? rawBuf : Buffer.from(rawBuf);
  if (buf.readUInt32LE(0) !== MAGIC_SKR || buf.readUInt32LE(4) !== SCHEMA_CSR) return null;
  const N = buf.readUInt32LE(8);
  const T = buf.readUInt32LE(12);
  const P = buf.readUInt32LE(16);
  const A = buf.readUInt32LE(20);
  const fingerprint = buf.readBigUInt64LE(24);
  const V = buf.readUInt32LE(32);
  const G = buf.readUInt32LE(36);
  const M = buf.readUInt32LE(40);
  const VA = buf.readUInt32LE(44);
  const offHashLo = 48;
  const offHashHi = offHashLo + 4 * T;
  const offPostStart = offHashHi + 4 * T;
  const offIdfQ = offPostStart + 4 * (T + 1);
  const offSkillMeta = align4(offIdfQ + 2 * T);
  const offSkillFlags = offSkillMeta + 4 * (N + 1);
  const offSigLo = offSkillFlags + 4 * N;
  const offSigHi = offSigLo + 4 * N;
  const offPostSkill = offSigHi + 4 * N;
  const offPostWeight = offPostSkill + 2 * P;
  const offVocabTermIdx = align4(offPostWeight + 2 * P);
  const offVocabStrOff = offVocabTermIdx + 4 * V;
  const offVocabTriCnt = offVocabStrOff + 4 * (V + 1);
  const offTriHash = align4(offVocabTriCnt + V);
  const offTriStart = offTriHash + 4 * G;
  const offTriVocabId = offTriStart + 4 * (G + 1);
  const offArena = align4(offTriVocabId + 2 * M);
  const offVocabArena = offArena + A;
  if (offVocabArena + VA > buf.length) return null;
  const skillMetaOff = new Uint32Array(buf.buffer, buf.byteOffset + offSkillMeta, N + 1);
  const baseEnd = skillMetaOff[0] > 0 ? skillMetaOff[0] - 1 : 0;
  return {
    N, T, P, V, G, M, fingerprint, buf, offArena, offVocabArena,
    baseDir: buf.toString('utf8', offArena, offArena + baseEnd),
    termHashLo: new Uint32Array(buf.buffer, buf.byteOffset + offHashLo, T),
    termHashHi: new Uint32Array(buf.buffer, buf.byteOffset + offHashHi, T),
    termPostStart: new Uint32Array(buf.buffer, buf.byteOffset + offPostStart, T + 1),
    termIdfQ: new Uint16Array(buf.buffer, buf.byteOffset + offIdfQ, T),
    skillMetaOff,
    skillFlags: new Uint32Array(buf.buffer, buf.byteOffset + offSkillFlags, N),
    sigLo: new Uint32Array(buf.buffer, buf.byteOffset + offSigLo, N),
    sigHi: new Uint32Array(buf.buffer, buf.byteOffset + offSigHi, N),
    postSkillId: new Uint16Array(buf.buffer, buf.byteOffset + offPostSkill, P),
    postWeight: new Int16Array(buf.buffer, buf.byteOffset + offPostWeight, P),
    vocabTermIdx: new Uint32Array(buf.buffer, buf.byteOffset + offVocabTermIdx, V),
    vocabStrOff: new Uint32Array(buf.buffer, buf.byteOffset + offVocabStrOff, V + 1),
    vocabTriCnt: new Uint8Array(buf.buffer, buf.byteOffset + offVocabTriCnt, V),
    triHash: new Uint32Array(buf.buffer, buf.byteOffset + offTriHash, G),
    triStart: new Uint32Array(buf.buffer, buf.byteOffset + offTriStart, G + 1),
    triVocabId: new Uint16Array(buf.buffer, buf.byteOffset + offTriVocabId, M),
    virtualCatalog: null,
  };
}
function decodeSkillMeta(idxView, skillId) {
  const start = idxView.offArena + idxView.skillMetaOff[skillId];
  const end = idxView.offArena + idxView.skillMetaOff[skillId + 1];
  const parts = idxView.buf.toString('utf8', start, end).split('\0');
  const folder = parts[0] || '';
  return { folder, name: parts[1] || folder, description: parts[2] || '' };
}
function decodeFolderFast(idxView, skillId) {
  const start = idxView.offArena + idxView.skillMetaOff[skillId];
  const maxEnd = Math.min(idxView.offArena + idxView.skillMetaOff[skillId + 1], start + 96);
  let nul = start;
  while (nul < maxEnd && idxView.buf[nul] !== 0) nul += 1;
  return idxView.buf.toString('utf8', start, nul);
}
function binarySearchTerm(idxView, hi, lo) {
  const { termHashHi, termHashLo } = idxView;
  let left = 0;
  let right = idxView.T - 1;
  while (left <= right) {
    const mid = (left + right) >>> 1;
    const mHi = termHashHi[mid];
    if (mHi < hi) left = mid + 1;
    else if (mHi > hi) right = mid - 1;
    else {
      const mLo = termHashLo[mid];
      if (mLo < lo) left = mid + 1;
      else if (mLo > lo) right = mid - 1;
      else return mid;
    }
  }
  return -1;
}
function compileVirtualCatalog(idx) {
  if (idx.virtualCatalog) return idx.virtualCatalog;
  const onDisk = new Set();
  for (let i = 0; i < idx.N; i += 1) onDisk.add(decodeFolderFast(idx, i));
  const vList = [];
  for (let i = 0; i < GEMINI_VIRTUAL_CATALOG.length; i += 1) {
    const [name, posDesc, negDesc] = GEMINI_VIRTUAL_CATALOG[i];
    if (onDisk.has(name)) continue;
    const zA = tokenizeDocumentZone(`${name.replace(/-/g, ' ')} ${name}`, true);
    const zB = tokenizeDocumentZone(posDesc, true);
    const zN = tokenizeDocumentZone(negDesc || '', false);
    const weights = new Map();
    let sLo = 0;
    let sHi = 0;
    const allPos = new Set([...zA.keys(), ...zB.keys()]);
    for (const tok of allPos) {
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
        if (bit < 32) sLo |= (1 << bit);
        else sHi |= (1 << (bit - 32));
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
      if (fLow.startsWith(`${prefix}-`) || fLow === prefix) flags |= bit;
    }
    const comb = `${name} ${posDesc}`.toLowerCase();
    for (let s = 0; s < STACK_RULES.length; s += 1) {
      if (STACK_RULES[s][2].test(comb)) flags |= STACK_RULES[s][1];
    }
    vList.push({
      name,
      description: posDesc.slice(0, 150),
      weights,
      flags: flags >>> 0,
      sigLo: sLo >>> 0,
      sigHi: sHi >>> 0,
    });
  }
  idx.virtualCatalog = vList;
  return vList;
}
function safeWrite(targetPath, data) {
  if (!targetPath) return false;
  try { fs.mkdirSync(path.dirname(targetPath), { recursive: true }); fs.writeFileSync(targetPath, data); return true; } catch { return false; }
}
function buildIndex(paths = resolvePaths(), quiet = false, forceFull = false) {
  const { skillsDir, canScan, primaryBinPath, sandboxBinPath, primaryJsonPath, sandboxJsonPath, primaryCachePath } = paths;
  if (!canScan || !skillsDir) {
    console.error('Skills directory is not directly readable in this sandbox; using cached index.');
    process.exit(1);
  }
  const t0 = process.hrtime.bigint();
  const { scanSkillsIncremental, buildBinaryAndJsonIndex } = createIndexer({ hash64, tokenizeDocumentZone });
  const cacheTarget = canReadDir(path.dirname(primaryCachePath)) ? primaryCachePath : SHARED_TMP_CACHE;
  const { entries, reused, parsedCount } = scanSkillsIncremental(skillsDir, cacheTarget, forceFull);
  if (cacheTarget !== SHARED_TMP_CACHE && canReadFile(cacheTarget)) {
    try { fs.copyFileSync(cacheTarget, SHARED_TMP_CACHE); } catch {}
  }
  let dirMtimeMs = 0;
  try { dirMtimeMs = Math.trunc(fs.statSync(skillsDir).mtimeMs); } catch {}
  const { binBuffer, jsonString, numTerms, numPostings, numFuzzyVocab, numTrigrams } = buildBinaryAndJsonIndex(entries, skillsDir, dirMtimeMs);
  safeWrite(primaryBinPath, binBuffer);
  safeWrite(sandboxBinPath, binBuffer);
  safeWrite(SHARED_TMP_BIN, binBuffer);
  safeWrite(primaryJsonPath, jsonString);
  safeWrite(sandboxJsonPath, jsonString);
  safeWrite(SHARED_TMP_JSON, jsonString);
  const elapsedMs = (Number(process.hrtime.bigint() - t0) / 1e6).toFixed(1);
  if (!quiet) {
    console.log(`Indexed ${entries.length} skills in ${elapsedMs} ms (reused=${reused}, parsed=${parsedCount} | SKR4 CSR: ${(binBuffer.length / 1024).toFixed(1)} KiB, ${numTerms} terms, ${numPostings} postings, ${numFuzzyVocab} fuzzy-vocab, ${numTrigrams} trigrams) -> ${primaryBinPath}`);
  }
  return mountBinaryIndex(binBuffer);
}
let cachedMountedIndex = null;
function loadBinaryIndex(paths = resolvePaths()) {
  let expectedFp = null;
  if (paths.canScan && paths.skillsDir) {
    try { expectedFp = BigInt(Math.trunc(fs.statSync(paths.skillsDir).mtimeMs)) & 0x0fffffffffffn; } catch {}
  }
  if (cachedMountedIndex && (expectedFp === null || (cachedMountedIndex.fingerprint & 0x0fffffffffffn) === expectedFp)) return cachedMountedIndex;
  for (let i = 0; i < paths.binCandidates.length; i += 1) {
    const candidate = paths.binCandidates[i];
    if (!candidate || !canReadFile(candidate)) continue;
    try {
      const mounted = mountBinaryIndex(fs.readFileSync(candidate));
      if (mounted && (expectedFp === null || (mounted.fingerprint & 0x0fffffffffffn) === expectedFp)) {
        cachedMountedIndex = mounted;
        return mounted;
      }
    } catch {}
  }
  cachedMountedIndex = buildIndex(paths, true, false);
  return cachedMountedIndex;
}
function detectWorkspaceSignals(cwd, filesOpt) {
  let brandMask = 0;
  let stackMask = 0;
  const contextTokenMap = new Map();
  const addCtx = (tok, w) => { if ((contextTokenMap.get(tok) || 0) < w) contextTokenMap.set(tok, w); };
  if (cwd) {
    const cwdLow = cwd.toLowerCase();
    for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
      const [, bit, triggers] = BRAND_NAMESPACES[i];
      if (triggers.some((t) => cwdLow.includes(t))) brandMask |= bit;
    }
    if (cwdLow.split('/').some((seg) => seg === 'crates' || seg === 'rust' || seg === 'src-tauri')) stackMask |= (1 << 10);
    if (cwdLow.split('/').some((seg) => seg === 'shaders' || seg === 'wgsl' || seg === 'gpu')) stackMask |= (1 << 11);
    if (cwdLow.split('/').some((seg) => seg === 'e2e' || seg === 'playwright')) stackMask |= (1 << 14);
    if (cwdLow.split('/').some((seg) => seg === 'drizzle' || seg === 'migrations')) stackMask |= (1 << 13);
    let dir = cwd;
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
      } catch {}
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  if (filesOpt) {
    const fileList = Array.isArray(filesOpt) ? filesOpt : String(filesOpt).split(',').map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < fileList.length; i += 1) {
      const f = fileList[i];
      for (let r = 0; r < FILE_EXT_SIGNALS.length; r += 1) {
        const [rx, sigs] = FILE_EXT_SIGNALS[r];
        if (rx.test(f)) {
          for (let s = 0; s < sigs.length; s += 1) addCtx(sigs[s], 0.52);
          const joined = sigs.join(' ');
          for (let k = 0; k < STACK_RULES.length; k += 1) {
            if (STACK_RULES[k][2].test(joined)) stackMask |= STACK_RULES[k][1];
          }
        }
      }
    }
  }
  return { brandMask, stackMask, contextTokens: Array.from(contextTokenMap.entries()) };
}
function detectQueryBrandMask(queryLow) {
  let mask = 0;
  for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
    const [, bit, triggers] = BRAND_NAMESPACES[i];
    if (triggers.some((t) => queryLow.includes(t))) mask |= bit;
  }
  return mask;
}
function routeInternal(query, opts = {}) {
  const topK = opts.topK || 3;
  const minScoreOpt = opts.minScore;
  const useMmr = opts.useMmr !== false;
  const includeCapsule = Boolean(opts.capsule);
  const wantExplain = Boolean(opts.explain);
  const includeGeminiVirtual = Boolean(opts.gemini);
  if (!query || !query.trim()) return { results: [], virtualHints: [] };
  const idx = loadBinaryIndex();
  const ws = detectWorkspaceSignals(opts.cwd, opts.files);
  const { cleanedQuery, negTokenWeights, negRoots } = extractQueryNegations(query);
  const facets = analyzeQueryFacets(cleanedQuery, ws.contextTokens);
  if (facets.length === 0) return { results: [], virtualHints: [] };
  const F = facets.length;
  let domainFacetCount = 0;
  for (let f = 0; f < F; f += 1) if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext) domainFacetCount += 1;
  const uniqueTermOwners = new Map();
  const resolvedTokWeights = new Map();
  const facetMaxIdf = new Float32Array(F);
  const fuzzyCorrections = [];
  const registerResolvedTerm = (termIdx, tokStr, f, effWeight) => {
    const idf = idx.termIdfQ[termIdx] / 1000;
    if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
    const prev = uniqueTermOwners.get(termIdx);
    if (!prev || effWeight > prev.qWeight) uniqueTermOwners.set(termIdx, { facetIdx: f, qWeight: effWeight, idf });
    const prevTok = resolvedTokWeights.get(tokStr);
    if (!prevTok || effWeight > prevTok.qWeight) resolvedTokWeights.set(tokStr, { facetIdx: f, qWeight: effWeight, idf });
  };
  for (let f = 0; f < F; f += 1) {
    const toks = facets[f].tokens;
    let facetExactMatched = false;
    for (let t = 0; t < toks.length; t += 1) {
      const [tok, qWeight] = toks[t];
      const [hi, lo] = hash64(tok);
      const termIdx = binarySearchTerm(idx, hi, lo);
      if (termIdx >= 0) {
        facetExactMatched = true;
        registerResolvedTerm(termIdx, tok, f, qWeight);
      }
    }
    // Zero-overhead trigger: invoke trigram fuzzy recovery ONLY when the primary facet missed exact lookup
    if (!facetExactMatched && !facets[f].isBigram && !facets[f].isContext && toks.length > 0) {
      const [primaryTok, primaryW] = toks[0];
      const recov = fuzzyRecoverTerm(idx, primaryTok);
      if (recov) {
        const effW = primaryW * recov.discount;
        registerResolvedTerm(recov.termIdx, recov.word, f, effW);
        fuzzyCorrections.push([primaryTok, recov.word]);
        const st = lightEnglishStem(recov.word);
        if (st) {
          const [sHi, sLo] = hash64(st);
          const sIdx = binarySearchTerm(idx, sHi, sLo);
          if (sIdx >= 0) registerResolvedTerm(sIdx, st, f, effW * 0.94);
        }
        // Also check KO_CONCEPT_MAP if a Korean typo recovered a Korean concept anchor!
        if (/[가-힣]/.test(recov.word)) {
          const expKo = expandConceptTokens(recov.word);
          if (expKo) {
            for (const [eTok, eW] of expKo.tokenWeights.entries()) {
              const [eHi, eLo] = hash64(eTok);
              const eIdx = binarySearchTerm(idx, eHi, eLo);
              if (eIdx >= 0) registerResolvedTerm(eIdx, eTok, f, eW * recov.discount);
            }
          }
        }
      }
    }
  }
  if (uniqueTermOwners.size === 0 && resolvedTokWeights.size === 0) return { results: [], virtualHints: [] };
  const N = idx.N;
  const queryLow = cleanedQuery.toLowerCase();
  const activeBrandMask = detectQueryBrandMask(queryLow) | ws.brandMask;
  const candidateMap = new Map();
  for (const [termIdx, { facetIdx, qWeight, idf }] of uniqueTermOwners.entries()) {
    const start = idx.termPostStart[termIdx];
    const end = idx.termPostStart[termIdx + 1];
    for (let p = start; p < end; p += 1) {
      const skillId = idx.postSkillId[p];
      const rawW = idx.postWeight[p] / 100;
      let rec = candidateMap.get(skillId);
      if (!rec) {
        rec = { f1: new Float32Array(F), f2: new Float32Array(F), fRest: new Float32Array(F), neg: 0, maxIdf: 0 };
        candidateMap.set(skillId, rec);
      }
      if (rawW < 0) {
        if (qWeight >= 0.72) rec.neg += rawW * qWeight;
      } else {
        const val = rawW * qWeight;
        if (idf * qWeight > rec.maxIdf) rec.maxIdf = idf * qWeight;
        if (val > rec.f1[facetIdx]) {
          rec.fRest[facetIdx] += rec.f2[facetIdx];
          rec.f2[facetIdx] = rec.f1[facetIdx];
          rec.f1[facetIdx] = val;
        } else if (val > rec.f2[facetIdx]) {
          rec.fRest[facetIdx] += rec.f2[facetIdx];
          rec.f2[facetIdx] = val;
        } else {
          rec.fRest[facetIdx] += val;
        }
      }
    }
  }
  // Apply explicit Query-Level Negation penalties ("윤문하지 말고", "Prisma 말고", "without animations")
  if (negTokenWeights.size > 0) {
    for (const [negTok, negW] of negTokenWeights.entries()) {
      const [hi, lo] = hash64(negTok);
      const tIdx = binarySearchTerm(idx, hi, lo);
      if (tIdx < 0) continue;
      const start = idx.termPostStart[tIdx];
      const end = idx.termPostStart[tIdx + 1];
      for (let p = start; p < end; p += 1) {
        const skillId = idx.postSkillId[p];
        const rawW = idx.postWeight[p] / 100;
        if (rawW >= 7.2) {
          const rec = candidateMap.get(skillId);
          if (rec) rec.neg -= Math.min(36, rawW * negW * 2.25);
        }
      }
    }
  }
  const baseMinScore = minScoreOpt !== undefined ? minScoreOpt : 13.0;
  const singleFacetMinScore = minScoreOpt !== undefined ? minScoreOpt : (domainFacetCount >= 3 ? 18.5 : 14.5);
  const candidates = [];
  for (const [skillId, rec] of candidateMap.entries()) {
    if (skillId >= N) continue;
    const fScores = new Float32Array(F);
    let rawSum = 0;
    let coveredDomainFacets = 0;
    for (let f = 0; f < F; f += 1) {
      const fsVal = rec.f1[f] + 0.22 * rec.f2[f] + 0.06 * rec.fRest[f];
      fScores[f] = fsVal;
      rawSum += fsVal;
      if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext && fsVal >= 3.2 && facetMaxIdf[f] >= 1.35) {
        coveredDomainFacets += 1;
      }
    }
    if (domainFacetCount > 0 && coveredDomainFacets === 0) continue;
    const flags = idx.skillFlags[skillId];
    let contextMult = (flags & 1) !== 0 ? 1.24 : 1.0;
    const skillBrand = flags & ALL_BRAND_MASK;
    if (skillBrand !== 0) {
      if ((skillBrand & activeBrandMask) !== 0) contextMult *= 1.20;
      else if (activeBrandMask !== 0) contextMult *= 0.30;
      else contextMult *= (flags & BIT_GENERIC_BRAND_META) !== 0 ? 0.34 : 0.56;
    }
    if (ws.stackMask !== 0 && (flags & ws.stackMask) !== 0) contextMult *= 1.12;
    const synergy = 1 + 0.12 * Math.min(4, Math.max(0, coveredDomainFacets - 1));
    const folder = decodeFolderFast(idx, skillId);
    const fLow = folder.toLowerCase();
    let negTotal = rec.neg;
    if (negRoots.size > 0) {
      for (const nr of negRoots) if (nr.length >= 3 && fLow.includes(nr)) negTotal -= 28.0;
    }
    const exactBonus = (fLow.includes('-') && fLow.length >= 7 && (queryLow.includes(fLow) || queryLow.includes(fLow.replace(/-/g, ' ')))) ? 14.0 : 0;
    const totalBase = (rawSum * synergy + exactBonus + negTotal) * contextMult;
    if (totalBase < (coveredDomainFacets >= 2 ? baseMinScore : singleFacetMinScore)) continue;
    if (rec.maxIdf < 1.95 && exactBonus === 0) continue;
    candidates.push({
      skillId, isVirtual: false, vMeta: null, folder, flags, fScores,
      sigLo: idx.sigLo[skillId], sigHi: idx.sigHi[skillId],
      contextMult, synergy, exactBonus, neg: negTotal, baseScore: totalBase,
    });
  }
  // Score Gemini cloud-DB virtual user:* skills
  const vCat = compileVirtualCatalog(idx);
  const virtualScored = [];
  for (let vIdx = 0; vIdx < vCat.length; vIdx += 1) {
    const vk = vCat[vIdx];
    const f1 = new Float32Array(F);
    const f2 = new Float32Array(F);
    const fRest = new Float32Array(F);
    let negTotal = 0;
    let maxIdf = 0;
    for (let f = 0; f < F; f += 1) {
      const fToks = facets[f].tokens;
      for (let t = 0; t < fToks.length; t += 1) {
        const [tokStr, qWeight] = fToks[t];
        const w = vk.weights.get(tokStr);
        if (w === undefined) continue;
        const idf = Math.max(facetMaxIdf[f], 5.2);
        if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
        if (w < 0) {
          if (qWeight >= 0.72) negTotal += w * qWeight;
        } else {
          const val = w * qWeight;
          if (idf * qWeight > maxIdf) maxIdf = idf * qWeight;
          if (val > f1[f]) { fRest[f] += f2[f]; f2[f] = f1[f]; f1[f] = val; }
          else if (val > f2[f]) { fRest[f] += f2[f]; f2[f] = val; }
          else fRest[f] += val;
        }
      }
    }
    if (negTokenWeights.size > 0) {
      for (const [nTok, nW] of negTokenWeights.entries()) {
        const w = vk.weights.get(nTok);
        if (w && w >= 7.2) negTotal -= Math.min(36, w * nW * 2.25);
      }
    }
    const fLow = vk.name.toLowerCase();
    if (negRoots.size > 0) {
      for (const nr of negRoots) if (nr.length >= 3 && fLow.includes(nr)) negTotal -= 28.0;
    }
    const fScores = new Float32Array(F);
    let rawSum = 0;
    let coveredDomainFacets = 0;
    for (let f = 0; f < F; f += 1) {
      const fsVal = f1[f] + 0.22 * f2[f] + 0.06 * fRest[f];
      fScores[f] = fsVal;
      rawSum += fsVal;
      if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext && fsVal >= 3.2 && facetMaxIdf[f] >= 1.35) {
        coveredDomainFacets += 1;
      }
    }
    if (domainFacetCount > 0 && coveredDomainFacets === 0) continue;
    let contextMult = 1.24;
    const skillBrand = vk.flags & ALL_BRAND_MASK;
    if (skillBrand !== 0) contextMult *= (skillBrand & activeBrandMask) !== 0 ? 1.20 : (activeBrandMask !== 0 ? 0.30 : 0.56);
    if (ws.stackMask !== 0 && (vk.flags & ws.stackMask) !== 0) contextMult *= 1.12;
    const synergy = 1 + 0.12 * Math.min(4, Math.max(0, coveredDomainFacets - 1));
    const exactBonus = (fLow.includes('-') && fLow.length >= 7 && (queryLow.includes(fLow) || queryLow.includes(fLow.replace(/-/g, ' ')))) ? 14.0 : 0;
    const totalBase = (rawSum * synergy + exactBonus + negTotal) * contextMult;
    if (totalBase < (coveredDomainFacets >= 2 ? baseMinScore : singleFacetMinScore)) continue;
    if (maxIdf < 1.95 && exactBonus === 0) continue;
    const vCand = {
      skillId: N + vIdx, isVirtual: true, vMeta: vk, folder: vk.name, flags: vk.flags, fScores,
      sigLo: vk.sigLo, sigHi: vk.sigHi, contextMult, synergy, exactBonus, neg: negTotal, baseScore: totalBase,
    };
    virtualScored.push(vCand);
    if (includeGeminiVirtual) candidates.push(vCand);
  }
  virtualScored.sort((a, b) => b.baseScore - a.baseScore);
  if (candidates.length === 0) {
    const hints = virtualScored.slice(0, 2).map((vc) => ({
      name: vc.folder,
      score: Math.round(vc.baseScore * 10) / 10,
      activation: `lookup_skills("user:${vc.folder}")`,
      description: vc.vMeta.description,
    }));
    return { results: [], virtualHints: hints };
  }
  candidates.sort((a, b) => b.baseScore - a.baseScore || a.folder.localeCompare(b.folder));
  const pool = candidates.slice(0, 48);
  const top1Base = pool[0].baseScore;
  const selected = [];
  const used = new Uint8Array(pool.length);
  const facetUtility = new Float32Array(F).fill(1.0);
  for (let slot = 0; slot < Math.min(topK, pool.length); slot += 1) {
    let bestIdx = -1;
    let bestMarginal = -Infinity;
    for (let i = 0; i < pool.length; i += 1) {
      if (used[i]) continue;
      const cand = pool[i];
      if (!useMmr || slot === 0) {
        if (cand.baseScore > bestMarginal) { bestMarginal = cand.baseScore; bestIdx = i; }
        continue;
      }
      let uncoveredGain = 0;
      let uncoveredDomainFacets = 0;
      for (let f = 0; f < F; f += 1) {
        uncoveredGain += facetUtility[f] * cand.fScores[f];
        if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext && facetUtility[f] >= 0.50 && cand.fScores[f] >= 3.2) {
          uncoveredDomainFacets += 1;
        }
      }
      const dynSynergy = 1 + 0.16 * Math.min(4, Math.max(0, uncoveredDomainFacets - 1));
      let maxSim = 0;
      const cPref = cand.folder.split('-')[0];
      for (let s = 0; s < selected.length; s += 1) {
        const pCand = selected[s].cand;
        const inter = popcount32(cand.sigLo & pCand.sigLo) + popcount32(cand.sigHi & pCand.sigHi);
        const union = popcount32(cand.sigLo | pCand.sigLo) + popcount32(cand.sigHi | pCand.sigHi);
        if (union > 0 && inter / union > maxSim) maxSim = inter / union;
        const pPref = pCand.folder.split('-')[0];
        if (pPref.length >= 4 && pPref === cPref && (cand.flags & ALL_BRAND_MASK) === 0 && maxSim < 0.45) maxSim = 0.45;
      }
      const marginal = ((uncoveredGain * dynSynergy + cand.exactBonus + cand.neg) * cand.contextMult) * (1 - 0.30 * maxSim);
      if (marginal > bestMarginal) { bestMarginal = marginal; bestIdx = i; }
    }
    if (bestIdx < 0) break;
    if (slot > 0 && bestMarginal < Math.max(baseMinScore * 0.55, top1Base * 0.10)) break;
    used[bestIdx] = 1;
    const chosen = pool[bestIdx];
    selected.push({ cand: chosen, marginalScore: bestMarginal });
    for (let f = 0; f < F; f += 1) {
      if (chosen.fScores[f] >= 6.2) facetUtility[f] *= Math.exp(-chosen.fScores[f] / 9.5);
    }
  }
  const results = selected.map(({ cand, marginalScore }) => {
    const meta = cand.isVirtual ? { folder: cand.folder, name: cand.folder, description: cand.vMeta.description } : decodeSkillMeta(idx, cand.skillId);
    const isGeminiUser = (cand.flags & 1) !== 0;
    const fullPath = cand.isVirtual ? `gemini://user:${meta.name}` : `${idx.baseDir}/${meta.folder}/SKILL.md`;
    const matchedFacets = [];
    for (let f = 0; f < F; f += 1) if (!facets[f].isBigram && cand.fScores[f] >= 2.0) matchedFacets.push(facets[f].label);
    const item = {
      score: Math.round(cand.baseScore * 10) / 10,
      mmrScore: Math.round(marginalScore * 10) / 10,
      confidence: Math.min(99, Math.round(100 * (1 - Math.exp(-cand.baseScore / 34)))),
      folder: meta.folder,
      name: meta.name,
      description: meta.description,
      path: fullPath,
      activation: isGeminiUser ? `lookup_skills("user:${meta.name}")` : `view_file("${fullPath}")`,
      matchedFacets,
    };
    if (cand.isVirtual) item.virtual = true;
    if (fuzzyCorrections.length > 0) item.fuzzyRecovered = fuzzyCorrections.map(([a, b]) => `${a}->${b}`);
    if (includeCapsule && !cand.isVirtual) {
      const cap = readCapsuleOnDemand(fullPath);
      if (cap) item.capsule = cap;
    }
    if (wantExplain) {
      const facetScores = {};
      for (let f = 0; f < F; f += 1) if (cand.fScores[f] > 0.05) facetScores[facets[f].label] = Math.round(cand.fScores[f] * 100) / 100;
      item.explain = {
        synergy: Math.round(cand.synergy * 100) / 100,
        contextMult: Math.round(cand.contextMult * 100) / 100,
        negPenalty: Math.round(cand.neg * 100) / 100,
        exactBonus: cand.exactBonus,
        facetScores,
      };
    }
    return item;
  });
  const virtualHints = !includeGeminiVirtual
    ? virtualScored
      .filter((vc) => vc.baseScore >= Math.max(17.5, top1Base * 0.72))
      .slice(0, 2)
      .map((vc) => ({
        name: vc.folder,
        score: Math.round(vc.baseScore * 10) / 10,
        activation: `lookup_skills("user:${vc.folder}")`,
        description: vc.vMeta.description,
      }))
    : [];
  return { results, virtualHints };
}
function route(query, opts = {}) {
  return routeInternal(query, opts).results;
}
const { runStreamServer, runDaemonWorker, handleDaemonCmd } = require(path.join(REAL_DIR, 'skill-router-daemon.cjs'));
function runBuiltInBench() {
  const idx = loadBinaryIndex();
  compileVirtualCatalog(idx);
  const exactQueries = [
    '브러시를 웹어셈블리랑 WebGPU 컴퓨트 셰이더로 극한까지 고도화해줘',
    '예비창업패키지 사업계획서 PSST 양식이랑 TAM SAM SOM 재무모델 고도화해줘',
    'React 컴포넌트 리팩토링하고 바이브코딩 AI 티 나는 UI 정돈하고 Playwright 접근성 테스트 추가해줘',
    '수파베이스 포스트그레스 쿼리 인덱스 최적화랑 드리즐 ORM 마이그레이션 설계',
    '오늘 저녁 메뉴로 김치찌개 먹을까 삼겹살 구워 먹을까 배고프다',
  ];
  const fuzzyQueries = [
    'playwirght e2e accessibilty verification',
    'posgresql drizle schema migration',
    'blneder vrm character rigging',
  ];
  for (const q of exactQueries) route(q, { topK: 3 });
  const exactUs = [];
  for (let iter = 0; iter < 80; iter += 1) {
    for (const q of exactQueries) {
      const t0 = process.hrtime.bigint();
      route(q, { topK: 3 });
      exactUs.push(Number(process.hrtime.bigint() - t0) / 1000);
    }
  }
  const fuzzyUs = [];
  for (let iter = 0; iter < 60; iter += 1) {
    for (const q of fuzzyQueries) {
      const t0 = process.hrtime.bigint();
      route(q, { topK: 3 });
      fuzzyUs.push(Number(process.hrtime.bigint() - t0) / 1000);
    }
  }
  exactUs.sort((a, b) => a - b);
  fuzzyUs.sort((a, b) => a - b);
  console.log(JSON.stringify({
    engine: 'skill-router SKR4 (Binary CSR + Trigram Fuzzy CSR + Query Negation Gate + Hybrid Gemini Virtual Bridge + Submodular MMR)',
    indexedSkills: idx.N,
    virtualGeminiSkills: idx.virtualCatalog ? idx.virtualCatalog.length : 0,
    indexedTerms: idx.T,
    indexedPostings: idx.P,
    fuzzyVocabTerms: idx.V,
    uniqueTrigrams: idx.G,
    binaryBytes: idx.buf.length,
    exactRouteLatencyUs: {
      p50: Number(exactUs[Math.floor(exactUs.length * 0.5)].toFixed(1)),
      p95: Number(exactUs[Math.floor(exactUs.length * 0.95)].toFixed(1)),
      mean: Number((exactUs.reduce((a, b) => a + b, 0) / exactUs.length).toFixed(1)),
    },
    fuzzyTypoRouteLatencyUs: {
      p50: Number(fuzzyUs[Math.floor(fuzzyUs.length * 0.5)].toFixed(1)),
      p95: Number(fuzzyUs[Math.floor(fuzzyUs.length * 0.95)].toFixed(1)),
    },
  }, null, 2));
}
function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (cmd === '__daemon__') { runDaemonWorker({ loadBinaryIndex, compileVirtualCatalog, routeInternal }); return; }
  if (cmd === 'stream') { runStreamServer({ loadBinaryIndex, compileVirtualCatalog, routeInternal }); return; }
  if (!cmd || cmd === 'build') { buildIndex(resolvePaths(), false, args.includes('--full')); return; }
  if (cmd === 'bench') { runBuiltInBench(); return; }
  if (cmd === 'eval') {
    const { runEvalSuite } = require(path.join(REAL_DIR, 'skill-router-eval.cjs'));
    runEvalSuite({ route, routeInternal, loadBinaryIndex }, args.includes('--json'));
    return;
  }
  if (cmd === 'daemon') { handleDaemonCmd(fs.realpathSync(__filename), args[1] || 'status', args.slice(2), routeInternal); return; }
  if (cmd === 'route' || cmd === 'explain') {
    let topK = 3;
    let asJson = false;
    let capsule = false;
    let useMmr = true;
    let gemini = false;
    let cwd = null;
    let files = null;
    let minScore;
    const batchQueries = [];
    const qParts = [];
    for (let i = 1; i < args.length; i += 1) {
      const a = args[i];
      if (a === '--top' && i + 1 < args.length) topK = Math.max(1, Number.parseInt(args[++i], 10) || 3);
      else if (a === '--cwd' && i + 1 < args.length) cwd = args[++i];
      else if (a === '--files' && i + 1 < args.length) files = args[++i];
      else if (a === '--min-score' && i + 1 < args.length) minScore = Number.parseFloat(args[++i]);
      else if (a === '--q' && i + 1 < args.length) batchQueries.push(args[++i]);
      else if (a === '--json') asJson = true;
      else if (a === '--capsule') capsule = true;
      else if (a === '--gemini' || a === '--include-virtual') gemini = true;
      else if (a === '--no-mmr') useMmr = false;
      else qParts.push(a);
    }
    const wantExplain = cmd === 'explain';
    const opts = { topK, capsule, useMmr, gemini, cwd, files, minScore, explain: wantExplain };
    if (batchQueries.length > 0) {
      console.log(JSON.stringify(batchQueries.map((q) => ({ query: q, results: route(q, opts) })), null, 2));
      return;
    }
    const { results, virtualHints } = routeInternal(qParts.join(' ').trim(), opts);
    if (asJson || wantExplain) { console.log(JSON.stringify(results, null, 2)); return; }
    if (results.length === 0 && virtualHints.length === 0) {
      console.log('No matching specialized skills above confidence threshold.');
      return;
    }
    for (let i = 0; i < results.length; i += 1) {
      const r = results[i];
      const fz = r.fuzzyRecovered ? ` [fuzzy: ${r.fuzzyRecovered.join(', ')}]` : '';
      console.log(`${i + 1}. ${r.name} (score=${r.score.toFixed(1)}, conf=${r.confidence}%, facets=[${r.matchedFacets.join(', ')}])${fz} -> ${r.path}`);
      console.log(`   activate: ${r.activation}`);
      console.log(`   ${r.description}`);
      if (r.capsule) console.log(`   capsule: ${r.capsule}`);
    }
    if (virtualHints.length > 0) {
      for (let i = 0; i < virtualHints.length; i += 1) {
        const vh = virtualHints[i];
        console.log(`   [gemini-db] ${vh.activation} (score=${vh.score.toFixed(1)}) — ${vh.description.slice(0, 96)}`);
      }
    }
    return;
  }
  console.log('Usage: skill-router build [--full] | route "<query>" [--top 3] [--cwd <dir>] [--files <f1,f2>] [--capsule] [--gemini] [--json] | explain "<query>" | eval | bench | daemon <start|stop|status|query>');
}
if (require.main === module) main();
module.exports = { buildIndex, loadBinaryIndex, route, routeInternal, analyzeQueryFacets, extractQueryNegations };
