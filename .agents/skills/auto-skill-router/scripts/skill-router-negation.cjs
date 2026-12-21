'use strict';
/**
 * skill-router-negation.cjs: Bilingual Scoped Noun-Phrase Negation, Contrastive Migration/Pivot Extractor,
 * Bilingual Temporal Deferral Scope Gate, Unified Diff Deleted-Import Negation Ingestor,
 * and Defect-Prevention Polarity Guard ("<증상> 없이" / "without <symptom>").
 */
const path = require('node:path');
const {
  MODIFIER_ANCHORS, STOP_WORDS, TOPIC_CONTAINER_NOUNS,
  NEGATION_FAST_GUARD_RE, QUERY_NEGATION_PATTERNS, SYMPTOM_DEFECT_NOUNS, NON_NEGATED_NOUNS,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const BOUNDARY_PREP_RE = /^(?:in|for|on|to|with|using|via|when|while|across|from|by|that|so|because|during|into|at|as)$/i;
const KO_CLAUSE_CONNECTOR_END_RE = /(?:하고|해서|하며|짜고|만들고|끝내고|마치고|올리고|돌리고|고치고|잡고|니까|지만|는데|면서|거나|뒤에|다음|에서|으로)$/;
const MULTI_WORD_TECH_SUFFIX_RE = /^(?:js|ts|cli|orm|ui|css|sdk|api|gl|gpu)$/i;

function createNegationExtractor({
  splitMixedScriptGlue,
  tryDecodeImeTarget,
  stemKorean,
  lightEnglishStem,
  expandConceptTokens,
}) {
  function isDefectOrNonNegatedWord(rawTok) {
    if (!rawTok) return false;
    const low = rawTok.toLowerCase().replace(/^[^a-z0-9가-힣]+|[^a-z0-9가-힣]+$/g, '');
    if (!low) return false;
    const st = /[가-힣]/.test(low) ? stemKorean(low) : (lightEnglishStem(low) || low);
    return SYMPTOM_DEFECT_NOUNS.has(low) || SYMPTOM_DEFECT_NOUNS.has(st)
      || NON_NEGATED_NOUNS.has(low) || NON_NEGATED_NOUNS.has(st);
  }

  function chunkHasDefectGoalHead(words) {
    for (let i = 0; i < Math.min(4, words.length); i += 1) {
      if (BOUNDARY_PREP_RE.test(words[i])) break;
      if (isDefectOrNonNegatedWord(words[i])) return true;
    }
    return false;
  }

  function ingestNegatedPhraseList(phrase, ingestTarget, isWithoutCue = false) {
    const chunks = phrase.split(/\s*(?:,|\band\b|\bor\b|\bnor\b)\s*/i);
    let anyHit = false;
    const trailingWords = [];
    for (let c = 0; c < chunks.length; c += 1) {
      const words = chunks[c].trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;
      if (isWithoutCue && chunkHasDefectGoalHead(words)) {
        for (let w = 0; w < words.length; w += 1) trailingWords.push(words[w]);
        continue;
      }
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

  function extractQueryNegations(query, extraNegTargets = null) {
    let cleanedQuery = splitMixedScriptGlue(query);
    const negTokenWeights = new Map();
    const negRoots = new Set();
    const negatedLabels = [];
    const imeNegRecovered = [];
    const fuzzyNegRecovered = [];
    const hasExtraNeg = Array.isArray(extraNegTargets) && extraNegTargets.length > 0;
    const hasNegCue = NEGATION_FAST_GUARD_RE.test(cleanedQuery);
    if (!hasNegCue && !hasExtraNeg) {
      return { cleanedQuery, negTokenWeights, negRoots, negatedLabels, imeNegRecovered, fuzzyNegRecovered };
    }
    const ingestTarget = (rawT) => {
      const trimmed = String(rawT || '').trim();
      if (!trimmed || trimmed.length < 2) return false;
      const decoded = tryDecodeImeTarget(trimmed);
      const effectiveRaw = decoded ? decoded.word : trimmed;
      const lowT = effectiveRaw.toLowerCase();
      const stemT = /[가-힣]/.test(lowT) ? stemKorean(lowT) : (lightEnglishStem(lowT) || lowT);
      if (STOP_WORDS.has(lowT) || STOP_WORDS.has(stemT) || MODIFIER_ANCHORS.has(stemT)
        || NON_NEGATED_NOUNS.has(lowT) || NON_NEGATED_NOUNS.has(stemT)
        || SYMPTOM_DEFECT_NOUNS.has(lowT) || SYMPTOM_DEFECT_NOUNS.has(stemT)) return false;
      const expanded = expandConceptTokens(effectiveRaw);
      if (!expanded) return false;
      if (decoded) {
        if (decoded.kind === 'ime') imeNegRecovered.push([trimmed, decoded.word]);
        else fuzzyNegRecovered.push([trimmed, decoded.word]);
      }
      if (!negatedLabels.includes(stemT)) negatedLabels.push(stemT);
      negRoots.add(stemT);
      for (let i = 0; i < expanded.tokenEntries.length; i += 1) {
        const [tok, w] = expanded.tokenEntries[i];
        if (!tok.includes('_') && tok.length >= 2) {
          if ((negTokenWeights.get(tok) || 0) < w) negTokenWeights.set(tok, w);
          if (w >= 0.85 && tok.length >= 3 && /^[a-z0-9-]+$/.test(tok)) negRoots.add(tok);
        }
      }
      return true;
    };
    if (hasExtraNeg) {
      for (let i = 0; i < extraNegTargets.length; i += 1) ingestTarget(extraNegTargets[i]);
    }
    if (!hasNegCue) {
      return { cleanedQuery, negTokenWeights, negRoots, negatedLabels, imeNegRecovered, fuzzyNegRecovered };
    }
    // Korean Defect-Prevention Polarity Guard: "<domain> <symptom> 없이" preserves positive technical tokens
    cleanedQuery = cleanedQuery.replace(
      /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s+){0,2}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*없이(?=\s|[,.;]|$)/g,
      (full, phraseGroup) => {
        const toks = String(phraseGroup || '').trim().split(/\s+/).filter(Boolean);
        if (toks.length > 0 && isDefectOrNonNegatedWord(toks[toks.length - 1])) {
          return ' ' + toks.join(' ') + ' ';
        }
        return full;
      }
    );
    cleanedQuery = cleanedQuery.replace(
      /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*에서\s+((?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s+(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})){0,2})\s*(?:으로|로)\s*(마이그레이션|전환|이전|교체|포팅|이관|바꿔|갈아타)/g,
      (full, src, dst, verb) => (ingestTarget(src) ? ` ${dst} ${verb}` : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\breplace\s+([A-Za-z0-9_.-]{2,22}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,22}|\s+[A-Za-z0-9_.-]{2,22})*)\s+with\b/gi,
      (full, src) => (ingestNegatedPhraseList(src, ingestTarget, false).anyHit ? ' with' : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\b(?:drop|ditch|avoid|remove)\s+([A-Za-z0-9_.-]{2,22}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,22}|\s+[A-Za-z0-9_.-]{2,22})*)\s+in\s+favor\s+of\b/gi,
      (full, src) => (ingestNegatedPhraseList(src, ingestTarget, false).anyHit ? ' ' : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\b(migrate|migrating|migration|switch|switching|move|moving|port|porting)\s+(?:away\s+)?from\s+([A-Za-z0-9_.-]{2,22}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,22}|\s+[A-Za-z0-9_.-]{2,22})*)\s+to\b/gi,
      (full, verb, src) => (ingestNegatedPhraseList(src, ingestTarget, false).anyHit ? ` ${verb} to` : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\b(without|excluding|except|exclude|instead\s+of|rather\s+than)\s+([A-Za-z0-9_.-]{2,22}(?:\s+(?!\b(?:or|and|nor)\b)[A-Za-z0-9_.-]{2,22}){0,2}(?:\s*(?:,|\bor\b|\band\b|\bnor\b)\s*(?!\b(?:or|and|nor)\b)[A-Za-z0-9_.-]{2,22}(?:\s+(?!\b(?:or|and|nor)\b)[A-Za-z0-9_.-]{2,22}){0,2})*)/gi,
      (full, cue, listStr) => {
        const isWithout = cue.toLowerCase() === 'without';
        const { anyHit, remainder } = ingestNegatedPhraseList(listStr, ingestTarget, isWithout);
        return (anyHit || isWithout) ? remainder : full;
      }
    );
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
    // Bilingual Contrastive Retention & Pass-Through Scope Gates ("keep/leave X untouched/as-is", "pass on X", "X는 그대로 두고 / 놔두고 / 패스하고")
    cleanedQuery = cleanedQuery.replace(
      /\b(?:keep|leave)\s+(?:the\s+|existing\s+|current\s+)?([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+[A-Za-z0-9_.-]{2,24}){0,4}?)\s+(?:as[- ]is|untouched|unchanged|alone|intact)(?:\s*(?:,|\band\b|\bwhile\b))?/gi,
      (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\bpass\s+on\s+([A-Za-z0-9_.-]{2,24}(?:\s+[A-Za-z0-9_.-]{2,24}){0,3}?)(?=\s+(?:for\s+now|and\b|while\b|then\b|to\b|focus\b|only\b)|[,.;]|$)/gi,
      (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
    );
    const applyKoBoundedSpanExclusion = (full, phraseGroup) => {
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
    };
    cleanedQuery = cleanedQuery.replace(
      /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|\s+)){0,5}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|이|가|도|을|를)?\s*(?:일단\s*)?(?:(?:나중에|이따가|다음에|추후에)(?:\s*(?:하고|하자|진행하고|처리하고|살펴보고|적용하고|추가하고|돌리고))?|뒤로\s*미루고|미뤄\s*두고|미루고|보류하고|제쳐\s*두고|제쳐두고|건너뛰고|그대로\s*(?:두고|유지하고|놔두고|둔\s*채(?:로)?)|그냥\s*(?:두고|놔두고)|놔두고|손대지\s*말고|패스하고|스킵하고)/g,
      applyKoBoundedSpanExclusion
    );
    cleanedQuery = cleanedQuery.replace(
      /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|\s+)){0,4}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|을|를)\s*유지(?:하고|한\s*채(?:로)?)(?=\s+(?:(?!\.\s)[^\n!?]){1,160}?만(?:\s|[.,]|$|해|하|다듬|고도화|최적화|정돈|검증|교열|윤문))/g,
      applyKoBoundedSpanExclusion
    );
    cleanedQuery = cleanedQuery.replace(
      /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|이나|나|과|와|이랑|랑|\s+및\s+)([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*(?:은|는|을|를|이|가)?\s*(?:(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*말(?:고|아줘|아|며)?|(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*마(?:세요|요)?|안\s*쓰(?:고|며)|하지\s*말(?:고|아줘|아|며)?|말고(?!삐|리)|제외하(?:고|여|줘)?|빼(?:고|줘|서)|생략하(?:고|여|줘)?|없이(?=\s|$)|대신(?:에)?(?=\s|$)|보다(?:는)?(?=\s|$))/g,
      (full, a, b) => ((ingestTarget(a) | ingestTarget(b)) ? ' ' : full)
    );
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

  return { extractQueryNegations, isDefectOrNonNegatedWord };
}

module.exports = { createNegationExtractor };
