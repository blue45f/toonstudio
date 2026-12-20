'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {
  MODIFIER_ANCHORS, STOP_WORDS, KO_SUFFIXES, TOPIC_CONTAINER_NOUNS, KO_CONCEPT_MAP,
  NEGATION_FAST_GUARD_RE, QUERY_NEGATION_PATTERNS, NON_NEGATED_NOUNS, RAW_WORD_RE,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const { detectQueryDiagnostics, sanitizeCodeSnippetNoise, extractInlinePromptSignals } = require(path.join(__dirname, 'skill-router-diag.cjs'));
const { extractTrigrams } = require(path.join(__dirname, 'skill-router-indexer.cjs'));
const {
  hasCompatJamo, hangulToQwerty, qwertyToHangul,
  createKoreanJamoMatcher, isPureChoseongToken, createChoseongMatcher,
} = require(path.join(__dirname, 'skill-router-ime.cjs'));
const KO_CONCEPT_BY_KEY = new Map(KO_CONCEPT_MAP);
const SORTED_KO_ANCHORS = KO_CONCEPT_MAP
  .map((r) => r[0])
  .filter((k) => k.length >= 2 && /^[가-힣]+$/.test(k))
  .sort((a, b) => b.length - a.length || (a < b ? -1 : (a > b ? 1 : 0)));
const KO_ANCHORS_BY_CHAR = new Map();
for (let i = 0; i < SORTED_KO_ANCHORS.length; i += 1) {
  const anc = SORTED_KO_ANCHORS[i];
  const ch = anc.charCodeAt(0);
  let list = KO_ANCHORS_BY_CHAR.get(ch);
  if (!list) { list = []; KO_ANCHORS_BY_CHAR.set(ch, list); }
  list.push(anc);
}
const KO_SUBSTR3_BY_CHAR = new Map();
for (let i = 0; i < KO_CONCEPT_MAP.length; i += 1) {
  const [ko, enList] = KO_CONCEPT_MAP[i];
  if (ko.length >= 3 && /^[가-힣]+$/.test(ko)) {
    const ch = ko.charCodeAt(0);
    let list = KO_SUBSTR3_BY_CHAR.get(ch);
    if (!list) { list = []; KO_SUBSTR3_BY_CHAR.set(ch, list); }
    list.push([ko, enList]);
  }
}
const matchKoreanJamoFuzzy = createKoreanJamoMatcher(SORTED_KO_ANCHORS);
const matchKoreanChoseong = createChoseongMatcher(SORTED_KO_ANCHORS);
const TECH_ACRONYM_RE = /^(?:[A-Z]{2,10}[0-9]{0,2}|[A-Z][a-z]+[A-Z][A-Za-z0-9]*)$/;
const BOUNDARY_PREP_RE = /^(?:in|for|on|to|with|using|via|when|while|across|from|by|that|so|because|during|into|at|as)$/i;
const KO_CLAUSE_CONNECTOR_END_RE = /(?:하고|해서|하며|짜고|만들고|끝내고|마치고|올리고|돌리고|고치고|잡고|니까|지만|는데|면서|거나|뒤에|다음|에서|으로)$/;
const MULTI_WORD_TECH_SUFFIX_RE = /^(?:js|ts|cli|orm|ui|css|sdk|api|gl|gpu)$/i;

