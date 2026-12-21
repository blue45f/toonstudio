'use strict';
/**
 * skill-router-arena.cjs: Pre-Allocated 31-Bit Sparse Bitset Arena, Term-Ownership Scratchpad,
 * Zero-Object-Allocation Top-48 Bounded Min-Heap, Bitwise Brand/Stack/Phase Candidate Scorer,
 * and Zero-Closure In-Place Pool Materializer.
 */
const path = require('node:path');
const {
  BIT_GENERIC_BRAND_META, BIT_PHASE_SHIFT, BIT_PHASE_TAGGED, ALL_BRAND_MASK,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const { decodeFolderTupleFast } = require(path.join(__dirname, 'skill-router-indexer.cjs'));

const MAX_ARENA_SKILLS = 2560;
const MAX_ARENA_FACETS = 32;
const MAX_USABLE_FACETS = 31;
const MAX_ARENA_TERMS = 65536;
const MAX_QUERY_TERMS = 512;
const MAX_MMR_POOL = 48;

const arenaGen = new Uint32Array(MAX_ARENA_SKILLS);
const arenaFacetMask = new Uint32Array(MAX_ARENA_SKILLS);
const arenaTouched = new Uint16Array(MAX_ARENA_SKILLS);
const arenaF1 = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaF2 = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaFRest = new Float32Array(MAX_ARENA_SKILLS * MAX_ARENA_FACETS);
const arenaNeg = new Float32Array(MAX_ARENA_SKILLS);
const arenaMaxIdf = new Float32Array(MAX_ARENA_SKILLS);
const poolFScoresArena = new Float32Array(MAX_MMR_POOL * MAX_ARENA_FACETS);

// Zero-Object-Allocation Top-48 Bounded Min-Heap Buffers
const heapScore = new Float32Array(MAX_MMR_POOL);
const heapSkillId = new Int32Array(MAX_MMR_POOL);
const heapBaseOff = new Int32Array(MAX_MMR_POOL);
const heapFMask = new Uint32Array(MAX_MMR_POOL);
const heapFlags = new Uint32Array(MAX_MMR_POOL);
const heapSigLo = new Uint32Array(MAX_MMR_POOL);
const heapSigHi = new Uint32Array(MAX_MMR_POOL);
const heapCovDom = new Uint8Array(MAX_MMR_POOL);
const heapVirtIdx = new Int16Array(MAX_MMR_POOL);
const heapCtxMult = new Float32Array(MAX_MMR_POOL);
const heapSynergy = new Float32Array(MAX_MMR_POOL);
const heapExact = new Float32Array(MAX_MMR_POOL);
const heapNeg = new Float32Array(MAX_MMR_POOL);
const heapFolder = new Array(MAX_MMR_POOL);
const heapCPref = new Array(MAX_MMR_POOL);
const orderScratch = new Int32Array(MAX_MMR_POOL);

const termOwnerGen = new Uint32Array(MAX_ARENA_TERMS);
const termOwnerTouched = new Uint32Array(MAX_QUERY_TERMS);
const termOwnerFacet = new Uint8Array(MAX_ARENA_TERMS);
const termOwnerWeight = new Float32Array(MAX_ARENA_TERMS);
const termOwnerIdf = new Float32Array(MAX_ARENA_TERMS);
const domOrdinalScratch = new Uint8Array(MAX_ARENA_FACETS);
const facetMaxIdfScratch = new Float32Array(MAX_ARENA_FACETS);
const facetCorrectionScratch = new Uint8Array(MAX_ARENA_FACETS);
const usedPoolScratch = new Uint8Array(MAX_MMR_POOL);
const facetUtilityScratch = new Float32Array(MAX_ARENA_FACETS);

let currentArenaGen = 1;
function nextArenaGeneration() {
  currentArenaGen = (currentArenaGen + 1) >>> 0 || 1;
  return currentArenaGen;
}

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
    arenaF1[slot] = val; arenaF2[slot] = 0; arenaFRest[slot] = 0;
  } else if (val > arenaF1[slot]) {
    arenaFRest[slot] += arenaF2[slot]; arenaF2[slot] = arenaF1[slot]; arenaF1[slot] = val;
  } else if (val > arenaF2[slot]) {
    arenaFRest[slot] += arenaF2[slot]; arenaF2[slot] = val;
  } else {
    arenaFRest[slot] += val;
  }
}

function heapLess(scoreA, folderA, scoreB, folderB) {
  return scoreA !== scoreB ? scoreA < scoreB : folderA > folderB;
}

