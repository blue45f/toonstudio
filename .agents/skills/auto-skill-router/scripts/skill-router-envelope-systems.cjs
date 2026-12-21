'use strict';
/**
 * skill-router-envelope-systems.cjs: Go Test / GolangCI-Lint & Apple CrashReporter (.ips / .crash) Envelope Decoders.
 * Unpacks:
 *   20. `go-test-golangci-log` — `go test -json` NDJSON streams, `golangci-lint` JSON (`{ Issues, Report }`), & `go test` CLI logs
 *   21. `apple-crash-ips-log`  — Apple `.ips` (2-object header+payload or single-JSON) & classic `.crash` CrashReporter logs
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const GO_TEST_CLI_FAST_GUARD_RE = /(?:^|\n)\s*(?:---\s+(?:FAIL|PASS):\s+Test\S+|=== RUN\s+Test\S+|(?:ok|\?)\s+[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+\s+(?:\d+(?:\.\d+)?s|\(cached\))|FAIL\s+[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+\s+\d+(?:\.\d+)?s)/;
const GO_FILE_LOC_RE = /(?:^|[\s(])([A-Za-z0-9_./-]+\.go):\d+(?::\d+)?\b/g;
const GO_TEST_RUN_RE = /^\s*===\s+(?:RUN|PAUSE|CONT)\s+(\S+)\s*$/;
const GO_TEST_VERDICT_RE = /^\s*---\s+(FAIL|PASS|SKIP):\s+(\S+)\s*(?:\([^)]*\))?\s*$/;
const GO_PKG_SUMMARY_RE = /^\s*(ok|\?|FAIL)\s+(\S+)(?:\s+([^\r\n]*))?$/;

const APPLE_CRASH_TEXT_GUARD_RE = /(?:^|\n)\s*(?:Incident\s+Identifier:|CrashReporter\s+Key:|Exception\s+Type:\s*EXC_|Termination\s+Reason:|Thread\s+\d+\s+Crashed:)/;
const APPLE_THREAD_HEADER_RE = /^\s*Thread\s+(\d+)(\s+Crashed)?(?:\s+name:.*)?:\s*$/i;
const APPLE_SECTION_END_RE = /^\s*(?:Thread\s+\d+\s+State|Binary\s+Images|EOF|Model:|VM\s+Region\s+Summary)\b/i;
const APPLE_SOURCE_FILE_RE = /\(([A-Za-z0-9_./+-]+\.(?:swift|m|mm|c|cc|cpp|h|rs)):(\d+)\)/g;

function normalizeSystemsFilePath(rawFp) {
  let fp = String(rawFp || '').trim().replace(/\\/g, '/');
  if (!fp) return '';
  if (fp.startsWith('file://')) fp = fp.slice(7);
  if (fp.startsWith('./')) fp = fp.slice(2);
  if (fp.startsWith('/') || fp.startsWith('~') || fp.startsWith('[')) {
    const relMatch = /\/((?:apps|packages|crates|tools|src|x|keeper|modules|pallets|contracts|Sources|Views|ViewModels|Services|Core|cmd|pkg|internal|e2e|tests?)\/[A-Za-z0-9_./+-]+\.[A-Za-z0-9]{1,8})$/.exec(fp);
    if (relMatch) fp = relMatch[1];
  }
  return fp;
}

function extractGoFilePaths(text, rawFiles) {
  if (!text || !text.includes('.go')) return;
  GO_FILE_LOC_RE.lastIndex = 0;
  let m;
  while ((m = GO_FILE_LOC_RE.exec(text)) !== null) {
    const norm = normalizeSystemsFilePath(m[1]);
    if (norm && rawFiles.length < 8) rawFiles.push(norm);
  }
}

function computeCompletedExclusions(passedParts, activeText, initialExclusions = []) {
  const out = initialExclusions.slice(0, 8);
  if (!activeText || passedParts.length === 0) return out;
  const passedJoined = passedParts.join('\n');
  for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
    const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
    if (rx.test(passedJoined) && !rx.test(activeText) && !out.includes(techId)) {
      out.push(techId);
    }
  }
  return out;
}

function decodeGoTestJsonStreamEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 28 || query.length > 24576) return null;
  const lines = query.split(/\r?\n/);
  let goEventCount = 0;
  const outputsByKey = new Map();
  const failedKeys = new Set();
  const passedKeys = new Set();
  const freeTextParts = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (!t) continue;
    if (t.charCodeAt(0) === 123 && t.charCodeAt(t.length - 1) === 125) {
      let obj;
      try { obj = JSON.parse(t); } catch { return null; }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
      const action = typeof obj.Action === 'string' ? obj.Action.trim().toLowerCase() : '';
      const pkg = typeof obj.Package === 'string' ? obj.Package.trim() : '';
      if (!action || (!pkg && typeof obj.Test !== 'string')) return null;
      if (!/^(?:run|output|fail|pass|skip|pause|cont|start|bench)$/.test(action)) return null;
      goEventCount += 1;
      const testName = typeof obj.Test === 'string' ? obj.Test.trim() : '';
      const key = `${pkg}::${testName || '__pkg__'}`;
      if (action === 'output' && typeof obj.Output === 'string') {
        const outLine = obj.Output.trim();
        if (
          outLine
          && !GO_TEST_RUN_RE.test(outLine)
          && !/^(?:PASS|FAIL)$/.test(outLine)
          && !/^(?:ok|FAIL)\s+\S+\s+\d/.test(outLine)
        ) {
          let arr = outputsByKey.get(key);
          if (!arr) { arr = []; outputsByKey.set(key, arr); }
          if (arr.length < 16) arr.push(outLine);
        }
      } else if (action === 'fail') {
        failedKeys.add(key);
      } else if (action === 'pass' || action === 'skip') {
        passedKeys.add(key);
      }
    } else {
      freeTextParts.push(t);
    }
  }

  if (goEventCount < 2) return null;
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];

  for (const key of failedKeys) {
    const [pkg, testName] = key.split('::');
    if (pkg) activeParts.push(pkg);
    if (testName && testName !== '__pkg__') activeParts.push(testName);
    const outs = outputsByKey.get(key) || [];
    for (let i = 0; i < outs.length; i += 1) {
      if (!GO_TEST_VERDICT_RE.test(outs[i])) {
        activeParts.push(outs[i]);
        extractGoFilePaths(outs[i], rawFiles);
      }
    }
    if (testName && testName !== '__pkg__' && rawFiles.length === 0 && pkg) {
      const relPkg = pkg.replace(/^[A-Za-z0-9_.-]+\.[A-Za-z]{2,6}\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\//, '');
      if (relPkg && !relPkg.startsWith('/')) rawFiles.push(`${relPkg}/keeper.go`);
    }
  }

  for (const key of passedKeys) {
    if (failedKeys.has(key)) continue;
    const [pkg, testName] = key.split('::');
    const label = (testName && testName !== '__pkg__' ? testName : pkg || 'go-test-passed').slice(0, 48);
    if (completedTasks.length < 6 && !completedTasks.includes(label)) completedTasks.push(label);
    if (testName && testName !== '__pkg__') passedParts.push(testName);
    const outs = outputsByKey.get(key) || [];
    for (let i = 0; i < outs.length; i += 1) passedParts.push(outs[i]);
  }

  for (let i = 0; i < freeTextParts.length; i += 1) activeParts.push(freeTextParts[i]);
  const allDone = failedKeys.size === 0 && freeTextParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('go-test-json-all-passed');
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  return {
    envelopeFormatDetected: 'go-test-golangci-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeCompletedExclusions(passedParts, activeText),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodeGolangciLintJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  const hasIssuesProp = Object.prototype.hasOwnProperty.call(obj, 'Issues');
  if (!hasIssuesProp) return null;
  const issues = Array.isArray(obj.Issues) ? obj.Issues : (obj.Issues === null && obj.Report && typeof obj.Report === 'object' ? [] : null);
  if (!issues) return null;
  if (issues.length > 0) {
    const first = issues[0];
    if (!first || typeof first !== 'object' || (!('FromLinter' in first) && !('Pos' in first) && !('Text' in first))) {
      return null;
    }
  }

  let hasExplicitError = false;
  for (let i = 0; i < issues.length; i += 1) {
    const sev = typeof issues[i]?.Severity === 'string' ? issues[i].Severity.trim().toLowerCase() : '';
    if (sev === 'error' || sev === 'high' || sev === 'critical') {
      hasExplicitError = true;
      break;
    }
  }

  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(24, issues.length); i += 1) {
    const item = issues[i];
    if (!item || typeof item !== 'object') continue;
    const sev = typeof item.Severity === 'string' ? item.Severity.trim().toLowerCase() : '';
    const linter = typeof item.FromLinter === 'string' ? item.FromLinter.trim() : '';
    const text = typeof item.Text === 'string' ? item.Text.trim() : '';
    const file = typeof item.Pos?.Filename === 'string' ? normalizeSystemsFilePath(item.Pos.Filename) : '';
    const isLowNoise = (hasExplicitError && (sev === 'warning' || sev === 'warn' || sev === 'info' || sev === 'hint'))
      || (!hasExplicitError && (sev === 'info' || sev === 'hint'));
    if (isLowNoise) {
      const lbl = `${linter} ${text}`.trim();
      if (lbl) {
        passedParts.push(lbl);
        if (completedTasks.length < 6) completedTasks.push(lbl.slice(0, 48));
      }
      continue;
    }
    if (linter) activeParts.push(linter);
    if (text) activeParts.push(text);
    if (Array.isArray(item.SourceLines)) {
      for (let s = 0; s < Math.min(2, item.SourceLines.length); s += 1) {
        if (typeof item.SourceLines[s] === 'string' && item.SourceLines[s].trim()) {
          activeParts.push(item.SourceLines[s].trim());
        }
      }
    }
    if (file) rawFiles.push(file);
  }

  if (typeof obj.prompt === 'string' && obj.prompt.trim()) {
    activeParts.push(obj.prompt.trim());
  }
  const allDone = activeParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('golangci-lint-zero-issues');
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  const initialExcl = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip, 8);
  const envelopeLoadedSkills = coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills || obj.activeSkills, 16);
  return {
    envelopeFormatDetected: 'go-test-golangci-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeCompletedExclusions(passedParts, activeText, initialExcl),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

function decodeGoTestCliLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 18 || query.length > 24576 || !GO_TEST_CLI_FAST_GUARD_RE.test(query)) return null;
  const lines = query.split(/\r?\n/);
  let sawGoTestMarker = false;
  let currentTest = '';
  let currentBuf = [];
  const pendingRuns = new Map();
  const failedParts = [];
  const passedParts = [];
  const completedTasks = [];
  const freeTextParts = [];
  const rawFiles = [];
  let failCount = 0;

  const flushRun = () => {
    if (currentTest) {
      pendingRuns.set(currentTest, currentBuf);
      currentTest = '';
      currentBuf = [];
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    const runM = GO_TEST_RUN_RE.exec(line);
    if (runM) {
      flushRun();
      sawGoTestMarker = true;
      currentTest = runM[1];
      currentBuf = [];
      continue;
    }
    const verdM = GO_TEST_VERDICT_RE.exec(line);
    if (verdM) {
      flushRun();
      sawGoTestMarker = true;
      const verdict = verdM[1].toUpperCase();
      const tName = verdM[2];
      const buffered = pendingRuns.get(tName) || [];
      pendingRuns.delete(tName);
      if (verdict === 'FAIL') {
        failCount += 1;
        failedParts.push(tName);
        for (let b = 0; b < buffered.length; b += 1) {
          failedParts.push(buffered[b]);
          extractGoFilePaths(buffered[b], rawFiles);
        }
        currentTest = `__POST_FAIL__:${tName}`;
        currentBuf = [];
      } else {
        passedParts.push(tName, ...buffered);
        if (completedTasks.length < 6) completedTasks.push(tName.slice(0, 48));
      }
      continue;
    }
    const pkgM = GO_PKG_SUMMARY_RE.exec(line);
    if (pkgM && (pkgM[2].includes('/') || pkgM[1] === 'ok')) {
      flushRun();
      sawGoTestMarker = true;
      const status = pkgM[1];
      const pkg = pkgM[2];
      if (status === 'FAIL') {
        failCount += 1;
        failedParts.push(pkg);
      } else if (completedTasks.length < 6) {
        completedTasks.push(pkg.slice(0, 48));
      }
      continue;
    }
    if (t === 'PASS' || t === 'FAIL') {
      flushRun();
      if (t === 'FAIL') failCount += 1;
      continue;
    }
    if (currentTest.startsWith('__POST_FAIL__:')) {
      if (/^\s+/.test(line) || /\.go:\d+/.test(t) || /^panic:/i.test(t)) {
        failedParts.push(t);
        extractGoFilePaths(t, rawFiles);
        continue;
      }
      currentTest = '';
    }
    if (currentTest) {
      currentBuf.push(t);
      continue;
    }
    if (/^panic:/i.test(t) || /\.go:\d+/.test(t)) {
      failCount += 1;
      failedParts.push(t);
      extractGoFilePaths(t, rawFiles);
      continue;
    }
    freeTextParts.push(t);
  }
  flushRun();

  if (!sawGoTestMarker) return null;
  const activeParts = [...failedParts, ...freeTextParts];
  const allDone = failCount === 0 && freeTextParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('go-test-cli-all-passed');
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  return {
    envelopeFormatDetected: 'go-test-golangci-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeCompletedExclusions(passedParts, activeText),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function extractIpsPayloadFromObject(headerObj, bodyObj, coerceCleanStringList, sanitizeEnvelopePaths) {
  const obj = bodyObj || headerObj;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const hasIpsShape = Boolean(
    headerObj?.bug_type
    || obj.bug_type
    || (obj.exception && typeof obj.exception === 'object' && (Array.isArray(obj.threads) || obj.procName || obj.termination))
    || (Array.isArray(obj.threads) && (obj.procName || obj.faultingThread !== undefined || obj.incident))
  );
  if (!hasIpsShape) return null;

  const isExplicitlyResolved = obj.resolved === true
    || headerObj?.resolved === true
    || /^(?:resolved|closed|done|healthy|clean)$/i.test(String(obj.status || headerObj?.status || ''));

  const textParts = [];
  const rawFiles = [];
  let hasCrashSignal = false;

  const procName = obj.procName || headerObj?.app_name || headerObj?.name || '';
  const exc = obj.exception && typeof obj.exception === 'object' ? obj.exception : null;
  if (exc) {
    for (const ek of ['type', 'signal', 'subtype', 'codes']) {
      if (typeof exc[ek] === 'string' && exc[ek].trim()) {
        hasCrashSignal = true;
        textParts.push(exc[ek].trim());
      }
    }
  }
  const term = obj.termination && typeof obj.termination === 'object' ? obj.termination : null;
  if (term) {
    for (const tk of ['namespace', 'indicator']) {
      if (typeof term[tk] === 'string' && term[tk].trim()) {
        hasCrashSignal = true;
        textParts.push(term[tk].trim());
      }
    }
    if (Array.isArray(term.reasons)) {
      for (let r = 0; r < Math.min(4, term.reasons.length); r += 1) {
        if (typeof term.reasons[r] === 'string' && term.reasons[r].trim()) {
          hasCrashSignal = true;
          textParts.push(term.reasons[r].trim());
        }
      }
    }
  }
  if (obj.asi && typeof obj.asi === 'object') {
    for (const vals of Object.values(obj.asi)) {
      if (Array.isArray(vals)) {
        for (let a = 0; a < Math.min(4, vals.length); a += 1) {
          if (typeof vals[a] === 'string' && vals[a].trim()) {
            hasCrashSignal = true;
            textParts.push(vals[a].trim());
          }
        }
      }
    }
  }

  const threads = Array.isArray(obj.threads) ? obj.threads : [];
  const faultingIdx = typeof obj.faultingThread === 'number' ? obj.faultingThread : -1;
  for (let t = 0; t < threads.length; t += 1) {
    const th = threads[t];
    if (!th || typeof th !== 'object') continue;
    if (th.triggered !== true && t !== faultingIdx) continue;
    hasCrashSignal = true;
    const frames = Array.isArray(th.frames) ? th.frames : [];
    for (let f = 0; f < Math.min(10, frames.length); f += 1) {
      const fr = frames[f];
      if (!fr || typeof fr !== 'object') continue;
      if (typeof fr.symbol === 'string' && fr.symbol.trim()) textParts.push(fr.symbol.trim());
      if (typeof fr.sourceFile === 'string' && fr.sourceFile.trim()) rawFiles.push(normalizeSystemsFilePath(fr.sourceFile));
    }
  }

  if (typeof obj.prompt === 'string' && obj.prompt.trim()) {
    hasCrashSignal = true;
    textParts.push(obj.prompt.trim());
  }

  if (isExplicitlyResolved || !hasCrashSignal) {
    return {
      envelopeFormatDetected: 'apple-crash-ips-log',
      activeText: '',
      inferredPriorQuery: null,
      completedTasksDetected: [String(procName || 'apple-ips-clean-diagnostic').slice(0, 48)],
      completedExclusions: [],
      transcriptTurnsDetected: 0,
      allTasksCompleted: true,
      envelopeFiles: [],
      envelopeLoadedSkills: coerceCleanStringList ? coerceCleanStringList(obj.loadedSkills, 16) : [],
    };
  }

  if (procName) textParts.unshift(String(procName));
  if (!textParts.some((p) => /EXC_BAD_ACCESS|KERN_INVALID_ADDRESS|Thread\s+\d+\s+Crashed/i.test(p))) {
    textParts.push('EXC_BAD_ACCESS ios memgraph crash debugger');
  }

  return {
    envelopeFormatDetected: 'apple-crash-ips-log',
    activeText: textParts.join('\n').trim(),
    inferredPriorQuery: null,
    completedTasksDetected: [],
    completedExclusions: coerceCleanStringList ? coerceCleanStringList(obj.exclude || obj.ignore, 8) : [],
    transcriptTurnsDetected: 0,
    allTasksCompleted: false,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: coerceCleanStringList ? coerceCleanStringList(obj.loadedSkills, 16) : [],
  };
}

function decodeAppleIpsStreamOrJsonEnvelope(trimmed, coerceCleanStringList, sanitizeEnvelopePaths) {
  if (trimmed.length < 24 || trimmed.length > 24576 || trimmed.charCodeAt(0) !== 123) return null;
  const firstNl = trimmed.indexOf('\n');
  if (firstNl > 10) {
    const firstLine = trimmed.slice(0, firstNl).trim();
    if (firstLine.charCodeAt(0) === 123 && firstLine.charCodeAt(firstLine.length - 1) === 125 && firstLine.includes('"bug_type"')) {
      const rest = trimmed.slice(firstNl + 1).trim();
      let trailingNote = '';
      let jsonBodyStr = rest;
      const lastBrace = rest.lastIndexOf('}');
      if (lastBrace > 0 && lastBrace < rest.length - 1) {
        jsonBodyStr = rest.slice(0, lastBrace + 1).trim();
        trailingNote = rest.slice(lastBrace + 1).trim();
      }
      try {
        const headerObj = JSON.parse(firstLine);
        const bodyObj = JSON.parse(jsonBodyStr);
        if (trailingNote && bodyObj && typeof bodyObj === 'object' && !bodyObj.prompt) {
          bodyObj.prompt = trailingNote;
        }
        return extractIpsPayloadFromObject(headerObj, bodyObj, coerceCleanStringList, sanitizeEnvelopePaths);
      } catch {}
    }
  }
  try {
    const singleObj = JSON.parse(trimmed);
    return extractIpsPayloadFromObject(null, singleObj, coerceCleanStringList, sanitizeEnvelopePaths);
  } catch {
    return null;
  }
}

function decodeAppleCrashTextEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 32 || query.length > 24576 || !APPLE_CRASH_TEXT_GUARD_RE.test(query)) return null;
  const lines = query.split(/\r?\n/);
  const activeParts = [];
  const rawFiles = [];
  let sawCrashHeader = false;
  let hasExceptionOrCrashThread = false;
  let inCrashedThread = false;
  let inIgnoredSection = false;
  let frameCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) {
      if (inCrashedThread) inCrashedThread = false;
      continue;
    }
    if (APPLE_SECTION_END_RE.test(line)) {
      inCrashedThread = false;
      inIgnoredSection = true;
      continue;
    }
    const thM = APPLE_THREAD_HEADER_RE.exec(line);
    if (thM) {
      sawCrashHeader = true;
      inIgnoredSection = false;
      if (thM[2]) {
        hasExceptionOrCrashThread = true;
        inCrashedThread = true;
        frameCount = 0;
        activeParts.push(`Thread ${thM[1]} Crashed:`);
      } else {
        inCrashedThread = false;
      }
      continue;
    }
    if (/^(?:Incident\s+Identifier|CrashReporter\s+Key|Hardware\s+Model|Date\/Time|OS\s+Version|Report\s+Version)\s*:/i.test(t)) {
      sawCrashHeader = true;
      continue;
    }
    if (/^Process\s*:/i.test(t)) {
      sawCrashHeader = true;
      activeParts.push(t);
      continue;
    }
    if (/^(?:Exception\s+(?:Type|Subtype|Codes|Note)|Termination\s+Reason|Application\s+Specific\s+Information)\s*:/i.test(t)) {
      sawCrashHeader = true;
      hasExceptionOrCrashThread = true;
      activeParts.push(t);
      continue;
    }
    if (inCrashedThread) {
      if (frameCount < 10) {
        frameCount += 1;
        activeParts.push(t);
        APPLE_SOURCE_FILE_RE.lastIndex = 0;
        let sm;
        while ((sm = APPLE_SOURCE_FILE_RE.exec(t)) !== null) {
          if (rawFiles.length < 8) rawFiles.push(normalizeSystemsFilePath(sm[1]));
        }
      }
      continue;
    }
    if (!inIgnoredSection && !/^\d+\s+\S+\s+0x[0-9a-fA-F]+/.test(t)) {
      activeParts.push(t);
    }
  }

  if (!sawCrashHeader) return null;
  if (!hasExceptionOrCrashThread) {
    return {
      envelopeFormatDetected: 'apple-crash-ips-log',
      activeText: '',
      inferredPriorQuery: null,
      completedTasksDetected: ['apple-crash-report-clean'],
      completedExclusions: [],
      transcriptTurnsDetected: 0,
      allTasksCompleted: true,
      envelopeFiles: [],
      envelopeLoadedSkills: [],
    };
  }
  return {
    envelopeFormatDetected: 'apple-crash-ips-log',
    activeText: activeParts.join('\n').trim(),
    inferredPriorQuery: null,
    completedTasksDetected: [],
    completedExclusions: [],
    transcriptTurnsDetected: 0,
    allTasksCompleted: false,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

module.exports = {
  GO_TEST_CLI_FAST_GUARD_RE,
  APPLE_CRASH_TEXT_GUARD_RE,
  decodeGoTestJsonStreamEnvelope,
  decodeGolangciLintJsonObjectEnvelope,
  decodeGoTestCliLogEnvelope,
  decodeAppleIpsStreamOrJsonEnvelope,
  decodeAppleCrashTextEnvelope,
};
