'use strict';
/**
 * skill-router-indexer.cjs: Nanosecond Directory Digest + O(1) 48-Byte Header Peek +
 * Incremental 4-Zone SKILL.md parser + SKR4 Binary CSR & Character-Trigram Fuzzy CSR Builder.
 */
const fs = require('node:fs');
const path = require('node:path');
const MAGIC_SKR = 0x34524b53; // "SKR4": CSR dictionary + Trigram Fuzzy CSR + 64-bit Directory Digest
const SCHEMA_CSR = 4;
const EXCLUDED_FOLDERS = new Set(['auto-skill-router', 'using-superpowers', 'find-skills']);
function align4(n) { return (n + 3) & ~3; }
const {
  GEMINI_USER_SKILLS,
  BRAND_NAMESPACES,
  GENERIC_BRAND_META_RE,
  BIT_GENERIC_BRAND_META,
  BIT_PHASE_SHIFT,
  BIT_PHASE_TAGGED,
  STACK_RULES,
  NEG_CLAUSE_RE,
  HEADING_RE,
} = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const { classifySkillPhaseBits } = require(path.join(__dirname, 'skill-router-plan.cjs'));
const { atomicWriteOwnerFile } = require(path.join(__dirname, 'skill-router-storage.cjs'));
function stripQuotes(s) {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).replace(/\\"/g, '"').trim();
  }
  return t;
}
function parseFrontmatterField(fm, key) {
  const lines = fm.split(/\r?\n/);
  const prefix = `${key}:`;
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith(prefix)) continue;
    const rest = lines[i].slice(prefix.length).trim();
    const isBlock = rest === '>' || rest === '|' || rest === '>-' || rest === '|-';
    const block = (!isBlock && rest) ? [rest] : [];
    for (let j = i + 1; j < lines.length; j += 1) {
      if (/^\s+/.test(lines[j])) block.push(lines[j].trim());
      else if (lines[j].trim() === '' && isBlock) continue;
      else break;
    }
    return stripQuotes(block.join(' ').trim());
  }
  return '';
}
function hashTrigram(s, idx) {
  const c0 = s.charCodeAt(idx);
  const c1 = s.charCodeAt(idx + 1);
  const c2 = s.charCodeAt(idx + 2);
  return (((c0 * 31337) ^ (c1 * 131) ^ c2) >>> 0);
}
function extractTrigrams(word) {
  const padded = `^${word}$`;
  const out = [];
  const seen = new Set();
  for (let i = 0; i + 2 < padded.length; i += 1) {
    const h = hashTrigram(padded, i);
    if (!seen.has(h)) {
      seen.add(h);
      out.push(h);
    }
  }
  return out;
}
const headerPeekBuf = Buffer.allocUnsafe(64);
const trailerPeekBuf = Buffer.allocUnsafe(2);
function computeDirectoryDigest(skillsDir, onlyDigest = false) {
  let dirents;
  try {
    dirents = fs.readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : (a.name > b.name ? 1 : 0)));
  } catch {
    return { digest64: 0n, digestHex: '0000000000000000', validItems: [] };
  }
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  const validItems = onlyDigest ? null : [];
  let validCount = 0;
  for (let i = 0; i < dirents.length; i += 1) {
    const d = dirents[i];
    if (!d.name || d.name.startsWith('.') || !d.isDirectory() || d.isSymbolicLink()) continue;
    const skillFile = `${skillsDir}/${d.name}/SKILL.md`;
    let st;
    try {
      st = fs.lstatSync(skillFile, { bigint: true });
    } catch { continue; }
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1n || (st.mode & 0o022n) !== 0n) continue;
    for (let c = 0; c < d.name.length; c += 1) {
      h = ((h ^ BigInt(d.name.charCodeAt(c))) * prime) & mask;
    }
    h = ((h ^ (st.size & mask)) * prime) & mask;
    h = ((h ^ (st.mtimeNs & mask)) * prime) & mask;
    validCount += 1;
    if (!onlyDigest) {
      validItems.push({
        folder: d.name,
        skillFile,
        mtimeTag: Number(st.mtimeNs & 0x1fffffffffffffn),
        size: Number(st.size),
      });
    }
  }
  h = ((h ^ (BigInt(validCount) << 32n)) * prime) & mask;
  if (h === 0n) h = 1n;
  return { digest64: h, digestHex: h.toString(16).padStart(16, '0'), validItems: validItems || [] };
}
function cacheHeaderIsValid(cachePath, expectedDigestHex) {
  if (!cachePath || !expectedDigestHex) return false;
  let fd = -1;
  try {
    const st = fs.lstatSync(cachePath);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || (st.mode & 0o022) !== 0 || st.size < 31) return false;
    fd = fs.openSync(cachePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const expectedPrefix = `{"__digest":"${expectedDigestHex}"`;
    const headBytes = fs.readSync(fd, headerPeekBuf, 0, Math.min(48, st.size), 0);
    const tailBytes = fs.readSync(fd, trailerPeekBuf, 0, 1, st.size - 1);
    fs.closeSync(fd);
    fd = -1;
    if (tailBytes !== 1 || trailerPeekBuf[0] !== 0x7d) return false;
    if (headBytes < expectedPrefix.length + 1) return false;
    const headStr = headerPeekBuf.toString('utf8', 0, expectedPrefix.length + 1);
    const nextCh = headStr[expectedPrefix.length];
    return headStr.startsWith(expectedPrefix) && (nextCh === ',' || nextCh === '}');
  } catch {
    if (fd >= 0) { try { fs.closeSync(fd); } catch {} }
    return false;
  }
}
function createIndexer({ hash64, tokenizeDocumentZone }) {
  function parseSkillMd(filePath, folderName) {
    let raw;
    try {
      const fd = fs.openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      const buf = Buffer.allocUnsafe(16384);
      const bytes = fs.readSync(fd, buf, 0, 16384, 0);
      fs.closeSync(fd);
      raw = buf.toString('utf8', 0, bytes);
    } catch { return null; }
    let name = folderName;
    let desc = '';
    let body = raw;
    if (raw.startsWith('---')) {
      const endIdx = raw.indexOf('\n---', 3);
      if (endIdx > 0) {
        const fm = raw.slice(3, endIdx);
        const parsedName = parseFrontmatterField(fm, 'name');
        if (parsedName) name = parsedName;
        desc = parseFrontmatterField(fm, 'description');
        body = raw.slice(endIdx + 4);
      }
    }
    if (!desc) {
      const bodyLines = body.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('```'));
      desc = bodyLines.slice(0, 4).join(' ');
    }
    const negClauses = [];
    const collectNeg = (src) => src.replace(NEG_CLAUSE_RE, (m) => { negClauses.push(m); return ' '; });
    const posDesc = collectNeg(desc);
    const cleanBodySample = collectNeg(body.slice(0, 6000));
    const headings = [];
    HEADING_RE.lastIndex = 0;
    let hm;
    while ((hm = HEADING_RE.exec(cleanBodySample)) !== null && headings.length < 10) headings.push(hm[1].trim());
    const codeIds = [];
    const codeRe = /`([A-Za-z0-9_./:@-]{2,32})`/g;
    let cm;
    while ((cm = codeRe.exec(cleanBodySample)) !== null && codeIds.length < 20) codeIds.push(cm[1]);
    let flags = GEMINI_USER_SKILLS.has(folderName) || GEMINI_USER_SKILLS.has(name) ? 1 : 0;
    const fLow = folderName.toLowerCase();
    if (GENERIC_BRAND_META_RE.test(fLow)) flags |= BIT_GENERIC_BRAND_META;
    for (let i = 0; i < BRAND_NAMESPACES.length; i += 1) {
      const [prefix, bit, , strictLock] = BRAND_NAMESPACES[i];
      if (fLow.startsWith(`${prefix}-`) || fLow === prefix) {
        flags |= bit;
        if (strictLock) flags |= BIT_GENERIC_BRAND_META;
      }
    }
    const combinedLow = `${folderName} ${name} ${posDesc} ${headings.join(' ')}`.toLowerCase();
    for (let i = 0; i < STACK_RULES.length; i += 1) {
      const [, bit, rx] = STACK_RULES[i];
      if (rx.test(combinedLow)) flags |= bit;
    }
    flags |= BIT_PHASE_TAGGED | (classifySkillPhaseBits(folderName, posDesc) << BIT_PHASE_SHIFT);
    const zA = Array.from(tokenizeDocumentZone(`${folderName.replace(/-/g, ' ')} ${name.replace(/-/g, ' ')} ${folderName}`, true).entries());
    const zB = Array.from(tokenizeDocumentZone(posDesc, true).entries());
    const zC = Array.from(tokenizeDocumentZone(`${headings.join(' ')} ${codeIds.join(' ')}`, false).entries());
    const zN = Array.from(tokenizeDocumentZone(negClauses.join(' '), false).entries());
    return { folder: folderName, name, description: desc.replace(/\s+/g, ' ').trim().slice(0, 150), flags: flags >>> 0, tz: [zA, zB, zC, zN] };
  }
  function scanSkillsIncremental(skillsDir, cachePath, forceFull = false) {
    let prevCache = Object.create(null);
    if (!forceFull && cachePath) {
      try {
        const cacheStat = fs.lstatSync(cachePath);
        if (cacheStat.isFile() && !cacheStat.isSymbolicLink() && cacheStat.nlink === 1 && (cacheStat.mode & 0o022) === 0) {
          prevCache = JSON.parse(fs.readFileSync(cachePath, 'utf8')) || Object.create(null);
        }
      } catch {}
    }
    const { digest64, digestHex, validItems } = computeDirectoryDigest(skillsDir);
    const nextCache = Object.create(null);
    nextCache.__digest = digestHex;
    const entries = [];
    let reused = 0;
    let parsedCount = 0;
    let upgradedPhaseFlags = 0;
    for (let i = 0; i < validItems.length; i += 1) {
      const { folder, skillFile, mtimeTag, size } = validItems[i];
      const hit = prevCache[folder];
      if (hit && hit.m === mtimeTag && hit.s === size && hit.p && hit.p.tz) {
        if ((hit.p.flags & BIT_PHASE_TAGGED) === 0) {
          hit.p.flags = (hit.p.flags | BIT_PHASE_TAGGED | (classifySkillPhaseBits(folder, hit.p.description || '') << BIT_PHASE_SHIFT)) >>> 0;
          upgradedPhaseFlags += 1;
        }
        entries.push(hit.p);
        nextCache[folder] = hit;
        reused += 1;
      } else {
        const parsed = parseSkillMd(skillFile, folder);
        if (parsed) {
          entries.push(parsed);
          nextCache[folder] = { m: mtimeTag, s: size, p: parsed };
          parsedCount += 1;
        }
      }
    }
    if (cachePath && (parsedCount > 0 || upgradedPhaseFlags > 0 || prevCache.__digest !== digestHex)) {
      atomicWriteOwnerFile(cachePath, JSON.stringify(nextCache));
    }
    return { entries, reused, parsedCount, digest64, digestHex };
  }
  function buildBinaryAndJsonIndex(skills, baseDir, fingerprint64 = 1n) {
    const N = Math.max(1, skills.length);
    const maxDfZoneC = Math.max(70, Math.floor(N * 0.16));
    const maxDfZoneB = Math.max(110, Math.floor(N * 0.20));
    const df = new Map();
    const zones = new Array(skills.length);
    const fuzzyCandidateSet = new Set();
    let sumLenB = 0;
    let sumLenC = 0;
    for (let i = 0; i < skills.length; i += 1) {
      const sk = skills[i];
      const zA = sk.tz ? new Map(sk.tz[0]) : tokenizeDocumentZone(`${sk.folder.replace(/-/g, ' ')} ${sk.name.replace(/-/g, ' ')} ${sk.folder}`, true);
      const zB = sk.tz ? new Map(sk.tz[1]) : tokenizeDocumentZone(sk.posDesc, true);
      const zC = sk.tz ? new Map(sk.tz[2]) : tokenizeDocumentZone(sk.zoneCText, false);
      const zN = sk.tz ? new Map(sk.tz[3]) : tokenizeDocumentZone(sk.negText, false);
      let lenB = 0;
      for (const v of zB.values()) lenB += v;
      let lenC = 0;
      for (const v of zC.values()) lenC += v;
      sumLenB += lenB;
      sumLenC += lenC;
      for (const tok of zA.keys()) {
        if (tok.length >= 4 && tok.length <= 24 && !tok.includes('_') && !tok.includes('-')) fuzzyCandidateSet.add(tok);
      }
      const seen = new Set([...zA.keys(), ...zB.keys(), ...zC.keys()]);
      for (const tok of seen) df.set(tok, (df.get(tok) || 0) + 1);
      for (const tok of zN.keys()) if (!seen.has(tok)) df.set(tok, (df.get(tok) || 0) + 1);
      zones[i] = { zA, zB, zC, zN, lenB, lenC };
    }
    for (const [tok, freq] of df.entries()) {
      if (freq >= 2 && freq <= maxDfZoneB && tok.length >= 4 && tok.length <= 20 && /^[a-z0-9]+$/.test(tok)) {
        fuzzyCandidateSet.add(tok);
      }
    }
    const avgLenB = Math.max(8, sumLenB / N);
    const avgLenC = Math.max(8, sumLenC / N);
    const k1 = 1.30;
    const bB = 0.55;
    const bC = 0.60;
    const delta = 0.30;
    const termMap = new Map();
    const hashCollisionGuard = new Map();
    const jsonPostings = Object.create(null);
    const sigLo = new Uint32Array(skills.length);
    const sigHi = new Uint32Array(skills.length);
    const ensureTerm = (tok, idf) => {
      let entry = termMap.get(tok);
      if (entry) return entry;
      let [hi, lo] = hash64(tok);
      let key = `${hi}:${lo}`;
      while (hashCollisionGuard.has(key) && hashCollisionGuard.get(key) !== tok) {
        lo = (lo + 1) >>> 0;
        key = `${hi}:${lo}`;
      }
      hashCollisionGuard.set(key, tok);
      entry = { tok, hi, lo, idfQ: Math.min(65535, Math.round(idf * 1000)), postings: [] };
      termMap.set(tok, entry);
      return entry;
    };
    for (let idx = 0; idx < skills.length; idx += 1) {
      if (EXCLUDED_FOLDERS.has(skills[idx].folder)) continue;
      const { zA, zB, zC, zN, lenB, lenC } = zones[idx];
      const posTerms = new Set([...zA.keys(), ...zB.keys(), ...zC.keys()]);
      let sLo = 0;
      let sHi = 0;
      for (const tok of posTerms) {
        const freq = df.get(tok) || 1;
        const inA = zA.get(tok) || 0;
        const inB = zB.get(tok) || 0;
        const inC = zC.get(tok) || 0;
        if (inA === 0 && inB === 0 && (freq > maxDfZoneC || freq < 2)) continue;
        if (inA === 0 && freq > maxDfZoneB) continue;
        if (tok.includes('_') && inA === 0 && freq < 2) continue;
        if (inA === 0 && freq === 1 && inB < 1.0) continue;
        const idf = Math.log(1 + (N - freq + 0.5) / (freq + 0.5));
        let tfScore = 0;
        if (inA > 0) tfScore += 3.05 * ((inA * (k1 + 1)) / (inA + k1 * 0.70) + delta);
        if (inB > 0) {
          const normB = 1 - bB + bB * (lenB / avgLenB);
          tfScore += 2.05 * ((inB * (k1 + 1)) / (inB + k1 * normB) + delta);
        }
        if (inC > 0 && freq <= maxDfZoneC) {
          const normC = 1 - bC + bC * (lenC / avgLenC);
          tfScore += 0.80 * ((inC * (k1 + 1)) / (inC + k1 * normC));
        }
        const weight = tfScore * (0.35 + idf * 0.82);
        const qWeight100 = Math.max(1, Math.min(32000, Math.round(weight * 100)));
        const entry = ensureTerm(tok, idf);
        entry.postings.push(idx, qWeight100);
        if (idf >= 2.1 && (inA > 0 || inB > 0)) {
          const bit = entry.hi & 63;
          if (bit < 32) sLo |= (1 << bit);
          else sHi |= (1 << (bit - 32));
        }
        if (inA > 0 || (inB > 0 && freq <= maxDfZoneC && !tok.includes('_'))) {
          (jsonPostings[tok] || (jsonPostings[tok] = [])).push(idx, Math.max(1, Math.round(weight * 10)));
        }
      }
      for (const [tok, negTf] of zN.entries()) {
        if (zA.has(tok) || zB.has(tok) || tok.includes('_')) continue;
        const freq = df.get(tok) || 1;
        if (freq > maxDfZoneB || freq < 2) continue;
        const idf = Math.log(1 + (N - freq + 0.5) / (freq + 0.5));
        const negWeight100 = -Math.max(20, Math.min(32000, Math.round((1.6 + Math.min(1.5, negTf * 0.4)) * idf * 100)));
        ensureTerm(tok, idf).postings.push(idx, negWeight100);
      }
      sigLo[idx] = sLo >>> 0;
      sigHi[idx] = sHi >>> 0;
    }
    const sortedTerms = Array.from(termMap.values()).sort((a, b) => (a.hi !== b.hi ? a.hi - b.hi : a.lo - b.lo));
    const T = sortedTerms.length;
    const termIdxByTok = new Map();
    let totalPostings = 0;
    for (let i = 0; i < T; i += 1) {
      termIdxByTok.set(sortedTerms[i].tok, i);
      totalPostings += sortedTerms[i].postings.length >>> 1;
    }
    const fuzzyVocab = [];
    for (const tok of fuzzyCandidateSet) {
      const tIdx = termIdxByTok.get(tok);
      if (tIdx !== undefined && fuzzyVocab.length < 65000) fuzzyVocab.push({ tok, termIdx: tIdx });
    }
    const V = fuzzyVocab.length;
    const vocabTermIdx = new Uint32Array(V);
    const vocabTriCount = new Uint8Array(V);
    const vocabStrOff = new Uint32Array(V + 1);
    const vocabBufs = [];
    let vocabCursor = 0;
    const triPostMap = new Map();
    for (let vId = 0; vId < V; vId += 1) {
      const { tok, termIdx } = fuzzyVocab[vId];
      vocabTermIdx[vId] = termIdx;
      vocabStrOff[vId] = vocabCursor;
      const b = Buffer.from(tok, 'utf8');
      vocabBufs.push(b);
      vocabCursor += b.length;
      const tris = extractTrigrams(tok);
      vocabTriCount[vId] = Math.min(255, tris.length);
      for (let j = 0; j < tris.length; j += 1) {
        let list = triPostMap.get(tris[j]);
        if (!list) { list = []; triPostMap.set(tris[j], list); }
        list.push(vId);
      }
    }
    vocabStrOff[V] = vocabCursor;
    const vocabArenaBuf = Buffer.concat(vocabBufs, vocabCursor);
    const sortedTriEntries = Array.from(triPostMap.entries()).sort((a, b) => a[0] - b[0]);
    const G = sortedTriEntries.length;
    let totalTriPostings = 0;
    for (let i = 0; i < G; i += 1) totalTriPostings += sortedTriEntries[i][1].length;
    const arenaChunks = [];
    const baseBuf = Buffer.from(`${baseDir}\0`, 'utf8');
    arenaChunks.push(baseBuf);
    let arenaCursor = baseBuf.length;
    const skillMetaOff = new Uint32Array(skills.length + 1);
    const skillFlags = new Uint32Array(skills.length);
    for (let i = 0; i < skills.length; i += 1) {
      skillMetaOff[i] = arenaCursor;
      const sk = skills[i];
      skillFlags[i] = sk.flags;
      const recBuf = Buffer.from(`${sk.folder}\0${sk.name === sk.folder ? '' : sk.name}\0${sk.description}\0`, 'utf8');
      arenaChunks.push(recBuf);
      arenaCursor += recBuf.length;
    }
    skillMetaOff[skills.length] = arenaCursor;
    const arenaBuf = Buffer.concat(arenaChunks, arenaCursor);
    const HEADER_BYTES = 48;
    const offHashLo = HEADER_BYTES;
    const offHashHi = offHashLo + 4 * T;
    const offPostStart = offHashHi + 4 * T;
    const offIdfQ = offPostStart + 4 * (T + 1);
    const offSkillMeta = align4(offIdfQ + 2 * T);
    const offSkillFlags = offSkillMeta + 4 * (skills.length + 1);
    const offSigLo = offSkillFlags + 4 * skills.length;
    const offSigHi = offSigLo + 4 * skills.length;
    const offPostSkill = offSigHi + 4 * skills.length;
    const offPostWeight = offPostSkill + 2 * totalPostings;
    const offVocabTermIdx = align4(offPostWeight + 2 * totalPostings);
    const offVocabStrOff = offVocabTermIdx + 4 * V;
    const offVocabTriCnt = offVocabStrOff + 4 * (V + 1);
    const offTriHash = align4(offVocabTriCnt + V);
    const offTriStart = offTriHash + 4 * G;
    const offTriVocabId = offTriStart + 4 * (G + 1);
    const offArena = align4(offTriVocabId + 2 * totalTriPostings);
    const offVocabArena = offArena + arenaBuf.length;
    const outBuf = Buffer.allocUnsafe(offVocabArena + vocabArenaBuf.length);
    const fp64 = typeof fingerprint64 === 'bigint' ? (fingerprint64 & 0xffffffffffffffffn) : (BigInt(Math.trunc(fingerprint64)) & 0xffffffffffffffffn);
    outBuf.writeUInt32LE(MAGIC_SKR, 0);
    outBuf.writeUInt32LE(SCHEMA_CSR, 4);
    outBuf.writeUInt32LE(skills.length, 8);
    outBuf.writeUInt32LE(T, 12);
    outBuf.writeUInt32LE(totalPostings, 16);
    outBuf.writeUInt32LE(arenaBuf.length, 20);
    outBuf.writeBigUInt64LE(fp64, 24);
    outBuf.writeUInt32LE(V, 32);
    outBuf.writeUInt32LE(G, 36);
    outBuf.writeUInt32LE(totalTriPostings, 40);
    outBuf.writeUInt32LE(vocabArenaBuf.length, 44);
    const vHashLo = new Uint32Array(outBuf.buffer, outBuf.byteOffset + offHashLo, T);
    const vHashHi = new Uint32Array(outBuf.buffer, outBuf.byteOffset + offHashHi, T);
    const vPostStart = new Uint32Array(outBuf.buffer, outBuf.byteOffset + offPostStart, T + 1);
    const vIdfQ = new Uint16Array(outBuf.buffer, outBuf.byteOffset + offIdfQ, T);
    const vPostSkill = new Uint16Array(outBuf.buffer, outBuf.byteOffset + offPostSkill, totalPostings);
    const vPostWeight = new Int16Array(outBuf.buffer, outBuf.byteOffset + offPostWeight, totalPostings);
    let pCursor = 0;
    for (let i = 0; i < T; i += 1) {
      const entry = sortedTerms[i];
      vHashHi[i] = entry.hi;
      vHashLo[i] = entry.lo;
      vIdfQ[i] = entry.idfQ;
      vPostStart[i] = pCursor;
      const flat = entry.postings;
      for (let j = 0; j < flat.length; j += 2) {
        vPostSkill[pCursor] = flat[j];
        vPostWeight[pCursor] = flat[j + 1];
        pCursor += 1;
      }
    }
    vPostStart[T] = pCursor;
    new Uint32Array(outBuf.buffer, outBuf.byteOffset + offSkillMeta, skills.length + 1).set(skillMetaOff);
    new Uint32Array(outBuf.buffer, outBuf.byteOffset + offSkillFlags, skills.length).set(skillFlags);
    new Uint32Array(outBuf.buffer, outBuf.byteOffset + offSigLo, skills.length).set(sigLo);
    new Uint32Array(outBuf.buffer, outBuf.byteOffset + offSigHi, skills.length).set(sigHi);
    new Uint32Array(outBuf.buffer, outBuf.byteOffset + offVocabTermIdx, V).set(vocabTermIdx);
    new Uint32Array(outBuf.buffer, outBuf.byteOffset + offVocabStrOff, V + 1).set(vocabStrOff);
    new Uint8Array(outBuf.buffer, outBuf.byteOffset + offVocabTriCnt, V).set(vocabTriCount);
    const vTriHash = new Uint32Array(outBuf.buffer, outBuf.byteOffset + offTriHash, G);
    const vTriStart = new Uint32Array(outBuf.buffer, outBuf.byteOffset + offTriStart, G + 1);
    const vTriVocab = new Uint16Array(outBuf.buffer, outBuf.byteOffset + offTriVocabId, totalTriPostings);
    let tCursor = 0;
    for (let i = 0; i < G; i += 1) {
      vTriHash[i] = sortedTriEntries[i][0];
      vTriStart[i] = tCursor;
      const vList = sortedTriEntries[i][1];
      for (let j = 0; j < vList.length; j += 1) vTriVocab[tCursor++] = vList[j];
    }
    vTriStart[G] = tCursor;
    arenaBuf.copy(outBuf, offArena);
    vocabArenaBuf.copy(outBuf, offVocabArena);
    const jsonPayload = {
      v: 4, b: baseDir, d: fp64.toString(16).padStart(16, '0'),
      s: skills.map((sk) => [sk.folder, sk.name === sk.folder ? '' : sk.name, sk.description]),
      p: jsonPostings,
    };
    return {
      binBuffer: outBuf,
      jsonString: JSON.stringify(jsonPayload),
      numTerms: T,
      numPostings: totalPostings,
      numFuzzyVocab: V,
      numTrigrams: G,
    };
  }
  function cacheIsStale(skillsDir, cachePath) {
    const { digestHex } = computeDirectoryDigest(skillsDir);
    return !cacheHeaderIsValid(cachePath, digestHex);
  }
  return { parseSkillMd, scanSkillsIncremental, buildBinaryAndJsonIndex, cacheIsStale };
}
function nextPow2(v) { let p = 1024; while (p < v) p <<= 1; return p; }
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
    folderIdMap: null,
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
function getFolderIdMap(idxView) {
  if (idxView.folderIdMap) return idxView.folderIdMap;
  const m = new Map();
  for (let i = 0; i < idxView.N; i += 1) m.set(decodeFolderTupleFast(idxView, i)[1], i);
  idxView.folderIdMap = m;
  return m;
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
module.exports = {
  createIndexer, extractTrigrams, computeDirectoryDigest, cacheHeaderIsValid,
  mountBinaryIndex, decodeSkillMeta, decodeFolderTupleFast, getFolderIdMap, lookupTermO1,
  MAGIC_SKR, SCHEMA_CSR,
};
