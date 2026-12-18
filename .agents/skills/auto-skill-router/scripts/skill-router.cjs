#!/usr/bin/env node
'use strict';
/**
 * Local skill suggestions: binary CSR + BM25F+ + Cross-Lingual Bigram + Concave Submodular MMR
 * - SKR3 binary flat-buffer index (~1 MiB, 64-bit hash CSR dictionary + signed Int16 postings + 64-bit SimHash signatures)
 * - 4-Zone SKILL.md parser (Identity / Multi-line Positive Description / Headings & Code IDs / Negative Trigger Boundary)
 * - Korean agglutinative Josa/Eomi stemmer + Cross-Lingual KO->EN Canonical Bigram Bridge + per-(skill, term) deduplication
 * - Submodular Coverage Decay + SimHash Jaccard MMR and optional lexical project context
 */
const MAGIC_SKR3 = 0x33524b53; // "SKR3"
const SCHEMA_VERSION = 4;
const { discoverLocalSkills, readLocalSkill, readSkillCache, writeSkillCache } = require('./skill-router-storage.cjs');
const {
  BRAND_NAMESPACES, BIT_GENERIC_BRAND_META,
  ALL_BRAND_MASK, MODIFIER_ANCHORS, STOP_WORDS, KO_SUFFIXES,
  KO_CONCEPT_MAP, RAW_WORD_RE,
} = require('./skill-router-lexicon.cjs');
function align4(n) { return Math.ceil(n / 4) * 4; }
function hash64(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 ^= c + 0x9e3779b9 + ((h2 << 6) >>> 0) + (h2 >>> 2);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 0x85ebca6b);
  }
  return [h1 >>> 0, h2 >>> 0];
}
function popcount32(x) {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
function lightEnglishStem(tok) {
  const n = tok.length;
  if (n <= 4 || !/^[a-z]+$/.test(tok)) return null;
  if (tok.endsWith('ies') && n > 5) return `${tok.slice(0, -3)}y`;
  if (tok.endsWith('ing') && n > 6) return tok.slice(0, -3);
  if (tok.endsWith('tions') && n > 6) return tok.slice(0, -1);
  if (tok.endsWith('es') && n > 5 && (tok.endsWith('ches') || tok.endsWith('shes') || tok.endsWith('xes') || tok.endsWith('sses'))) return tok.slice(0, -2);
    if (tok.endsWith('s') && !tok.endsWith('ss') && !tok.endsWith('us') && !tok.endsWith('is') && tok !== 'nextjs' && tok !== 'threejs') return tok.slice(0, -1);
  return null;
}
function stemKorean(word) {
  for (let i = 0; i < KO_SUFFIXES.length; i += 1) {
    const suf = KO_SUFFIXES[i];
    if (word.length >= suf.length + 2 && word.endsWith(suf)) return word.slice(0, -suf.length);
  }
  return word;
}
function decomposeWord(rawWord) {
  const primary = [];
  const sub = [];
  if (/[가-힣]/.test(rawWord)) {
    const stemmed = stemKorean(rawWord);
    if (!STOP_WORDS.has(stemmed) && stemmed.length >= 2) primary.push(stemmed);
    if (stemmed !== rawWord && !STOP_WORDS.has(rawWord)) sub.push(rawWord);
    if (stemmed.length >= 4) {
      const p2 = stemmed.slice(0, 2);
      const s2 = stemmed.slice(-2);
      const mid = stemmed.length >= 5 ? stemmed.slice(0, -2) : null;
      if (!STOP_WORDS.has(p2)) sub.push(p2);
      if (!STOP_WORDS.has(s2)) sub.push(s2);
      if (mid && mid.length >= 2 && !STOP_WORDS.has(mid)) sub.push(mid);
    }
    return { primary, sub };
  }
  const camelSplit = rawWord.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase();
  const cleanFull = rawWord.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  if (cleanFull.length >= 2 && !STOP_WORDS.has(cleanFull) && !/^\d+$/.test(cleanFull)) {
    const compact = cleanFull.replace(/[._/:-]+/g, '');
    primary.push(cleanFull);
    if (compact.length >= 2 && compact !== cleanFull && !STOP_WORDS.has(compact)) sub.push(compact);
    const eStem = lightEnglishStem(cleanFull);
    if (eStem && !STOP_WORDS.has(eStem)) sub.push(eStem);
  }
  const parts = camelSplit.split(/[^a-z0-9]+/).filter(Boolean);
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    if (p.length >= 2 && !STOP_WORDS.has(p) && !/^\d+$/.test(p)) {
      if (p !== cleanFull) sub.push(p);
      const pStem = lightEnglishStem(p);
      if (pStem && !STOP_WORDS.has(pStem)) sub.push(pStem);
      const alphaPrefix = p.match(/^([a-z]{3,})\d+$/);
      if (alphaPrefix && !STOP_WORDS.has(alphaPrefix[1])) sub.push(alphaPrefix[1]);
    }
  }
  return { primary, sub };
}
function tokenizeDocumentZone(text, includeBigrams = false) {
  const tf = new Map();
  if (!text) return tf;
  const matches = text.match(RAW_WORD_RE) || [];
  const seq = [];
  const bump = (tok, delta) => {
    if (!tok || tok.length < 2 || STOP_WORDS.has(tok) || /^\d+$/.test(tok)) return;
    tf.set(tok, (tf.get(tok) || 0) + delta);
  };
  for (let i = 0; i < matches.length; i += 1) {
    const { primary, sub } = decomposeWord(matches[i]);
    for (let j = 0; j < primary.length; j += 1) {
      bump(primary[j], 1.0);
      if (includeBigrams) seq.push(primary[j]);
    }
    for (let j = 0; j < sub.length; j += 1) {
      bump(sub[j], 0.7);
      if (includeBigrams && primary.length === 0 && j === 0) seq.push(sub[j]);
    }
  }
  if (includeBigrams) {
    for (let i = 0; i + 1 < seq.length; i += 1) {
      const a = lightEnglishStem(seq[i]) || seq[i];
      const b = lightEnglishStem(seq[i + 1]) || seq[i + 1];
      if (a !== b && a.length >= 2 && b.length >= 2 && !a.includes('-') && !b.includes('-')) bump(`${a}_${b}`, 0.95);
    }
  }
  return tf;
}
function analyzeQueryFacets(query) {
  const normalizedQuery = query.replace(/\btam[\s,/-]+sam[\s,/-]+som\b/gi, 'tamsamsom');
  const facets = [];
  const rawMatches = normalizedQuery.match(RAW_WORD_RE) || [];
  const seqForBigrams = [];
  const seenPrimary = new Set();
  for (let i = 0; i < rawMatches.length; i += 1) {
    const raw = rawMatches[i];
    if (raw.toLowerCase() === 'tamsamsom') {
      if (!seenPrimary.has('tam_sam_som')) {
        seenPrimary.add('tam_sam_som');
        facets.push({ label: 'tam-sam-som', isBigram: false, isModifier: false, tokens: [['tam_sam', 1.05], ['tam', 0.92], ['sam', 0.85], ['som', 0.85]] });
        seqForBigrams.push('tam');
      }
      continue;
    }
    const { primary, sub } = decomposeWord(raw);
    const anchor = primary[0] || sub[0];
    if (!anchor || seenPrimary.has(anchor)) continue;
    seenPrimary.add(anchor);
    const anchorLow = anchor.toLowerCase();
    const isModifier = MODIFIER_ANCHORS.has(anchorLow);
    const modScale = isModifier ? 0.38 : 1.0;
    const tokenWeights = new Map();
    const addTok = (t, w) => {
      if (!t || t.length < 2 || STOP_WORDS.has(t) || /^\d+$/.test(t)) return;
      const scaled = w * modScale;
      if ((tokenWeights.get(t) || 0) < scaled) tokenWeights.set(t, scaled);
    };
    for (let j = 0; j < primary.length; j += 1) addTok(primary[j], 1.0);
    for (let j = 0; j < sub.length; j += 1) addTok(sub[j], 0.86);
    const rawLow = raw.toLowerCase();
    let canonicalEnHead = null;
    for (let k = 0; k < KO_CONCEPT_MAP.length; k += 1) {
      const [ko, enList] = KO_CONCEPT_MAP[k];
      if (anchorLow === ko || rawLow === ko || (anchorLow.length >= 3 && ko.length >= 3 && anchorLow.includes(ko))) {
        const specificity = anchorLow === ko ? 0.92 : 0.72;
        if (!canonicalEnHead && enList.length > 0) {
          const head = enList[0].split('_')[0];
          canonicalEnHead = lightEnglishStem(head) || head;
        }
        for (let e = 0; e < enList.length; e += 1) {
          const w = specificity / Math.sqrt(1 + e * 0.35);
          addTok(enList[e], w);
          const st = lightEnglishStem(enList[e]);
          if (st) addTok(st, w * 0.95);
        }
      }
    }
    if (tokenWeights.size > 0) {
      facets.push({ label: anchor, isBigram: false, isModifier, tokens: Array.from(tokenWeights.entries()) });
      if (canonicalEnHead) seqForBigrams.push(canonicalEnHead);
      else {
        const parts = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase()
          .split(/[^a-z0-9가-힣]+/).filter((p) => p.length >= 2 && !STOP_WORDS.has(p));
        for (let p = 0; p < parts.length; p += 1) seqForBigrams.push(lightEnglishStem(parts[p]) || stemKorean(parts[p]));
      }
    }
  }
  const seenBigrams = new Set();
  for (let i = 0; i + 1 < seqForBigrams.length; i += 1) {
    const a = seqForBigrams[i];
    const b = seqForBigrams[i + 1];
    const bg = `${a}_${b}`;
    if (a !== b && !seenBigrams.has(bg)) {
      seenBigrams.add(bg);
      facets.push({ label: bg, isBigram: true, isModifier: false, tokens: [[bg, 1.24]] });
    }
  }
  return facets;
}
function mountBinaryIndex(rawBuf, snapshot) {
  if (!rawBuf || rawBuf.length < 32) return null;
  const buf = (rawBuf.byteOffset & 3) === 0 ? rawBuf : Buffer.from(rawBuf);
  if (buf.readUInt32LE(0) !== MAGIC_SKR3 || buf.readUInt32LE(4) !== SCHEMA_VERSION) return null;
  const N = buf.readUInt32LE(8);
  const T = buf.readUInt32LE(12);
  const P = buf.readUInt32LE(16);
  const A = buf.readUInt32LE(20);
  if (N !== snapshot.entries.length || N > 4096 || T > 160_000 || P > 2_000_000) return null;
  if (buf.readBigUInt64LE(24) !== snapshot.fingerprint) return null;
  const offHashLo = 32; const offHashHi = offHashLo + 4 * T; const offPostStart = offHashHi + 4 * T; const offIdfQ = offPostStart + 4 * (T + 1); const offSkillMeta = align4(offIdfQ + 2 * T); const offSkillFlags = offSkillMeta + 4 * (N + 1); const offSigLo = offSkillFlags + 4 * N; const offSigHi = offSigLo + 4 * N; const offPostSkill = offSigHi + 4 * N; const offPostWeight = offPostSkill + 2 * P; const offArena = offPostWeight + 2 * P;
  if (offArena + A > buf.length) return null;
  const skillMetaOff = new Uint32Array(buf.buffer, buf.byteOffset + offSkillMeta, N + 1);
  if (offArena + A !== buf.length || skillMetaOff[0] !== 0 || skillMetaOff[N] !== A) return null;
  for (let i = 0; i < N; i += 1) {
    const start = skillMetaOff[i], end = skillMetaOff[i + 1];
    if (end <= start || end > A || buf[offArena + end - 1] !== 0 ||
        buf.toString('utf8', offArena + start, offArena + end - 1) !== snapshot.entries[i].id) return null;
  }
  const termPostStart = new Uint32Array(buf.buffer, buf.byteOffset + offPostStart, T + 1);
  const postSkillId = new Uint16Array(buf.buffer, buf.byteOffset + offPostSkill, P);
  if (termPostStart[0] !== 0 || termPostStart[T] !== P) return null;
  for (let i = 0; i < T; i += 1) if (termPostStart[i] > termPostStart[i + 1]) return null;
  for (const id of postSkillId) if (id >= N) return null;
  return {
    N, T, P, buf, ids: snapshot.entries.map(entry => entry.id),
    termHashLo: new Uint32Array(buf.buffer, buf.byteOffset + offHashLo, T),
    termHashHi: new Uint32Array(buf.buffer, buf.byteOffset + offHashHi, T),
    termPostStart,
    termIdfQ: new Uint16Array(buf.buffer, buf.byteOffset + offIdfQ, T),
    skillFlags: new Uint32Array(buf.buffer, buf.byteOffset + offSkillFlags, N),
    sigLo: new Uint32Array(buf.buffer, buf.byteOffset + offSigLo, N),
    sigHi: new Uint32Array(buf.buffer, buf.byteOffset + offSigHi, N),
    postSkillId,
    postWeight: new Int16Array(buf.buffer, buf.byteOffset + offPostWeight, P),
  };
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
function buildIndex(snapshot = discoverLocalSkills()) {
  const indexer = require('./skill-router-indexer.cjs').createIndexer({ hash64, tokenizeDocumentZone });
  const entries = snapshot.entries.map((entry) => indexer.parseSkillMd(readLocalSkill(entry), entry.id));
  const raw = indexer.buildBinaryIndex(entries, snapshot.fingerprint);
  const mounted = mountBinaryIndex(raw, snapshot);
  if (!mounted) throw new Error('The local skill index exceeded its safe limits.');
  if (discoverLocalSkills().fingerprint === snapshot.fingerprint) writeSkillCache(snapshot, raw);
  return mounted;
}
function loadBinaryIndex() {
  const snapshot = discoverLocalSkills();
  try {
    const mounted = mountBinaryIndex(readSkillCache(snapshot), snapshot);
    if (mounted) return mounted;
  } catch { /* Invalid binary cache; rebuild from authorized local files. */ }
  return buildIndex(snapshot);
}
function detectWorkspaceMask(cwd) {
  let brandMask = 0;
  const cwdLow = typeof cwd === 'string' ? cwd.toLowerCase() : '';
  for (const [, bit, triggers] of BRAND_NAMESPACES) {
    if (triggers.some((trigger) => cwdLow.includes(trigger))) brandMask |= bit;
  }
  return brandMask;
}
function detectQueryBrandMask(queryLow) {
  let mask = 0;
  for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
    const [, bit, triggers] = BRAND_NAMESPACES[i];
    if (triggers.some((t) => queryLow.includes(t))) mask |= bit;
  }
  return mask;
}
function route(query, opts = {}) {
  const topK = Math.min(3, Math.max(1, Math.trunc(opts.topK) || 3));
  const minScoreOpt = opts.minScore;
  const useMmr = opts.useMmr !== false;
  const wantExplain = Boolean(opts.explain);
  if (!query || !query.trim()) return [];
  if (query.length > 4096) throw new Error('Skills query exceeds 4096 characters.');
  const idx = loadBinaryIndex();
  const facets = analyzeQueryFacets(query);
  if (facets.length === 0) return [];
  const F = facets.length;
  let domainFacetCount = 0;
  for (let f = 0; f < F; f += 1) if (!facets[f].isBigram && !facets[f].isModifier) domainFacetCount += 1;
  const uniqueTermOwners = new Map();
  const facetMaxIdf = new Float32Array(F);
  for (let f = 0; f < F; f += 1) {
    const toks = facets[f].tokens;
    for (let t = 0; t < toks.length; t += 1) {
      const [tok, qWeight] = toks[t];
      const [hi, lo] = hash64(tok);
      const termIdx = binarySearchTerm(idx, hi, lo);
      if (termIdx < 0) continue;
      const idf = idx.termIdfQ[termIdx] / 1000;
      if (idf > facetMaxIdf[f]) facetMaxIdf[f] = idf;
      const prev = uniqueTermOwners.get(termIdx);
      if (!prev || qWeight > prev.qWeight) uniqueTermOwners.set(termIdx, { facetIdx: f, qWeight, idf });
    }
  }
  if (uniqueTermOwners.size === 0) return [];
  const N = idx.N;
  const queryLow = query.toLowerCase();
  const ws = detectWorkspaceMask(opts.cwd);
  const activeBrandMask = detectQueryBrandMask(queryLow) | ws;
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
  if (candidateMap.size === 0) return [];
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
      if (!facets[f].isBigram && !facets[f].isModifier && fsVal >= 3.2 && facetMaxIdf[f] >= 1.35) coveredDomainFacets += 1;
    }
    if (domainFacetCount > 0 && coveredDomainFacets === 0) continue;
    const flags = idx.skillFlags[skillId];
    let contextMult = 1.0;
    const skillBrand = flags & ALL_BRAND_MASK;
    if (skillBrand !== 0) {
      if ((skillBrand & activeBrandMask) !== 0) contextMult *= 1.18;
      else contextMult *= (flags & BIT_GENERIC_BRAND_META) !== 0 ? 0.34 : 0.90;
    }
    const synergy = 1 + 0.12 * Math.min(4, Math.max(0, coveredDomainFacets - 1));
    const folder = idx.ids[skillId];
    const fLow = folder.toLowerCase();
    const exactBonus = (fLow.includes('-') && fLow.length >= 7 && (queryLow.includes(fLow) || queryLow.includes(fLow.replace(/-/g, ' ')))) ? 14.0 : 0;
    const totalBase = (rawSum * synergy + exactBonus + rec.neg) * contextMult;
    if (totalBase < (coveredDomainFacets >= 2 ? baseMinScore : singleFacetMinScore)) continue;
    if (rec.maxIdf < 1.95 && exactBonus === 0) continue;
    candidates.push({ skillId, folder, flags, fScores, contextMult, synergy, exactBonus, neg: rec.neg, baseScore: totalBase });
  }
  if (candidates.length === 0) return [];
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
        if (!facets[f].isBigram && !facets[f].isModifier && facetUtility[f] >= 0.50 && cand.fScores[f] >= 3.2) {
          uncoveredDomainFacets += 1;
        }
      }
      const dynSynergy = 1 + 0.16 * Math.min(4, Math.max(0, uncoveredDomainFacets - 1));
      let maxSim = 0;
      const cLo = idx.sigLo[cand.skillId];
      const cHi = idx.sigHi[cand.skillId];
      const cPref = cand.folder.split('-')[0];
      for (let s = 0; s < selected.length; s += 1) {
        const pCand = selected[s].cand;
        const pId = pCand.skillId;
        const inter = popcount32(cLo & idx.sigLo[pId]) + popcount32(cHi & idx.sigHi[pId]);
        const union = popcount32(cLo | idx.sigLo[pId]) + popcount32(cHi | idx.sigHi[pId]);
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
    // Only decay facets that were genuinely covered (>= 6.2), protecting incidental <6.0 mentions like "React" in unslop
    for (let f = 0; f < F; f += 1) {
      if (chosen.fScores[f] >= 6.2) {
        facetUtility[f] *= Math.exp(-chosen.fScores[f] / 9.5);
      }
    }
  }
  return selected.map(({ cand, marginalScore }) => {
    const matchedFacets = [];
    for (let f = 0; f < F; f += 1) if (!facets[f].isBigram && cand.fScores[f] >= 2.0) matchedFacets.push(facets[f].label);
    const item = {
      id: idx.ids[cand.skillId],
      score: Math.round(cand.baseScore * 10) / 10,
      mmrScore: Math.round(marginalScore * 10) / 10,
      confidence: Math.min(99, Math.round(100 * (1 - Math.exp(-cand.baseScore / 34)))),
    };
    if (wantExplain) {
      const facetScores = {};
      for (let f = 0; f < F; f += 1) if (cand.fScores[f] > 0.05) facetScores[facets[f].label] = Math.round(cand.fScores[f] * 100) / 100;
      item.explain = { synergy: Math.round(cand.synergy * 100) / 100, contextMult: Math.round(cand.contextMult * 100) / 100, negPenalty: Math.round(cand.neg * 100) / 100, exactBonus: cand.exactBonus, facetScores };
    }
    return item;
  });
}
function runBuiltInBench() {
  const idx = loadBinaryIndex();
  const sampleQueries = ['WebGPU brush rendering', '웹툰 캔버스', 'Playwright accessibility', 'PostgreSQL'];
  for (const q of sampleQueries) route(q, { topK: 3 });
  const timesUs = [];
  for (let iter = 0; iter < 80; iter += 1) {
    for (const q of sampleQueries) {
      const t0 = process.hrtime.bigint();
      route(q, { topK: 3 });
      timesUs.push(Number(process.hrtime.bigint() - t0) / 1000);
    }
  }
  timesUs.sort((a, b) => a - b);
  console.log(JSON.stringify({
    engine: 'skill-router v3.0 (SKR3 Binary CSR + BM25F+ + Cross-Lingual Bigram + Concave Submodular MMR)',
    indexedSkills: idx.N,
    indexedTerms: idx.T,
    indexedPostings: idx.P,
    binaryBytes: idx.buf.length,
    inProcessRouteLatencyUs: {
      p50: Number(timesUs[Math.floor(timesUs.length * 0.5)].toFixed(1)),
      p95: Number(timesUs[Math.floor(timesUs.length * 0.95)].toFixed(1)),
      mean: Number((timesUs.reduce((a, b) => a + b, 0) / timesUs.length).toFixed(1)),
    },
  }, null, 2));
}
function main() {
  const [command, query, ...rest] = process.argv.slice(2);
  if (command === 'build' && query === undefined) {
    const idx = buildIndex();
    console.log(JSON.stringify({ indexedSkills: idx.N }));
    return;
  }
  if (command === 'bench' && query === undefined) { runBuiltInBench(); return; }
  if (command === 'route' && query && rest.length === 0) {
    console.log(JSON.stringify(route(query)));
    return;
  }
  console.error('Usage: node skill-router.cjs route "<query>" | build | bench');
  process.exitCode = 2;
}
if (require.main === module) {
  try { main(); }
  catch { console.error('Could not build or read the local skill index safely.'); process.exitCode = 1; }
}
module.exports = { buildIndex, loadBinaryIndex, route, analyzeQueryFacets };