function isTechAcronym(rawWord) {
  return rawWord.length >= 3 && rawWord.length <= 14 && TECH_ACRONYM_RE.test(rawWord);
}
function splitMixedScriptGlue(str) {
  if (!str) return '';
  return str
    .replace(/([A-Za-z0-9.+_-]{2,})([가-힣ㄱ-ㅎ]{1,})/g, '$1 $2')
    .replace(/([가-힣ㄱ-ㅎ]{2,})([A-Za-z0-9]{2,})/g, '$1 $2');
}
function hash64(str) {
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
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
function resolveResidualSpan(rawSpan) {
  const span = stemKorean(rawSpan);
  if (!span || span.length < 3 || STOP_WORDS.has(span)) return [];
  if (KO_CONCEPT_BY_KEY.has(span)) return [{ word: span, jamoFrom: null, discount: 1.0 }];
  const direct = matchKoreanJamoFuzzy(span);
  if (direct) return [{ word: direct.word, jamoFrom: span, discount: direct.discount }];
  if (span.length >= 6 && span.length <= 16) {
    for (let k = 3; k <= span.length - 3; k += 1) {
      const leftRaw = span.slice(0, k), rightRaw = span.slice(k);
      const leftHit = KO_CONCEPT_BY_KEY.has(leftRaw)
        ? { word: leftRaw, jamoFrom: null, discount: 1.0 }
        : (() => { const j = matchKoreanJamoFuzzy(leftRaw); return j ? { word: j.word, jamoFrom: leftRaw, discount: j.discount } : null; })();
      if (!leftHit) continue;
      const rightHit = KO_CONCEPT_BY_KEY.has(rightRaw)
        ? { word: rightRaw, jamoFrom: null, discount: 1.0 }
        : (() => { const j = matchKoreanJamoFuzzy(rightRaw); return j ? { word: j.word, jamoFrom: rightRaw, discount: j.discount } : null; })();
      if (rightHit) return [leftHit, rightHit];
    }
  }
  return [];
}
function segmentKoreanCompoundRich(text) {
  if (text.length < 4 || !/^[가-힣]+$/.test(text) || KO_CONCEPT_BY_KEY.has(text)) return null;
  const items = [];
  let pos = 0, coveredChars = 0, resStart = -1;
  while (pos < text.length) {
    let matched = null;
    const bucket = KO_ANCHORS_BY_CHAR.get(text.charCodeAt(pos));
    if (bucket) {
      const rem = text.length - pos;
      for (let i = 0; i < bucket.length; i += 1) {
        const cand = bucket[i];
        if (cand.length <= rem && text.startsWith(cand, pos)) { matched = cand; break; }
      }
    }
    if (matched) {
      if (resStart >= 0) {
        const recovered = resolveResidualSpan(text.slice(resStart, pos));
        for (let r = 0; r < recovered.length; r += 1) { items.push(recovered[r]); coveredChars += recovered[r].word.length; }
        resStart = -1;
      }
      items.push({ word: matched, jamoFrom: null, discount: 1.0 });
      coveredChars += matched.length;
      pos += matched.length;
    } else {
      if (resStart < 0) resStart = pos;
      pos += 1;
    }
  }
  if (resStart >= 0 && pos - resStart >= 3) {
    const recovered = resolveResidualSpan(text.slice(resStart, pos));
    for (let r = 0; r < recovered.length; r += 1) { items.push(recovered[r]); coveredChars += recovered[r].word.length; }
  }
  return (items.length >= 2 && coveredChars >= Math.min(4, text.length)) ? items : null;
}
function segmentKoreanCompound(text) {
  const rich = segmentKoreanCompoundRich(text);
  return rich ? rich.map((x) => x.word) : null;
}
const VALID_2CHAR_IME = new Set(['ts', 'js', 'ui', 'ux', 'db', 'ai', 'qa', 'ci', 'gl', 'vr']);
function isAllowedCompatQwerty(raw, qw) {
  if (!qw || !/^[a-z][a-z0-9_-]{1,28}$/.test(qw) || STOP_WORDS.has(qw)) return false;
  if (/^[ㄱ-ㅎ]{2}$/.test(raw) && !VALID_2CHAR_IME.has(qw)) return false;
  return true;
}
function tryDecodeImeTarget(rawToken) {
  if (!rawToken || rawToken.length < 2) return null;
  if (isPureChoseongToken(rawToken)) {
    const csHit = matchKoreanChoseong(rawToken);
    if (csHit) return { word: csHit, kind: 'ime' };
  }
  if (hasCompatJamo(rawToken)) {
    const qw = hangulToQwerty(rawToken);
    return isAllowedCompatQwerty(rawToken, qw) ? { word: qw, kind: 'ime' } : null;
  }
  if (/^[A-Za-z]{4,28}$/.test(rawToken)) {
    const ko = qwertyToHangul(rawToken);
    if (ko && /^[가-힣]{2,}$/.test(ko)) {
      const koStem = stemKorean(ko);
      if (KO_CONCEPT_BY_KEY.has(koStem) || KO_CONCEPT_BY_KEY.has(ko) || segmentKoreanCompound(koStem)) return { word: koStem, kind: 'ime' };
      if (koStem.length >= 3) {
        const jamoChain = matchKoreanJamoFuzzy(koStem);
        if (jamoChain && jamoChain.dist === 1) return { word: jamoChain.word, kind: 'ime' };
      }
    }
    return null;
  }
  if (/^[가-힣]{2,14}$/.test(rawToken)) {
    const koStem = stemKorean(rawToken);
    if (!STOP_WORDS.has(koStem) && !NON_NEGATED_NOUNS.has(koStem) && !KO_CONCEPT_BY_KEY.has(koStem)) {
      const jamoHit = matchKoreanJamoFuzzy(koStem);
      if (jamoHit) return { word: jamoHit.word, kind: 'jamo' };
    }
  }
  return null;
}
function decomposeWord(rawWord) {
  const primary = [], sub = [];
  if (/[가-힣]/.test(rawWord) && !hasCompatJamo(rawWord)) {
    const stemmed = stemKorean(rawWord);
    if (!STOP_WORDS.has(stemmed) && stemmed.length >= 2) primary.push(stemmed);
    if (stemmed !== rawWord && !STOP_WORDS.has(rawWord)) sub.push(rawWord);
    if (stemmed.length >= 4) {
      const p2 = stemmed.slice(0, 2), s2 = stemmed.slice(-2);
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
    for (let j = 0; j < primary.length; j += 1) { bump(primary[j], 1.0); if (includeBigrams) seq.push(primary[j]); }
    for (let j = 0; j < sub.length; j += 1) { bump(sub[j], 0.7); if (includeBigrams && primary.length === 0 && j === 0) seq.push(sub[j]); }
  }
  if (includeBigrams) {
    for (let i = 0; i + 1 < seq.length; i += 1) {
      const a = lightEnglishStem(seq[i]) || seq[i], b = lightEnglishStem(seq[i + 1]) || seq[i + 1];
      if (a !== b && a.length >= 2 && b.length >= 2 && !a.includes('-') && !b.includes('-')) bump(a + '_' + b, 0.95);
    }
  }
  return tf;
}
function expandConceptTokens(rawWord) {
  const { primary, sub } = decomposeWord(rawWord);
  const anchor = primary[0] || sub[0];
  if (!anchor) return null;
  const anchorLow = anchor.toLowerCase(), rawLow = rawWord.toLowerCase();
  const tokenWeights = new Map();
  const addTok = (t, w) => {
    if (!t || t.length < 2 || STOP_WORDS.has(t) || /^\d+$/.test(t)) return;
    if ((tokenWeights.get(t) || 0) < w) tokenWeights.set(t, w);
  };
  const acronymScale = isTechAcronym(rawWord) ? 1.12 : 1.0;
  for (let j = 0; j < primary.length; j += 1) addTok(primary[j], 1.0 * acronymScale);
  for (let j = 0; j < sub.length; j += 1) addTok(sub[j], 0.86 * acronymScale);
  let canonicalEnHead = null;
  const exactList = KO_CONCEPT_BY_KEY.get(anchorLow) || KO_CONCEPT_BY_KEY.get(rawLow);
  if (exactList) {
    const head = exactList[0].split('_')[0];
    canonicalEnHead = lightEnglishStem(head) || head;
    for (let e = 0; e < exactList.length; e += 1) {
      const w = (e === 0 ? 0.96 : 0.92) / Math.sqrt(1 + e * 0.35);
      addTok(exactList[e], w);
      const st = lightEnglishStem(exactList[e]);
      if (st) addTok(st, w * 0.95);
    }
  } else if (/[가-힣]/.test(anchorLow) && anchorLow.length >= 3) {
    const limit = anchorLow.length - 3;
    for (let pos = 0; pos <= limit; pos += 1) {
      const bucket = KO_SUBSTR3_BY_CHAR.get(anchorLow.charCodeAt(pos));
      if (!bucket) continue;
      const rem = anchorLow.length - pos;
      for (let b = 0; b < bucket.length; b += 1) {
        const [ko, enList] = bucket[b];
        if (ko.length <= rem && anchorLow.startsWith(ko, pos)) {
          if (!canonicalEnHead && enList.length > 0) {
            const head = enList[0].split('_')[0];
            canonicalEnHead = lightEnglishStem(head) || head;
          }
          for (let e = 0; e < enList.length; e += 1) {
            const w = 0.72 / Math.sqrt(1 + e * 0.35);
            addTok(enList[e], w);
            const st = lightEnglishStem(enList[e]);
            if (st) addTok(st, w * 0.95);
          }
        }
      }
    }
  }
  return { anchor, anchorLow, tokenWeights, canonicalEnHead };
}
function ingestNegatedPhraseList(phrase, ingestTarget) {
  const chunks = phrase.split(/\s*(?:,|\band\b|\bor\b|\bnor\b)\s*/i);
  let anyHit = false;
  const trailingWords = [];
  for (let c = 0; c < chunks.length; c += 1) {
    const words = chunks[c].trim().split(/\s+/).filter(Boolean);
    let stopped = false;
    for (let w = 0; w < words.length; w += 1) {
      const isSecondWordOfName = w === 1
        && ((/^[A-Z]/.test(words[0]) && /^[A-Z]/.test(words[1])) || MULTI_WORD_TECH_SUFFIX_RE.test(words[1]));
      const allowNeg = !stopped && !BOUNDARY_PREP_RE.test(words[w]) && (w === 0 || isSecondWordOfName);
      if (allowNeg && ingestTarget(words[w])) anyHit = true;
      else { stopped = true; trailingWords.push(words[w]); }
    }
  }
  return { anyHit, remainder: trailingWords.length > 0 ? ' ' + trailingWords.join(' ') : ' ' };
}
function isTopicOrClauseBoundaryToken(rawTok) {
  if (!rawTok || KO_CLAUSE_CONNECTOR_END_RE.test(rawTok)) return true;
  const decoded = tryDecodeImeTarget(rawTok);
  const eff = (decoded ? decoded.word : rawTok).toLowerCase();
  const st = /[가-힣]/.test(eff) ? stemKorean(eff) : (lightEnglishStem(eff) || eff);
  if (STOP_WORDS.has(eff) || STOP_WORDS.has(st) || MODIFIER_ANCHORS.has(st)
    || TOPIC_CONTAINER_NOUNS.has(eff) || TOPIC_CONTAINER_NOUNS.has(st)) {
    return true;
  }
  if (/[가-힣]/.test(st)) {
    for (const tn of TOPIC_CONTAINER_NOUNS) {
      if (tn.length >= 2 && /[가-힣]/.test(tn) && st.includes(tn)) return true;
    }
  }
  return false;
}
function extractQueryNegations(query) {
  let cleanedQuery = splitMixedScriptGlue(query);
  const negTokenWeights = new Map();
  const negRoots = new Set();
  const negatedLabels = [];
  const imeNegRecovered = [];
  const fuzzyNegRecovered = [];
  if (!NEGATION_FAST_GUARD_RE.test(cleanedQuery)) {
    return { cleanedQuery, negTokenWeights, negRoots, negatedLabels, imeNegRecovered, fuzzyNegRecovered };
  }
  const ingestTarget = (rawT) => {
    const trimmed = rawT.trim();
    if (!trimmed || trimmed.length < 2) return false;
    const decoded = tryDecodeImeTarget(trimmed);
    const effectiveRaw = decoded ? decoded.word : trimmed;
    const lowT = effectiveRaw.toLowerCase();
    const stemT = /[가-힣]/.test(lowT) ? stemKorean(lowT) : (lightEnglishStem(lowT) || lowT);
    if (STOP_WORDS.has(lowT) || STOP_WORDS.has(stemT) || MODIFIER_ANCHORS.has(stemT) || NON_NEGATED_NOUNS.has(lowT) || NON_NEGATED_NOUNS.has(stemT)) return false;
    const expanded = expandConceptTokens(effectiveRaw);
    if (!expanded) return false;
    if (decoded) {
      if (decoded.kind === 'ime') imeNegRecovered.push([trimmed, decoded.word]);
      else fuzzyNegRecovered.push([trimmed, decoded.word]);
    }
    if (!negatedLabels.includes(stemT)) negatedLabels.push(stemT);
    negRoots.add(stemT);
    for (const [tok, w] of expanded.tokenWeights.entries()) {
      if (!tok.includes('_') && tok.length >= 2) {
        if ((negTokenWeights.get(tok) || 0) < w) negTokenWeights.set(tok, w);
        if (w >= 0.85 && tok.length >= 3 && /^[a-z0-9-]+$/.test(tok)) negRoots.add(tok);
      }
    }
    return true;
  };
  cleanedQuery = cleanedQuery.replace(
    /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*에서\s+((?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s+(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})){0,2})\s*(?:으로|로)\s*(마이그레이션|전환|이전|교체|포팅|이관|바꿔|갈아타)/g,
    (full, src, dst, verb) => (ingestTarget(src) ? ` ${dst} ${verb}` : full)
  );
  cleanedQuery = cleanedQuery.replace(
    /\breplace\s+([A-Za-z0-9_.-]{2,22}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,22}|\s+[A-Za-z0-9_.-]{2,22})*)\s+with\b/gi,
    (full, src) => (ingestNegatedPhraseList(src, ingestTarget).anyHit ? ' with' : full)
  );
  cleanedQuery = cleanedQuery.replace(
    /\b(?:drop|ditch|avoid|remove)\s+([A-Za-z0-9_.-]{2,22}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,22}|\s+[A-Za-z0-9_.-]{2,22})*)\s+in\s+favor\s+of\b/gi,
    (full, src) => (ingestNegatedPhraseList(src, ingestTarget).anyHit ? ' ' : full)
  );
  cleanedQuery = cleanedQuery.replace(
    /\b(migrate|migrating|migration|switch|switching|move|moving|port|porting)\s+(?:away\s+)?from\s+([A-Za-z0-9_.-]{2,22}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,22}|\s+[A-Za-z0-9_.-]{2,22})*)\s+to\b/gi,
    (full, verb, src) => (ingestNegatedPhraseList(src, ingestTarget).anyHit ? ` ${verb} to` : full)
  );
  cleanedQuery = cleanedQuery.replace(
    /\b(?:without|excluding|except|exclude|instead\s+of|rather\s+than)\s+([A-Za-z0-9_.-]{2,22}(?:\s+[A-Za-z0-9_.-]{2,22})?(?:\s*(?:,|\bor\b|\band\b|\bnor\b)\s*[A-Za-z0-9_.-]{2,22}(?:\s+[A-Za-z0-9_.-]{2,22})?)*)/gi,
    (full, listStr) => {
      const { anyHit, remainder } = ingestNegatedPhraseList(listStr, ingestTarget);
      return anyHit ? remainder : full;
    }
  );
  // English temporal deferral clauses ("skip Playwright E2E tests for now", "defer Blender 3D rigging until later", "hold off on X")
  const ingestDeferredSpan = (spanStr) => {
    const toks = String(spanStr || '').split(/[\s,&]+/).filter(Boolean);
    let hit = false;
    for (let i = 0; i < toks.length; i += 1) {
      if (!BOUNDARY_PREP_RE.test(toks[i]) && !/^(?:and|or|nor)$/i.test(toks[i]) && ingestTarget(toks[i])) hit = true;
    }
    return hit;
  };
  cleanedQuery = cleanedQuery.replace(
    /\b(?:skip|defer|postpone|delay|shelve)\s+([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+[A-Za-z0-9_.-]{2,24}){0,5}?)\s+(?:for\s+now|until\s+later|for\s+later|for\s+the\s+moment)(?:\s*(?:,|\band\b))?/gi,
    (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
  );
  cleanedQuery = cleanedQuery.replace(
    /\b(?:hold\s+off\s+on|put\s+off)\s+([A-Za-z0-9_.-]{2,24}(?:\s+[A-Za-z0-9_.-]{2,24}){0,3}?)(?=\s+(?:for\s+now|until\s+later|and\b|while\b|then\b|to\b|first\b)|[,.;]|$)/gi,
    (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
  );
  // Korean temporal deferral clauses ("배포랑 플레이라이트 E2E 테스트는 나중에 하고", "3D 블렌더 리깅은 보류하고", "윤문은 이따가 하고")
  cleanedQuery = cleanedQuery.replace(
    /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|\s+)){0,5}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|이|가|도|을|를)?\s*(?:일단\s*)?(?:(?:나중에|이따가|다음에|추후에)(?:\s*(?:하고|하자|진행하고|처리하고|살펴보고|적용하고|추가하고|돌리고))?|뒤로\s*미루고|미뤄\s*두고|미루고|보류하고|제쳐\s*두고|제쳐두고|건너뛰고)/g,
    (full, phraseGroup) => {
      const rawToks = String(phraseGroup || '').trim().split(/[\s,]+/).filter(Boolean);
      if (rawToks.length === 0) return full;
      const cleanTok = (w) => w.replace(/(?:이랑|랑|과|와|이나|나)$/, '') || w;
      if (!ingestTarget(cleanTok(rawToks[rawToks.length - 1]))) return full;
      let firstDefIdx = rawToks.length - 1;
      for (let k = rawToks.length - 2; k >= 0; k -= 1) {
        const tok = rawToks[k];
        if (tok === '및') { firstDefIdx = k; continue; }
        if (isTopicOrClauseBoundaryToken(tok)) break;
        if (ingestTarget(cleanTok(tok))) firstDefIdx = k;
        else break;
      }
      const keptPrefix = rawToks.slice(0, firstDefIdx);
      return keptPrefix.length > 0 ? ' ' + keptPrefix.join(' ') + ' ' : ' ';
    }
  );
  cleanedQuery = cleanedQuery.replace(
    /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|이나|나|과|와|이랑|랑|\s+및\s+)([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*(?:은|는|을|를|이|가)?\s*(?:(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*말(?:고|아줘|아|며)?|(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*마(?:세요|요)?|안\s*쓰(?:고|며)|하지\s*말(?:고|아줘|아|며)?|말고(?!삐|리)|제외하(?:고|여|줘)?|빼(?:고|줘|서)|생략하(?:고|여|줘)?|없이(?=\s|$)|대신(?:에)?(?=\s|$)|보다(?:는)?(?=\s|$))/g,
    (full, a, b) => ((ingestTarget(a) | ingestTarget(b)) ? ' ' : full)
  );
  // Bounded right-to-left 1-to-3 token Korean noun-phrase negation (preserves topic/container & prior-clause prefixes)
  const koPhraseNegRe = QUERY_NEGATION_PATTERNS[0];
  koPhraseNegRe.lastIndex = 0;
  cleanedQuery = cleanedQuery.replace(koPhraseNegRe, (full, phraseGroup) => {
    const toks = String(phraseGroup || '').trim().split(/\s+/).filter(Boolean);
    if (toks.length === 0) return full;
    if (!ingestTarget(toks[toks.length - 1])) return full;
    let firstNegIdx = toks.length - 1;
    for (let k = toks.length - 2; k >= 0; k -= 1) {
      if (isTopicOrClauseBoundaryToken(toks[k])) break;
      if (ingestTarget(toks[k])) firstNegIdx = k;
      else break;
    }
    const keptPrefix = toks.slice(0, firstNegIdx);
    return keptPrefix.length > 0 ? ' ' + keptPrefix.join(' ') + ' ' : ' ';
  });
  return { cleanedQuery, negTokenWeights, negRoots, negatedLabels, imeNegRecovered, fuzzyNegRecovered };
}
const KO_PURE_PARTICLES = new Set([
  '으로부터', '에서는', '에서도', '으로는', '이랑은', '에게서', '처럼은', '으로', '에서', '에게',
  '까지', '부터', '처럼', '이랑', '이나', '에는', '에도', '만을', '만은', '이고', '이며', '보다', '보다는', '없이',
]);
function analyzeQueryFacets(query, extraContextTokens = null, diagTokens = null, hasCodeAst = false) {
  const sanitizedInput = hasCodeAst ? sanitizeCodeSnippetNoise(query, true) : query;
  const normalizedQuery = splitMixedScriptGlue(sanitizedInput)
    .replace(/\bType\s+['"`]?[A-Za-z0-9_|<>\[\]\s]+['"`]?\s+is\s+not\s+assignable\s+to\s+(?:parameter\s+of\s+)?type\s+['"`]?[A-Za-z0-9_|<>\[\]]+['"`]?/gi, 'typescript typecheck')
    .replace(/\bserver\s+rendered\s+HTML\s+didn'?t\s+match\s+the\s+client\b/gi, 'ssr mismatch')
    .replace(/\bserver\s+rendered\s+HTML\b/gi, 'ssr')
    .replace(/\btam[\s,/-]+sam[\s,/-]+som\b/gi, 'tamsamsom');
  const facets = [];
  const rawMatches = normalizedQuery.match(RAW_WORD_RE) || [];
  const expandedInputs = [];
  for (let i = 0; i < rawMatches.length; i += 1) {
    const raw = rawMatches[i];
    if (KO_PURE_PARTICLES.has(raw)) continue;
    if (isPureChoseongToken(raw)) {
      const csHit = matchKoreanChoseong(raw);
      if (csHit) { expandedInputs.push({ word: csHit, imeFrom: raw, jamoFrom: null, discount: 0.94 }); continue; }
    }
    if (hasCompatJamo(raw)) {
      const qw = hangulToQwerty(raw);
      if (isAllowedCompatQwerty(raw, qw)) expandedInputs.push({ word: qw, imeFrom: raw, jamoFrom: null, discount: 1.0 });
      continue;
    }
    if (/[가-힣]/.test(raw)) {
      const stemmed = stemKorean(raw);
      if (STOP_WORDS.has(stemmed) || KO_PURE_PARTICLES.has(stemmed)) continue;
      if (!KO_CONCEPT_BY_KEY.has(stemmed) && !MODIFIER_ANCHORS.has(stemmed)) {
        const compoundSegs = segmentKoreanCompoundRich(stemmed);
        if (compoundSegs) {
          for (let s = 0; s < compoundSegs.length; s += 1) {
            expandedInputs.push({ word: compoundSegs[s].word, imeFrom: null, jamoFrom: compoundSegs[s].jamoFrom, discount: compoundSegs[s].discount });
          }
          continue;
        }
        const jamoHit = matchKoreanJamoFuzzy(stemmed);
        if (jamoHit) { expandedInputs.push({ word: jamoHit.word, imeFrom: null, jamoFrom: stemmed, discount: jamoHit.discount }); continue; }
      }
    }
    expandedInputs.push({ word: raw, imeFrom: null, jamoFrom: null, discount: 1.0 });
  }
  const seqForBigrams = [];
  const seenPrimary = new Set();
  for (let i = 0; i < expandedInputs.length; i += 1) {
    const { word: raw, imeFrom, jamoFrom, discount } = expandedInputs[i];
    if (raw.toLowerCase() === 'tamsamsom') {
      if (!seenPrimary.has('tam_sam_som')) {
        seenPrimary.add('tam_sam_som');
        facets.push({ label: 'tam-sam-som', rawWord: raw, imeFrom: null, jamoFrom: null, canonicalHead: 'tam', isBigram: false, isModifier: false, isContext: false, tokens: [['tam_sam', 1.05], ['tam', 0.92], ['sam', 0.85], ['som', 0.85]] });
        seqForBigrams.push('tam');
      }
      continue;
    }
    const expanded = expandConceptTokens(raw);
    if (!expanded || seenPrimary.has(expanded.anchor)) continue;
    seenPrimary.add(expanded.anchor);
    const isModifier = MODIFIER_ANCHORS.has(expanded.anchorLow);
    const modScale = (isModifier ? 0.38 : 1.0) * discount;
    const scaledTokens = [];
    for (const [tok, w] of expanded.tokenWeights.entries()) scaledTokens.push([tok, w * modScale]);
    if (scaledTokens.length > 0) {
      let coalesced = false;
      if (!isModifier && expanded.canonicalEnHead && expanded.canonicalEnHead.length >= 5) {
        const head = expanded.canonicalEnHead;
        for (let f = 0; f < facets.length; f += 1) {
          if (facets[f].isModifier || facets[f].isBigram || facets[f].isContext) continue;
          if (facets[f].canonicalHead === head) {
            const existingMap = new Map(facets[f].tokens);
            for (let s = 0; s < scaledTokens.length; s += 1) {
              const [stTok, stW] = scaledTokens[s];
              if ((existingMap.get(stTok) || 0) < stW) existingMap.set(stTok, stW);
            }
            facets[f].tokens = Array.from(existingMap.entries());
            coalesced = true;
            break;
          }
        }
      }
      if (!coalesced) {
        facets.push({ label: expanded.anchor, rawWord: raw, imeFrom, jamoFrom, canonicalHead: expanded.canonicalEnHead, isBigram: false, isModifier, isContext: false, tokens: scaledTokens });
        if (expanded.canonicalEnHead) seqForBigrams.push(expanded.canonicalEnHead);
        else {
          const parts = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase()
            .split(/[^a-z0-9가-힣]+/).filter((p) => p.length >= 2 && !STOP_WORDS.has(p));
          for (let p = 0; p < parts.length; p += 1) seqForBigrams.push(lightEnglishStem(parts[p]) || stemKorean(parts[p]));
        }
      }
    }
  }
  const seenBigrams = new Set();
  for (let i = 0; i + 1 < seqForBigrams.length && facets.length < 25; i += 1) {
    const a = seqForBigrams[i], b = seqForBigrams[i + 1], bg = a + '_' + b;
    if (a !== b && !seenBigrams.has(bg)) {
      seenBigrams.add(bg);
      facets.push({ label: bg, rawWord: bg, imeFrom: null, jamoFrom: null, canonicalHead: null, isBigram: true, isModifier: false, isContext: false, tokens: [[bg, 1.24]] });
    }
  }
  if (diagTokens && diagTokens.length > 0) {
    facets.push({ label: hasCodeAst ? '@code-ast' : '@diagnostics', rawWord: hasCodeAst ? '@code-ast' : '@diagnostics', imeFrom: null, jamoFrom: null, canonicalHead: null, isBigram: false, isModifier: !hasCodeAst, isContext: !hasCodeAst, tokens: diagTokens });
  }
  if (extraContextTokens && extraContextTokens.length > 0) {
    facets.push({ label: '@context', rawWord: '@context', imeFrom: null, jamoFrom: null, canonicalHead: null, isBigram: false, isModifier: true, isContext: true, tokens: extraContextTokens });
  }
  return facets.slice(0, 30);
}
function recoverImeTokens(rawWord) {
  if (!rawWord || rawWord.length < 2) return null;
  if (/^[A-Za-z]{4,32}$/.test(rawWord)) {
    const ko = qwertyToHangul(rawWord);
    if (!ko || !/^[가-힣]{2,}$/.test(ko)) return null;
    const stemmed = stemKorean(ko);
    if (STOP_WORDS.has(stemmed)) return null;
    const segs = segmentKoreanCompoundRich(stemmed);
    if (segs) {
      const merged = new Map();
      for (let i = 0; i < segs.length; i += 1) {
        const exp = expandConceptTokens(segs[i].word);
        const sc = 0.94 * segs[i].discount;
        if (exp) for (const [t, w] of exp.tokenWeights.entries()) if ((merged.get(t) || 0) < w * sc) merged.set(t, w * sc);
      }
      return merged.size > 0 ? { decoded: segs.map((x) => x.word).join('+'), tokenWeights: merged } : null;
    }
    if (KO_CONCEPT_BY_KEY.has(stemmed) || KO_CONCEPT_BY_KEY.has(ko)) {
      const exp = expandConceptTokens(stemmed);
      if (exp) {
        const scaled = new Map();
        for (const [t, w] of exp.tokenWeights.entries()) scaled.set(t, w * 0.95);
        return { decoded: stemmed, tokenWeights: scaled };
      }
    }
    const jamoChain = stemmed.length >= 3 ? matchKoreanJamoFuzzy(stemmed) : null;
    if (jamoChain) {
      const expChain = expandConceptTokens(jamoChain.word);
      if (expChain) {
        const scaled = new Map(), sc = 0.92 * jamoChain.discount;
        for (const [t, w] of expChain.tokenWeights.entries()) scaled.set(t, w * sc);
        return { decoded: jamoChain.word, chainedVia: stemmed, tokenWeights: scaled };
      }
    }
    const expSub = expandConceptTokens(stemmed);
    if (expSub && expSub.tokenWeights.size > 1) {
      const scaled = new Map();
      for (const [t, w] of expSub.tokenWeights.entries()) scaled.set(t, w * 0.93);
      return { decoded: stemmed, tokenWeights: scaled };
    }
    return { decoded: stemmed, tokenWeights: new Map([[stemmed, 0.92]]), requireIndexedExact: true };
  }
  if (/^[가-힣]{2,14}$/.test(rawWord) && !KO_CONCEPT_BY_KEY.has(rawWord)) {
    const qw = hangulToQwerty(rawWord);
    if (qw && /^[a-z]{3,24}$/.test(qw) && !STOP_WORDS.has(qw)) return { decoded: qw, tokenWeights: new Map([[qw, 0.92]]), requireIndexedExact: true };
  }
  return null;
}
function isSingleCharDrop(shortStr, longStr) {
  if (longStr.length !== shortStr.length + 1) return false;
  let si = 0, li = 0, skipped = 0;
  while (si < shortStr.length && li < longStr.length) {
    if (shortStr.charCodeAt(si) === longStr.charCodeAt(li)) { si += 1; li += 1; }
    else { skipped += 1; if (skipped > 1) return false; li += 1; }
  }
  return true;
}
const osaDp0 = new Uint8Array(32), osaDp1 = new Uint8Array(32), osaDp2 = new Uint8Array(32);
function osaDistanceBounded(a, b, maxDist) {
  const la = a.length, lb = b.length;
  if (lb > 30 || Math.abs(la - lb) > maxDist) return maxDist + 1;
  for (let j = 0; j <= lb; j += 1) osaDp1[j] = j;
  for (let i = 1; i <= la; i += 1) {
    osaDp2[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cb = b.charCodeAt(j - 1);
      let val = Math.min(osaDp1[j] + 1, osaDp2[j - 1] + 1, osaDp1[j - 1] + (ca === cb ? 0 : 1));
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb && osaDp0[j - 2] + 1 < val) val = osaDp0[j - 2] + 1;
      osaDp2[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= lb; j += 1) { osaDp0[j] = osaDp1[j]; osaDp1[j] = osaDp2[j]; }
  }
  return osaDp1[lb];
}
const fuzzyHitsScratch = new Uint8Array(65536);
const fuzzyTouchedScratch = [];
function lookupTrigramFast(idx, targetHash) {
  const slotArr = idx.triHashSlot;
  if (slotArr) {
    const mask = idx.triHashMask;
    let s = targetHash & mask;
    while (true) {
      const gIdx = slotArr[s];
      if (gIdx < 0) return -1;
      if (idx.triHash[gIdx] === targetHash) return gIdx;
      s = (s + 1) & mask;
    }
  }
  return -1;
}
function fuzzyRecoverTerm(idx, tok) {
  if (!idx || idx.V === 0 || tok.length < 4 || tok.length > 24 || tok.includes('_') || tok.includes('-')) return null;
  const tris = extractTrigrams(tok);
  if (tris.length < 3) return null;
  for (let i = 0; i < tris.length; i += 1) {
    const gIdx = lookupTrigramFast(idx, tris[i]);
    if (gIdx < 0) continue;
    const pStart = idx.triStart[gIdx], pEnd = idx.triStart[gIdx + 1];
    if (pEnd - pStart > 700) continue;
    for (let p = pStart; p < pEnd; p += 1) {
      const vId = idx.triVocabId[p];
      if (fuzzyHitsScratch[vId] === 0) fuzzyTouchedScratch.push(vId);
      if (fuzzyHitsScratch[vId] < 255) fuzzyHitsScratch[vId] += 1;
    }
  }
  let bestVId = -1, bestRank = -1, bestDist = 99, bestDice = 0, bestWord = '';
  for (let i = 0; i < fuzzyTouchedScratch.length; i += 1) {
    const vId = fuzzyTouchedScratch[i];
    const hits = fuzzyHitsScratch[vId];
    fuzzyHitsScratch[vId] = 0;
    if (hits < 2) continue;
    const dice = (2 * hits) / (tris.length + idx.vocabTriCnt[vId]);
    if (dice < 0.40) continue;
    const sStart = idx.offVocabArena + idx.vocabStrOff[vId], sEnd = idx.offVocabArena + idx.vocabStrOff[vId + 1];
    if (Math.abs((sEnd - sStart) - tok.length) > 6) continue;
    const cand = idx.buf.toString('utf8', sStart, sEnd);
    const minLen = Math.min(cand.length, tok.length);
    const maxDist = minLen <= 5 ? 1 : (minLen <= 11 ? 2 : 3);
    if (Math.abs(cand.length - tok.length) > maxDist) continue;
    const dist = osaDistanceBounded(tok, cand, maxDist);
    if (dist > maxDist) continue;
    const idfBonus = idx.termIdfQ[idx.vocabTermIdx[vId]] / 25000;
    const dropBonus = dist === 1 && isSingleCharDrop(tok, cand) ? 0.48 : 0;
    const rank = (maxDist + 1 - dist) * 2.2 + dice + idfBonus + dropBonus;
    if (rank > bestRank) { bestRank = rank; bestVId = vId; bestDist = dist; bestDice = dice; bestWord = cand; }
  }
  fuzzyTouchedScratch.length = 0;
  if (bestVId < 0) return null;
  const discount = Math.max(0.68, (0.95 - 0.08 * bestDist) * (0.68 + 0.32 * bestDice));
  return { termIdx: idx.vocabTermIdx[bestVId], discount, word: bestWord };
}
function readCapsuleOnDemand(filePath) {
  try {
    const fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const buf = Buffer.allocUnsafe(8192);
    const bytes = fs.readSync(fd, buf, 0, 8192, 0);
    fs.closeSync(fd);
    let body = buf.toString('utf8', 0, bytes);
    if (body.startsWith('---')) {
      const end = body.indexOf('\n---', 3);
      if (end > 0) body = body.slice(end + 4);
    }
    const lines = body.split(/\r?\n/);
    const work = [], gate = [], fallback = [];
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
  hash64, popcount32, isTechAcronym, splitMixedScriptGlue, detectQueryDiagnostics,
  extractInlinePromptSignals, lightEnglishStem, stemKorean, segmentKoreanCompound,
  segmentKoreanCompoundRich, matchKoreanJamoFuzzy, matchKoreanChoseong, decomposeWord,
  tokenizeDocumentZone, expandConceptTokens, extractQueryNegations, analyzeQueryFacets,
  recoverImeTokens, fuzzyRecoverTerm, readCapsuleOnDemand,
};
