'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {
  MODIFIER_ANCHORS, STOP_WORDS, KO_SUFFIXES, KO_CONCEPT_MAP,
  QUERY_NEGATION_PATTERNS, NON_NEGATED_NOUNS, RAW_WORD_RE,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const { extractTrigrams } = require(path.join(__dirname, 'skill-router-indexer.cjs'));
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
  if (tok.endsWith('ies') && n > 5) return tok.slice(0, -3) + 'y';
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
      if (a !== b && a.length >= 2 && b.length >= 2 && !a.includes('-') && !b.includes('-')) bump(a + '_' + b, 0.95);
    }
  }
  return tf;
}
function expandConceptTokens(rawWord) {
  const { primary, sub } = decomposeWord(rawWord);
  const anchor = primary[0] || sub[0];
  if (!anchor) return null;
  const anchorLow = anchor.toLowerCase();
  const rawLow = rawWord.toLowerCase();
  const tokenWeights = new Map();
  const addTok = (t, w) => {
    if (!t || t.length < 2 || STOP_WORDS.has(t) || /^\d+$/.test(t)) return;
    if ((tokenWeights.get(t) || 0) < w) tokenWeights.set(t, w);
  };
  for (let j = 0; j < primary.length; j += 1) addTok(primary[j], 1.0);
  for (let j = 0; j < sub.length; j += 1) addTok(sub[j], 0.86);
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
  return { anchor, anchorLow, tokenWeights, canonicalEnHead };
}
function extractQueryNegations(query) {
  let cleanedQuery = query;
  const negTokenWeights = new Map();
  const negRoots = new Set();
  for (let p = 0; p < QUERY_NEGATION_PATTERNS.length; p += 1) {
    const rx = new RegExp(QUERY_NEGATION_PATTERNS[p].source, QUERY_NEGATION_PATTERNS[p].flags);
    cleanedQuery = cleanedQuery.replace(rx, (full, g1, g2) => {
      const targets = [];
      if (typeof g1 === 'string' && g1) targets.push(g1);
      if (typeof g2 === 'string' && g2) targets.push(g2);
      let keptAny = false;
      for (let i = 0; i < targets.length; i += 1) {
        const rawT = targets[i].trim();
        const lowT = rawT.toLowerCase();
        const stemT = /[가-힣]/.test(lowT) ? stemKorean(lowT) : (lightEnglishStem(lowT) || lowT);
        if (STOP_WORDS.has(lowT) || STOP_WORDS.has(stemT) || NON_NEGATED_NOUNS.has(lowT) || NON_NEGATED_NOUNS.has(stemT)) continue;
        const expanded = expandConceptTokens(rawT);
        if (!expanded) continue;
        keptAny = true;
        negRoots.add(stemT);
        for (const [tok, w] of expanded.tokenWeights.entries()) {
          if (!tok.includes('_') && tok.length >= 3) {
            if ((negTokenWeights.get(tok) || 0) < w) negTokenWeights.set(tok, w);
            if (w >= 0.88 && /^[a-z0-9-]+$/.test(tok)) negRoots.add(tok);
          }
        }
      }
      return keptAny ? ' ' : full;
    });
  }
  return { cleanedQuery, negTokenWeights, negRoots };
}
function analyzeQueryFacets(query, extraContextTokens = null) {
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
        facets.push({ label: 'tam-sam-som', isBigram: false, isModifier: false, isContext: false, tokens: [['tam_sam', 1.05], ['tam', 0.92], ['sam', 0.85], ['som', 0.85]] });
        seqForBigrams.push('tam');
      }
      continue;
    }
    const expanded = expandConceptTokens(raw);
    if (!expanded || seenPrimary.has(expanded.anchor)) continue;
    seenPrimary.add(expanded.anchor);
    const isModifier = MODIFIER_ANCHORS.has(expanded.anchorLow);
    const modScale = isModifier ? 0.38 : 1.0;
    const scaledTokens = [];
    for (const [tok, w] of expanded.tokenWeights.entries()) scaledTokens.push([tok, w * modScale]);
    if (scaledTokens.length > 0) {
      facets.push({ label: expanded.anchor, isBigram: false, isModifier, isContext: false, tokens: scaledTokens });
      if (expanded.canonicalEnHead) seqForBigrams.push(expanded.canonicalEnHead);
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
    const bg = a + '_' + b;
    if (a !== b && !seenBigrams.has(bg)) {
      seenBigrams.add(bg);
      facets.push({ label: bg, isBigram: true, isModifier: false, isContext: false, tokens: [[bg, 1.24]] });
    }
  }
  if (extraContextTokens && extraContextTokens.length > 0) {
    facets.push({ label: '@files', isBigram: false, isModifier: true, isContext: true, tokens: extraContextTokens });
  }
  return facets;
}
function osaDistanceBounded(a, b, maxDist) {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  const dp0 = new Uint8Array(lb + 1);
  const dp1 = new Uint8Array(lb + 1);
  const dp2 = new Uint8Array(lb + 1);
  for (let j = 0; j <= lb; j += 1) dp1[j] = j;
  for (let i = 1; i <= la; i += 1) {
    dp2[0] = i;
    let rowMin = dp2[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let val = Math.min(dp1[j] + 1, dp2[j - 1] + 1, dp1[j - 1] + cost);
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb && dp0[j - 2] + 1 < val) {
        val = dp0[j - 2] + 1;
      }
      dp2[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    dp0.set(dp1);
    dp1.set(dp2);
  }
  return dp1[lb];
}
const fuzzyHitsScratch = new Uint8Array(65536);
const fuzzyTouchedScratch = [];
function binarySearchU32(arr, len, target) {
  let left = 0;
  let right = len - 1;
  while (left <= right) {
    const mid = (left + right) >>> 1;
    const v = arr[mid];
    if (v < target) left = mid + 1;
    else if (v > target) right = mid - 1;
    else return mid;
  }
  return -1;
}
function fuzzyRecoverTerm(idx, tok) {
  if (!idx || idx.V === 0 || tok.length < 4 || tok.length > 24 || tok.includes('_') || tok.includes('-')) return null;
  const tris = extractTrigrams(tok);
  if (tris.length < 3) return null;
  for (let i = 0; i < tris.length; i += 1) {
    const gIdx = binarySearchU32(idx.triHash, idx.G, tris[i]);
    if (gIdx < 0) continue;
    const pStart = idx.triStart[gIdx];
    const pEnd = idx.triStart[gIdx + 1];
    if (pEnd - pStart > 700) continue;
    for (let p = pStart; p < pEnd; p += 1) {
      const vId = idx.triVocabId[p];
      if (fuzzyHitsScratch[vId] === 0) fuzzyTouchedScratch.push(vId);
      if (fuzzyHitsScratch[vId] < 255) fuzzyHitsScratch[vId] += 1;
    }
  }
  let bestVId = -1;
  let bestRank = -1;
  let bestDist = 99;
  let bestDice = 0;
  let bestWord = '';
  for (let i = 0; i < fuzzyTouchedScratch.length; i += 1) {
    const vId = fuzzyTouchedScratch[i];
    const hits = fuzzyHitsScratch[vId];
    fuzzyHitsScratch[vId] = 0;
    if (hits < 2) continue;
    const dice = (2 * hits) / (tris.length + idx.vocabTriCnt[vId]);
    if (dice < 0.40) continue;
    const sStart = idx.offVocabArena + idx.vocabStrOff[vId];
    const sEnd = idx.offVocabArena + idx.vocabStrOff[vId + 1];
    if (Math.abs((sEnd - sStart) - tok.length) > 6) continue;
    const cand = idx.buf.toString('utf8', sStart, sEnd);
    const minLen = Math.min(cand.length, tok.length);
    const maxDist = minLen <= 5 ? 1 : (minLen <= 11 ? 2 : 3);
    if (Math.abs(cand.length - tok.length) > maxDist) continue;
    const dist = osaDistanceBounded(tok, cand, maxDist);
    if (dist > maxDist) continue;
    const idfBonus = idx.termIdfQ[idx.vocabTermIdx[vId]] / 25000;
    const rank = (maxDist + 1 - dist) * 2.2 + dice + idfBonus;
    if (rank > bestRank) {
      bestRank = rank; bestVId = vId; bestDist = dist; bestDice = dice; bestWord = cand;
    }
  }
  fuzzyTouchedScratch.length = 0;
  if (bestVId < 0) return null;
  const discount = Math.max(0.68, (0.95 - 0.08 * bestDist) * (0.68 + 0.32 * bestDice));
  return { termIdx: idx.vocabTermIdx[bestVId], discount, word: bestWord };
}
function readCapsuleOnDemand(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(8192);
    const bytes = fs.readSync(fd, buf, 0, 8192, 0);
    fs.closeSync(fd);
    let body = buf.toString('utf8', 0, bytes);
    if (body.startsWith('---')) {
      const end = body.indexOf('\n---', 3);
      if (end > 0) body = body.slice(end + 4);
    }
    const lines = body.split(/\r?\n/);
    const work = [];
    const gate = [];
    const fallback = [];
    let kind = 'other';
    for (let i = 0; i < lines.length; i += 1) {
      const t = lines[i].trim();
      const hm = t.match(/^#{1,3}\s+(.+)$/);
      if (hm) {
        const h = hm[1].toLowerCase();
        if (/when\s+to\s+use|trigger|overview|intro|about|언제|개요/.test(h)) kind = 'skip';
        else if (/gate|verif|gotcha|constraint|pitfall|anti-pattern|check|검증|주의|금지/.test(h)) kind = 'gate';
        else if (/workflow|step|phase|rule|usage|command|how|절차|단계|규칙|실행/.test(h)) kind = 'work';
        else kind = 'other';
        continue;
      }
      if (/^(?:[-*]|\d+\.)\s+/.test(t)) {
        const clean = t.replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').slice(0, 86);
        if (clean.length < 12) continue;
        if (kind === 'work' && work.length < 2) work.push(clean);
        else if (kind === 'gate' && gate.length < 2) gate.push(clean);
        else if (kind !== 'skip' && fallback.length < 3) fallback.push(clean);
      }
    }
    const combined = [...work, ...gate.slice(0, 3 - work.length)];
    return (combined.length > 0 ? combined : fallback).slice(0, 3).join(' | ').slice(0, 240);
  } catch { return ''; }
}
module.exports = {
  hash64, popcount32, lightEnglishStem, stemKorean, decomposeWord,
  tokenizeDocumentZone, expandConceptTokens, extractQueryNegations,
  analyzeQueryFacets, fuzzyRecoverTerm, readCapsuleOnDemand,
};
