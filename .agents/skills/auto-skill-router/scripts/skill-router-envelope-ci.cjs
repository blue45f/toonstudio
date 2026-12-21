'use strict';
/**
 * skill-router-envelope-ci.cjs: Structured Playwright Reporter JSON & GitLab CI Section Log Decoders for SKR4+ v5.5.0.
 * Unpacks:
 *   - `playwright-report-json` — Playwright `--reporter=json` (`suites[].specs[].tests[].results[]` + `errors[]`)
 *   - `gitlab-ci-log`          — GitLab CI Runner Logs (`section_start:<ts>:<name>` / `section_end:<ts>:<name>` + ANSI strip)
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const ANSI_ESCAPE_RE = /\u001b\[[0-9;]*[A-Za-z]|\r/g;
const GITLAB_SECTION_MARKER_RE = /^section_(start|end):(\d+):([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?(.*)$/i;
const GITLAB_INFRA_SECTION_RE = /^(?:prepare_executor|prepare_script|get_sources|restore_cache|download_artifacts|archive_cache|upload_artifacts_on_(?:success|failure)|cleanup_file_variables)$/i;
const GITLAB_CMD_FILE_RE = /((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8})/;

function stripAnsiCodes(str) {
  if (!str) return '';
  return str.replace(ANSI_ESCAPE_RE, '');
}

function collectPlaywrightSuiteSignals(suite, state, depth = 0) {
  if (!suite || typeof suite !== 'object' || depth > 8) return;
  const suiteTitle = typeof suite.title === 'string' ? suite.title.trim() : '';
  const suiteFile = typeof suite.file === 'string' ? suite.file.trim() : '';

  if (Array.isArray(suite.specs)) {
    for (let i = 0; i < Math.min(32, suite.specs.length); i += 1) {
      const spec = suite.specs[i];
      if (!spec || typeof spec !== 'object') continue;
      state.sawSpec = true;
      const specTitle = typeof spec.title === 'string' ? spec.title.trim() : '';
      const specFile = (typeof spec.file === 'string' && spec.file.trim()) ? spec.file.trim() : suiteFile;
      const errMessages = [];
      let hasFailedResult = spec.ok === false;

      if (Array.isArray(spec.tests)) {
        for (let t = 0; t < Math.min(8, spec.tests.length); t += 1) {
          const tst = spec.tests[t];
          if (!tst || typeof tst !== 'object') continue;
          if (tst.status === 'unexpected' || tst.status === 'flaky') hasFailedResult = true;
          const results = Array.isArray(tst.results) ? tst.results : [];
          for (let r = 0; r < Math.min(4, results.length); r += 1) {
            const res = results[r];
            if (!res || typeof res !== 'object') continue;
            if (res.status === 'failed' || res.status === 'timedOut' || res.status === 'interrupted') {
              hasFailedResult = true;
            }
            const errList = Array.isArray(res.errors) && res.errors.length > 0
              ? res.errors
              : (res.error ? [res.error] : []);
            for (let e = 0; e < Math.min(4, errList.length); e += 1) {
              const errObj = errList[e];
              if (!errObj) continue;
              hasFailedResult = true;
              if (typeof errObj === 'string' && errObj.trim()) {
                errMessages.push(stripAnsiCodes(errObj).trim());
              } else if (typeof errObj === 'object') {
                if (typeof errObj.message === 'string' && errObj.message.trim()) {
                  errMessages.push(stripAnsiCodes(errObj.message).trim());
                }
                if (typeof errObj.stack === 'string' && errObj.stack.trim()) {
                  errMessages.push(stripAnsiCodes(errObj.stack).trim());
                }
                if (typeof errObj.location?.file === 'string' && errObj.location.file.trim()) {
                  state.rawFiles.push(errObj.location.file.trim());
                }
              }
            }
          }
        }
      }

      if (hasFailedResult) {
        state.failedCount += 1;
        if (suiteTitle && !state.pushedSuites.has(suiteTitle)) {
          state.pushedSuites.add(suiteTitle);
          state.errorParts.push(suiteTitle);
        }
        if (specTitle) state.errorParts.push(specTitle);
        if (errMessages.length > 0) state.errorParts.push(...errMessages);
        if (specFile) state.rawFiles.push(specFile);
      } else {
        const label = (specTitle || suiteTitle || specFile || 'playwright-spec-ok').slice(0, 48);
        if (state.completedTasks.length < 6) state.completedTasks.push(label);
        if (specTitle) state.passedParts.push(specTitle);
        if (suiteTitle) state.passedParts.push(suiteTitle);
      }
    }
  }

  if (Array.isArray(suite.suites)) {
    for (let s = 0; s < Math.min(16, suite.suites.length); s += 1) {
      collectPlaywrightSuiteSignals(suite.suites[s], state, depth + 1);
    }
  }
}

function decodePlaywrightJsonEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  if (!Array.isArray(obj.suites)) return null;
  const looksLikePlaywrightReport = Boolean(
    (obj.config && typeof obj.config === 'object')
    || (obj.stats && typeof obj.stats === 'object')
    || obj.suites.some((s) => s && typeof s === 'object' && (Array.isArray(s.specs) || Array.isArray(s.suites))),
  );
  if (!looksLikePlaywrightReport) return null;

  const state = {
    sawSpec: false,
    failedCount: 0,
    errorParts: [],
    passedParts: [],
    completedTasks: [],
    rawFiles: [],
    pushedSuites: new Set(),
  };

  for (let i = 0; i < Math.min(16, obj.suites.length); i += 1) {
    collectPlaywrightSuiteSignals(obj.suites[i], state, 0);
  }

  if (Array.isArray(obj.errors)) {
    for (let e = 0; e < Math.min(8, obj.errors.length); e += 1) {
      const topErr = obj.errors[e];
      if (!topErr) continue;
      const msg = typeof topErr === 'string'
        ? topErr
        : (typeof topErr.message === 'string' ? topErr.message : (typeof topErr.stack === 'string' ? topErr.stack : ''));
      const clean = stripAnsiCodes(msg).trim();
      if (clean) {
        state.failedCount += 1;
        state.errorParts.push(clean);
      }
      if (typeof topErr?.location?.file === 'string' && topErr.location.file.trim()) {
        state.rawFiles.push(topErr.location.file.trim());
      }
    }
  }

  if (!state.sawSpec && state.errorParts.length === 0 && !obj.stats) return null;
  if (typeof obj.prompt === 'string' && obj.prompt.trim()) {
    state.failedCount += 1;
    state.errorParts.push(obj.prompt.trim());
  }

  const allDone = state.failedCount === 0;
  if (allDone && state.completedTasks.length === 0) state.completedTasks.push('playwright-report-all-green');
  const activeText = allDone ? '' : state.errorParts.join('\n').trim();
  const completedExclusions = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip, 8);
  if (!allDone && state.passedParts.length > 0) {
    const passedJoined = state.passedParts.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(passedJoined) && !rx.test(activeText) && !completedExclusions.includes(techId)) {
        completedExclusions.push(techId);
      }
    }
  }
  const envelopeLoadedSkills = coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills || obj.activeSkills, 16);
  return {
    envelopeFormatDetected: 'playwright-report-json',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: state.completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(state.rawFiles),
    envelopeLoadedSkills,
  };
}

function decodeGitlabCiLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 20 || query.length > 24576) return null;
  if (!query.includes('section_start:') && !query.includes('section_end:')) return null;

  const cleanBlock = stripAnsiCodes(query);
  const lines = cleanBlock.split(/\n/);
  let sawSectionMarker = false;
  let currentSection = '';
  let inInfraSection = false;
  let jobSucceededExplicit = false;
  let jobFailedExplicit = false;
  let sawErrorCue = false;

  const activeParts = [];
  const cmdParts = [];
  const infraParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    let workLine = rawLine;
    while (workLine.startsWith('section_start:') || workLine.startsWith('section_end:')) {
      const sm = GITLAB_SECTION_MARKER_RE.exec(workLine);
      if (!sm) break;
      sawSectionMarker = true;
      const kind = sm[1].toLowerCase();
      const secName = sm[3];
      const trailing = (sm[4] || '').trim();
      if (kind === 'start') {
        currentSection = secName;
        inInfraSection = GITLAB_INFRA_SECTION_RE.test(secName);
      } else if (kind === 'end') {
        if (GITLAB_INFRA_SECTION_RE.test(secName) && completedTasks.length < 6 && !completedTasks.includes(secName)) {
          completedTasks.push(secName.slice(0, 48));
        }
        if (currentSection === secName) {
          currentSection = '';
          inInfraSection = false;
        }
      }
      workLine = trailing;
    }
    if (!workLine) continue;

    if (/^Job succeeded\.?$/i.test(workLine)) {
      jobSucceededExplicit = true;
      if (completedTasks.length < 6) completedTasks.push('gitlab-job-succeeded');
      continue;
    }
    if (/^ERROR:\s*Job failed:/i.test(workLine)) {
      jobFailedExplicit = true;
      continue;
    }
    if (/^(?:Cleaning up project directory|Running with gitlab-runner|Preparing the\s+|Using Docker executor|Fetching changes)/i.test(workLine)) {
      infraParts.push(workLine);
      continue;
    }

    if (inInfraSection) {
      infraParts.push(workLine);
      continue;
    }

    if (workLine.startsWith('$ ')) {
      const cmdBody = workLine.slice(2).trim();
      if (cmdBody) {
        cmdParts.push(cmdBody);
        const fm = GITLAB_CMD_FILE_RE.exec(cmdBody);
        if (fm) rawFiles.push(fm[1]);
      }
      continue;
    }

    if (/(?:\b(?:error|failed|failure|fatal|exception|violation|timeout|denied)\b|[가-힣])/i.test(workLine)) {
      sawErrorCue = true;
    }
    const fm = GITLAB_CMD_FILE_RE.exec(workLine);
    if (fm) rawFiles.push(fm[1]);
    activeParts.push(workLine);
  }

  if (!sawSectionMarker) return null;
  const hasActiveFailure = jobFailedExplicit || (sawErrorCue && !jobSucceededExplicit);
  const combinedParts = hasActiveFailure ? [...cmdParts, ...activeParts] : [];
  const allHealthy = !hasActiveFailure || combinedParts.length === 0;
  if (allHealthy && completedTasks.length === 0) completedTasks.push('gitlab-ci-sections-green');
  const activeText = allHealthy ? '' : combinedParts.join('\n').trim();
  const completedExclusions = [];
  if (!allHealthy && infraParts.length > 0) {
    const infraJoined = infraParts.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(infraJoined) && !rx.test(activeText)) completedExclusions.push(techId);
    }
  }
  return {
    envelopeFormatDetected: 'gitlab-ci-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allHealthy,
    envelopeFiles: allHealthy ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function normalizeRunnerFilePath(rawFp) {
  let fp = String(rawFp || '').trim().replace(/\\/g, '/');
  if (!fp) return '';
  if (fp.startsWith('file://')) fp = fp.slice(7);
  if (fp.startsWith('/')) {
    const relMatch = /\/((?:apps|packages|crates|tools|src|e2e|tests?|__tests__|drizzle|migrations|server|client|components|lib)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8})$/.exec(fp);
    if (relMatch) fp = relMatch[1];
  }
  return fp;
}

function decodeVitestJestJsonEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  if (!Array.isArray(obj.testResults)) return null;
  const looksLikeRunnerReport = Boolean(
    typeof obj.numTotalTests === 'number'
    || typeof obj.numFailedTests === 'number'
    || typeof obj.numTotalTestSuites === 'number'
    || obj.testResults.some((tr) => tr && typeof tr === 'object' && (Array.isArray(tr.assertionResults) || typeof tr.status === 'string')),
  );
  if (!looksLikeRunnerReport) return null;

  let sawEntry = false;
  let failedCount = 0;
  const errorParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(24, obj.testResults.length); i += 1) {
    const suite = obj.testResults[i];
    if (!suite || typeof suite !== 'object') continue;
    sawEntry = true;
    const suiteFile = normalizeRunnerFilePath(suite.name || suite.testFilePath || '');
    const suiteFailed = suite.status === 'failed' || suite.status === 'focused';
    const suiteMsg = typeof suite.message === 'string' ? stripAnsiCodes(suite.message).trim() : '';
    const assertions = Array.isArray(suite.assertionResults) ? suite.assertionResults : [];
    let sawFailedAssertion = false;

    for (let a = 0; a < Math.min(32, assertions.length); a += 1) {
      const ar = assertions[a];
      if (!ar || typeof ar !== 'object') continue;
      const title = typeof ar.fullName === 'string' && ar.fullName.trim()
        ? ar.fullName.trim()
        : (typeof ar.title === 'string' ? ar.title.trim() : '');
      const isFail = ar.status === 'failed';
      const failMsgs = Array.isArray(ar.failureMessages) ? ar.failureMessages : [];
      if (isFail || failMsgs.length > 0) {
        sawFailedAssertion = true;
        failedCount += 1;
        if (title) errorParts.push(title);
        for (let m = 0; m < Math.min(4, failMsgs.length); m += 1) {
          const clean = stripAnsiCodes(String(failMsgs[m] || '')).trim();
          if (clean) errorParts.push(clean);
        }
        if (suiteFile) rawFiles.push(suiteFile);
      } else if (ar.status === 'passed') {
        const label = (title || suiteFile || 'vitest-assertion-ok').slice(0, 48);
        if (completedTasks.length < 6) completedTasks.push(label);
        if (title) passedParts.push(title);
      }
    }

    if (suiteFailed && !sawFailedAssertion) {
      failedCount += 1;
      if (suiteMsg) errorParts.push(suiteMsg);
      if (suiteFile) {
        rawFiles.push(suiteFile);
        if (!suiteMsg) errorParts.push(suiteFile);
      }
    } else if (!suiteFailed && assertions.length === 0 && suite.status === 'passed') {
      const label = (suiteFile || 'vitest-suite-ok').slice(0, 48);
      if (completedTasks.length < 6) completedTasks.push(label);
      if (suiteFile) passedParts.push(suiteFile);
    }
  }

  if (!sawEntry && typeof obj.numTotalTests !== 'number') return null;
  if (typeof obj.prompt === 'string' && obj.prompt.trim()) {
    failedCount += 1;
    errorParts.push(obj.prompt.trim());
  }

  const allDone = failedCount === 0 && obj.success !== false && !(typeof obj.numFailedTests === 'number' && obj.numFailedTests > 0);
  if (allDone && completedTasks.length === 0) completedTasks.push('vitest-jest-all-green');
  const activeText = allDone ? '' : errorParts.join('\n').trim();
  const completedExclusions = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip, 8);
  if (!allDone && passedParts.length > 0) {
    const passedJoined = passedParts.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(passedJoined) && !rx.test(activeText) && !completedExclusions.includes(techId)) {
        completedExclusions.push(techId);
      }
    }
  }
  const envelopeLoadedSkills = coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills || obj.activeSkills, 16);
  return {
    envelopeFormatDetected: 'vitest-jest-json',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: allDone ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

function decodeCargoRustcJsonEnvelope(trimmed, sanitizeEnvelopePaths) {
  if (trimmed.length < 24 || trimmed.length > 24576) return null;
  if (
    !trimmed.includes('"compiler-message"')
    && !trimmed.includes('"compiler-artifact"')
    && !trimmed.includes('"$message_type"')
    && !trimmed.includes('"build-finished"')
  ) {
    return null;
  }

  const lines = trimmed.split(/\r?\n/);
  let sawCargoOrRustcRecord = false;
  let errorCount = 0;
  let buildFinishedSuccess = null;
  const errorParts = ['rust cargo'];
  const artifactParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(64, lines.length); i += 1) {
    const line = lines[i].trim();
    if (!line || line.charCodeAt(0) !== 123 || line.charCodeAt(line.length - 1) !== 125) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;

    if (rec.reason === 'build-finished') {
      sawCargoOrRustcRecord = true;
      if (typeof rec.success === 'boolean') buildFinishedSuccess = rec.success;
      if (rec.success === true && completedTasks.length < 6) completedTasks.push('cargo-build-finished-ok');
      continue;
    }

    if (rec.reason === 'compiler-artifact' || rec.reason === 'build-script-executed') {
      sawCargoOrRustcRecord = true;
      const targetName = typeof rec.target?.name === 'string' ? rec.target.name.trim() : '';
      const pkgId = typeof rec.package_id === 'string' ? rec.package_id.trim() : '';
      const label = (targetName || pkgId || rec.reason).slice(0, 48);
      if (completedTasks.length < 6 && !completedTasks.includes(label)) completedTasks.push(label);
      if (targetName) artifactParts.push(targetName);
      if (pkgId) artifactParts.push(pkgId);
      continue;
    }

    let diag = null;
    if (rec.reason === 'compiler-message' && rec.message && typeof rec.message === 'object') {
      sawCargoOrRustcRecord = true;
      diag = rec.message;
      if (typeof rec.target?.src_path === 'string') {
        const sp = normalizeRunnerFilePath(rec.target.src_path);
        if (sp && diag.level === 'error') rawFiles.push(sp);
      }
    } else if (rec.$message_type === 'diagnostic' && typeof rec.message === 'string') {
      sawCargoOrRustcRecord = true;
      diag = rec;
    }

    if (!diag) continue;
    const level = typeof diag.level === 'string' ? diag.level.toLowerCase() : '';
    const msg = typeof diag.message === 'string' ? stripAnsiCodes(diag.message).trim() : '';
    const codeStr = typeof diag.code?.code === 'string' ? diag.code.code.trim() : '';
    const rendered = typeof diag.rendered === 'string' ? stripAnsiCodes(diag.rendered).trim().slice(0, 600) : '';

    if (level === 'error' || level === 'ice' || level === 'failure-note') {
      errorCount += 1;
      if (codeStr) {
        errorParts.push(/^E\d{4}$/.test(codeStr) ? `error[${codeStr}]` : codeStr);
      }
      if (msg) errorParts.push(msg);
      if (rendered) errorParts.push(rendered);
      const spans = Array.isArray(diag.spans) ? diag.spans : [];
      for (let s = 0; s < Math.min(6, spans.length); s += 1) {
        const fn = normalizeRunnerFilePath(spans[s]?.file_name || '');
        if (fn) {
          if (spans[s]?.is_primary) rawFiles.unshift(fn);
          else rawFiles.push(fn);
        }
      }
    } else if (msg) {
      artifactParts.push(msg);
      if (completedTasks.length < 6) completedTasks.push(msg.slice(0, 48));
    }
  }

  if (!sawCargoOrRustcRecord) return null;
  const allHealthy = errorCount === 0 && buildFinishedSuccess !== false;
  if (allHealthy && completedTasks.length === 0) completedTasks.push('cargo-rustc-clean');
  const activeText = allHealthy ? '' : errorParts.join('\n').trim();
  const completedExclusions = [];
  if (!allHealthy && artifactParts.length > 0) {
    const artJoined = artifactParts.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(artJoined) && !rx.test(activeText)) completedExclusions.push(techId);
    }
  }
  return {
    envelopeFormatDetected: 'cargo-rustc-json',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allHealthy,
    envelopeFiles: allHealthy ? [] : sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

module.exports = {
  decodePlaywrightJsonEnvelopeObject,
  decodeGitlabCiLogEnvelope,
  decodeVitestJestJsonEnvelopeObject,
  decodeCargoRustcJsonEnvelope,
};
