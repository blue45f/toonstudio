'use strict';
/**
 * skill-router-negation.cjs: Bilingual Scoped Noun-Phrase Negation, Contrastive Migration/Pivot Extractor,
 * Comparative Preference, Deprecation, Off-Migration, Frozen-Zone, Read-Only, Out-of-Scope, Retirement, Lock-In, Kill-Switch,
 * Shadow-Mode, Stub/Mock-Out, Quarantine & Cross-Team Ownership Gates
 * ("Keep Y in shadow mode", "Stub/Mock out Y", "Quarantine Y", "Owned by another team: Y",
 * "Y 스텁 처리하고 / 목업으로 대체하고 / 격리해 두고 / 샌드박스에 가두고 / 섀도우 모드로만 돌리고 / 타 팀 소관이라"),
 * Double-Negation Mandatory-Inclusion Guard ("빼먹지/우회하지/타협하지/소홀히 하지 말고" / "Do not skip/bypass/compromise on"),
 * Contrastive Aside & Colloquial Dismissal Gates, Bilingual Temporal Deferral Scope Gate, Unified Diff Deleted-Import Negation Ingestor,
 * and Defect-Prevention Polarity Guard ("<증상> 없이" / "without <symptom>").
 */
const path = require('node:path');
const {
  MODIFIER_ANCHORS, STOP_WORDS, TOPIC_CONTAINER_NOUNS,
  NEGATION_FAST_GUARD_RE, QUERY_NEGATION_PATTERNS, SYMPTOM_DEFECT_NOUNS, NON_NEGATED_NOUNS,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const BOUNDARY_PREP_RE = /^(?:in|for|on|to|with|using|via|when|while|across|from|by|that|so|because|during|into|at|as|onto)$/i;
const CLAUSE_MAIN_HEAD_RE = /^(?:use|using|migrate|migrating|implement|implementing|build|building|optimize|optimizing|audit|auditing|refactor|refactoring|design|designing|focus|focusing|add|adding|switch|switching|port|porting|move|moving|create|creating|write|writing|run|running|verify|verifying|polish|polishing|clean|cleaning|harden|hardening|fix|fixing|check|checking|update|updating|upgrade|upgrading|please|we|lets|let's|only|just|prefer|adopt|stick|stay|keep)$/i;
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
    let clauseEnded = false;
    const trailingWords = [];
    for (let c = 0; c < chunks.length; c += 1) {
      const words = chunks[c].trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;
      if (clauseEnded || (c > 0 && CLAUSE_MAIN_HEAD_RE.test(words[0]))) {
        clauseEnded = true;
        for (let w = 0; w < words.length; w += 1) trailingWords.push(words[w]);
        continue;
      }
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
      if (stopped) clauseEnded = true;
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
    // Bilingual Double-Negation / Mandatory-Inclusion Polarity Guard ("빼먹지/우회하지/타협하지/허투루 하지/대충 넘기지 말고", "Do not skip/bypass/compromise on/water down <X>")
    if (cleanedQuery.includes('말')) {
      cleanedQuery = cleanedQuery.replace(
        /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s+){0,2}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|을|를|도|에는|에\s*대해서는)?\s*(?:절대\s*|꼭\s*|결코\s*)?(?:빼먹지|빠뜨리지|빠트리지|누락하지|놓치지|잊지|거르지|생략하지|스킵하지|우회하지|타협하지|소홀히\s*하지|허투루\s*하지|대충\s*넘기지|축소하지)\s*말(?:고|아줘|아|며)?\s*,?/g,
        ' $1 '
      );
    }
    if (cleanedQuery.includes('없이는')) {
      cleanedQuery = cleanedQuery.replace(
        /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s+){0,2}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*없이는\s*(?:안\s*되|불가(?:능)?|힘드|어려우|배포|출시|동작\s*안)(?:니까|니|므로|서|고)?\s*,?/g,
        ' $1 '
      );
    }
    if (/(?:not|n't|never|cannot)/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:do\s+not|don't|never|must\s+not|cannot|can't)\s+(?:skip(?:\s+over)?|omit|ignore|disregard|forget|leave\s+out|drop|bypass|compromise\s+on|cut\s+corners\s+on|water\s+down|shortchange)\s+/gi,
        ' '
      );
    }
    // Korean Vendor-Lock-In Exclusion ("<Src> 락인 없이" / "<Src> 벤더 락인 없이") before general "없이" guard
    if (cleanedQuery.includes('락인')) {
      cleanedQuery = cleanedQuery.replace(
        /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*(?:벤더\s*)?락인\s*없이\s*,?/g,
        (full, src) => (ingestTarget(src) ? ' ' : full)
      );
    }
    // Korean Defect-Prevention Polarity Guard: "<domain> <symptom> 없이" preserves positive technical tokens
    if (cleanedQuery.includes('없이')) {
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
    }
    if (cleanedQuery.includes('벗어나')) {
      cleanedQuery = cleanedQuery.replace(
        /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*에서\s+벗어나(?:서)?\s*,?/g,
        (full, src) => (ingestTarget(src) ? ' ' : full)
      );
    }
    if (/(?:의존하지|종속되지|얽매이지)/.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*에?\s*(?:의존하지|종속되지|얽매이지)\s*(?:않고|말고|않으며)\s*,?/g,
        (full, src) => (ingestTarget(src) ? ' ' : full)
      );
    }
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
    if (/\bover\s+[A-Za-z0-9]/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(prefer|favor|choose|pick|use|using|adopt|stick(?:\s+strictly)?\s+to)\s+([A-Za-z0-9_.-]{2,24}(?:\s+(?!\bover\b)[A-Za-z0-9_.-]{2,24}){0,4}?)\s+over\s+([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+(?!\b(?:for|in|on|to|with|when|while)\b)[A-Za-z0-9_.-]{2,24}){0,2}?)(?=\s+(?:for|in|on|to|with|when|while|and)\b|[,.;)]|$)/gi,
        (full, verb, dst, src) => {
          const { anyHit, remainder } = ingestNegatedPhraseList(src, ingestTarget, false);
          return anyHit ? ` ${verb} ${dst}${remainder}` : full;
        }
      );
    }
    cleanedQuery = cleanedQuery.replace(
      /\b(migrate|migrating|migration|transition|transitioning|switch|switching|move|moving|port|porting)\s+(?:(?:away\s+)?from|off(?:\s+of)?)\s+([A-Za-z0-9_.-]{2,22}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,22}|\s+[A-Za-z0-9_.-]{2,22})*)\s+(?:to|onto)\b/gi,
      (full, verb, src) => (ingestNegatedPhraseList(src, ingestTarget, false).anyHit ? ` ${verb} to` : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\b(without|excluding|except|exclude|instead\s+of|rather\s+than|apart\s+from|aside\s+from|other\s+than|stay\s+away\s+from|steer\s+clear\s+of)\s+([A-Za-z0-9_.-]{2,22}(?:\s+(?!\b(?:or|and|nor)\b)[A-Za-z0-9_.-]{2,22}){0,2}(?:\s*(?:,|\bor\b|\band\b|\bnor\b)\s*(?!\b(?:or|and|nor)\b)[A-Za-z0-9_.-]{2,22}(?:\s+(?!\b(?:or|and|nor)\b)[A-Za-z0-9_.-]{2,22}){0,2})*)/gi,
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
        if (!BOUNDARY_PREP_RE.test(toks[i]) && !/^(?:and|or|nor|fallback|adapter|module|service)$/i.test(toks[i]) && ingestTarget(toks[i])) hit = true;
      }
      return hit;
    };
    if (/\block[- ]in\b/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:no|zero|free\s+of)\s+([A-Za-z0-9_.-]{2,24}(?:\s+(?:or|and)\s+[A-Za-z0-9_.-]{2,24})?)\s+(?:vendor\s+)?lock[- ]in\b/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    if (/\b(?:deprecate|deprecating|phase\s+out|phasing\s+out|sunset|sunsetting|rip\s+out|ripping\s+out|retire|retiring|decommission|decommissioning|freeze|freezing|kill[- ]switch|gate\s+off|turn\s+off|disable|unplug|hands\s+off|quarantine|quarantining|stub\s+out|stubbing\s+out|mock\s+out|mocking\s+out|black[- ]box|no[- ]op\s+out)\b/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:deprecate|deprecating|phase\s+out|phasing\s+out|sunset|sunsetting|rip\s+out|ripping\s+out|retire|retiring|decommission|decommissioning|freeze|freezing|kill[- ]switch|gate\s+off|turn\s+off|disable|unplug|hands\s+off|quarantine|quarantining|stub\s+out|stubbing\s+out|mock\s+out|mocking\s+out|black[- ]box|no[- ]op\s+out)\s+(?:the\s+|legacy\s+|old\s+|existing\s+|current\s+)?([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+(?!\b(?:and|to|in|for|with|while|then)\b)[A-Za-z0-9_.-]{2,24}){0,2}?)(?:\s+(?:fallback|adapter|module|service))?(?=\s+(?:and\b|to\b|in\b|for\b|with\b|while\b|then\b)|[,.;)]|$)/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    if (/\b(?:pin|pinned|lock|locked)\b.*\bversion\b/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:pin|lock|keep|leave)\s+(?:the\s+|legacy\s+|existing\s+|current\s+)?([A-Za-z0-9_.-]{2,24}(?:\s+(?:and|or)\s+[A-Za-z0-9_.-]{2,24})?)\s+(?:pinned\s+)?to\s+(?:its\s+|the\s+)?current\s+version(?:\s*(?:,|\band\b|\bwhile\b))?/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    if (/\bshadow[- ]mode\b|\bshadow[- ]only\b|\bdry[- ]run\s+only\b/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:keep|leave|run|running|treat)\s+(?:the\s+|legacy\s+|existing\s+|current\s+)?([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+(?!\bin\b)[A-Za-z0-9_.-]{2,24}){0,2}?)\s+in\s+(?:shadow[- ]mode(?:\s+only)?|dry[- ]run\s+only)(?:\s*(?:,|\band\b|\bwhile\b))?/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    if (/\bread[- ]only\b|\bblack[- ]box\b/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:treat|treating|keep|leave)\s+(?:the\s+|legacy\s+|existing\s+|current\s+)?([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+(?!\bas\b)[A-Za-z0-9_.-]{2,24}){0,2}?)\s+(?:strictly\s+)?as\s+(?:read[- ]only|a\s+black[- ]box)(?:\s*(?:,|\band\b|\bwhile\b))?/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    if (/\b(?:out\s+of\s+scope|off[- ]limits|disabled\s+(?:feature\s+)?flag|third[- ]party|vendor[- ]owned|(?:owned|managed|maintained)\s+by\s+(?:another|external|platform|infra|upstream|third[- ]party|vendor)(?:\s+team)?)\b/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:out\s+of\s+scope|off[- ]limits|behind\s+a\s+disabled\s+(?:feature\s+)?flag|third[- ]party|vendor[- ]owned|(?:owned|managed|maintained)\s+by\s+(?:another|external|platform|infra|upstream|third[- ]party|vendor)(?:\s+team)?)\s*:\s*([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+(?!\b(?:and|focus|implement|build|optimize)\b)[A-Za-z0-9_.-]{2,24}){0,3}?)(?=[.;)\n]|$)/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
      cleanedQuery = cleanedQuery.replace(
        /\b([A-Za-z0-9_.-]{2,24}(?:\s+(?:and|or)\s+[A-Za-z0-9_.-]{2,24})?)\s+(?:is|are)\s+(?:out\s+of\s+scope|off[- ]limits|quarantined|stubbed\s+out|mocked\s+out|shadow[- ]only|black[- ]boxed|version[- ]pinned|third[- ]party|vendor[- ]owned|no[- ]opped|(?:owned|managed|maintained)\s+by\s+(?:another|external|platform|infra|upstream|third[- ]party|vendor)(?:\s+team)?)(?:\s*(?:,|\band\b|\bfor\s+now\b))?/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    cleanedQuery = cleanedQuery.replace(
      /\b(?:skip|defer|postpone|delay|shelve)\s+([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+[A-Za-z0-9_.-]{2,24}){0,5}?)\s+(?:for\s+now|until\s+later|for\s+later|for\s+the\s+moment)(?:\s*(?:,|\band\b))?/gi,
      (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\b(?:hold\s+off\s+on|put\s+off)\s+([A-Za-z0-9_.-]{2,24}(?:\s+[A-Za-z0-9_.-]{2,24}){0,3}?)(?=\s+(?:for\s+now|until\s+later|and\b|while\b|then\b|to\b|first\b)|[,.;]|$)/gi,
      (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\b(?:keep|leave)\s+(?:the\s+|existing\s+|current\s+)?([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+[A-Za-z0-9_.-]{2,24}){0,4}?)\s+(?:as[- ]is|untouched|unchanged|alone|intact|frozen|disabled|quarantined|stubbed|mocked|pinned|black[- ]boxed|no[- ]opped)(?:\s*(?:,|\band\b|\bwhile\b))?/gi,
      (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
    );
    cleanedQuery = cleanedQuery.replace(
      /\b(?:pass\s+on|leave\s+out|no\s+need\s+(?:for|to\s+use)|don'?t\s+bother\s+with)\s+(?:the\s+|any\s+)?([A-Za-z0-9_.-]{2,24}(?:\s+[A-Za-z0-9_.-]{2,24}){0,3}?)(?=\s+(?:for\s+now|and\b|while\b|then\b|to\b|focus\b|only\b)|[,.;]|$)/gi,
      (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
    );
    const hasOpenParen = cleanedQuery.includes('(');
    if (hasOpenParen) {
      cleanedQuery = cleanedQuery.replace(
        /\(\s*(?:not|no|without|skip|ignore|excluding|freeze|retire|disable|quarantine|stub(?:\s+out)?|mock(?:\s+out)?|pin|black[- ]box|no[- ]op(?:\s+out)?)\s+([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\bor\b|\band\b)\s*[A-Za-z0-9_.-]{2,24}|\s+[A-Za-z0-9_.-]{2,24}){0,3}?)\s*\)/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
      cleanedQuery = cleanedQuery.replace(
        /\(\s*([A-Za-z0-9_.-]{2,24}(?:\s+[A-Za-z0-9_.-]{2,24}){0,2}?)\s+(?:out\s+of\s+scope|read[- ]only|off[- ]limits|disabled|quarantined|shadow[- ]only|shadow[- ]mode|stubbed(?:\s+out)?|mocked(?:\s+out)?|external[- ]team|black[- ]box(?:ed)?|version[- ]pinned|pinned|third[- ]party|vendor[- ]owned|no[- ]op(?:ped)?)\s*\)/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    if (/\b(?:ignore|disregard)\b/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /\b(?:ignore|disregard)\s+(?:the\s+|legacy\s+|old\s+|existing\s+|fallback\s+)?([A-Za-z0-9_.-]{2,24}(?:\s*(?:,|\band\b|\bor\b)\s*[A-Za-z0-9_.-]{2,24}|\s+[A-Za-z0-9_.-]{2,24}){0,3}?)(?=\s+(?:for\s+now|and\b|while\b|then\b|to\b|in\b|when\b)|[,.;)]|$)/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    if (/[,;—]\s*not\s+/i.test(cleanedQuery)) {
      cleanedQuery = cleanedQuery.replace(
        /(?:,|;|—)\s*not\s+(?:on\s+)?(?:the\s+|any\s+)?([A-Za-z0-9_.-]{2,24}(?:\s*(?:\bor\b|\band\b)\s*[A-Za-z0-9_.-]{2,24}|\s+[A-Za-z0-9_.-]{2,24}){0,3}?)(?=[,.;)]|$)/gi,
        (full, span) => (ingestDeferredSpan(span) ? ' ' : full)
      );
    }
    const KO_TECH_WRAPPER_NOUN_RE = /^(?:모듈|기능|연동|플러그인|라이브러리|패키지|스택|피처|폴백|클라이언트|어댑터)$/;
    const applyKoBoundedSpanExclusion = (full, phraseGroup) => {
      const rawToks = String(phraseGroup || '').trim().split(/[\s,]+/).filter(Boolean);
      if (rawToks.length === 0) return full;
      const cleanTok = (w) => {
        const stripped = w.replace(/(?:이랑|랑|과|와|이나|나|은|는|이|가|도|을|를|에는)$/, '');
        return stripped.length >= 2 ? stripped : w;
      };
      let idxCursor = rawToks.length - 1;
      while (idxCursor >= 0 && KO_TECH_WRAPPER_NOUN_RE.test(cleanTok(rawToks[idxCursor]))) {
        idxCursor -= 1;
      }
      if (idxCursor < 0 || !ingestTarget(cleanTok(rawToks[idxCursor]))) return full;
      let firstDefIdx = idxCursor;
      for (let k = idxCursor - 1; k >= 0; k -= 1) {
        const tok = rawToks[k];
        const cleaned = cleanTok(tok);
        if (tok === '및' || KO_TECH_WRAPPER_NOUN_RE.test(cleaned)) { firstDefIdx = k; continue; }
        if (isTopicOrClauseBoundaryToken(tok)) break;
        if (ingestTarget(cleaned)) firstDefIdx = k;
        else break;
      }
      const keptPrefix = rawToks.slice(0, firstDefIdx);
      return keptPrefix.length > 0 ? ' ' + keptPrefix.join(' ') + ' ' : ' ';
    };
    if (hasOpenParen) {
      cleanedQuery = cleanedQuery.replace(
        /\(\s*((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|\s+)){0,3}?(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|이|가|도|을|를)?\s*(?:접근\s*금지|적용\s*금지|범위\s*외|스코프\s*제외|읽기\s*전용|스텁\s*처리|노옵\s*처리|블랙박스|버전\s*고정|서드파티|섀도우\s*전용|타\s*팀\s*소관|외부\s*팀\s*담당|참고만(?:\s*하고)?|건드리지\s*마|손대지\s*마|비활성화|격리|제외|생략|패스|스킵|무시|논외|폐기|동결|금기|금지)\s*\)/g,
        (full, phraseGroup) => {
          const rawToks = String(phraseGroup || '').trim().split(/[\s,]+/).filter(Boolean);
          let anyHit = false;
          for (let k = 0; k < rawToks.length; k += 1) {
            const stripped = rawToks[k].replace(/(?:이랑|랑|과|와|이나|나|은|는|이|가|도|을|를)$/, '');
            const tok = stripped.length >= 2 ? stripped : rawToks[k];
            if (!KO_TECH_WRAPPER_NOUN_RE.test(tok) && ingestTarget(tok)) anyHit = true;
          }
          return anyHit ? ' ' : full;
        }
      );
    }
    cleanedQuery = cleanedQuery.replace(
      /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|\s+)){0,5}?(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|이|가|도|을|를|에는)?\s*(?:일단\s*)?(?:(?:나중에|이따가|다음에|추후에)(?:\s*(?:하고|하자|진행하고|처리하고|살펴보고|적용하고|추가하고|돌리고))?|뒤로\s*미루고|미뤄\s*두고|미루고|보류하고|제쳐\s*두고|제쳐두고|제쳐놓고|빼놓고|폴백(?:은|을|도)?\s*걷어내(?:고|서|며)|걷어내(?:고|서|며)|폐기하(?:고|며)|덜어내(?:고|서|며)|버리(?:고|며)|탈피하(?:고|여|며)|동결하(?:고|여|며)|은퇴시키(?:고|며)|청산하(?:고|며)|비활성화하(?:고|여|며)|스텁\s*처리하(?:고|며)|노옵\s*처리하(?:고|며)|빈\s*껍데기로\s*두(?:고|며)|블랙박스로\s*(?:두고|취급하고)|블랙박스\s*취급하(?:고|며)|(?:현재\s*)?버전(?:으로)?\s*고정(?:해\s*두고|하고)|목업으로\s*대체하(?:고|며)|격리해\s*두고|격리하(?:고|며)|샌드박스에\s*가두(?:고|며)|섀도우\s*모드로(?:만)?\s*(?:돌리고|유지하고|두고)|(?:타|외부)\s*팀\s*(?:소관|담당)(?:이라|이므로|이니|라서)?|(?:서드파티|외부\s*벤더|업스트림)\s*(?:소관|관리(?:\s*대상)?)(?:이라|이므로|이니|라|라서)?|(?:피처\s*)?플래그(?:를)?\s*끄고|플러그(?:를)?\s*뽑고|접근\s*금지로\s*(?:두고|묶어\s*두고)|손대지\s*않는\s*조건으로|범위\s*(?:밖|외)(?:이라|이므로|이니|라서)?|스코프(?:에서)?\s*(?:밖(?:이라|이므로)?|제외하고|빼고)|읽기\s*전용으로\s*(?:두고|유지하고)|건드리지\s*않는\s*선에서|건너뛰고|그대로\s*(?:두고|유지하고|놔두고|둔\s*채(?:로)?)|그냥\s*(?:두고|놔두고)|놔두고|손대지\s*말고|신경\s*쓰지\s*말고|볼\s*필요\s*없(?:고|으니)|논외로\s*(?:하고|하며|치고)|패스하고|스킵하고|참고만\s*(?:하고|하며)|무시하고)\s*,?/g,
      applyKoBoundedSpanExclusion
    );
    cleanedQuery = cleanedQuery.replace(
      /((?:(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|\s+)){0,4}(?:[A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18}))\s*(?:은|는|을|를)\s*유지(?:하고|한\s*채(?:로)?)(?=\s+(?:(?!\.\s)[^\n!?]){1,160}?만(?:\s|[.,]|$|해|하|다듬|고도화|최적화|정돈|검증|교열|윤문))/g,
      applyKoBoundedSpanExclusion
    );
    cleanedQuery = cleanedQuery.replace(
      /([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})(?:\s*,\s*|이나|나|과|와|이랑|랑|\s+및\s+)([A-Za-z0-9_.-]{2,22}|[가-힣ㄱ-ㅎㅏ-ㅣ]{2,18})\s*(?:은|는|을|를|이|가)?\s*(?:(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*말(?:고|아줘|아|며)?\s*,?|(?:건드리|만지|바꾸|변경하|수정하|넣|쓰|사용하)지\s*마(?:세요|요)?\s*,?|안\s*쓰(?:고|며)\s*,?|하지\s*말(?:고|아줘|아|며)?\s*,?|말고(?!삐|리)\s*,?|제외하(?:고|여|줘)?\s*,?|빼(?:고|줘|서)\s*,?|걷어내(?:고|서|며)\s*,?|폐기하(?:고|며)\s*,?|덜어내(?:고|서|며)\s*,?|버리(?:고|며)\s*,?|탈피하(?:고|여|며)\s*,?|동결하(?:고|여|며)\s*,?|은퇴시키(?:고|며)\s*,?|청산하(?:고|며)\s*,?|생략하(?:고|여|줘)?\s*,?|없이(?=\s|[,.;)]|$)\s*,?|대신(?:에)?(?=\s|[,.;)]|$)\s*,?|보다(?:는)?(?=\s|[,.;)]|$)\s*,?)/g,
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
