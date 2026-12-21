'use strict';
/**
 * skill-router-envelope-lint.cjs: Structured ESLint/Biome JSON, TypeScript (`tsc`/`tsgo`) Compiler Log,
 * Pytest Console Log & Ruff/Mypy/Pyright Python Static-Analysis Decoders for SKR4+ v5.8.0.
 * Unpacks:
 *   - `eslint-biome-json`    — ESLint `--format json` top-level JSON Array & Biome `--reporter=json`
 *   - `tsc-compiler-log`     — TypeScript (`tsc` / `tsgo`) classic & pretty ANSI logs
 *   - `pytest-console-log`   — Pytest session/failure/summary terminal logs (`=== FAILURES ===`, `E   ...`, `FAILED a.py::fn`)
 *   - `ruff-mypy-pyright-log`— Ruff JSON Array, Pyright `--outputjson`, and Mypy/Ruff concise CLI diagnostics
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const ANSI_ESCAPE_RE = /\u001b\[[0-9;]*[A-Za-z]|\r/g;
const TSC_CLASSIC_DIAG_RE = /^([^\s:(][^\n:(]*\.[cm]?[jt]sx?)\((\d+),(\d+)\):\s*(error|warning)\s+(TS\d{4,5}):\s*(.+)$/i;
const TSC_PRETTY_DIAG_RE = /^([^\s:][^\n:]*\.[cm]?[jt]sx?):(\d+):(\d+)\s*-\s*(error|warning)\s+(TS\d{4,5}):\s*(.+)$/i;
const TSC_CODE_FRAME_RE = /^(?:\d+\s+.*|~+|\d+\s*\|\s*.*)$/;
const TSC_CONTINUATION_RE = /^\s{2,}(?:Type|Property|Argument|Overload|Target|Source|The\s+expected|Cannot|Object|Types\s+of|Index\s+signature)\b(.+)$/;
const TSC_ZERO_ERRORS_RE = /^Found\s+0\s+errors(?:\s+in\s+\d+\s+files?)?\.?$/i;
const TSC_SUMMARY_NOISE_RE = /^(?:Found\s+\d+\s+errors?(?:\s+in\s+.+)?|Errors\s+Files|\d+\s+[^\s:]+\.[cm]?[jt]sx?(?::\d+)?)$/i;
const TSC_FAST_GUARD_RE = /(?:error(?:\u001b\[[0-9;]*m|\s)+TS\d{4,5}\b|Found\s+0\s+errors\b)/i;

const PYTEST_FAST_GUARD_RE = /(?:={3,}\s*(?:test session starts|FAILURES|ERRORS|short test summary info|\d+\s+(?:passed|failed|error)s?(?:,\s*\d+\s+[a-z]+)*\s+in\s+[\d.]+s)\s*={3,}|(?:^|\n)\s*FAILED\s+[^\s:]+\.py::\S+)/i;
const PYTEST_SUMMARY_FAIL_RE = /^(?:FAILED|ERROR)\s+([^\s:]+\.py)(?:::([^\s-]+))?(?:\s+-\s+(.+))?$/;
const PYTEST_SUMMARY_PASS_RE = /^(?:PASSED|SKIPPED)\s+([^\s:]+\.py)(?:::(\S+))?$/;
const PYTEST_DOT_PASS_RE = /^([^\s:]+\.py)\s+\.+(?:\s+\[\s*\d+%\])?$/;
const PYTEST_TB_FILE_RE = /^([^\s:]+\.py):(\d+):\s*(.*)$/;
const PYTEST_FOOTER_PASS_ONLY_RE = /^={3,}\s*(\d+)\s+passed(?:,\s*\d+\s+(?:skipped|warnings?|deselected|xfailed))*\s+in\s+[\d.]+s\s*={3,}$/i;
const PYTEST_FOOTER_FAIL_RE = /^={3,}\s*.*\b(\d+)\s+(?:failed|errors?)\b.*\s+in\s+[\d.]+s\s*={3,}$/i;

const RUFF_MYPY_CLI_FAST_GUARD_RE = /(?:[^\s:]+\.pyi?:\d+:(?:\d+:)?\s*(?:error:|note:|[A-Z]{1,4}\d{3,4}\b)|Success:\s*no\s+issues\s+found\s+in\s+\d+\s+source\s+files?\b|0\s+errors,\s+0\s+warnings,\s+0\s+informations\b)/i;
const MYPY_DIAG_LINE_RE = /^([^\s:]+\.pyi?):(\d+):(?:\d+:)?\s*(error|warning|note):\s*(.+)$/i;
const RUFF_CLI_LINE_RE = /^([^\s:]+\.pyi?):(\d+):(\d+):\s*([A-Z]{1,4}\d{3,4})\s+(?:\[\*\]\s+)?(.+)$/;
const MYPY_ZERO_RE = /^Success:\s*no\s+issues\s+found\s+in\s+\d+\s+source\s+files?\.?$/i;
const PYRIGHT_ZERO_RE = /^0\s+errors,\s+0\s+warnings,\s+0\s+informations\.?$/i;

function stripAnsiCodes(str) {
  if (!str) return '';
  return str.replace(ANSI_ESCAPE_RE, '');
}

function normalizeRunnerFilePath(rawFp) {
  let fp = String(rawFp || '').trim().replace(/\\/g, '/');
  if (!fp) return '';
  if (fp.startsWith('file://')) fp = fp.slice(7);
  if (fp.startsWith('./')) fp = fp.slice(2);
  if (fp.startsWith('/')) {
    const relMatch = /\/((?:apps|packages|crates|tools|src|e2e|tests?|__tests__|drizzle|migrations|server|client|components|lib|app|scripts|dags|pipelines|notebooks)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8})$/.exec(fp);
    if (relMatch) fp = relMatch[1];
  }
  return fp;
}

function collectDistractorExclusions(cleanParts, activeText, seedExclusions = []) {
  const out = seedExclusions.slice(0, 8);
  if (cleanParts.length === 0) return out;
  const cleanJoined = cleanParts.join('\n');
  for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
    const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
    if (rx.test(cleanJoined) && (!activeText || !rx.test(activeText)) && !out.includes(techId)) {
      out.push(techId);
    }
  }
  return out;
}

function expandLintRuleDomainHints(ruleOrCategory, errorParts) {
  if (!ruleOrCategory) return;
  const low = ruleOrCategory.toLowerCase();
  if (low.includes('jsx-a11y') || low.includes('lint/a11y')) {
    errorParts.push('accessibility wcag aria');
  } else if (low.includes('react-hooks') || low.includes('useexhaustivedependencies') || low.includes('usehookat')) {
    errorParts.push('react hooks component rerender');
  } else if (low.includes('playwright')) {
    errorParts.push('playwright e2e verification');
  } else if (low.includes('@next/next') || low.includes('nextjs')) {
    errorParts.push('nextjs ssr cache');
  } else if (low.includes('drizzle')) {
    errorParts.push('drizzle postgres schema');
  } else if (low.includes('@typescript-eslint') || low.includes('lint/suspicious') || low.includes('lint/correctness')) {
    errorParts.push('typescript refactoring hardening');
  }
}

function decodeEslintJsonArrayEnvelope(trimmed, sanitizeEnvelopePaths) {
  if (trimmed.length < 16 || trimmed.length > 24576) return null;
  if (trimmed.charCodeAt(0) !== 91 || trimmed.charCodeAt(trimmed.length - 1) !== 93) return null;
  if (!trimmed.includes('"filePath"') && !trimmed.includes('"messages"')) return null;

  let arr;
  try { arr = JSON.parse(trimmed); } catch { return null; }
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const looksLikeEslintReport = arr.some(
    (e) => e && typeof e === 'object' && !Array.isArray(e)
      && (typeof e.filePath === 'string' || Array.isArray(e.messages))
      && (Array.isArray(e.messages) || typeof e.errorCount === 'number' || typeof e.warningCount === 'number'),
  );
  if (!looksLikeEslintReport) return null;

  let failedCount = 0;
  const errorParts = [];
  const cleanParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(32, arr.length); i += 1) {
    const entry = arr[i];
    if (!entry || typeof entry !== 'object') continue;
    const fp = normalizeRunnerFilePath(entry.filePath || '');
    const msgs = Array.isArray(entry.messages) ? entry.messages : [];
    let fileHasError = false;

    for (let m = 0; m < Math.min(32, msgs.length); m += 1) {
      const msg = msgs[m];
      if (!msg || typeof msg !== 'object') continue;
      const isErr = msg.severity === 2 || msg.fatal === true || msg.severity === 'error';
      const ruleId = typeof msg.ruleId === 'string' ? msg.ruleId.trim() : '';
      const text = typeof msg.message === 'string' ? stripAnsiCodes(msg.message).trim() : '';
      if (isErr) {
        fileHasError = true;
        failedCount += 1;
        if (ruleId) {
          errorParts.push(ruleId);
          expandLintRuleDomainHints(ruleId, errorParts);
        }
        if (text) errorParts.push(text);
      } else if (text || ruleId) {
        cleanParts.push(`${ruleId} ${text}`.trim());
      }
    }

    if (!fileHasError && typeof entry.errorCount === 'number' && entry.errorCount > 0) {
      fileHasError = true;
      failedCount += entry.errorCount;
      if (fp) errorParts.push(fp);
    }

    if (fileHasError) {
      if (fp) rawFiles.push(fp);
    } else {
      const label = (fp || 'eslint-file-clean').slice(0, 48);
      if (completedTasks.length < 6 && !completedTasks.includes(label)) completedTasks.push(label);
      if (fp) cleanParts.push(fp);
    }
  }

  const allClean = failedCount === 0;
  if (allClean && completedTasks.length === 0) completedTasks.push('eslint-json-all-clean');
  const activeText = allClean ? '' : errorParts.join('\n').trim();
  const completedExclusions = allClean ? [] : collectDistractorExclusions(cleanParts, activeText);

  return {
    envelopeFormatDetected: 'eslint-biome-json',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allClean,
    envelopeFiles: allClean ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodeBiomeJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  if (!Array.isArray(obj.diagnostics)) return null;
  const looksLikeBiomeReport = Boolean(
    (obj.summary && typeof obj.summary === 'object')
    || (typeof obj.command === 'string' && /^(?:check|lint|ci|format)$/i.test(obj.command.trim()))
    || obj.diagnostics.some((d) => d && typeof d === 'object' && (typeof d.category === 'string' || d.location)),
  );
  if (!looksLikeBiomeReport) return null;

  let failedCount = 0;
  const errorParts = [];
  const cleanParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(48, obj.diagnostics.length); i += 1) {
    const d = obj.diagnostics[i];
    if (!d || typeof d !== 'object') continue;
    const sev = typeof d.severity === 'string' ? d.severity.trim().toLowerCase() : '';
    const cat = typeof d.category === 'string' ? d.category.trim() : '';
    let desc = '';
    if (typeof d.description === 'string' && d.description.trim()) {
      desc = stripAnsiCodes(d.description).trim();
    } else if (typeof d.message === 'string' && d.message.trim()) {
      desc = stripAnsiCodes(d.message).trim();
    } else if (Array.isArray(d.message)) {
      desc = stripAnsiCodes(d.message.map((c) => (typeof c?.content === 'string' ? c.content : '')).join('')).trim();
    }
    const rawLocPath = typeof d.location?.path?.file === 'string'
      ? d.location.path.file
      : (typeof d.location?.path === 'string' ? d.location.path : '');
    const fp = normalizeRunnerFilePath(rawLocPath);

    if (sev === 'error' || sev === 'fatal') {
      failedCount += 1;
      if (cat) {
        errorParts.push(cat);
        expandLintRuleDomainHints(cat, errorParts);
      }
      if (desc) errorParts.push(desc);
      if (fp) rawFiles.push(fp);
    } else {
      const label = (fp || cat || 'biome-check-ok').slice(0, 48);
      if (completedTasks.length < 6 && !completedTasks.includes(label)) completedTasks.push(label);
      if (fp) cleanParts.push(fp);
      if (desc) cleanParts.push(desc);
    }
  }

  if (typeof obj.prompt === 'string' && obj.prompt.trim()) {
    failedCount += 1;
    errorParts.push(obj.prompt.trim());
  }

  const summaryErrors = typeof obj.summary?.errors === 'number' ? obj.summary.errors : 0;
  const allClean = failedCount === 0 && summaryErrors === 0;
  if (allClean && completedTasks.length === 0) completedTasks.push('biome-json-all-clean');
  const activeText = allClean ? '' : errorParts.join('\n').trim();
  const seedExclusions = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip, 8);
  const completedExclusions = allClean ? seedExclusions : collectDistractorExclusions(cleanParts, activeText, seedExclusions);
  const envelopeLoadedSkills = coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills || obj.activeSkills, 16);

  return {
    envelopeFormatDetected: 'eslint-biome-json',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allClean,
    envelopeFiles: allClean ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

function decodeTscCompilerLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 16 || query.length > 24576 || !TSC_FAST_GUARD_RE.test(query)) return null;
  const cleanBlock = stripAnsiCodes(query);
  const lines = cleanBlock.split(/\n/);

  let sawLocatedTsDiag = false;
  let sawZeroErrorsBanner = false;
  let errorCount = 0;
  const errorParts = ['typescript typecheck'];
  const cleanParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(120, lines.length); i += 1) {
    const rawLine = lines[i];
    const t = rawLine.trim();
    if (!t) continue;

    if (TSC_ZERO_ERRORS_RE.test(t)) {
      sawZeroErrorsBanner = true;
      if (completedTasks.length < 6 && !completedTasks.includes('tsc-zero-errors')) {
        completedTasks.push('tsc-zero-errors');
      }
      continue;
    }

    const m = TSC_CLASSIC_DIAG_RE.exec(t) || TSC_PRETTY_DIAG_RE.exec(t);
    if (m) {
      sawLocatedTsDiag = true;
      const fp = normalizeRunnerFilePath(m[1]);
      const sev = m[4].toLowerCase();
      const tsCode = m[5].toUpperCase();
      const msg = m[6].trim();
      if (sev === 'error') {
        errorCount += 1;
        errorParts.push(`error ${tsCode}: ${msg}`);
        if (fp) rawFiles.push(fp);
      } else {
        if (fp) cleanParts.push(fp);
        cleanParts.push(msg);
      }
      continue;
    }

    if (TSC_CODE_FRAME_RE.test(t) || TSC_SUMMARY_NOISE_RE.test(t)) continue;
    if (/^(?:>\s*)?(?:npx\s+|pnpm\s+(?:exec\s+)?|yarn\s+|bunx\s+)?(?:tsc|tsgo)\b/i.test(t)) continue;

    if (/\b0\s+errors?\b/i.test(t)) {
      cleanParts.push(t);
      if (completedTasks.length < 6) completedTasks.push(t.slice(0, 48));
      continue;
    }

    const cm = sawLocatedTsDiag ? TSC_CONTINUATION_RE.exec(rawLine) : null;
    if (cm) errorParts.push(t);
  }

  if (!sawLocatedTsDiag && !sawZeroErrorsBanner) return null;
  const allClean = errorCount === 0;
  if (allClean && completedTasks.length === 0) completedTasks.push('tsc-compiler-clean');
  const activeText = allClean ? '' : errorParts.join('\n').trim();
  const completedExclusions = allClean ? [] : collectDistractorExclusions(cleanParts, activeText);

  return {
    envelopeFormatDetected: 'tsc-compiler-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allClean,
    envelopeFiles: allClean ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodePytestConsoleLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 22 || query.length > 24576 || !PYTEST_FAST_GUARD_RE.test(query)) return null;
  const cleanBlock = stripAnsiCodes(query);
  const lines = cleanBlock.split(/\n/);

  let sawPytestMarker = false;
  let inFailureSection = false;
  let failedCount = 0;
  const errorParts = ['python pytest'];
  const cleanParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(140, lines.length); i += 1) {
    const rawLine = lines[i];
    const t = rawLine.trim();
    if (!t) continue;

    if (/^={3,}\s*test session starts\s*={3,}$/i.test(t)) {
      sawPytestMarker = true;
      continue;
    }
    if (/^={3,}\s*(?:FAILURES|ERRORS)\s*={3,}$/i.test(t)) {
      sawPytestMarker = true;
      inFailureSection = true;
      continue;
    }
    if (/^={3,}\s*short test summary info\s*={3,}$/i.test(t)) {
      sawPytestMarker = true;
      inFailureSection = true;
      continue;
    }
    if (PYTEST_FOOTER_PASS_ONLY_RE.test(t)) {
      sawPytestMarker = true;
      if (completedTasks.length < 6 && !completedTasks.includes('pytest-session-passed')) {
        completedTasks.push('pytest-session-passed');
      }
      continue;
    }
    if (PYTEST_FOOTER_FAIL_RE.test(t)) {
      sawPytestMarker = true;
      failedCount = Math.max(1, failedCount);
      continue;
    }
    if (/^(?:platform\s+|rootdir:|configfile:|plugins:|collected\s+\d+\s+items?)/i.test(t)) {
      continue;
    }

    const pm = PYTEST_SUMMARY_PASS_RE.exec(t);
    if (pm) {
      sawPytestMarker = true;
      const fp = normalizeRunnerFilePath(pm[1]);
      const label = `${fp}${pm[2] ? `::${pm[2]}` : ''}`.slice(0, 48);
      if (completedTasks.length < 6 && !completedTasks.includes(label)) completedTasks.push(label);
      cleanParts.push(t);
      continue;
    }

    const dm = PYTEST_DOT_PASS_RE.exec(t);
    if (dm) {
      const fp = normalizeRunnerFilePath(dm[1]);
      const label = (fp || 'pytest-file-ok').slice(0, 48);
      if (completedTasks.length < 6 && !completedTasks.includes(label)) completedTasks.push(label);
      if (fp) cleanParts.push(fp);
      continue;
    }

    const fm = PYTEST_SUMMARY_FAIL_RE.exec(t);
    if (fm) {
      sawPytestMarker = true;
      failedCount += 1;
      const fp = normalizeRunnerFilePath(fm[1]);
      if (fp) rawFiles.push(fp);
      if (fm[2]) errorParts.push(fm[2].replace(/_/g, ' '));
      if (fm[3]) errorParts.push(fm[3].trim());
      continue;
    }

    if (/^E\s{2,}(.+)$/.test(rawLine.trimStart())) {
      const em = /^E\s{2,}(.+)$/.exec(rawLine.trimStart());
      if (em && em[1].trim()) {
        failedCount = Math.max(1, failedCount);
        errorParts.push(em[1].trim());
      }
      continue;
    }

    if (inFailureSection) {
      const tbm = PYTEST_TB_FILE_RE.exec(t);
      if (tbm) {
        const fp = normalizeRunnerFilePath(tbm[1]);
        if (fp) rawFiles.push(fp);
        if (tbm[3] && !/^in\s+\S+$/.test(tbm[3].trim())) {
          errorParts.push(tbm[3].trim());
        }
      }
    }
  }

  if (!sawPytestMarker) return null;
  const allClean = failedCount === 0;
  if (allClean && completedTasks.length === 0) completedTasks.push('pytest-all-green');
  const activeText = allClean ? '' : errorParts.join('\n').trim();
  const completedExclusions = allClean ? [] : collectDistractorExclusions(cleanParts, activeText);

  return {
    envelopeFormatDetected: 'pytest-console-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allClean,
    envelopeFiles: allClean ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodeRuffJsonArrayEnvelope(trimmed, sanitizeEnvelopePaths) {
  if (trimmed.length < 20 || trimmed.length > 24576) return null;
  if (trimmed.charCodeAt(0) !== 91 || trimmed.charCodeAt(trimmed.length - 1) !== 93) return null;
  if (!trimmed.includes('"filename"') || !trimmed.includes('"code"')) return null;

  let arr;
  try { arr = JSON.parse(trimmed); } catch { return null; }
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const looksLikeRuff = arr.some(
    (e) => e && typeof e === 'object' && !Array.isArray(e)
      && typeof e.filename === 'string' && typeof e.code === 'string' && typeof e.message === 'string',
  );
  if (!looksLikeRuff) return null;

  let failedCount = 0;
  const errorParts = ['python'];
  const rawFiles = [];
  for (let i = 0; i < Math.min(40, arr.length); i += 1) {
    const e = arr[i];
    if (!e || typeof e !== 'object') continue;
    const fp = normalizeRunnerFilePath(e.filename || '');
    const code = typeof e.code === 'string' ? e.code.trim() : '';
    const msg = typeof e.message === 'string' ? stripAnsiCodes(e.message).trim() : '';
    if (code || msg) {
      failedCount += 1;
      if (code) errorParts.push(code);
      if (msg) errorParts.push(msg);
      if (fp) rawFiles.push(fp);
    }
  }
  const allClean = failedCount === 0;
  return {
    envelopeFormatDetected: 'ruff-mypy-pyright-log',
    activeText: allClean ? '' : errorParts.join('\n').trim(),
    inferredPriorQuery: null,
    completedTasksDetected: allClean ? ['ruff-json-clean'] : [],
    completedExclusions: [],
    transcriptTurnsDetected: 0,
    allTasksCompleted: allClean,
    envelopeFiles: allClean ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodePyrightJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  if (!Array.isArray(obj.generalDiagnostics)) return null;
  const looksLikePyright = Boolean(
    (obj.summary && typeof obj.summary === 'object')
    || typeof obj.version === 'string'
    || obj.generalDiagnostics.some((d) => d && typeof d === 'object' && (typeof d.file === 'string' || typeof d.rule === 'string')),
  );
  if (!looksLikePyright) return null;

  let failedCount = 0;
  const errorParts = ['python'];
  const cleanParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(48, obj.generalDiagnostics.length); i += 1) {
    const d = obj.generalDiagnostics[i];
    if (!d || typeof d !== 'object') continue;
    const sev = typeof d.severity === 'string' ? d.severity.trim().toLowerCase() : (d.severity === 1 ? 'error' : 'warning');
    const fp = normalizeRunnerFilePath(d.file || '');
    const rule = typeof d.rule === 'string' ? d.rule.trim() : '';
    const msg = typeof d.message === 'string' ? stripAnsiCodes(d.message).trim() : '';
    if (sev === 'error') {
      failedCount += 1;
      if (rule) errorParts.push(rule);
      if (msg) errorParts.push(msg);
      if (fp) rawFiles.push(fp);
    } else {
      const label = (fp || rule || 'pyright-warning-only').slice(0, 48);
      if (completedTasks.length < 6 && !completedTasks.includes(label)) completedTasks.push(label);
      if (fp) cleanParts.push(fp);
      if (msg) cleanParts.push(msg);
    }
  }

  const summaryErrors = typeof obj.summary?.errorCount === 'number' ? obj.summary.errorCount : 0;
  const allClean = failedCount === 0 && summaryErrors === 0;
  if (allClean && completedTasks.length === 0) completedTasks.push('pyright-json-clean');
  const activeText = allClean ? '' : errorParts.join('\n').trim();
  const seedExclusions = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip, 8);
  const completedExclusions = allClean ? seedExclusions : collectDistractorExclusions(cleanParts, activeText, seedExclusions);

  return {
    envelopeFormatDetected: 'ruff-mypy-pyright-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allClean,
    envelopeFiles: allClean ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills, 16),
  };
}

function decodeRuffMypyCliLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 18 || query.length > 24576 || !RUFF_MYPY_CLI_FAST_GUARD_RE.test(query)) return null;
  const cleanBlock = stripAnsiCodes(query);
  const lines = cleanBlock.split(/\n/);

  let sawPyDiag = false;
  let sawCleanBanner = false;
  let errorCount = 0;
  const errorParts = ['python'];
  const cleanParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(120, lines.length); i += 1) {
    const t = lines[i].trim();
    if (!t) continue;
    if (MYPY_ZERO_RE.test(t) || PYRIGHT_ZERO_RE.test(t)) {
      sawCleanBanner = true;
      if (completedTasks.length < 6) completedTasks.push('python-typecheck-clean');
      continue;
    }
    const mm = MYPY_DIAG_LINE_RE.exec(t);
    if (mm) {
      sawPyDiag = true;
      const fp = normalizeRunnerFilePath(mm[1]);
      const sev = mm[3].toLowerCase();
      const msg = mm[4].trim();
      if (sev === 'error') {
        errorCount += 1;
        errorParts.push(msg);
        if (fp) rawFiles.push(fp);
      } else {
        if (fp) cleanParts.push(fp);
        cleanParts.push(msg);
        if (completedTasks.length < 6 && fp && !completedTasks.includes(fp.slice(0, 48))) {
          completedTasks.push(fp.slice(0, 48));
        }
      }
      continue;
    }
    const rm = RUFF_CLI_LINE_RE.exec(t);
    if (rm) {
      sawPyDiag = true;
      errorCount += 1;
      const fp = normalizeRunnerFilePath(rm[1]);
      if (fp) rawFiles.push(fp);
      errorParts.push(`${rm[4]} ${rm[5].trim()}`);
    }
  }

  if (!sawPyDiag && !sawCleanBanner) return null;
  const allClean = errorCount === 0;
  if (allClean && completedTasks.length === 0) completedTasks.push('ruff-mypy-clean');
  const activeText = allClean ? '' : errorParts.join('\n').trim();
  const completedExclusions = allClean ? [] : collectDistractorExclusions(cleanParts, activeText);

  return {
    envelopeFormatDetected: 'ruff-mypy-pyright-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allClean,
    envelopeFiles: allClean ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

module.exports = {
  TSC_FAST_GUARD_RE,
  PYTEST_FAST_GUARD_RE,
  RUFF_MYPY_CLI_FAST_GUARD_RE,
  decodeEslintJsonArrayEnvelope,
  decodeBiomeJsonObjectEnvelope,
  decodeTscCompilerLogEnvelope,
  decodePytestConsoleLogEnvelope,
  decodeRuffJsonArrayEnvelope,
  decodePyrightJsonObjectEnvelope,
  decodeRuffMypyCliLogEnvelope,
};
