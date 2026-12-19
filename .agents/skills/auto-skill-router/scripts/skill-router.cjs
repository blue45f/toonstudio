#!/usr/bin/env node
'use strict';
/**
 * skill-router (SKR4+ Zero-Heap-Alloc Bitset Data Plane): O(1) Open-Addressed Hash CSR +
 * 31-Bit Sparse Bitset Arena + Static Pool Scratch + Chained Choseong/2-Beolsik/Jamo-Fuzzy +
 * Contrastive Migration Gate + Leaf-Dir/File Symbol Probe + Parallel-Wave Execution DAG MMR.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const REAL_DIR = path.dirname(fs.realpathSync(__filename));
const { BIT_GENERIC_BRAND_META, ALL_BRAND_MASK } = require(path.join(REAL_DIR, 'skill-router-lexicon.cjs'));
const {
  createIndexer, computeDirectoryDigest, cacheHeaderIsValid, MAGIC_SKR, SCHEMA_CSR,
} = require(path.join(REAL_DIR, 'skill-router-indexer.cjs'));
const {
  hash64, popcount32, lightEnglishStem, tokenizeDocumentZone, expandConceptTokens,
  extractQueryNegations, analyzeQueryFacets, recoverImeTokens, fuzzyRecoverTerm, readCapsuleOnDemand,
} = require(path.join(REAL_DIR, 'skill-router-nlp.cjs'));
const {
  compileVirtualCatalog, detectWorkspaceSignals, detectQueryBrandMask, runBuiltInBench,
} = require(path.join(REAL_DIR, 'skill-router-context.cjs'));
const {
  computeCollectiveCoverage, synthesizeExecutionPlan, buildActivationBundle,
} = require(path.join(REAL_DIR, 'skill-router-plan.cjs'));
const {
  handleMcpRequest, runMcpServer, runStreamServer, runDaemonWorker, handleDaemonCmd,
} = require(path.join(REAL_DIR, 'skill-router-daemon.cjs'));
function canReadDir(d) { try { fs.accessSync(d, fs.constants.R_OK); return fs.statSync(d).isDirectory(); } catch { return false; } }
function canReadFile(f) { try { fs.accessSync(f, fs.constants.R_OK); return fs.statSync(f).isFile(); } catch { return false; } }
function align4(n) { return (n + 3) & ~3; }
function nextPow2(v) { let p = 1024; while (p < v) p <<= 1; return p; }
function safeWrite(p, d) {
  if (!p) return false;
  try {
    const directory = path.dirname(p);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const dirStat = fs.lstatSync(directory);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return false;
    try {
      const existing = fs.lstatSync(p);
      if (!existing.isFile() || existing.isSymbolicLink()) return false;
    } catch (error) { if (error?.code !== 'ENOENT') return false; }
    fs.writeFileSync(p, d, { mode: 0o600 });
    fs.chmodSync(p, 0o600);
    return true;
  } catch { return false; }
}
let cachedDefaultPaths = null, cachedEnvKey = '', lastPathResolveMs = 0;
function resolvePaths() {
  const now = Date.now();
  const envKey = `${process.env.HOME || ''}|${process.env.SKILL_ROUTER_SKILLS_DIR || ''}`;
  if (cachedDefaultPaths && cachedEnvKey === envKey && now - lastPathResolveMs < 1500) return cachedDefaultPaths;
  const envHome = os.homedir();
  const gemIdx = envHome.indexOf('/.gemini/users/');
  const hostHome = gemIdx > 0 ? envHome.slice(0, gemIdx) : null;
  const candidates = [
    process.env.SKILL_ROUTER_SKILLS_DIR || null,
    path.join(envHome, '.agents', 'skills'),
    hostHome ? path.join(hostHome, '.agents', 'skills') : null,
  ].filter(Boolean);
  let skillsDir = null;
  for (const c of candidates) if (canReadDir(c)) { skillsDir = c; break; }
  const primaryAgentsDir = skillsDir ? path.dirname(skillsDir) : path.join(envHome, '.agents');
  const primaryBinPath = path.join(primaryAgentsDir, 'skill-index.csr.bin');
  cachedDefaultPaths = {
    skillsDir, canScan: Boolean(skillsDir), primaryBinPath,
    primaryJsonPath: path.join(primaryAgentsDir, 'skill-index.json'),
    primaryCachePath: path.join(primaryAgentsDir, 'skill-parse-cache.json'),
    binCandidates: [primaryBinPath],
  };
  cachedEnvKey = envKey;
  lastPathResolveMs = now;
  return cachedDefaultPaths;
}
function mountBinaryIndex(rawBuf) {
  if (!rawBuf || rawBuf.length < 48) return null;
  const buf = (rawBuf.byteOffset & 3) === 0 ? rawBuf : Buffer.from(rawBuf);
  if (buf.readUInt32LE(0) !== MAGIC_SKR || buf.readUInt32LE(4) !== SCHEMA_CSR) return null;
  const N = buf.readUInt32LE(8), T = buf.readUInt32LE(12), P = buf.readUInt32LE(16), A = buf.readUInt32LE(20);
  const fingerprint = buf.readBigUInt64LE(24);
  const V = buf.readUInt32LE(32), G = buf.readUInt32LE(36), M = buf.readUInt32LE(40), VA = buf.readUInt32LE(44);
  const offHashLo = 48, offHashHi = offHashLo + 4 * T, offPostStart = offHashHi + 4 * T, offIdfQ = offPostStart + 4 * (T + 1);
  const offSkillMeta = align4(offIdfQ + 2 * T), offSkillFlags = offSkillMeta + 4 * (N + 1);
  const offSigLo = offSkillFlags + 4 * N, offSigHi = offSigLo + 4 * N;
  const offPostSkill = offSigHi + 4 * N, offPostWeight = offPostSkill + 2 * P;
  const offVocabTermIdx = align4(offPostWeight + 2 * P), offVocabStrOff = offVocabTermIdx + 4 * V, offVocabTriCnt = offVocabStrOff + 4 * (V + 1);
  const offTriHash = align4(offVocabTriCnt + V), offTriStart = offTriHash + 4 * G, offTriVocabId = offTriStart + 4 * (G + 1);
  const offArena = align4(offTriVocabId + 2 * M), offVocabArena = offArena + A;
  if (offVocabArena + VA > buf.length) return null;
  const skillMetaOff = new Uint32Array(buf.buffer, buf.byteOffset + offSkillMeta, N + 1);
  const baseEnd = skillMetaOff[0] > 0 ? skillMetaOff[0] - 1 : 0;
  const termHashLo = new Uint32Array(buf.buffer, buf.byteOffset + offHashLo, T);
  const termHashHi = new Uint32Array(buf.buffer, buf.byteOffset + offHashHi, T);
  const triHash = new Uint32Array(buf.buffer, buf.byteOffset + offTriHash, G);
  const termCap = nextPow2(Math.max(1024, T * 2 + (T >>> 1)));
  const termHashMask = termCap - 1;
  const termHashSlot = new Int32Array(termCap).fill(-1);
  for (let i = 0; i < T; i += 1) {
    let s = termHashHi[i] & termHashMask;
    while (termHashSlot[s] >= 0) s = (s + 1) & termHashMask;
    termHashSlot[s] = i;
  }
  const triCap = nextPow2(Math.max(1024, G * 2 + (G >>> 1)));
  const triHashMask = triCap - 1;
  const triHashSlot = new Int32Array(triCap).fill(-1);
  for (let i = 0; i < G; i += 1) {
    let s = triHash[i] & triHashMask;
    while (triHashSlot[s] >= 0) s = (s + 1) & triHashMask;
    triHashSlot[s] = i;
  }
  return {
    N, T, P, V, G, M, fingerprint, buf, offArena, offVocabArena,
    baseDir: buf.toString('utf8', offArena, offArena + baseEnd),
    termHashLo, termHashHi, termHashMask, termHashSlot,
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
    triHash, triHashMask, triHashSlot,
    triStart: new Uint32Array(buf.buffer, buf.byteOffset + offTriStart, G + 1),
    triVocabId: new Uint16Array(buf.buffer, buf.byteOffset + offTriVocabId, M),
    folderTupleCache: new Array(N),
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
function decodeFolderTupleFast(idxView, skillId) {
  const hit = idxView.folderTupleCache[skillId];
  if (hit !== undefined) return hit;
  const start = idxView.offArena + idxView.skillMetaOff[skillId];
  const maxEnd = Math.min(idxView.offArena + idxView.skillMetaOff[skillId + 1], start + 96);
  let nul = start;
  while (nul < maxEnd && idxView.buf[nul] !== 0) nul += 1;
  const folder = idxView.buf.toString('utf8', start, nul);
  const fLow = folder.toLowerCase();
  const dash = fLow.indexOf('-');
  const tuple = [folder, fLow, dash > 0 ? fLow.slice(0, dash) : fLow, dash > 0 ? fLow.replace(/-/g, ' ') : null];
  idxView.folderTupleCache[skillId] = tuple;
  return tuple;
}
function lookupTermO1(idxView, hi, lo) {
  const { termHashSlot, termHashMask, termHashHi, termHashLo } = idxView;
  let s = hi & termHashMask;
  while (true) {
    const tIdx = termHashSlot[s];
    if (tIdx < 0) return -1;
    if (termHashHi[tIdx] === hi && termHashLo[tIdx] === lo) return tIdx;
    s = (s + 1) & termHashMask;
  }
}
function compileVirtual(idx) { return compileVirtualCatalog(idx, decodeFolderTupleFast, lookupTermO1); }
const queryRingKeys = new Array(64);
const queryRingVals = new Array(64);
let queryRingPtr = 0;
function clearQueryRing() { queryRingKeys.fill(undefined); queryRingVals.fill(undefined); }
function buildIndex(paths, quiet = false, forceFull = false) {
  const resolved = paths || resolvePaths();
  const { skillsDir, canScan, primaryBinPath, primaryJsonPath, primaryCachePath } = resolved;
  clearQueryRing();
  if (!canScan || !skillsDir) {
    if (!quiet) { console.error('Skills directory unreadable; using virtual catalog fallback.'); process.exit(1); }
    const { buildBinaryAndJsonIndex } = createIndexer({ hash64, tokenizeDocumentZone });
    return mountBinaryIndex(buildBinaryAndJsonIndex([], os.tmpdir(), 1n).binBuffer);
  }
  const t0 = process.hrtime.bigint();
  const { scanSkillsIncremental, buildBinaryAndJsonIndex } = createIndexer({ hash64, tokenizeDocumentZone });
  const { entries, reused, parsedCount, digest64 } = scanSkillsIncremental(skillsDir, primaryCachePath, forceFull);
  const { binBuffer, jsonString, numTerms, numPostings, numFuzzyVocab, numTrigrams } = buildBinaryAndJsonIndex(entries, skillsDir, digest64);
  safeWrite(primaryBinPath, binBuffer);
  safeWrite(primaryJsonPath, jsonString);
  const elapsedMs = (Number(process.hrtime.bigint() - t0) / 1e6).toFixed(1);
  if (!quiet) {
    console.log(`Indexed ${entries.length} skills in ${elapsedMs} ms (reused=${reused}, parsed=${parsedCount} | SKR4 CSR: ${(binBuffer.length / 1024).toFixed(1)} KiB, ${numTerms} terms, ${numPostings} postings, ${numFuzzyVocab} fuzzy-vocab, ${numTrigrams} trigrams) -> ${primaryBinPath}`);
  }
  return mountBinaryIndex(binBuffer);
}
let cachedMountedIndex = null, lastFpCheckMs = 0, cachedExpectedDigest64 = null, cachedHeaderValid = true, cachedSkillsDirKey = '';
function loadBinaryIndex(explicitPaths) {
  const now = Date.now();
  if (!explicitPaths && cachedMountedIndex && cachedHeaderValid && now - lastFpCheckMs <= 1500) {
    const curEnvKey = `${process.env.HOME || ''}|${process.env.SKILL_ROUTER_SKILLS_DIR || ''}`;
    if (curEnvKey === cachedEnvKey) return cachedMountedIndex;
  }
  const paths = explicitPaths || resolvePaths();
  if (!cachedMountedIndex || cachedSkillsDirKey !== (paths.skillsDir || '') || now - lastFpCheckMs > 1500) {
    lastFpCheckMs = now;
    cachedSkillsDirKey = paths.skillsDir || '';
    if (paths.canScan && paths.skillsDir) {
      const { digest64, digestHex } = computeDirectoryDigest(paths.skillsDir, true);
      cachedExpectedDigest64 = digest64;
      cachedHeaderValid = paths.primaryCachePath ? cacheHeaderIsValid(paths.primaryCachePath, digestHex) : true;
    } else { cachedExpectedDigest64 = null; cachedHeaderValid = true; }
  }
  if (cachedHeaderValid && cachedMountedIndex && (cachedExpectedDigest64 === null || cachedMountedIndex.fingerprint === cachedExpectedDigest64)) return cachedMountedIndex;
  if (cachedHeaderValid) {
    for (let i = 0; i < paths.binCandidates.length; i += 1) {
      const candidate = paths.binCandidates[i];
      if (!candidate || !canReadFile(candidate)) continue;
      try {
        const stat = fs.lstatSync(candidate);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || (stat.mode & 0o022) !== 0) continue;
        const mounted = mountBinaryIndex(fs.readFileSync(candidate));
        if (mounted && (cachedExpectedDigest64 === null || mounted.fingerprint === cachedExpectedDigest64)) {
          cachedMountedIndex = mounted;
          clearQueryRing();
          return mounted;
        }
      } catch {}
    }
  }
  cachedMountedIndex = buildIndex(paths, true, false);
  cachedExpectedDigest64 = cachedMountedIndex ? cachedMountedIndex.fingerprint : null;
  cachedHeaderValid = true;
  return cachedMountedIndex;
}
const MAX_ARENA_SKILLS = 2560, MAX_ARENA_FACETS = 32, MAX_USABLE_FACETS = 31, MAX_ARENA_TERMS = 65536, MAX_QUERY_TERMS = 512, MAX_MMR_POOL = 48;
const arenaGen = new Uint32Array(MAX_ARENA_SKILLS);
const arenaFacetMask = new Uint32Array(MAX_ARENA_SKILLS);
const arenaTouched = new Uint16Array(MAX_ARENA_SKILLS);
const arenaF1 = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaF2 = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaFRest = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaNeg = new Float32Array(MAX_ARENA_SKILLS);
const arenaMaxIdf = new Float32Array(MAX_ARENA_SKILLS);
const poolFScoresArena = new Float32Array(MAX_MMR_POOL * MAX_ARENA_FACETS);
const termOwnerGen = new Uint32Array(MAX_ARENA_TERMS);
const termOwnerTouched = new Uint32Array(MAX_QUERY_TERMS);
const termOwnerFacet = new Uint8Array(MAX_ARENA_TERMS);
const termOwnerWeight = new Float32Array(MAX_ARENA_TERMS);
const termOwnerIdf = new Float32Array(MAX_ARENA_TERMS);
const domOrdinalScratch = new Uint8Array(MAX_ARENA_FACETS);
let currentArenaGen = 1;
function touchArenaSkillFast(skillId, gen, touchedCount) {
  if (arenaGen[skillId] !== gen) {
    arenaGen[skillId] = gen;
    arenaFacetMask[skillId] = 0;
    arenaNeg[skillId] = 0;
    arenaMaxIdf[skillId] = 0;
    arenaTouched[touchedCount] = skillId;
    return touchedCount + 1;
  }
  return touchedCount;
}
function accumulateFacetSlot(skillId, facetIdx, val) {
  const slot = skillId * MAX_ARENA_FACETS + facetIdx;
  const fBit = 1 << facetIdx;
  if ((arenaFacetMask[skillId] & fBit) === 0) {
    arenaFacetMask[skillId] |= fBit;
    arenaF1[slot] = val;
    arenaF2[slot] = 0;
    arenaFRest[slot] = 0;
  } else if (val > arenaF1[slot]) {
    arenaFRest[slot] += arenaF2[slot];
    arenaF2[slot] = arenaF1[slot];
    arenaF1[slot] = val;
  } else if (val > arenaF2[slot]) {
    arenaFRest[slot] += arenaF2[slot];
    arenaF2[slot] = val;
  } else {
    arenaFRest[slot] += val;
  }
}
function evaluateCandidateFast(
  baseOff, fMask, domainFacetBitMask, domOrdinals, facetMaxIdf, domainFacetCount,
  flags, idx, skillId, sigLo, sigHi, negInit, maxIdf, activeBrandMask, stackMask,
  queryLow, negRootsArr, baseMinScore, singleFacetMinScore, isVirtual, vMeta
) {
  if (domainFacetCount > 0 && (fMask & domainFacetBitMask) === 0) return null;
  let rawSum = 0, coveredDomainFacets = 0, minDomIdx = 99, maxDomIdx = -1;
  let m = fMask;
  while (m !== 0) {
    const lsb = m & -m;
    const f = 31 - Math.clz32(lsb);
    m ^= lsb;
    const fsVal = arenaF1[baseOff + f] + 0.22 * arenaF2[baseOff + f] + 0.06 * arenaFRest[baseOff + f];
    rawSum += fsVal;
    if ((domainFacetBitMask & lsb) !== 0 && fsVal >= 3.2 && facetMaxIdf[f] >= 1.35) {
      coveredDomainFacets += 1;
      const ord = domOrdinals[f];
      if (ord < minDomIdx) minDomIdx = ord;
      if (ord > maxDomIdx) maxDomIdx = ord;
    }
  }
  if (domainFacetCount > 0 && coveredDomainFacets === 0) return null;
  let folder, fLow, cPref, fSpace;
  if (isVirtual) { folder = vMeta.name; fLow = vMeta.fLow; cPref = vMeta.cPref; fSpace = vMeta.fSpace; }
  else { const tup = decodeFolderTupleFast(idx, skillId); folder = tup[0]; fLow = tup[1]; cPref = tup[2]; fSpace = tup[3]; }
  const exactBonus = (fLow.length >= 7 && fSpace !== null && queryLow.length >= fLow.length && (queryLow.includes(fLow) || queryLow.includes(fSpace))) ? 14.0 : 0;
  if (maxIdf < 1.95 && exactBonus === 0) return null;
  let contextMult = (flags & 1) !== 0 ? 1.24 : 1.0;
  const skillBrand = flags & ALL_BRAND_MASK;
  if (skillBrand !== 0) {
    if ((skillBrand & activeBrandMask) !== 0) contextMult *= 1.20;
    else if (activeBrandMask !== 0) contextMult *= 0.30;
    else contextMult *= (flags & BIT_GENERIC_BRAND_META) !== 0 ? 0.34 : 0.56;
  }
  if (stackMask !== 0 && (flags & stackMask) !== 0) contextMult *= 1.12;
  const cohesion = coveredDomainFacets >= 2 ? (coveredDomainFacets / (maxDomIdx - minDomIdx + 1)) : 0;
  const synergy = 1 + 0.12 * Math.min(4, Math.max(0, coveredDomainFacets - 1)) + 0.12 * cohesion;
  let negTotal = negInit;
  for (let n = 0; n < negRootsArr.length; n += 1) {
    if (fLow.includes(negRootsArr[n])) negTotal -= 28.0;
  }
  const totalBase = (rawSum * synergy + exactBonus + negTotal) * contextMult;
  if (totalBase < (coveredDomainFacets >= 2 ? baseMinScore : singleFacetMinScore)) return null;
  return {
    skillId, baseOff, fMask, isVirtual, vMeta, folder, cPref, flags,
    fScores: null, sigLo, sigHi, coveredDomainFacets, contextMult, synergy, exactBonus, neg: negTotal, baseScore: totalBase,
  };
}
function routeInternal(query, opts = {}) {
  const topK = opts.topK || 3, minScoreOpt = opts.minScore, useMmr = opts.useMmr !== false;
  const includeCapsule = Boolean(opts.capsule), wantExplain = Boolean(opts.explain);
  const includeGeminiVirtual = Boolean(opts.gemini), wantPlan = Boolean(opts.plan), noCache = Boolean(opts.noCache);
  const emptyBundle = { parallelWaves: 0, maxConcurrency: 0, geminiSkills: [], localPaths: [], batchDirective: '' };
  if (!query || !query.trim()) {
    return { results: [], virtualHints: [], collectiveCoveragePct: 0, uncoveredFacets: [], executionPlan: [], activationBundle: emptyBundle };
  }
  const idx = loadBinaryIndex();
  const cacheKey = !noCache
    ? `${idx.fingerprint}|${topK}|${minScoreOpt ?? ''}|${useMmr ? 1 : 0}|${includeCapsule ? 1 : 0}|${wantExplain ? 1 : 0}|${includeGeminiVirtual ? 1 : 0}|${opts.wantVirtualHints ? 1 : 0}|${wantPlan ? 1 : 0}|${opts.cwd || ''}|${opts.files || ''}|${query}`
    : null;
  if (cacheKey) {
    for (let c = 0; c < 64; c += 1) {
      if (queryRingKeys[c] === cacheKey) return queryRingVals[c];
    }
  }
  const ws = detectWorkspaceSignals(opts.cwd, opts.files);
  const { cleanedQuery, negTokenWeights, negRoots, imeNegRecovered, fuzzyNegRecovered } = extractQueryNegations(query);
  const facets = analyzeQueryFacets(cleanedQuery, ws.contextTokens);
  if (facets.length === 0) {
    return { results: [], virtualHints: [], collectiveCoveragePct: 0, uncoveredFacets: [], executionPlan: [], activationBundle: emptyBundle };
  }
  const F = Math.min(MAX_USABLE_FACETS, facets.length);
  let domainFacetCount = 0, domainFacetBitMask = 0;
  for (let f = 0; f < F; f += 1) {
    if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext) {
      domOrdinalScratch[f] = domainFacetCount;
      domainFacetBitMask |= (1 << f);
      domainFacetCount += 1;
    }
  }
  currentArenaGen = (currentArenaGen + 1) >>> 0 || 1;
  const gen = currentArenaGen;
  let touchedTermsCount = 0;
  const facetMaxIdf = new Float32Array(F);
  const fuzzyCorrections = fuzzyNegRecovered.length > 0 ? fuzzyNegRecovered.slice() : [];
  const imeCorrections = imeNegRecovered.length > 0 ? imeNegRecovered.slice() : [];
  const registerResolvedTerm = (termIdx, f, effWeight) => {
    if (termIdx < 0 || termIdx >= MAX_ARENA_TERMS) return;
    const idf = idx.termIdfQ[termIdx] * 0.001;
    if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
    if (termOwnerGen[termIdx] !== gen) {
      if (touchedTermsCount >= MAX_QUERY_TERMS) return;
      termOwnerGen[termIdx] = gen;
      termOwnerFacet[termIdx] = f;
      termOwnerWeight[termIdx] = effWeight;
      termOwnerIdf[termIdx] = idf;
      termOwnerTouched[touchedTermsCount] = termIdx;
      touchedTermsCount += 1;
    } else if (effWeight > termOwnerWeight[termIdx]) {
      termOwnerFacet[termIdx] = f;
      termOwnerWeight[termIdx] = effWeight;
    }
  };
  for (let f = 0; f < F; f += 1) {
    const toks = facets[f].tokens;
    let facetExactMatched = false;
    for (let t = 0; t < toks.length; t += 1) {
      const [tok, qWeight] = toks[t];
      const [hi, lo] = hash64(tok);
      const termIdx = lookupTermO1(idx, hi, lo);
      if (termIdx >= 0) { facetExactMatched = true; registerResolvedTerm(termIdx, f, qWeight); }
    }
    if (facetExactMatched) {
      if (facets[f].imeFrom) imeCorrections.push([facets[f].imeFrom, facets[f].rawWord]);
      if (facets[f].jamoFrom) fuzzyCorrections.push([facets[f].jamoFrom, facets[f].rawWord]);
    }
    if (!facetExactMatched && !facets[f].isBigram && !facets[f].isContext && toks.length > 0) {
      let imeHandled = false;
      if (!facets[f].imeFrom && !facets[f].jamoFrom) {
        const imeRec = recoverImeTokens(facets[f].rawWord);
        if (imeRec) {
          let anyHit = false;
          for (const [eTok, eW] of imeRec.tokenWeights.entries()) {
            const [eHi, eLo] = hash64(eTok);
            const eIdx = lookupTermO1(idx, eHi, eLo);
            if (eIdx >= 0 && (!imeRec.requireIndexedExact || idx.termIdfQ[eIdx] >= 2000)) {
              registerResolvedTerm(eIdx, f, eW);
              facets[f].tokens.push([eTok, eW]);
              anyHit = true;
            }
          }
          if (anyHit) {
            imeHandled = true;
            facets[f].label = imeRec.decoded;
            imeCorrections.push([facets[f].rawWord, imeRec.decoded]);
            if (imeRec.chainedVia) fuzzyCorrections.push([imeRec.chainedVia, imeRec.decoded]);
          }
        }
      }
      if (!imeHandled) {
        const [primaryTok, primaryW] = toks[0];
        const recov = fuzzyRecoverTerm(idx, primaryTok);
        if (recov) {
          const effW = primaryW * recov.discount;
          registerResolvedTerm(recov.termIdx, f, effW);
          if (facets[f].imeFrom) imeCorrections.push([facets[f].imeFrom, recov.word]);
          else fuzzyCorrections.push([facets[f].jamoFrom || primaryTok, recov.word]);
          facets[f].tokens.push([recov.word, effW]);
          const st = lightEnglishStem(recov.word);
          if (st) {
            const [sHi, sLo] = hash64(st);
            const sIdx = lookupTermO1(idx, sHi, sLo);
            if (sIdx >= 0) registerResolvedTerm(sIdx, f, effW * 0.94);
          }
          if (/[가-힣]/.test(recov.word)) {
            const expKo = expandConceptTokens(recov.word);
            if (expKo) for (const [eTok, eW] of expKo.tokenWeights.entries()) {
              const [eHi, eLo] = hash64(eTok);
              const eIdx = lookupTermO1(idx, eHi, eLo);
              if (eIdx >= 0) registerResolvedTerm(eIdx, f, eW * recov.discount);
            }
          }
        }
      }
    }
  }
  const N = Math.min(idx.N, MAX_ARENA_SKILLS - 64);
  const queryLow = cleanedQuery.toLowerCase();
  const activeBrandMask = detectQueryBrandMask(queryLow) | ws.brandMask;
  const negRootsArr = [];
  for (const nr of negRoots) if (nr.length >= 3) negRootsArr.push(nr);
  let touchedCount = 0;
  for (let ti = 0; ti < touchedTermsCount; ti += 1) {
    const termIdx = termOwnerTouched[ti];
    const facetIdx = termOwnerFacet[termIdx], qWeight = termOwnerWeight[termIdx], idf = termOwnerIdf[termIdx];
    const idfProd = idf * qWeight;
    const start = idx.termPostStart[termIdx], end = idx.termPostStart[termIdx + 1];
    for (let p = start; p < end; p += 1) {
      const skillId = idx.postSkillId[p];
      if (skillId >= N) continue;
      touchedCount = touchArenaSkillFast(skillId, gen, touchedCount);
      const rawW = idx.postWeight[p] * 0.01;
      if (rawW < 0) { if (qWeight >= 0.72) arenaNeg[skillId] += rawW * qWeight; }
      else {
        if (idfProd > arenaMaxIdf[skillId]) arenaMaxIdf[skillId] = idfProd;
        accumulateFacetSlot(skillId, facetIdx, rawW * qWeight);
      }
    }
  }
  if (negTokenWeights.size > 0) {
    for (const [negTok, negW] of negTokenWeights.entries()) {
      const [hi, lo] = hash64(negTok);
      const tIdx = lookupTermO1(idx, hi, lo);
      if (tIdx < 0) continue;
      for (let p = idx.termPostStart[tIdx]; p < idx.termPostStart[tIdx + 1]; p += 1) {
        const skillId = idx.postSkillId[p];
        if (skillId < N && arenaGen[skillId] === gen) {
          const rawW = idx.postWeight[p] * 0.01;
          if (rawW >= 15.0) arenaNeg[skillId] -= Math.min(36, rawW * negW * 2.25);
          else if (rawW >= 7.2 && arenaNeg[skillId] > -24.0) {
            arenaNeg[skillId] = Math.max(-24.0, arenaNeg[skillId] - Math.min(14, rawW * negW * 0.90));
          }
        }
      }
    }
  }
  const baseMinScore = minScoreOpt !== undefined ? minScoreOpt : 13.0;
  const singleFacetMinScore = minScoreOpt !== undefined ? minScoreOpt : (domainFacetCount >= 3 ? 18.5 : 14.5);
  const candidates = [];
  for (let i = 0; i < touchedCount; i += 1) {
    const skillId = arenaTouched[i];
    const fMask = arenaFacetMask[skillId];
    if (fMask === 0) continue;
    const cand = evaluateCandidateFast(
      skillId * MAX_ARENA_FACETS, fMask, domainFacetBitMask, domOrdinalScratch, facetMaxIdf, domainFacetCount,
      idx.skillFlags[skillId], idx, skillId, idx.sigLo[skillId], idx.sigHi[skillId],
      arenaNeg[skillId], arenaMaxIdf[skillId], activeBrandMask, ws.stackMask, queryLow, negRootsArr,
      baseMinScore, singleFacetMinScore, false, null
    );
    if (cand) candidates.push(cand);
  }
  const wantVirtual = includeGeminiVirtual || Boolean(opts.wantVirtualHints);
  const virtualScored = [];
  if (wantVirtual) {
    const vCat = compileVirtual(idx);
    const vPostMap = vCat.termPostings;
    let vTouchedMask = 0;
    for (let f = 0; f < F; f += 1) {
      const fToks = facets[f].tokens;
      for (let t = 0; t < fToks.length; t += 1) {
        const [tokStr, qWeight] = fToks[t];
        const postArr = vPostMap ? vPostMap.get(tokStr) : null;
        if (!postArr) continue;
        const idf = Math.max(facetMaxIdf[f], 5.2);
        if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
        const idfProd = idf * qWeight;
        for (let k = 0; k < postArr.length; k += 2) {
          const vIdx = postArr[k], w = postArr[k + 1];
          const vSlotId = N + vIdx;
          if ((vTouchedMask & (1 << vIdx)) === 0) {
            vTouchedMask |= (1 << vIdx);
            arenaGen[vSlotId] = gen;
            arenaFacetMask[vSlotId] = 0;
            arenaNeg[vSlotId] = 0;
            arenaMaxIdf[vSlotId] = 0;
          }
          if (w < 0) { if (qWeight >= 0.72) arenaNeg[vSlotId] += w * qWeight; }
          else {
            if (idfProd > arenaMaxIdf[vSlotId]) arenaMaxIdf[vSlotId] = idfProd;
            accumulateFacetSlot(vSlotId, f, w * qWeight);
          }
        }
      }
    }
    if (vTouchedMask !== 0 && negTokenWeights.size > 0 && vPostMap) {
      for (const [nTok, nW] of negTokenWeights.entries()) {
        const postArr = vPostMap.get(nTok);
        if (!postArr) continue;
        for (let k = 0; k < postArr.length; k += 2) {
          const vIdx = postArr[k], w = postArr[k + 1];
          if ((vTouchedMask & (1 << vIdx)) !== 0 && w >= 7.2) {
            arenaNeg[N + vIdx] -= Math.min(36, w * nW * 2.25);
          }
        }
      }
    }
    let vm = vTouchedMask;
    while (vm !== 0) {
      const lsb = vm & -vm;
      const vIdx = 31 - Math.clz32(lsb);
      vm ^= lsb;
      const vk = vCat[vIdx];
      const vSlotId = N + vIdx;
      const vCand = evaluateCandidateFast(
        vSlotId * MAX_ARENA_FACETS, arenaFacetMask[vSlotId], domainFacetBitMask, domOrdinalScratch,
        facetMaxIdf, domainFacetCount, vk.flags, idx, vSlotId, vk.sigLo, vk.sigHi,
        arenaNeg[vSlotId], arenaMaxIdf[vSlotId], activeBrandMask, ws.stackMask, queryLow, negRootsArr,
        baseMinScore, singleFacetMinScore, true, vk
      );
      if (vCand) { virtualScored.push(vCand); if (includeGeminiVirtual) candidates.push(vCand); }
    }
    virtualScored.sort((a, b) => b.baseScore - a.baseScore);
  }
  if (candidates.length === 0) {
    const emptyOut = {
      results: [],
      virtualHints: virtualScored.slice(0, 2).map((vc) => ({
        name: vc.folder, score: Math.round(vc.baseScore * 10) / 10,
        activation: `lookup_skills("user:${vc.folder}")`, description: vc.vMeta.description,
      })),
      collectiveCoveragePct: 0,
      uncoveredFacets: facets.filter((fc) => !fc.isBigram && !fc.isModifier && !fc.isContext).map((fc) => fc.label),
      executionPlan: [],
      activationBundle: emptyBundle,
    };
    if (cacheKey) { queryRingKeys[queryRingPtr] = cacheKey; queryRingVals[queryRingPtr] = emptyOut; queryRingPtr = (queryRingPtr + 1) & 63; }
    return emptyOut;
  }
  candidates.sort((a, b) => (b.baseScore !== a.baseScore ? b.baseScore - a.baseScore : (a.folder < b.folder ? -1 : 1)));
  const poolLen = Math.min(MAX_MMR_POOL, candidates.length);
  const pool = candidates.length > MAX_MMR_POOL ? candidates.slice(0, MAX_MMR_POOL) : candidates;
  for (let i = 0; i < poolLen; i += 1) {
    const cand = pool[i];
    const pBase = i * MAX_ARENA_FACETS;
    const view = poolFScoresArena.subarray(pBase, pBase + F);
    view.fill(0);
    let m2 = cand.fMask;
    while (m2 !== 0) {
      const lsb = m2 & -m2;
      const f = 31 - Math.clz32(lsb);
      m2 ^= lsb;
      view[f] = arenaF1[cand.baseOff + f] + 0.22 * arenaF2[cand.baseOff + f] + 0.06 * arenaFRest[cand.baseOff + f];
    }
    cand.fScores = view;
  }
  const top1Base = pool[0].baseScore;
  const selected = [], used = new Uint8Array(poolLen), facetUtility = new Float32Array(F).fill(1.0);
  for (let slot = 0; slot < Math.min(topK, poolLen); slot += 1) {
    let bestIdx = -1, bestMarginal = -Infinity;
    for (let i = 0; i < poolLen; i += 1) {
      if (used[i]) continue;
      const cand = pool[i];
      if (!useMmr || slot === 0) { if (cand.baseScore > bestMarginal) { bestMarginal = cand.baseScore; bestIdx = i; } continue; }
      let uncoveredGain = 0, uncoveredDomainFacets = 0, cNormSq = 0;
      for (let f = 0; f < F; f += 1) {
        uncoveredGain += facetUtility[f] * cand.fScores[f];
        cNormSq += cand.fScores[f] * cand.fScores[f];
        if ((domainFacetBitMask & (1 << f)) !== 0 && facetUtility[f] >= 0.50 && cand.fScores[f] >= 3.2) uncoveredDomainFacets += 1;
      }
      const dynSynergy = 1 + 0.16 * Math.min(4, Math.max(0, uncoveredDomainFacets - 1));
      let maxSim = 0;
      const cPref = cand.cPref;
      for (let s = 0; s < selected.length; s += 1) {
        const pCand = selected[s].cand;
        const inter = popcount32(cand.sigLo & pCand.sigLo) + popcount32(cand.sigHi & pCand.sigHi);
        const union = popcount32(cand.sigLo | pCand.sigLo) + popcount32(cand.sigHi | pCand.sigHi);
        if (union > 0 && inter / union > maxSim) maxSim = inter / union;
        if (uncoveredDomainFacets === 0 && cNormSq > 0) {
          let dot = 0, pNormSq = 0;
          for (let f = 0; f < F; f += 1) { dot += cand.fScores[f] * pCand.fScores[f]; pNormSq += pCand.fScores[f] * pCand.fScores[f]; }
          if (pNormSq > 0) { const fCos = dot / Math.sqrt(cNormSq * pNormSq); if (fCos > maxSim) maxSim = fCos; }
        }
        if (pCand.cPref.length >= 4 && pCand.cPref === cPref && (cand.flags & ALL_BRAND_MASK) === 0 && maxSim < 0.45) maxSim = 0.45;
      }
      const simLambda = uncoveredDomainFacets >= 1 ? 0.22 : 0.38;
      const marginal = ((uncoveredGain * dynSynergy + cand.exactBonus + cand.neg) * cand.contextMult) * (1 - simLambda * maxSim);
      if (marginal > bestMarginal) { bestMarginal = marginal; bestIdx = i; }
    }
    if (bestIdx < 0 || (slot > 0 && bestMarginal < Math.max(baseMinScore * 0.55, top1Base * 0.10))) break;
    used[bestIdx] = 1;
    const chosen = pool[bestIdx];
    selected.push({ cand: chosen, marginalScore: bestMarginal });
    for (let f = 0; f < F; f += 1) if (chosen.fScores[f] >= 6.5) facetUtility[f] *= Math.exp(-chosen.fScores[f] / 9.5);
  }
  const results = selected.map(({ cand, marginalScore }) => {
    const meta = cand.isVirtual ? { folder: cand.folder, name: cand.folder, description: cand.vMeta.description } : decodeSkillMeta(idx, cand.skillId);
    const isGeminiUser = (cand.flags & 1) !== 0;
    const fullPath = cand.isVirtual ? `gemini://user:${meta.name}` : `${idx.baseDir}/${meta.folder}/SKILL.md`;
    const matchedFacets = [];
    let domHit = 0;
    for (let f = 0; f < F; f += 1) {
      if (!facets[f].isBigram && cand.fScores[f] >= 2.0) {
        matchedFacets.push(facets[f].label);
        if (!facets[f].isModifier && !facets[f].isContext) domHit += 1;
      }
    }
    const facetCoveragePct = domainFacetCount > 0 ? Math.min(100, Math.round((domHit / domainFacetCount) * 100)) : 100;
    const calibratedEff = cand.baseScore * (0.88 + 0.16 * (facetCoveragePct / 100));
    const item = {
      score: Math.round(cand.baseScore * 10) / 10,
      mmrScore: Math.round(marginalScore * 10) / 10,
      confidence: Math.min(99, Math.max(12, Math.round(100 * (1 - Math.exp(-calibratedEff / 33))))),
      facetCoveragePct,
      folder: meta.folder, name: meta.name, description: meta.description, path: fullPath,
      activation: isGeminiUser ? `lookup_skills("user:${meta.name}")` : `view_file("${fullPath}")`,
      matchedFacets,
    };
    if (cand.isVirtual) item.virtual = true;
    if (fuzzyCorrections.length > 0) item.fuzzyRecovered = fuzzyCorrections.map(([a, b]) => `${a}->${b}`);
    if (imeCorrections.length > 0) item.imeRecovered = imeCorrections.map(([a, b]) => `${a}->${b}`);
    if (includeCapsule && !cand.isVirtual) { const cap = readCapsuleOnDemand(fullPath); if (cap) item.capsule = cap; }
    if (wantExplain) {
      const facetScores = {};
      for (let f = 0; f < F; f += 1) if (cand.fScores[f] > 0.05) facetScores[facets[f].label] = Math.round(cand.fScores[f] * 100) / 100;
      item.explain = { synergy: Math.round(cand.synergy * 100) / 100, contextMult: Math.round(cand.contextMult * 100) / 100, negPenalty: Math.round(cand.neg * 100) / 100, exactBonus: cand.exactBonus, facetScores };
    }
    return item;
  });
  const virtualHints = !includeGeminiVirtual
    ? virtualScored.filter((vc) => vc.baseScore >= Math.max(17.5, top1Base * 0.72)).slice(0, 2).map((vc) => ({
      name: vc.folder, score: Math.round(vc.baseScore * 10) / 10,
      activation: `lookup_skills("user:${vc.folder}")`, description: vc.vMeta.description,
    }))
    : [];
  const cov = computeCollectiveCoverage(facets, F, selected);
  const executionPlan = wantPlan ? synthesizeExecutionPlan(results) : [];
  const activationBundle = wantPlan ? buildActivationBundle(results, executionPlan) : emptyBundle;
  const out = {
    results, virtualHints, collectiveCoveragePct: cov.collectiveCoveragePct,
    uncoveredFacets: cov.uncoveredFacets, executionPlan, activationBundle,
  };
  if (cacheKey) { queryRingKeys[queryRingPtr] = cacheKey; queryRingVals[queryRingPtr] = out; queryRingPtr = (queryRingPtr + 1) & 63; }
  return out;
}
function route(query, opts = {}) { return routeInternal(query, opts).results; }
function main() {
  const args = process.argv.slice(2), cmd = args[0];
  if (cmd === '__daemon__') { runDaemonWorker({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (cmd === 'stream') { runStreamServer({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (cmd === 'mcp') { runMcpServer({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (!cmd || cmd === 'build') { buildIndex(resolvePaths(), false, args.includes('--full')); return; }
  if (cmd === 'bench') { runBuiltInBench({ loadBinaryIndex, compileVirtual, decodeFolderTupleFast, route }); return; }
  if (cmd === 'eval') { require(path.join(REAL_DIR, 'skill-router-eval.cjs')).runEvalSuite({ route, routeInternal, loadBinaryIndex }, args.includes('--json')); return; }
  if (cmd === 'daemon') { handleDaemonCmd(fs.realpathSync(__filename), args[1] || 'status', args.slice(2), routeInternal); return; }
  if (cmd === 'route' || cmd === 'explain' || cmd === 'plan') {
    let topK = cmd === 'plan' ? 4 : 3, asJson = false, capsule = false, useMmr = true, gemini = false, wantPlan = cmd === 'plan', noCache = false, cwd = null, files = null, minScore;
    const batchQueries = [], qParts = [];
    for (let i = 1; i < args.length; i += 1) {
      const a = args[i];
      if (a === '--top' && i + 1 < args.length) topK = Math.max(1, Number.parseInt(args[++i], 10) || 3);
      else if (a === '--cwd' && i + 1 < args.length) cwd = args[++i];
      else if (a === '--files' && i + 1 < args.length) files = args[++i];
      else if (a === '--min-score' && i + 1 < args.length) minScore = Number.parseFloat(args[++i]);
      else if (a === '--q' && i + 1 < args.length) batchQueries.push(args[++i]);
      else if (a === '--json') asJson = true;
      else if (a === '--capsule') capsule = true;
      else if (a === '--plan') wantPlan = true;
      else if (a === '--no-cache') noCache = true;
      else if (a === '--gemini' || a === '--include-virtual') gemini = true;
      else if (a === '--no-mmr') useMmr = false;
      else qParts.push(a);
    }
    const wantExplain = cmd === 'explain';
    const opts = { topK, capsule, useMmr, gemini, plan: wantPlan, noCache, wantVirtualHints: !asJson && !wantExplain, cwd, files, minScore, explain: wantExplain };
    if (batchQueries.length > 0) { console.log(JSON.stringify(batchQueries.map((q) => ({ query: q, results: route(q, opts) })), null, 2)); return; }
    const out = routeInternal(qParts.join(' ').trim(), opts);
    if (asJson || wantExplain) {
      console.log(JSON.stringify(wantPlan ? {
        collectiveCoveragePct: out.collectiveCoveragePct,
        uncoveredFacets: out.uncoveredFacets,
        activationBundle: out.activationBundle,
        results: out.results,
        executionPlan: out.executionPlan,
      } : out.results, null, 2));
      return;
    }
    const { results, virtualHints, collectiveCoveragePct, executionPlan, activationBundle } = out;
    if (results.length === 0 && virtualHints.length === 0) { console.log('No matching specialized skills above confidence threshold.'); return; }
    for (let i = 0; i < results.length; i += 1) {
      const r = results[i];
      const fz = r.fuzzyRecovered ? ` [fuzzy: ${r.fuzzyRecovered.join(', ')}]` : '';
      const im = r.imeRecovered ? ` [ime: ${r.imeRecovered.join(', ')}]` : '';
      console.log(`${i + 1}. ${r.name} (score=${r.score.toFixed(1)}, conf=${r.confidence}%, cov=${r.facetCoveragePct}%, facets=[${r.matchedFacets.join(', ')}])${im}${fz} -> ${r.path}`);
      console.log(`   activate: ${r.activation}`);
      console.log(`   ${r.description}`);
      if (r.capsule) console.log(`   capsule: ${r.capsule}`);
    }
    if (wantPlan && executionPlan.length > 0) {
      console.log(`   [execution-dag] collective-coverage=${collectiveCoveragePct}% | waves=${activationBundle.parallelWaves} | max-concurrency=${activationBundle.maxConcurrency}`);
      for (let p = 0; p < executionPlan.length; p += 1) {
        const st = executionPlan[p];
        const deps = st.dependsOnSteps.length > 0 ? ` [after:${st.dependsOnSteps.join(',')}]` : '';
        console.log(`   step ${st.step} [${st.laneId}·${st.executionMode}] (${st.phaseKo})${deps}: ${st.skill} -> ${st.activation}`);
      }
      if (activationBundle.batchDirective) console.log(`   bundle: ${activationBundle.batchDirective}`);
    }
    for (let i = 0; i < virtualHints.length; i += 1) {
      const vh = virtualHints[i];
      console.log(`   [gemini-db] ${vh.activation} (score=${vh.score.toFixed(1)}) — ${vh.description.slice(0, 96)}`);
    }
    return;
  }
  console.log('Usage: skill-router build [--full] | route "<query>" [--top 3] [--cwd <dir>] [--files <f1,f2>] [--plan] [--capsule] [--gemini] [--json] | plan "<query>" | explain "<query>" | eval | bench | mcp | stream | daemon <start|stop|status|query>');
}
if (require.main === module) main();
module.exports = { buildIndex, loadBinaryIndex, route, routeInternal, analyzeQueryFacets, extractQueryNegations, handleMcpRequest };