function pushBoundedPool(
  hSize, score, skillId, baseOff, fMask, flags, sigLo, sigHi,
  covDom, virtIdx, ctxMult, synergy, exactBonus, neg, folder, cPref
) {
  let pos;
  if (hSize < MAX_MMR_POOL) {
    pos = hSize;
    hSize += 1;
    while (pos > 0) {
      const parent = (pos - 1) >>> 1;
      if (!heapLess(score, folder, heapScore[parent], heapFolder[parent])) break;
      heapScore[pos] = heapScore[parent]; heapSkillId[pos] = heapSkillId[parent]; heapBaseOff[pos] = heapBaseOff[parent];
      heapFMask[pos] = heapFMask[parent]; heapFlags[pos] = heapFlags[parent]; heapSigLo[pos] = heapSigLo[parent];
      heapSigHi[pos] = heapSigHi[parent]; heapCovDom[pos] = heapCovDom[parent]; heapVirtIdx[pos] = heapVirtIdx[parent];
      heapCtxMult[pos] = heapCtxMult[parent]; heapSynergy[pos] = heapSynergy[parent]; heapExact[pos] = heapExact[parent];
      heapNeg[pos] = heapNeg[parent]; heapFolder[pos] = heapFolder[parent]; heapCPref[pos] = heapCPref[parent];
      pos = parent;
    }
  } else {
    if (!heapLess(heapScore[0], heapFolder[0], score, folder)) return hSize;
    pos = 0;
    while (true) {
      const left = (pos << 1) + 1;
      if (left >= MAX_MMR_POOL) break;
      const right = left + 1;
      let smallest = left;
      if (right < MAX_MMR_POOL && heapLess(heapScore[right], heapFolder[right], heapScore[left], heapFolder[left])) smallest = right;
      if (!heapLess(heapScore[smallest], heapFolder[smallest], score, folder)) break;
      heapScore[pos] = heapScore[smallest]; heapSkillId[pos] = heapSkillId[smallest]; heapBaseOff[pos] = heapBaseOff[smallest];
      heapFMask[pos] = heapFMask[smallest]; heapFlags[pos] = heapFlags[smallest]; heapSigLo[pos] = heapSigLo[smallest];
      heapSigHi[pos] = heapSigHi[smallest]; heapCovDom[pos] = heapCovDom[smallest]; heapVirtIdx[pos] = heapVirtIdx[smallest];
      heapCtxMult[pos] = heapCtxMult[smallest]; heapSynergy[pos] = heapSynergy[smallest]; heapExact[pos] = heapExact[smallest];
      heapNeg[pos] = heapNeg[smallest]; heapFolder[pos] = heapFolder[smallest]; heapCPref[pos] = heapCPref[smallest];
      pos = smallest;
    }
  }
  heapScore[pos] = score; heapSkillId[pos] = skillId; heapBaseOff[pos] = baseOff;
  heapFMask[pos] = fMask; heapFlags[pos] = flags; heapSigLo[pos] = sigLo;
  heapSigHi[pos] = sigHi; heapCovDom[pos] = covDom; heapVirtIdx[pos] = virtIdx;
  heapCtxMult[pos] = ctxMult; heapSynergy[pos] = synergy; heapExact[pos] = exactBonus;
  heapNeg[pos] = neg; heapFolder[pos] = folder; heapCPref[pos] = cPref;
  return hSize;
}

