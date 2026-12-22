#!/usr/bin/env node
'use strict';
/**
 * skill-router (SKR4+ v6.3.0 29-Format Envelopes, 80-AST/54-Diag/60-CLI & Realized-Save Idle-Slot LPT CPM WorkPackets):
 * First-Char Bucketed Trie + O(1) Hash CSR + 31-Bit Zero-GC Sparse Bitset Arena + Bounded Top-48 Min-Heap +
 * 29-Format Envelopes (adding Kubernetes Kubectl/Helm Events & Terraform/OpenTofu IaC Plan Logs) + Ring-Fenced/Sunset-Adapter/Traffic-Drain/Cold-Archive Gates +
 * 80-Domain ASTs + 54-Domain Diagnostics + 60-Domain CLI/Docs + Realized-Save & Idle-Worker-Slot LPT Subagent WorkPackets.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const REAL_DIR = path.dirname(fs.realpathSync(__filename));
const { ALL_BRAND_MASK } = require(path.join(REAL_DIR, 'skill-router-lexicon.cjs'));
const {
  createIndexer, computeDirectoryDigest, cacheHeaderIsValid,
  mountBinaryIndex, decodeSkillMeta, decodeFolderTupleFast, getFolderIdMap, lookupTermO1,
} = require(path.join(REAL_DIR, 'skill-router-indexer.cjs'));
const {
  hash64, popcount32, analyzeStructuredPromptEnvelope, analyzeUnifiedDiffPatch, detectPhaseLockIntent,
  detectQueryDiagnostics, extractInlinePromptSignals, normalizeLoadedSkillsCached, normalizeLoadedSkillSet,
  hasAnaphoricFollowUp, lightEnglishStem, tokenizeDocumentZone, expandConceptTokens, extractQueryNegations,
  analyzeQueryFacets, recoverImeTokens, fuzzyRecoverTerm, readCapsuleOnDemand,
} = require(path.join(REAL_DIR, 'skill-router-nlp.cjs'));
const {
  MAX_ARENA_SKILLS, MAX_ARENA_FACETS, MAX_USABLE_FACETS, MAX_ARENA_TERMS, MAX_QUERY_TERMS,
  arenaGen, arenaFacetMask, arenaTouched, arenaF1, arenaF2, arenaNeg, arenaMaxIdf,
  termOwnerGen, termOwnerTouched, termOwnerFacet, termOwnerWeight, termOwnerIdf, domOrdinalScratch,
  facetMaxIdfScratch, facetCorrectionScratch, usedPoolScratch, facetUtilityScratch,
  nextArenaGeneration, touchArenaSkillFast, accumulateFacetSlot, scoreAndInsertCandidate, materializeSortedPool,
} = require(path.join(REAL_DIR, 'skill-router-arena.cjs'));
const {
  compileVirtualCatalog, detectWorkspaceSignals, detectQueryBrandMask, extractPriorSessionSignals, runBuiltInBench,
} = require(path.join(REAL_DIR, 'skill-router-context.cjs'));
const { detectGitModifiedFiles } = require(path.join(REAL_DIR, 'skill-router-git.cjs'));
const {
  applyContextTokenBudget, normalizeConcurrencyCap, computeCollectiveCoverage, synthesizeExecutionPlan, buildActivationBundle,
} = require(path.join(REAL_DIR, 'skill-router-plan.cjs'));
const {
  handleMcpRequest, runMcpServer, runStreamServer, runDaemonWorker, handleDaemonCmd,
} = require(path.join(REAL_DIR, 'skill-router-daemon.cjs'));
const { atomicWriteOwnerFile } = require(path.join(REAL_DIR, 'skill-router-storage.cjs'));
function canReadDir(d) { try { fs.accessSync(d, fs.constants.R_OK); return fs.statSync(d).isDirectory(); } catch { return false; } }
function canReadFile(f) { try { fs.accessSync(f, fs.constants.R_OK); return fs.statSync(f).isFile(); } catch { return false; } }
function safeWrite(p, d) { return atomicWriteOwnerFile(p, d); }
let cachedDefaultPaths = null, cachedEnvKey = '', cachedHomeRef, cachedDirEnvRef, lastPathResolveMs = 0;
function resolvePaths() {
  const now = Date.now();
  const curHome = process.env.HOME, curDirEnv = process.env.SKILL_ROUTER_SKILLS_DIR;
  if (cachedDefaultPaths && curHome === cachedHomeRef && curDirEnv === cachedDirEnvRef && now - lastPathResolveMs < 1500) return cachedDefaultPaths;
  const envKey = `${curHome || ''}|${curDirEnv || ''}`;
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
  cachedHomeRef = curHome;
  cachedDirEnvRef = curDirEnv;
  lastPathResolveMs = now;
  return cachedDefaultPaths;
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
    if (process.env.HOME === cachedHomeRef && process.env.SKILL_ROUTER_SKILLS_DIR === cachedDirEnvRef) return cachedMountedIndex;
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
const EMPTY_BUNDLE_NOCAP = Object.freeze({ parallelWaves: 0, handoffBarrierCount: 0, maxConcurrency: 0, concurrencyCapApplied: null, recommendedParallelAgents: 0, marginalAgentGainSec: 0, dagSaturationPct: 0, ceilingGapSec: 0, workerUtilizationPct: 0, workerLoadSkewPct: 0, serialFractionPct: 0, criticalPathWorkSharePct: 0, bottleneckLaneId: null, bottleneckReliefSec: 0, bottleneckSharePct: 0, criticalPathSteps: 0, parallelSpeedup: 1, realizedSpeedup: 1, dagMaxSpeedup: 1, totalEstimatedContextTokens: 0, criticalPathTokens: 0, maxSlotTokens: 0, contextBudgetTokens: null, budgetUtilizationPct: null, estimatedSequentialSec: 0, estimatedWallClockSec: 0, realizedSaveSec: 0, idleWorkerSlotSec: 0, totalSlackSec: 0, criticalPathLanes: Object.freeze([]), readyLanes: Object.freeze([]), geminiSkills: Object.freeze([]), localPaths: Object.freeze([]), batchDirective: '', workPackets: Object.freeze([]) });
function routeInternal(query, opts = {}) {
  const topK = opts.topK || 3, minScoreOpt = opts.minScore, useMmr = opts.useMmr !== false;
  const includeCapsule = Boolean(opts.capsule), wantExplain = Boolean(opts.explain);
  const includeGeminiVirtual = Boolean(opts.gemini), wantPlan = Boolean(opts.plan), noCache = Boolean(opts.noCache);
  const probeFileHeaders = opts.probeFileHeaders !== false, wantGitChanged = probeFileHeaders && Boolean(opts.gitChanged);
  const maxContextTokensOpt = opts.maxContextTokens;
  const maxParallelAgentsOpt = opts.maxParallelAgents;
  const concurrencyCapNorm = normalizeConcurrencyCap(maxParallelAgentsOpt);
  const baseLoadedEntry = normalizeLoadedSkillsCached(opts.alreadyLoadedSkills);
  const priorRaw = opts.priorQuery ? String(opts.priorQuery).trim() : '';
  const emptyBundle = concurrencyCapNorm === null
    ? EMPTY_BUNDLE_NOCAP
    : { ...EMPTY_BUNDLE_NOCAP, concurrencyCapApplied: concurrencyCapNorm };
  const makeEmpty = (extra = {}) => ({
    results: [], virtualHints: [], collectiveCoveragePct: 0, uncoveredFacets: [], envelopeFormatDetected: null,
    diagnosticsDetected: [], codeSignaturesDetected: [], cliUrlSignalsDetected: [], fencedLangsDetected: [],
    completedTasksDetected: [], transcriptTurnsDetected: 0, negatedTargets: [], pinnedSkills: [],
    dedupedLoadedSkills: [], prunedByBudgetSkills: [], sessionCarryoverUsed: false, phaseLock: null, inlineFilesDetected: [],
    diffFilesDetected: [], gitFilesDetected: [], executionPlan: [], activationBundle: emptyBundle, ...extra,
  });
  if (!query || !query.trim()) return makeEmpty();
  const idx = loadBinaryIndex();
  const gitFilesDetected = (wantGitChanged && opts.cwd && !opts.files) ? detectGitModifiedFiles(opts.cwd, 6) : [];
  const cacheKey = !noCache
    ? `${idx.fingerprint}|${topK}|${minScoreOpt ?? ''}|${maxContextTokensOpt ?? ''}|${concurrencyCapNorm ?? ''}|${useMmr ? 1 : 0}|${includeCapsule ? 1 : 0}|${wantExplain ? 1 : 0}|${includeGeminiVirtual ? 1 : 0}|${opts.wantVirtualHints ? 1 : 0}|${wantPlan ? 1 : 0}|${probeFileHeaders ? 1 : 0}|${gitFilesDetected.join(',')}|${baseLoadedEntry.key}|${priorRaw}|${opts.cwd || ''}|${opts.files || ''}|${query}`
    : null;
  if (cacheKey) {
    for (let c = 0; c < 64; c += 1) if (queryRingKeys[c] === cacheKey) return queryRingVals[c];
  }
  const envInfo = analyzeStructuredPromptEnvelope(query);
  const envelopeFormatDetected = envInfo ? (envInfo.envelopeFormatDetected || null) : null;
  const completedTasksDetected = envInfo ? envInfo.completedTasksDetected : [];
  const transcriptTurnsDetected = envInfo ? envInfo.transcriptTurnsDetected : 0;
  const envFiles = (envInfo && Array.isArray(envInfo.envelopeFiles) && envInfo.envelopeFiles.length > 0) ? envInfo.envelopeFiles : null;
  let loadedSet = baseLoadedEntry.set;
  if (envInfo && Array.isArray(envInfo.envelopeLoadedSkills) && envInfo.envelopeLoadedSkills.length > 0) {
    const envLoadedSet = normalizeLoadedSkillsCached(envInfo.envelopeLoadedSkills).set;
    if (envLoadedSet) {
      loadedSet = loadedSet ? new Set([...loadedSet, ...envLoadedSet]) : envLoadedSet;
    }
  }
  if (envInfo && envInfo.allTasksCompleted) {
    const doneOut = makeEmpty({ envelopeFormatDetected, completedTasksDetected, inlineFilesDetected: envFiles || [], gitFilesDetected });
    if (cacheKey) { queryRingKeys[queryRingPtr] = cacheKey; queryRingVals[queryRingPtr] = doneOut; queryRingPtr = (queryRingPtr + 1) & 63; }
    return doneOut;
  }
  const activeQuery = envInfo ? envInfo.activeText : query;
  const effectivePriorRaw = priorRaw || (envInfo && envInfo.inferredPriorQuery ? envInfo.inferredPriorQuery : '');
  const diffInfo = analyzeUnifiedDiffPatch(activeQuery);
  const positiveQuery = diffInfo ? diffInfo.positiveText : activeQuery;
  const diffFilesDetected = diffInfo ? diffInfo.diffFiles : [];
  const seedInlineFiles = diffFilesDetected.length > 0
    ? (envFiles ? [...diffFilesDetected, ...envFiles.filter((f) => !diffFilesDetected.includes(f))] : diffFilesDetected)
    : envFiles;
  const phaseLockOrder = detectPhaseLockIntent(positiveQuery);
  const phaseLock = phaseLockOrder === 4 ? 'readonly-audit' : (phaseLockOrder === 1 ? 'architecture-only' : null);
  const inlineSig = extractInlinePromptSignals(positiveQuery, seedInlineFiles && seedInlineFiles.length > 0 ? seedInlineFiles : null);
  const pinnedSkills = inlineSig.slashPins ? Array.from(inlineSig.slashPins) : [];
  const inlineFilesDetected = Array.isArray(inlineSig.inlineFiles) ? inlineSig.inlineFiles : [];
  const effectiveFiles = opts.files || (inlineFilesDetected.length > 0 ? inlineFilesDetected : null) || (gitFilesDetected.length > 0 ? gitFilesDetected : null);
  const ws = (opts.cwd || effectiveFiles)
    ? detectWorkspaceSignals(opts.cwd, effectiveFiles, { probeFileHeaders })
    : { brandMask: 0, stackMask: 0, contextTokens: null };
  const diag = detectQueryDiagnostics(positiveQuery, Boolean(diffInfo));
  const codeSignaturesDetected = (diag && diag.astIds) ? diag.astIds : [];
  const cliUrlSignalsDetected = (diag && diag.cliUrlIds) ? diag.cliUrlIds : [];
  const fencedLangsDetected = (diag && diag.fencedLangs) ? diag.fencedLangs : [];
  let extraNegs = diffInfo ? diffInfo.removedTargets : null;
  if (envInfo && envInfo.completedExclusions.length > 0) {
    extraNegs = extraNegs ? [...extraNegs, ...envInfo.completedExclusions] : envInfo.completedExclusions;
  }
  const { cleanedQuery, negTokenWeights, negRoots, negatedLabels, imeNegRecovered, fuzzyNegRecovered } = extractQueryNegations(
    positiveQuery,
    extraNegs,
  );
  const priorSession = (effectivePriorRaw && hasAnaphoricFollowUp(positiveQuery))
    ? extractPriorSessionSignals(effectivePriorRaw, negTokenWeights, negRoots)
    : null;
  const srcA = ws.contextTokens, srcB = inlineSig.pkgTokens, srcC = priorSession ? priorSession.carryTokens : null;
  const srcCount = (srcA ? 1 : 0) + (srcB ? 1 : 0) + (srcC ? 1 : 0);
  let mergedContextTokens = null;
  if (srcCount === 1) {
    mergedContextTokens = srcA || srcB || srcC;
  } else if (srcCount > 1) {
    const cMap = new Map(srcA || []);
    const mergeSrc = (arr) => {
      if (!arr) return;
      for (let i = 0; i < arr.length; i += 1) {
        const [tk, tw] = arr[i];
        if ((cMap.get(tk) || 0) < tw) cMap.set(tk, tw);
      }
    };
    mergeSrc(srcB);
    mergeSrc(srcC);
    mergedContextTokens = Array.from(cMap.entries());
  }
  const activeStackMask = ws.stackMask | inlineSig.stackMask | (diag ? diag.stackMask : 0) | (priorSession ? priorSession.stackMask : 0);
  const hasRawAst = codeSignaturesDetected.length > 0;
  const hasCodeSignal = hasRawAst || fencedLangsDetected.length > 0 || cliUrlSignalsDetected.length > 0;
  const hasMultiSig = Boolean(diag && diag.sigGroups && diag.sigGroups.length >= 2);
  const facets = analyzeQueryFacets(cleanedQuery, mergedContextTokens, diag ? diag.tokens : null, hasCodeSignal, hasRawAst, hasMultiSig ? diag.sigGroups : null);
  if (facets.length === 0 && !inlineSig.slashPins) {
    return makeEmpty({
      envelopeFormatDetected, diagnosticsDetected: diag ? diag.ids : [], codeSignaturesDetected, cliUrlSignalsDetected,
      fencedLangsDetected, completedTasksDetected, transcriptTurnsDetected, negatedTargets: negatedLabels || [],
      pinnedSkills, phaseLock, inlineFilesDetected, diffFilesDetected, gitFilesDetected,
    });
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
  const gen = nextArenaGeneration();
  let touchedTermsCount = 0;
  const facetMaxIdf = facetMaxIdfScratch;
  facetMaxIdf.fill(0, 0, F);
  const facetCorrectionRecorded = facetCorrectionScratch;
  facetCorrectionRecorded.fill(0, 0, F);
  const fuzzyCorrections = fuzzyNegRecovered.length > 0 ? fuzzyNegRecovered.slice() : [];
  const imeCorrections = imeNegRecovered.length > 0 ? imeNegRecovered.slice() : [];
  const registerResolvedTerm = (termIdx, f, effWeight) => {
    if (termIdx < 0 || termIdx >= MAX_ARENA_TERMS) return;
    const idf = idx.termIdfQ[termIdx] * 0.001;
    if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
    if (termOwnerGen[termIdx] !== gen) {
      if (touchedTermsCount >= MAX_QUERY_TERMS) return;
      termOwnerGen[termIdx] = gen; termOwnerFacet[termIdx] = f; termOwnerWeight[termIdx] = effWeight;
      termOwnerIdf[termIdx] = idf; termOwnerTouched[touchedTermsCount] = termIdx; touchedTermsCount += 1;
    } else if (effWeight > termOwnerWeight[termIdx]) {
      const curOwner = facets[termOwnerFacet[termIdx]];
      const keepExplicitWordOwner = hasMultiSig && !curOwner.isContext && !curOwner.isBigram && curOwner.label.charCodeAt(0) !== 64 && facets[f].label.charCodeAt(0) === 64;
      if (!keepExplicitWordOwner && (curOwner.isContext || !facets[f].isContext)) termOwnerFacet[termIdx] = f;
      termOwnerWeight[termIdx] = effWeight;
    }
  };
  for (let f = 0; f < F; f += 1) {
    const toks = facets[f].tokens;
    let facetExactMatched = false;
    for (let t = 0; t < toks.length; t += 1) {
      const entry = toks[t];
      const tok = entry[0], qWeight = entry[1];
      let hi, lo;
      if (entry.length === 4) { hi = entry[2]; lo = entry[3]; }
      else { const h = hash64(tok); hi = h[0]; lo = h[1]; }
      const termIdx = lookupTermO1(idx, hi, lo);
      if (termIdx >= 0) { facetExactMatched = true; registerResolvedTerm(termIdx, f, qWeight); }
    }
    if (facetExactMatched) {
      facetCorrectionRecorded[f] = 1;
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
              registerResolvedTerm(eIdx, f, eW); facets[f].tokens.push([eTok, eW, eHi, eLo]); anyHit = true;
            }
          }
          if (anyHit) {
            imeHandled = true;
            facetCorrectionRecorded[f] = 1;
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
          facetCorrectionRecorded[f] = 1;
          if (facets[f].imeFrom) imeCorrections.push([facets[f].imeFrom, recov.word]);
          else fuzzyCorrections.push([facets[f].jamoFrom || primaryTok, recov.word]);
          facets[f].tokens.push([recov.word, effW]);
          const st = lightEnglishStem(recov.word);
          if (st) { const [sHi, sLo] = hash64(st); const sIdx = lookupTermO1(idx, sHi, sLo); if (sIdx >= 0) registerResolvedTerm(sIdx, f, effW * 0.94); }
          if (/[가-힣]/.test(recov.word)) {
            const expKo = expandConceptTokens(recov.word);
            if (expKo) for (let ek = 0; ek < expKo.tokenEntries.length; ek += 1) {
              const [, eW, eHi, eLo] = expKo.tokenEntries[ek];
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
  const queryBrand = detectQueryBrandMask(queryLow);
  const activeBrandMask = queryBrand | ws.brandMask | (queryBrand === 0 && priorSession ? priorSession.brandMask : 0);
  const negRootsArr = [];
  for (const nr of negRoots) if (nr.length >= 3) negRootsArr.push(nr);
  let touchedCount = 0;
  if (inlineSig.slashPins) {
    const fMap = getFolderIdMap(idx);
    for (const pin of inlineSig.slashPins) {
      const pid = fMap.get(pin);
      if (pid !== undefined && pid < N) touchedCount = touchArenaSkillFast(pid, gen, touchedCount);
    }
  }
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
          else if (rawW >= 7.2 && arenaNeg[skillId] > -24.0) arenaNeg[skillId] = Math.max(-24.0, arenaNeg[skillId] - Math.min(14, rawW * negW * 0.90));
        }
      }
    }
  }
  const baseMinScore = minScoreOpt !== undefined ? minScoreOpt : 13.0;
  const singleFacetMinScore = minScoreOpt !== undefined ? minScoreOpt : (domainFacetCount >= 3 ? 18.5 : 14.5);
  let hSize = 0;
  for (let i = 0; i < touchedCount; i += 1) {
    const skillId = arenaTouched[i];
    const fMask = arenaFacetMask[skillId];
    if (fMask === 0 && !inlineSig.slashPins) continue;
    hSize = scoreAndInsertCandidate(
      hSize, skillId * MAX_ARENA_FACETS, fMask, domainFacetBitMask, domOrdinalScratch, facetMaxIdf, domainFacetCount,
      idx.skillFlags[skillId], idx, skillId, idx.sigLo[skillId], idx.sigHi[skillId],
      arenaNeg[skillId], arenaMaxIdf[skillId], activeBrandMask, activeStackMask, phaseLockOrder,
      queryLow, inlineSig.slashPins, negRootsArr, baseMinScore, singleFacetMinScore, -1, null
    );
  }
  const wantVirtual = includeGeminiVirtual || Boolean(opts.wantVirtualHints);
  const virtualHintsPool = [];
  let vCat = null;
  if (wantVirtual) {
    vCat = compileVirtual(idx);
    const vPostMap = vCat.termPostings;
    let vTouchedMask = 0;
    if (inlineSig.slashPins) {
      for (let vi = 0; vi < vCat.length; vi += 1) {
        if (inlineSig.slashPins.has(vCat[vi].fLow)) {
          const vSlotId = N + vi;
          vTouchedMask |= (1 << vi);
          arenaGen[vSlotId] = gen; arenaFacetMask[vSlotId] = 0; arenaNeg[vSlotId] = 0; arenaMaxIdf[vSlotId] = 0;
        }
      }
    }
    for (let f = 0; f < F; f += 1) {
      const fToks = facets[f].tokens;
      for (let t = 0; t < fToks.length; t += 1) {
        const entry = fToks[t];
        const tokStr = entry[0], qWeight = entry[1];
        const postArr = vPostMap ? vPostMap.get(tokStr) : null;
        if (!postArr) continue;
        if (!facetCorrectionRecorded[f]) {
          facetCorrectionRecorded[f] = 1;
          if (facets[f].imeFrom) imeCorrections.push([facets[f].imeFrom, facets[f].rawWord]);
          if (facets[f].jamoFrom) fuzzyCorrections.push([facets[f].jamoFrom, facets[f].rawWord]);
        }
        const idf = Math.max(facetMaxIdf[f], 5.2);
        if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
        const idfProd = idf * qWeight;
        for (let k = 0; k < postArr.length; k += 2) {
          const vIdx = postArr[k], w = postArr[k + 1], vSlotId = N + vIdx;
          if ((vTouchedMask & (1 << vIdx)) === 0) {
            vTouchedMask |= (1 << vIdx);
            arenaGen[vSlotId] = gen; arenaFacetMask[vSlotId] = 0; arenaNeg[vSlotId] = 0; arenaMaxIdf[vSlotId] = 0;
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
          if ((vTouchedMask & (1 << vIdx)) !== 0 && w >= 7.2) arenaNeg[N + vIdx] -= Math.min(36, w * nW * 2.25);
        }
      }
    }
    let vm = vTouchedMask;
    while (vm !== 0) {
      const lsb = vm & -vm;
      const vIdx = 31 - Math.clz32(lsb);
      vm ^= lsb;
      const vk = vCat[vIdx], vSlotId = N + vIdx;
      if (includeGeminiVirtual) {
        hSize = scoreAndInsertCandidate(
          hSize, vSlotId * MAX_ARENA_FACETS, arenaFacetMask[vSlotId], domainFacetBitMask, domOrdinalScratch,
          facetMaxIdf, domainFacetCount, vk.flags, idx, vSlotId, vk.sigLo, vk.sigHi,
          arenaNeg[vSlotId], arenaMaxIdf[vSlotId], activeBrandMask, activeStackMask, phaseLockOrder,
          queryLow, inlineSig.slashPins, negRootsArr, baseMinScore, singleFacetMinScore, vIdx, vk
        );
      } else {
        const prevSize = hSize;
        let rawSum = 0, covDom = 0, m = arenaFacetMask[vSlotId];
        while (m !== 0) {
          const lsb2 = m & -m, f2 = 31 - Math.clz32(lsb2); m ^= lsb2;
          const fsVal = arenaF1[vSlotId * MAX_ARENA_FACETS + f2] + 0.22 * arenaF2[vSlotId * MAX_ARENA_FACETS + f2];
          rawSum += fsVal;
          if ((domainFacetBitMask & lsb2) !== 0 && fsVal >= 3.2 && facetMaxIdf[f2] >= 1.35) covDom += 1;
        }
        if (covDom > 0 || (inlineSig.slashPins && inlineSig.slashPins.has(vk.fLow))) {
          let negT = arenaNeg[vSlotId];
          for (let n = 0; n < negRootsArr.length; n += 1) if (vk.fLow.includes(negRootsArr[n])) negT -= 28.0;
          const sc = (rawSum * (1 + 0.12 * Math.max(0, covDom - 1)) + negT) * 1.24;
          if (sc >= singleFacetMinScore) virtualHintsPool.push({ folder: vk.name, baseScore: sc, description: vk.description });
        }
        hSize = prevSize;
      }
    }
    if (virtualHintsPool.length > 1) virtualHintsPool.sort((a, b) => b.baseScore - a.baseScore);
  }
  if (hSize === 0) {
    const emptyOut = makeEmpty({
      virtualHints: virtualHintsPool.slice(0, 2).map((vc) => ({
        name: vc.folder, score: Math.round(vc.baseScore * 10) / 10,
        activation: `lookup_skills("user:${vc.folder}")`, description: vc.description,
      })),
      envelopeFormatDetected,
      uncoveredFacets: facets.filter((fc) => !fc.isBigram && !fc.isModifier && !fc.isContext).map((fc) => fc.label),
      diagnosticsDetected: diag ? diag.ids : [], codeSignaturesDetected, cliUrlSignalsDetected, fencedLangsDetected,
      completedTasksDetected, transcriptTurnsDetected, negatedTargets: negatedLabels || [], pinnedSkills, phaseLock,
      inlineFilesDetected, diffFilesDetected, gitFilesDetected,
    });
    if (cacheKey) { queryRingKeys[queryRingPtr] = cacheKey; queryRingVals[queryRingPtr] = emptyOut; queryRingPtr = (queryRingPtr + 1) & 63; }
    return emptyOut;
  }
  const pool = materializeSortedPool(hSize, F, vCat);
  const top1Base = pool[0].baseScore;
  const selected = [];
  const used = usedPoolScratch;
  used.fill(0, 0, hSize);
  const facetUtility = facetUtilityScratch;
  facetUtility.fill(1.0, 0, F);
  const dedupedLoadedSkills = [], dedupedCands = [];
  if (loadedSet) {
    for (let i = 0; i < hSize; i += 1) {
      const cand = pool[i];
      const fLow = cand.folder.toLowerCase();
      if (loadedSet.has(fLow) && !(inlineSig.slashPins && inlineSig.slashPins.has(fLow))) {
        used[i] = 1;
        if (!dedupedLoadedSkills.includes(cand.folder)) dedupedLoadedSkills.push(cand.folder);
        dedupedCands.push(cand);
        if (domainFacetCount >= 2) {
          for (let f = 0; f < F; f += 1) if (cand.fScores[f] >= 6.5) facetUtility[f] *= Math.exp(-cand.fScores[f] / 9.5);
        }
      }
    }
  }
  for (let slot = 0; slot < Math.min(topK, hSize); slot += 1) {
    let bestIdx = -1, bestMarginal = -Infinity, bestUncov = 0;
    for (let i = 0; i < hSize; i += 1) {
      if (used[i]) continue;
      const cand = pool[i];
      if (!useMmr || (slot === 0 && dedupedCands.length === 0)) { if (cand.baseScore > bestMarginal) { bestMarginal = cand.baseScore; bestIdx = i; bestUncov = cand.coveredDomainFacets; } continue; }
      let uncoveredGain = 0, uncoveredDomainFacets = 0, cNormSq = 0;
      for (let f = 0; f < F; f += 1) {
        uncoveredGain += facetUtility[f] * cand.fScores[f];
        cNormSq += cand.fScores[f] * cand.fScores[f];
        if ((domainFacetBitMask & (1 << f)) !== 0 && facetUtility[f] >= 0.50 && cand.fScores[f] >= 3.2) uncoveredDomainFacets += 1;
      }
      const dynSynergy = 1 + 0.16 * Math.min(4, Math.max(0, uncoveredDomainFacets - 1));
      let maxSim = 0;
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
        if (pCand.cPref.length >= 4 && pCand.cPref === cand.cPref && (cand.flags & ALL_BRAND_MASK) === 0 && maxSim < 0.45) maxSim = 0.45;
      }
      if (domainFacetCount >= 2) {
        for (let d = 0; d < dedupedCands.length; d += 1) {
          const pCand = dedupedCands[d];
          if (uncoveredDomainFacets === 0) {
            const inter = popcount32(cand.sigLo & pCand.sigLo) + popcount32(cand.sigHi & pCand.sigHi);
            const union = popcount32(cand.sigLo | pCand.sigLo) + popcount32(cand.sigHi | pCand.sigHi);
            if (union > 0 && inter / union > maxSim) maxSim = inter / union;
          }
        }
      }
      const simLambda = uncoveredDomainFacets >= 1 ? 0.22 : 0.38;
      const marginal = ((uncoveredGain * dynSynergy + cand.exactBonus + cand.neg) * cand.contextMult) * (1 - simLambda * maxSim);
      if (hasCodeSignal && diag.stackMask !== 0 && (cand.flags & diag.stackMask) === 0 && cand.coveredDomainFacets <= 1 && marginal < 45.0) continue;
      if (marginal > bestMarginal) { bestMarginal = marginal; bestIdx = i; bestUncov = uncoveredDomainFacets; }
    }
    const isNonPinnedTail = Boolean(inlineSig.slashPins && bestIdx >= 0 && !inlineSig.slashPins.has(pool[bestIdx].folder.toLowerCase()) && (bestUncov === 0 || pool[bestIdx].coveredDomainFacets <= 1));
    const isWeakSingleHomonym = slot > 0 && bestIdx >= 0 && bestUncov === 0 && top1Base >= 125 && pool[bestIdx].coveredDomainFacets <= 1 && bestMarginal < 41.0;
    const secRatio = isNonPinnedTail ? 0.42 : 0.10;
    if (bestIdx < 0 || isWeakSingleHomonym || (slot === 0 && dedupedCands.length > 0 && bestMarginal < baseMinScore * 0.55) || (slot > 0 && bestMarginal < Math.max(baseMinScore * 0.55, top1Base * secRatio))) break;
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
      score: Math.round(cand.baseScore * 10) / 10, mmrScore: Math.round(marginalScore * 10) / 10,
      confidence: Math.min(99, Math.max(12, Math.round(100 * (1 - Math.exp(-calibratedEff / 33))))),
      facetCoveragePct, folder: meta.folder, name: meta.name, description: meta.description, path: fullPath,
      activation: isGeminiUser ? `lookup_skills("user:${meta.name}")` : `view_file("${fullPath}")`, matchedFacets,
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
    ? virtualHintsPool.filter((vc) => vc.baseScore >= Math.max(17.5, top1Base * 0.72)).slice(0, 2).map((vc) => ({
      name: vc.folder, score: Math.round(vc.baseScore * 10) / 10,
      activation: `lookup_skills("user:${vc.folder}")`, description: vc.description,
    }))
    : [];
  const budgetApplied = applyContextTokenBudget(results, maxContextTokensOpt);
  const finalResults = budgetApplied.keptResults;
  const prunedByBudgetSkills = budgetApplied.prunedByBudgetSkills;
  const keptSelected = prunedByBudgetSkills.length > 0 ? selected.slice(0, finalResults.length) : selected;
  const cov = computeCollectiveCoverage(facets, F, keptSelected, dedupedCands);
  const sessionCarryoverUsed = Boolean(priorSession && (finalResults.length > 0 || dedupedLoadedSkills.length > 0));
  const executionPlan = wantPlan ? synthesizeExecutionPlan(finalResults) : [];
  let activationBundle = emptyBundle;
  if (wantPlan) {
    const candidateFiles = [];
    const pushCandFile = (fp) => {
      const clean = String(fp || '').trim();
      if (clean && candidateFiles.length < 8 && !candidateFiles.includes(clean)) candidateFiles.push(clean);
    };
    if (opts.files) {
      const rawF = Array.isArray(opts.files) ? opts.files : String(opts.files).split(',');
      for (let i = 0; i < rawF.length; i += 1) pushCandFile(rawF[i]);
    }
    for (let i = 0; i < diffFilesDetected.length; i += 1) pushCandFile(diffFilesDetected[i]);
    for (let i = 0; i < inlineFilesDetected.length; i += 1) pushCandFile(inlineFilesDetected[i]);
    for (let i = 0; i < gitFilesDetected.length; i += 1) pushCandFile(gitFilesDetected[i]);
    activationBundle = buildActivationBundle(finalResults, executionPlan, phaseLockOrder, candidateFiles, budgetApplied.contextBudgetTokens, concurrencyCapNorm);
  }
  const out = {
    results: finalResults, virtualHints, collectiveCoveragePct: cov.collectiveCoveragePct, uncoveredFacets: cov.uncoveredFacets,
    envelopeFormatDetected, diagnosticsDetected: diag ? diag.ids : [], codeSignaturesDetected, cliUrlSignalsDetected,
    fencedLangsDetected, completedTasksDetected, transcriptTurnsDetected, negatedTargets: negatedLabels || [],
    pinnedSkills, dedupedLoadedSkills, prunedByBudgetSkills, sessionCarryoverUsed, phaseLock,
    inlineFilesDetected, diffFilesDetected, gitFilesDetected, executionPlan, activationBundle,
  };
  if (cacheKey) { queryRingKeys[queryRingPtr] = cacheKey; queryRingVals[queryRingPtr] = out; queryRingPtr = (queryRingPtr + 1) & 63; }
  return out;
}
function route(query, opts = {}) { return routeInternal(query, opts).results; }
function routeBatch(queries, opts = {}) {
  if (!Array.isArray(queries) || queries.length === 0) return [];
  const chainSession = Boolean(opts.chainSession);
  const accumLoaded = new Set();
  const initLoaded = normalizeLoadedSkillSet(opts.alreadyLoadedSkills);
  if (initLoaded) for (const s of initLoaded) accumLoaded.add(s);
  let prevQ = opts.priorQuery || null;
  const out = [];
  for (let i = 0; i < Math.min(16, queries.length); i += 1) {
    const q = String(queries[i] || '');
    const stepOpts = chainSession
      ? { ...opts, alreadyLoadedSkills: Array.from(accumLoaded), priorQuery: prevQ }
      : opts;
    const res = routeInternal(q, stepOpts);
    if (chainSession) {
      for (let r = 0; r < res.results.length; r += 1) accumLoaded.add((res.results[r].folder || res.results[r].name).toLowerCase());
      if (q.trim()) prevQ = q;
    }
    out.push({ step: i + 1, query: q, ...res });
  }
  return out;
}
if (require.main === module) {
  require(path.join(REAL_DIR, 'skill-router-cli.cjs')).runRouterCli(process.argv, {
    entryFilename: __filename, realDir: REAL_DIR, resolvePaths, buildIndex, loadBinaryIndex,
    compileVirtual, decodeFolderTupleFast, route, routeInternal, routeBatch,
    runBuiltInBench, runMcpServer, runStreamServer, runDaemonWorker, handleDaemonCmd,
  });
}
module.exports = { buildIndex, loadBinaryIndex, route, routeInternal, routeBatch, analyzeQueryFacets, extractQueryNegations, handleMcpRequest };
