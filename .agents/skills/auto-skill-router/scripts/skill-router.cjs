#!/usr/bin/env node
'use strict';
/**
 * skill-router v3.0: Zero-Parse Binary CSR + BM25F+ + Cross-Lingual Bigram + Concave Submodular MMR
 * - SKR3 binary flat-buffer index (~1 MiB, 64-bit hash CSR dictionary + signed Int16 postings + 64-bit SimHash signatures)
 * - 4-Zone SKILL.md parser (Identity / Multi-line Positive Description / Headings & Code IDs / Negative Trigger Boundary)
 * - Korean agglutinative Josa/Eomi stemmer + Cross-Lingual KO->EN Canonical Bigram Bridge + per-(skill, term) deduplication
 * - Submodular Coverage Decay + SimHash Jaccard MMR + --cwd workspace stack fusion + on-demand --capsule digests
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const MAGIC_SKR3 = 0x33524b53; // "SKR3"
const SCHEMA_VERSION = 3;
const SHARED_TMP_BIN = '/tmp/skill-router-index.v3.bin';
const SHARED_TMP_JSON = '/tmp/skill-router-index.slim.json';
const HOST_HOME = '/Users/hjunkim';
const EXCLUDED_FOLDERS = new Set(['auto-skill-router', 'using-superpowers', 'find-skills']);
const {
  GEMINI_USER_SKILLS, BRAND_NAMESPACES, GENERIC_BRAND_META_RE, BIT_GENERIC_BRAND_META,
  ALL_BRAND_MASK, STACK_RULES, MODIFIER_ANCHORS, STOP_WORDS, KO_SUFFIXES,
  KO_CONCEPT_MAP, NEG_CLAUSE_RE, HEADING_RE, RAW_WORD_RE,
} = require(path.join(path.dirname(fs.realpathSync(__filename)), 'skill-router-lexicon.cjs'));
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
    primaryBinPath: path.join(primaryAgentsDir, 'skill-index.v3.bin'),
    sandboxBinPath: envHome !== HOST_HOME ? path.join(envHome, '.agents', 'skill-index.v3.bin') : null,
    primaryJsonPath: path.join(primaryAgentsDir, 'skill-index.json'),
    sandboxJsonPath: envHome !== HOST_HOME ? path.join(envHome, '.agents', 'skill-index.json') : null,
    binCandidates: [SHARED_TMP_BIN, path.join(HOST_HOME, '.agents', 'skill-index.v3.bin'), path.join(envHome, '.agents', 'skill-index.v3.bin')],
  };
}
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
function readCapsuleOnDemand(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(6144);
    const bytes = fs.readSync(fd, buf, 0, 6144, 0);
    fs.closeSync(fd);
    let body = buf.toString('utf8', 0, bytes);
    if (body.startsWith('---')) {
      const end = body.indexOf('\n---', 3);
      if (end > 0) body = body.slice(end + 4);
    }
    const lines = body.split(/\r?\n/);
    const picked = [];
    for (let i = 0; i < lines.length && picked.length < 3; i += 1) {
      const t = lines[i].trim();
      if (/^(?:[-*]|\d+\.)\s+/.test(t)) {
        const clean = t.replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 88);
        if (clean.length >= 12) picked.push(clean);
      }
    }
    return picked.join(' | ').slice(0, 240);
  } catch { return ''; }
}
function mountBinaryIndex(rawBuf) {
  if (!rawBuf || rawBuf.length < 32) return null;
  const buf = (rawBuf.byteOffset & 3) === 0 ? rawBuf : Buffer.from(rawBuf);
  if (buf.readUInt32LE(0) !== MAGIC_SKR3 || buf.readUInt32LE(4) !== SCHEMA_VERSION) return null;
  const N = buf.readUInt32LE(8);
  const T = buf.readUInt32LE(12);
  const P = buf.readUInt32LE(16);
  const A = buf.readUInt32LE(20);
  const fingerprint = buf.readBigUInt64LE(24);
  const offHashLo = 32; const offHashHi = offHashLo + 4 * T; const offPostStart = offHashHi + 4 * T; const offIdfQ = offPostStart + 4 * (T + 1); const offSkillMeta = align4(offIdfQ + 2 * T); const offSkillFlags = offSkillMeta + 4 * (N + 1); const offSigLo = offSkillFlags + 4 * N; const offSigHi = offSigLo + 4 * N; const offPostSkill = offSigHi + 4 * N; const offPostWeight = offPostSkill + 2 * P; const offArena = offPostWeight + 2 * P;
  if (offArena + A > buf.length) return null;
  const skillMetaOff = new Uint32Array(buf.buffer, buf.byteOffset + offSkillMeta, N + 1);
  const baseEnd = skillMetaOff[0] > 0 ? skillMetaOff[0] - 1 : 0;
  return {
    N, T, P, fingerprint, buf, offArena,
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
function safeWrite(targetPath, data) {
  if (!targetPath) return false;
  try { fs.mkdirSync(path.dirname(targetPath), { recursive: true }); fs.writeFileSync(targetPath, data); return true; } catch { return false; }
}
function buildIndex(paths = resolvePaths(), quiet = false) {
  const { skillsDir, canScan, primaryBinPath, sandboxBinPath, primaryJsonPath, sandboxJsonPath } = paths;
  if (!canScan || !skillsDir) {
    console.error('Skills directory is not directly readable in this sandbox; using cached index.');
    process.exit(1);
  }
  const { parseSkillMd, buildBinaryAndJsonIndex } = require(path.join(path.dirname(fs.realpathSync(__filename)), 'skill-router-indexer.cjs')).createIndexer({ hash64, tokenizeDocumentZone });
  const dirents = fs.readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const entries = [];
  for (let i = 0; i < dirents.length; i += 1) {
    const d = dirents[i];
    if (!d.name || d.name.startsWith('.') || (!d.isDirectory() && !d.isSymbolicLink())) continue;
    const parsed = parseSkillMd(path.join(skillsDir, d.name, 'SKILL.md'), d.name);
    if (parsed) entries.push(parsed);
  }
  let dirMtimeMs = 0;
  try { dirMtimeMs = Math.trunc(fs.statSync(skillsDir).mtimeMs); } catch {}
  const { binBuffer, jsonString, numTerms, numPostings } = buildBinaryAndJsonIndex(entries, skillsDir, dirMtimeMs);
  safeWrite(primaryBinPath, binBuffer);
  safeWrite(sandboxBinPath, binBuffer);
  safeWrite(SHARED_TMP_BIN, binBuffer);
  safeWrite(primaryJsonPath, jsonString);
  safeWrite(sandboxJsonPath, jsonString);
  safeWrite(SHARED_TMP_JSON, jsonString);
  if (!quiet) {
    console.log(`Indexed ${entries.length} skills (SKR3 Binary CSR: ${(binBuffer.length / 1024).toFixed(1)} KiB, ${numTerms} terms, ${numPostings} postings) -> ${primaryBinPath}`);
  }
  return mountBinaryIndex(binBuffer);
}
let cachedMountedIndex = null;
function loadBinaryIndex(paths = resolvePaths()) {
  let expectedFp = null;
  if (paths.canScan && paths.skillsDir) {
    try { expectedFp = BigInt(Math.trunc(fs.statSync(paths.skillsDir).mtimeMs)) & 0x0fffffffffffn; } catch {}
  }
  if (cachedMountedIndex && (expectedFp === null || (cachedMountedIndex.fingerprint & 0x0fffffffffffn) === expectedFp)) { return cachedMountedIndex; }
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
  cachedMountedIndex = buildIndex(paths, true);
  return cachedMountedIndex;
}
function detectWorkspaceMask(cwd) {
  if (!cwd) return { brandMask: 0, stackMask: 0 };
  let brandMask = 0;
  let stackMask = 0;
  const cwdLow = cwd.toLowerCase();
  for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
    const [, bit, triggers] = BRAND_NAMESPACES[i];
    if (triggers.some((t) => cwdLow.includes(t))) brandMask |= bit;
  }
  try {
    if (canReadFile(path.join(cwd, 'Cargo.toml'))) stackMask |= (1 << 10);
    if (canReadFile(path.join(cwd, 'pyproject.toml')) || canReadFile(path.join(cwd, 'requirements.txt'))) stackMask |= (1 << 16);
    if (canReadFile(path.join(cwd, 'playwright.config.ts')) || canReadFile(path.join(cwd, 'playwright.config.js'))) stackMask |= (1 << 14);
    if (canReadFile(path.join(cwd, 'drizzle.config.ts')) || canReadFile(path.join(cwd, 'drizzle.config.js'))) stackMask |= (1 << 13);
    const pkgPath = path.join(cwd, 'package.json');
    if (canReadFile(pkgPath)) {
      const pkg = fs.readFileSync(pkgPath, 'utf8').slice(0, 4096).toLowerCase();
      if (pkg.includes('"react"')) stackMask |= (1 << 12);
      if (pkg.includes('three') || pkg.includes('webgpu') || pkg.includes('pixi') || pkg.includes('konva')) stackMask |= (1 << 11);
      if (pkg.includes('drizzle') || pkg.includes('pg') || pkg.includes('supabase') || pkg.includes('sqlite')) stackMask |= (1 << 13);
      if (pkg.includes('@playwright/test') || pkg.includes('vitest')) stackMask |= (1 << 14);
    }
  } catch {}
  return { brandMask, stackMask };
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
  const topK = opts.topK || 3;
  const minScoreOpt = opts.minScore;
  const useMmr = opts.useMmr !== false;
  const includeCapsule = Boolean(opts.capsule);
  const wantExplain = Boolean(opts.explain);
  if (!query || !query.trim()) return [];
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
    let contextMult = (flags & 1) !== 0 ? 1.24 : 1.0;
    const skillBrand = flags & ALL_BRAND_MASK;
    if (skillBrand !== 0) {
      if ((skillBrand & activeBrandMask) !== 0) contextMult *= 1.18;
      else contextMult *= (flags & BIT_GENERIC_BRAND_META) !== 0 ? 0.34 : 0.90;
    }
    if (ws.stackMask !== 0 && (flags & ws.stackMask) !== 0) contextMult *= 1.12;
    const synergy = 1 + 0.12 * Math.min(4, Math.max(0, coveredDomainFacets - 1));
    const folder = decodeFolderFast(idx, skillId);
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
    const meta = decodeSkillMeta(idx, cand.skillId);
    const isGeminiUser = (cand.flags & 1) !== 0;
    const fullPath = `${idx.baseDir}/${meta.folder}/SKILL.md`;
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
    if (includeCapsule) {
      const cap = readCapsuleOnDemand(fullPath);
      if (cap) item.capsule = cap;
    }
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
  const sampleQueries = [
    '브러시를 웹어셈블리랑 WebGPU 컴퓨트 셰이더로 극한까지 고도화해줘',
    '예비창업패키지 사업계획서 PSST 양식이랑 TAM SAM SOM 재무모델 고도화해줘',
    'React 컴포넌트 리팩토링하고 바이브코딩 AI 티 나는 UI 정돈하고 Playwright 접근성 테스트 추가해줘',
    'Supabase PostgreSQL 쿼리 인덱스 최적화랑 Drizzle ORM 패턴 그리고 오프라인 PWA 동기화 설계',
    '오늘 저녁 메뉴로 김치찌개 먹을까 삼겹살 구워 먹을까 배고프다',
  ];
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
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === 'build') { buildIndex(); return; }
  if (cmd === 'bench') { runBuiltInBench(); return; }
  if (cmd === 'route' || cmd === 'explain') {
    let topK = 3;
    let asJson = false;
    let capsule = false;
    let useMmr = true;
    let cwd = null;
    let minScore;
    const batchQueries = [];
    const qParts = [];
    for (let i = 1; i < args.length; i += 1) {
      const a = args[i];
      if (a === '--top' && i + 1 < args.length) topK = Math.max(1, Number.parseInt(args[++i], 10) || 3);
      else if (a === '--cwd' && i + 1 < args.length) cwd = args[++i];
      else if (a === '--min-score' && i + 1 < args.length) minScore = Number.parseFloat(args[++i]);
      else if (a === '--q' && i + 1 < args.length) batchQueries.push(args[++i]);
      else if (a === '--json') asJson = true;
      else if (a === '--capsule') capsule = true;
      else if (a === '--no-mmr') useMmr = false;
      else qParts.push(a);
    }
    const wantExplain = cmd === 'explain';
    const opts = { topK, capsule, useMmr, cwd, minScore, explain: wantExplain };
    if (batchQueries.length > 0) {
      console.log(JSON.stringify(batchQueries.map((q) => ({ query: q, results: route(q, opts) })), null, 2));
      return;
    }
    const res = route(qParts.join(' ').trim(), opts);
    if (asJson || wantExplain) { console.log(JSON.stringify(res, null, 2)); return; }
    if (res.length === 0) { console.log('No matching specialized skills above confidence threshold.'); return; }
    for (let i = 0; i < res.length; i += 1) {
      const r = res[i];
      console.log(`${i + 1}. ${r.name} (score=${r.score.toFixed(1)}, conf=${r.confidence}%, facets=[${r.matchedFacets.join(', ')}]) -> ${r.path}`);
      console.log(`   activate: ${r.activation}`);
      console.log(`   ${r.description}`);
      if (r.capsule) console.log(`   capsule: ${r.capsule}`);
    }
    return;
  }
  console.log('Usage: skill-router build | route "<query>" [--top 3] [--cwd <dir>] [--capsule] [--json] | explain "<query>" | bench');
}
if (require.main === module) main();
module.exports = { buildIndex, loadBinaryIndex, route, analyzeQueryFacets };