function scoreAndInsertCandidate(
  hSize, baseOff, fMask, domainFacetBitMask, domOrdinals, facetMaxIdf, domainFacetCount,
  flags, idx, skillId, sigLo, sigHi, negInit, maxIdf, activeBrandMask, stackMask, phaseLockOrder,
  queryLow, slashPins, negRootsArr, baseMinScore, singleFacetMinScore, virtIdx, vMeta
) {
  let folder, fLow, cPref, fSpace;
  if (virtIdx >= 0) { folder = vMeta.name; fLow = vMeta.fLow; cPref = vMeta.cPref; fSpace = vMeta.fSpace; }
  else {
    const hasSlash = slashPins !== null;
    if (!hasSlash && maxIdf < 1.95 && queryLow.length < 7) return hSize;
    const tup = decodeFolderTupleFast(idx, skillId);
    folder = tup[0]; fLow = tup[1]; cPref = tup[2]; fSpace = tup[3];
    if (!hasSlash && maxIdf < 1.95 && (fSpace === null || fLow.length < 7 || !queryLow.includes(cPref))) return hSize;
  }
  const slashBonus = (slashPins !== null && slashPins.has(fLow)) ? 34.0 : 0;
  if (slashBonus === 0 && domainFacetCount > 0 && (fMask & domainFacetBitMask) === 0) return hSize;
  const exactBonus = slashBonus + ((fLow.length >= 7 && fSpace !== null && queryLow.length >= fLow.length && (queryLow.includes(fLow) || queryLow.includes(fSpace))) ? 14.0 : 0);
  if (maxIdf < 1.95 && exactBonus === 0) return hSize;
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
  if (slashBonus === 0 && domainFacetCount > 0 && coveredDomainFacets === 0) return hSize;
  let contextMult = (flags & 1) !== 0 ? 1.24 : 1.0;
  const skillBrand = flags & ALL_BRAND_MASK;
  if (skillBrand !== 0) {
    if ((skillBrand & activeBrandMask) !== 0) contextMult *= 1.20;
    else if (activeBrandMask !== 0) contextMult *= 0.30;
    else contextMult *= (flags & BIT_GENERIC_BRAND_META) !== 0 ? 0.34 : 0.56;
  }
  if (stackMask !== 0 && (flags & stackMask) !== 0) contextMult *= 1.12;
  if (phaseLockOrder !== 0 && (flags & BIT_PHASE_TAGGED) !== 0) {
    const skPhase = ((flags >>> BIT_PHASE_SHIFT) & 3) + 1;
    if (skPhase === phaseLockOrder) contextMult *= 1.24;
    else if (skPhase === 2 && slashBonus === 0) contextMult *= 0.68;
  }
  const cohesion = coveredDomainFacets >= 2 ? (coveredDomainFacets / (maxDomIdx - minDomIdx + 1)) : 0;
  const synergy = 1 + 0.12 * Math.min(4, Math.max(0, coveredDomainFacets - 1)) + 0.12 * cohesion;
  let negTotal = negInit;
  for (let n = 0; n < negRootsArr.length; n += 1) if (fLow.includes(negRootsArr[n])) negTotal -= 28.0;
  const totalBase = (rawSum * synergy + exactBonus + negTotal) * contextMult;
  const minGate = coveredDomainFacets >= 2 || slashBonus > 0 ? baseMinScore : singleFacetMinScore;
  if (totalBase < minGate) return hSize;
  if (hSize === MAX_MMR_POOL && totalBase < heapScore[0]) return hSize;
  return pushBoundedPool(
    hSize, totalBase, skillId, baseOff, fMask, flags, sigLo, sigHi,
    coveredDomainFacets, virtIdx, contextMult, synergy, exactBonus, negTotal, folder, cPref
  );
}

function materializeSortedPool(hSize, F, vCat) {
  for (let i = 0; i < hSize; i += 1) {
    const cur = i;
    const curScore = heapScore[cur], curFolder = heapFolder[cur];
    let j = i - 1;
    while (j >= 0) {
      const prev = orderScratch[j];
      if (heapScore[prev] > curScore || (heapScore[prev] === curScore && heapFolder[prev] <= curFolder)) break;
      orderScratch[j + 1] = prev;
      j -= 1;
    }
    orderScratch[j + 1] = cur;
  }
  const pool = new Array(hSize);
  for (let i = 0; i < hSize; i += 1) {
    const hi = orderScratch[i];
    const pBase = i * MAX_ARENA_FACETS;
    const view = poolFScoresArena.subarray(pBase, pBase + F);
    view.fill(0);
    const bOff = heapBaseOff[hi];
    let m2 = heapFMask[hi];
    while (m2 !== 0) {
      const lsb = m2 & -m2, f = 31 - Math.clz32(lsb);
      m2 ^= lsb;
      view[f] = arenaF1[bOff + f] + 0.22 * arenaF2[bOff + f] + 0.06 * arenaFRest[bOff + f];
    }
    const vIdx = heapVirtIdx[hi];
    pool[i] = {
      skillId: heapSkillId[hi], isVirtual: vIdx >= 0, vMeta: vIdx >= 0 ? vCat[vIdx] : null,
      folder: heapFolder[hi], cPref: heapCPref[hi], flags: heapFlags[hi], fScores: view,
      sigLo: heapSigLo[hi], sigHi: heapSigHi[hi], coveredDomainFacets: heapCovDom[hi],
      contextMult: heapCtxMult[hi], synergy: heapSynergy[hi], exactBonus: heapExact[hi],
      neg: heapNeg[hi], baseScore: heapScore[hi],
    };
  }
  return pool;
}

module.exports = {
  MAX_ARENA_SKILLS, MAX_ARENA_FACETS, MAX_USABLE_FACETS, MAX_ARENA_TERMS, MAX_QUERY_TERMS, MAX_MMR_POOL,
  arenaGen, arenaFacetMask, arenaTouched, arenaF1, arenaF2, arenaFRest, arenaNeg, arenaMaxIdf,
  termOwnerGen, termOwnerTouched, termOwnerFacet, termOwnerWeight, termOwnerIdf, domOrdinalScratch,
  facetMaxIdfScratch, facetCorrectionScratch, usedPoolScratch, facetUtilityScratch,
  nextArenaGeneration, touchArenaSkillFast, accumulateFacetSlot, scoreAndInsertCandidate, materializeSortedPool,
};
