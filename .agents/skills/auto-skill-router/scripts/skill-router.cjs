#!/usr/bin/env node
'use strict';
/**
 * skill-router (SKR4+ Zero-Alloc SoA Arena): Nanosecond Digest O(1) Mount + Bidirectional 2-Beolsik IME Transducer +
 * Flat Term-Owner Arena + Trigram Fuzzy CSR + Compound Hangul Segmenter + Query Negation Gate + Hybrid Facet-MMR.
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
  handleMcpRequest, runMcpServer, runStreamServer, runDaemonWorker, handleDaemonCmd,
} = require(path.join(REAL_DIR, 'skill-router-daemon.cjs'));
function canReadDir(d) { try { fs.accessSync(d, fs.constants.R_OK); return fs.statSync(d).isDirectory(); } catch { return false; } }
function canReadFile(f) { try { fs.accessSync(f, fs.constants.R_OK); return fs.statSync(f).isFile(); } catch { return false; } }
function align4(n) { return (n + 3) & ~3; }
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
function resolvePaths() {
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
  return {
    skillsDir, canScan: Boolean(skillsDir), primaryBinPath,
    primaryJsonPath: path.join(primaryAgentsDir, 'skill-index.json'),
    primaryCachePath: path.join(primaryAgentsDir, 'skill-parse-cache.json'),
    binCandidates: [primaryBinPath],
  };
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
    folderCache: new Array(N),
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
  const hit = idxView.folderCache[skillId];
  if (hit !== undefined) return hit;
  const start = idxView.offArena + idxView.skillMetaOff[skillId];
  const maxEnd = Math.min(idxView.offArena + idxView.skillMetaOff[skillId + 1], start + 96);
  let nul = start;
  while (nul < maxEnd && idxView.buf[nul] !== 0) nul += 1;
  const folder = idxView.buf.toString('utf8', start, nul);
  idxView.folderCache[skillId] = folder;
  return folder;
}
function binarySearchTerm(idxView, hi, lo) {
  const { termHashHi, termHashLo } = idxView;
  let left = 0, right = idxView.T - 1;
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
function compileVirtual(idx) { return compileVirtualCatalog(idx, decodeFolderFast, binarySearchTerm); }
function buildIndex(paths = resolvePaths(), quiet = false, forceFull = false) {
  const { skillsDir, canScan, primaryBinPath, primaryJsonPath, primaryCachePath } = paths;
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
let cachedMountedIndex = null, lastFpCheckMs = 0, cachedExpectedDigest64 = null, cachedHeaderValid = true;
function loadBinaryIndex(paths = resolvePaths()) {
  const now = Date.now();
  if (!cachedMountedIndex || now - lastFpCheckMs > 1500) {
    lastFpCheckMs = now;
    if (paths.canScan && paths.skillsDir) {
      const { digest64, digestHex } = computeDirectoryDigest(paths.skillsDir);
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
const MAX_ARENA_SKILLS = 2560, MAX_ARENA_FACETS = 32, MAX_ARENA_TERMS = 65536, MAX_QUERY_TERMS = 512;
const arenaGen = new Uint32Array(MAX_ARENA_SKILLS);
const arenaTouched = new Uint16Array(MAX_ARENA_SKILLS);
const arenaF1 = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaF2 = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaFRest = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaNeg = new Float32Array(MAX_ARENA_SKILLS);
const arenaMaxIdf = new Float32Array(MAX_ARENA_SKILLS);
const termOwnerGen = new Uint32Array(MAX_ARENA_TERMS);
const termOwnerTouched = new Uint32Array(MAX_QUERY_TERMS);
const termOwnerFacet = new Uint8Array(MAX_ARENA_TERMS);
const termOwnerWeight = new Float32Array(MAX_ARENA_TERMS);
const termOwnerIdf = new Float32Array(MAX_ARENA_TERMS);
let currentArenaGen = 1;
function touchArenaSkill(skillId, F, gen, touchedCount) {
  if (arenaGen[skillId] !== gen) {
    arenaGen[skillId] = gen;
    arenaNeg[skillId] = 0;
    arenaMaxIdf[skillId] = 0;
    const base = skillId * MAX_ARENA_FACETS;
    for (let f = 0; f < F; f += 1) { arenaF1[base + f] = 0; arenaF2[base + f] = 0; arenaFRest[base + f] = 0; }
    arenaTouched[touchedCount] = skillId;
    return touchedCount + 1;
  }
  return touchedCount;
}
function evaluateCandidateScore(baseOff, F, facets, facetMaxIdf, domainFacetCount, flags, folder, sigLo, sigHi, negInit, maxIdf, activeBrandMask, stackMask, queryLow, negRoots, baseMinScore, singleFacetMinScore, skillId, isVirtual, vMeta) {
  let rawSum = 0, coveredDomainFacets = 0, minDomIdx = 99, maxDomIdx = -1, domOrdinal = 0;
  for (let f = 0; f < F; f += 1) {
    const fsVal = arenaF1[baseOff + f] + 0.22 * arenaF2[baseOff + f] + 0.06 * arenaFRest[baseOff + f];
    rawSum += fsVal;
    if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext) {
      if (fsVal >= 3.2 && facetMaxIdf[f] >= 1.35) {
        coveredDomainFacets += 1;
        if (domOrdinal < minDomIdx) minDomIdx = domOrdinal;
        if (domOrdinal > maxDomIdx) maxDomIdx = domOrdinal;
      }
      domOrdinal += 1;
    }
  }
  if (domainFacetCount > 0 && coveredDomainFacets === 0) return null;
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
  const fLow = folder.toLowerCase();
  let negTotal = negInit;
  if (negRoots.size > 0) for (const nr of negRoots) if (nr.length >= 3 && fLow.includes(nr)) negTotal -= 28.0;
  const exactBonus = (fLow.includes('-') && fLow.length >= 7 && (queryLow.includes(fLow) || queryLow.includes(fLow.replace(/-/g, ' ')))) ? 14.0 : 0;
  const totalBase = (rawSum * synergy + exactBonus + negTotal) * contextMult;
  if (totalBase < (coveredDomainFacets >= 2 ? baseMinScore : singleFacetMinScore)) return null;
  if (maxIdf < 1.95 && exactBonus === 0) return null;
  const fScores = new Float32Array(F);
  for (let f = 0; f < F; f += 1) fScores[f] = arenaF1[baseOff + f] + 0.22 * arenaF2[baseOff + f] + 0.06 * arenaFRest[baseOff + f];
  return { skillId, isVirtual, vMeta, folder, flags, fScores, sigLo, sigHi, coveredDomainFacets, contextMult, synergy, exactBonus, neg: negTotal, baseScore: totalBase };
}
function routeInternal(query, opts = {}) {
  const topK = opts.topK || 3, minScoreOpt = opts.minScore, useMmr = opts.useMmr !== false;
  const includeCapsule = Boolean(opts.capsule), wantExplain = Boolean(opts.explain), includeGeminiVirtual = Boolean(opts.gemini);
  if (!query || !query.trim()) return { results: [], virtualHints: [] };
  const idx = loadBinaryIndex();
  const ws = detectWorkspaceSignals(opts.cwd, opts.files);
  const { cleanedQuery, negTokenWeights, negRoots, imeNegRecovered } = extractQueryNegations(query);
  const facets = analyzeQueryFacets(cleanedQuery, ws.contextTokens);
  if (facets.length === 0) return { results: [], virtualHints: [] };
  const F = Math.min(MAX_ARENA_FACETS, facets.length);
  let domainFacetCount = 0;
  for (let f = 0; f < F; f += 1) if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext) domainFacetCount += 1;
  currentArenaGen = (currentArenaGen + 1) >>> 0 || 1;
  const gen = currentArenaGen;
  let touchedTermsCount = 0;
  const facetMaxIdf = new Float32Array(F);
  const fuzzyCorrections = [];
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
      const termIdx = binarySearchTerm(idx, hi, lo);
      if (termIdx >= 0) { facetExactMatched = true; registerResolvedTerm(termIdx, f, qWeight); }
    }
    if (facetExactMatched && facets[f].imeFrom) imeCorrections.push([facets[f].imeFrom, facets[f].rawWord]);
    if (!facetExactMatched && !facets[f].isBigram && !facets[f].isContext && toks.length > 0) {
      let imeHandled = false;
      if (!facets[f].imeFrom) {
        const imeRec = recoverImeTokens(facets[f].rawWord);
        if (imeRec) {
          let anyHit = false;
          for (const [eTok, eW] of imeRec.tokenWeights.entries()) {
            const [eHi, eLo] = hash64(eTok);
            const eIdx = binarySearchTerm(idx, eHi, eLo);
            if (eIdx >= 0 && (!imeRec.requireIndexedExact || idx.termIdfQ[eIdx] >= 2000)) {
              registerResolvedTerm(eIdx, f, eW);
              facets[f].tokens.push([eTok, eW]);
              anyHit = true;
            }
          }
          if (anyHit) { imeHandled = true; facets[f].label = imeRec.decoded; imeCorrections.push([facets[f].rawWord, imeRec.decoded]); }
        }
      }
      if (!imeHandled) {
        const [primaryTok, primaryW] = toks[0];
        const recov = fuzzyRecoverTerm(idx, primaryTok);
        if (recov) {
          const effW = primaryW * recov.discount;
          registerResolvedTerm(recov.termIdx, f, effW);
          if (facets[f].imeFrom) imeCorrections.push([facets[f].imeFrom, recov.word]);
          else fuzzyCorrections.push([primaryTok, recov.word]);
          facets[f].tokens.push([recov.word, effW]);
          const st = lightEnglishStem(recov.word);
          if (st) {
            const [sHi, sLo] = hash64(st);
            const sIdx = binarySearchTerm(idx, sHi, sLo);
            if (sIdx >= 0) registerResolvedTerm(sIdx, f, effW * 0.94);
          }
          if (/[가-힣]/.test(recov.word)) {
            const expKo = expandConceptTokens(recov.word);
            if (expKo) for (const [eTok, eW] of expKo.tokenWeights.entries()) {
              const [eHi, eLo] = hash64(eTok);
              const eIdx = binarySearchTerm(idx, eHi, eLo);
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
  let touchedCount = 0;
  for (let ti = 0; ti < touchedTermsCount; ti += 1) {
    const termIdx = termOwnerTouched[ti];
    const facetIdx = termOwnerFacet[termIdx], qWeight = termOwnerWeight[termIdx], idf = termOwnerIdf[termIdx];
    const start = idx.termPostStart[termIdx], end = idx.termPostStart[termIdx + 1];
    for (let p = start; p < end; p += 1) {
      const skillId = idx.postSkillId[p];
      if (skillId >= N) continue;
      touchedCount = touchArenaSkill(skillId, F, gen, touchedCount);
      const rawW = idx.postWeight[p] * 0.01;
      if (rawW < 0) { if (qWeight >= 0.72) arenaNeg[skillId] += rawW * qWeight; }
      else {
        const val = rawW * qWeight;
        if (idf * qWeight > arenaMaxIdf[skillId]) arenaMaxIdf[skillId] = idf * qWeight;
        const slot = skillId * MAX_ARENA_FACETS + facetIdx;
        if (val > arenaF1[slot]) { arenaFRest[slot] += arenaF2[slot]; arenaF2[slot] = arenaF1[slot]; arenaF1[slot] = val; }
        else if (val > arenaF2[slot]) { arenaFRest[slot] += arenaF2[slot]; arenaF2[slot] = val; }
        else arenaFRest[slot] += val;
      }
    }
  }
  if (negTokenWeights.size > 0) {
    for (const [negTok, negW] of negTokenWeights.entries()) {
      const [hi, lo] = hash64(negTok);
      const tIdx = binarySearchTerm(idx, hi, lo);
      if (tIdx < 0) continue;
      for (let p = idx.termPostStart[tIdx]; p < idx.termPostStart[tIdx + 1]; p += 1) {
        const skillId = idx.postSkillId[p];
        if (skillId < N && arenaGen[skillId] === gen) {
          const rawW = idx.postWeight[p] * 0.01;
          if (rawW >= 7.2) arenaNeg[skillId] -= Math.min(36, rawW * negW * 2.25);
        }
      }
    }
  }
  const baseMinScore = minScoreOpt !== undefined ? minScoreOpt : 13.0;
  const singleFacetMinScore = minScoreOpt !== undefined ? minScoreOpt : (domainFacetCount >= 3 ? 18.5 : 14.5);
  const candidates = [];
  for (let i = 0; i < touchedCount; i += 1) {
    const skillId = arenaTouched[i];
    const cand = evaluateCandidateScore(
      skillId * MAX_ARENA_FACETS, F, facets, facetMaxIdf, domainFacetCount,
      idx.skillFlags[skillId], decodeFolderFast(idx, skillId), idx.sigLo[skillId], idx.sigHi[skillId],
      arenaNeg[skillId], arenaMaxIdf[skillId], activeBrandMask, ws.stackMask, queryLow, negRoots,
      baseMinScore, singleFacetMinScore, skillId, false, null
    );
    if (cand) candidates.push(cand);
  }
  const wantVirtual = includeGeminiVirtual || Boolean(opts.wantVirtualHints);
  const vCat = wantVirtual ? compileVirtual(idx) : [];
  const virtualScored = [];
  for (let vIdx = 0; vIdx < vCat.length; vIdx += 1) {
    const vk = vCat[vIdx];
    const vSlotId = N + vIdx;
    touchArenaSkill(vSlotId, F, gen, 0);
    const baseOff = vSlotId * MAX_ARENA_FACETS;
    let negInit = 0, maxIdf = 0;
    for (let f = 0; f < F; f += 1) {
      const fToks = facets[f].tokens;
      for (let t = 0; t < fToks.length; t += 1) {
        const [tokStr, qWeight] = fToks[t];
        const w = vk.weights.get(tokStr);
        if (w === undefined) continue;
        const idf = Math.max(facetMaxIdf[f], 5.2);
        if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
        if (w < 0) { if (qWeight >= 0.72) negInit += w * qWeight; }
        else {
          const val = w * qWeight;
          if (idf * qWeight > maxIdf) maxIdf = idf * qWeight;
          const slot = baseOff + f;
          if (val > arenaF1[slot]) { arenaFRest[slot] += arenaF2[slot]; arenaF2[slot] = arenaF1[slot]; arenaF1[slot] = val; }
          else if (val > arenaF2[slot]) { arenaFRest[slot] += arenaF2[slot]; arenaF2[slot] = val; }
          else arenaFRest[slot] += val;
        }
      }
    }
    if (negTokenWeights.size > 0) for (const [nTok, nW] of negTokenWeights.entries()) {
      const w = vk.weights.get(nTok);
      if (w && w >= 7.2) negInit -= Math.min(36, w * nW * 2.25);
    }
    const vCand = evaluateCandidateScore(
      baseOff, F, facets, facetMaxIdf, domainFacetCount, vk.flags, vk.name, vk.sigLo, vk.sigHi,
      negInit, maxIdf, activeBrandMask, ws.stackMask, queryLow, negRoots,
      baseMinScore, singleFacetMinScore, vSlotId, true, vk
    );
    if (vCand) { virtualScored.push(vCand); if (includeGeminiVirtual) candidates.push(vCand); }
  }
  virtualScored.sort((a, b) => b.baseScore - a.baseScore);
  if (candidates.length === 0) {
    return {
      results: [],
      virtualHints: virtualScored.slice(0, 2).map((vc) => ({
        name: vc.folder, score: Math.round(vc.baseScore * 10) / 10,
        activation: `lookup_skills("user:${vc.folder}")`, description: vc.vMeta.description,
      })),
    };
  }
  candidates.sort((a, b) => b.baseScore - a.baseScore || a.folder.localeCompare(b.folder));
  const pool = candidates.slice(0, 48);
  const top1Base = pool[0].baseScore;
  const selected = [], used = new Uint8Array(pool.length), facetUtility = new Float32Array(F).fill(1.0);
  for (let slot = 0; slot < Math.min(topK, pool.length); slot += 1) {
    let bestIdx = -1, bestMarginal = -Infinity;
    for (let i = 0; i < pool.length; i += 1) {
      if (used[i]) continue;
      const cand = pool[i];
      if (!useMmr || slot === 0) { if (cand.baseScore > bestMarginal) { bestMarginal = cand.baseScore; bestIdx = i; } continue; }
      let uncoveredGain = 0, uncoveredDomainFacets = 0, cNormSq = 0;
      for (let f = 0; f < F; f += 1) {
        uncoveredGain += facetUtility[f] * cand.fScores[f];
        cNormSq += cand.fScores[f] * cand.fScores[f];
        if (!facets[f].isBigram && !facets[f].isModifier && !facets[f].isContext && facetUtility[f] >= 0.50 && cand.fScores[f] >= 3.2) uncoveredDomainFacets += 1;
      }
      const dynSynergy = 1 + 0.16 * Math.min(4, Math.max(0, uncoveredDomainFacets - 1));
      let maxSim = 0;
      const cPref = cand.folder.split('-')[0];
      for (let s = 0; s < selected.length; s += 1) {
        const pCand = selected[s].cand;
        const inter = popcount32(cand.sigLo & pCand.sigLo) + popcount32(cand.sigHi & pCand.sigHi);
        const union = popcount32(cand.sigLo | pCand.sigLo) + popcount32(cand.sigHi | pCand.sigHi);
        if (union > 0 && inter / union > maxSim) maxSim = inter / union;
        if (cNormSq > 0) {
          let dot = 0, pNormSq = 0;
          for (let f = 0; f < F; f += 1) { dot += cand.fScores[f] * pCand.fScores[f]; pNormSq += pCand.fScores[f] * pCand.fScores[f]; }
          if (pNormSq > 0) { const fCos = dot / Math.sqrt(cNormSq * pNormSq); if (fCos > maxSim) maxSim = fCos; }
        }
        const pPref = pCand.folder.split('-')[0];
        if (pPref.length >= 4 && pPref === cPref && (cand.flags & ALL_BRAND_MASK) === 0 && maxSim < 0.45) maxSim = 0.45;
      }
      const marginal = ((uncoveredGain * dynSynergy + cand.exactBonus + cand.neg) * cand.contextMult) * (1 - 0.36 * maxSim);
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
  return { results, virtualHints };
}
function route(query, opts = {}) { return routeInternal(query, opts).results; }
function main() {
  const args = process.argv.slice(2), cmd = args[0];
  if (cmd === '__daemon__') { runDaemonWorker({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (cmd === 'stream') { runStreamServer({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (cmd === 'mcp') { runMcpServer({ loadBinaryIndex, compileVirtualCatalog: compileVirtual, routeInternal }); return; }
  if (!cmd || cmd === 'build') { buildIndex(resolvePaths(), false, args.includes('--full')); return; }
  if (cmd === 'bench') { runBuiltInBench({ loadBinaryIndex, compileVirtual, decodeFolderFast, route }); return; }
  if (cmd === 'eval') { require(path.join(REAL_DIR, 'skill-router-eval.cjs')).runEvalSuite({ route, routeInternal, loadBinaryIndex }, args.includes('--json')); return; }
  if (cmd === 'daemon') { handleDaemonCmd(fs.realpathSync(__filename), args[1] || 'status', args.slice(2), routeInternal); return; }
  if (cmd === 'route' || cmd === 'explain') {
    let topK = 3, asJson = false, capsule = false, useMmr = true, gemini = false, cwd = null, files = null, minScore;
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
      else if (a === '--gemini' || a === '--include-virtual') gemini = true;
      else if (a === '--no-mmr') useMmr = false;
      else qParts.push(a);
    }
    const wantExplain = cmd === 'explain';
    const opts = { topK, capsule, useMmr, gemini, wantVirtualHints: !asJson && !wantExplain, cwd, files, minScore, explain: wantExplain };
    if (batchQueries.length > 0) { console.log(JSON.stringify(batchQueries.map((q) => ({ query: q, results: route(q, opts) })), null, 2)); return; }
    const { results, virtualHints } = routeInternal(qParts.join(' ').trim(), opts);
    if (asJson || wantExplain) { console.log(JSON.stringify(results, null, 2)); return; }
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
    for (let i = 0; i < virtualHints.length; i += 1) {
      const vh = virtualHints[i];
      console.log(`   [gemini-db] ${vh.activation} (score=${vh.score.toFixed(1)}) — ${vh.description.slice(0, 96)}`);
    }
    return;
  }
  console.log('Usage: skill-router build [--full] | route "<query>" [--top 3] [--cwd <dir>] [--files <f1,f2>] [--capsule] [--gemini] [--json] | explain "<query>" | eval | bench | mcp | stream | daemon <start|stop|status|query>');
}
if (require.main === module) main();
module.exports = { buildIndex, loadBinaryIndex, route, routeInternal, analyzeQueryFacets, extractQueryNegations, handleMcpRequest };
