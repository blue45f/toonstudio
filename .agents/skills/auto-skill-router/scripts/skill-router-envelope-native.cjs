'use strict';
/**
 * skill-router-envelope-native.cjs: Gradle/Maven, Dependency Vuln Audit JSON, Xcodebuild/Swift & Lighthouse WebVitals JSON Decoders.
 * Unpacks:
 *   22. `gradle-maven-build-log`     — Gradle (`> Task :app:... FAILED` / `BUILD SUCCESSFUL`) & Maven (`[ERROR] Failed to execute goal` / `[INFO] BUILD SUCCESS`) CLI logs
 *   23. `dependency-vuln-audit-json` — `npm`/`pnpm`/`yarn` audit JSON, `cargo audit --json`, & `pip-audit -f json` reports
 *   24. `xcodebuild-swift-diag-log`  — `xcodebuild` / `swift build` / `swift test` logs (`** BUILD FAILED **`, `File.swift:42:9: error:`, `Test Case '...' failed`)
 *   25. `lighthouse-webvitals-json`  — Google Lighthouse LHR JSON (`{ lighthouseVersion, audits }` / `{ lhr: { lighthouseVersion, audits } }`)
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const GRADLE_MAVEN_FAST_GUARD_RE = /(?:^|\n)\s*(?:>\s*Task\s+:[A-Za-z0-9_:.-]+|FAILURE:\s*Build\s+failed\s+with\s+an\s+exception\.|BUILD\s+(?:SUCCESSFUL|FAILED)\s+in\s+\d+|\[INFO\]\s+BUILD\s+(?:SUCCESS|FAILURE)\b|\[ERROR\]\s+Failed\s+to\s+execute\s+goal\b)/;
const GRADLE_TASK_LINE_RE = /^\s*>\s*Task\s+(:[A-Za-z0-9_:.-]+)(?:\s+(FAILED|UP-TO-DATE|FROM-CACHE|SKIPPED|NO-SOURCE))?\s*$/;
const KOTLIN_JAVA_DIAG_FILE_RE = /(?:^|\s|e:\s*|w:\s*|\[ERROR\]\s+)(?:file:\/\/)?([^\s:()[\]]+\.(?:kt|kts|java|xml|gradle))(?::\[?|\s*\[)(\d+)(?:[:,](\d+))?/g;

const XCODEBUILD_SWIFT_FAST_GUARD_RE = /(?:^|\n)\s*(?:\*\*\s*(?:BUILD|TEST|ARCHIVE|CLEAN)\s+(?:FAILED|SUCCEEDED|INTERRUPTED)\s*\*\*|Build\s+complete!\s*\(\d+(?:\.\d+)?s\)|Test\s+(?:Suite|Case)\s+'[-+[\]A-Za-z0-9_.\s]+'\s+(?:started|passed|failed)\b|[✔✘◇]\s+Test\s+(?:run\s+with\s+\d+\s+tests?|"[^"]+")|(?:CompileSwift|PhaseScriptExecution|SwiftCompile|SwiftDriver)\s+[^\n]+|(?:\/[^\s:]+\.(?:swift|m|mm|pbxproj)|[A-Za-z0-9_./-]+\.(?:swift|m|mm|pbxproj)):\d+(?::\d+)?:\s*(?:error|fatal\s+error):)/;
const SWIFT_OBJC_DIAG_FILE_RE = /(?:^|\s|['"(])(?:file:\/\/)?([^\s:'"()[\]]+\.(?:swift|m|mm|pbxproj))(?::(\d+)(?::(\d+))?)?/g;

function normalizeNativeFilePath(rawFp) {
  let fp = String(rawFp || '').trim().replace(/\\/g, '/');
  if (!fp) return '';
  if (fp.startsWith('file://')) fp = fp.slice(7);
  if (fp.startsWith('%SRCROOT%/')) fp = fp.slice(10);
  if (fp.startsWith('./')) fp = fp.slice(2);
  if (fp.startsWith('/') || fp.startsWith('~') || fp.startsWith('[')) {
    const relMatch = /\/((?:apps|packages|crates|tools|src|app|android|ios|modules|feature|core|domain|data|e2e|tests?|Sources|Tests|[A-Za-z0-9_-]+\.xcodeproj)\/[A-Za-z0-9_./+-]+\.[A-Za-z0-9]{1,10})$/.exec(fp);
    if (relMatch) fp = relMatch[1];
  }
  return fp;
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

function extractJvmFilePaths(text, rawFiles) {
  if (!text || (!text.includes('.kt') && !text.includes('.java') && !text.includes('.xml') && !text.includes('.gradle'))) return;
  KOTLIN_JAVA_DIAG_FILE_RE.lastIndex = 0;
  let m;
  while ((m = KOTLIN_JAVA_DIAG_FILE_RE.exec(text)) !== null) {
    const norm = normalizeNativeFilePath(m[1]);
    if (norm && rawFiles.length < 8 && !rawFiles.includes(norm)) rawFiles.push(norm);
  }
}

function extractSwiftFilePaths(text, rawFiles) {
  if (!text || (!text.includes('.swift') && !text.includes('.pbxproj') && !text.includes('.mm') && !text.includes('.m:'))) return;
  SWIFT_OBJC_DIAG_FILE_RE.lastIndex = 0;
  let m;
  while ((m = SWIFT_OBJC_DIAG_FILE_RE.exec(text)) !== null) {
    const norm = normalizeNativeFilePath(m[1]);
    if (norm && rawFiles.length < 8 && !rawFiles.includes(norm)) rawFiles.push(norm);
  }
}

function decodeGradleMavenBuildLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 22 || query.length > 24576 || !GRADLE_MAVEN_FAST_GUARD_RE.test(query)) return null;
  const lines = query.split(/\r?\n/);
  let sawBuildMarker = false;
  let failCount = 0;
  let currentTaskFailed = false;
  let currentTaskPassed = false;
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const freeTextParts = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;

    const gm = GRADLE_TASK_LINE_RE.exec(line);
    if (gm) {
      sawBuildMarker = true;
      const taskName = gm[1];
      const status = (gm[2] || '').toUpperCase();
      if (status === 'FAILED') {
        failCount += 1;
        currentTaskFailed = true;
        currentTaskPassed = false;
        activeParts.push(`Task ${taskName} FAILED`);
      } else {
        currentTaskFailed = false;
        currentTaskPassed = true;
        passedParts.push(taskName);
        if (completedTasks.length < 6) completedTasks.push(taskName.slice(0, 48));
      }
      continue;
    }

    if (/^FAILURE:\s*Build\s+failed\s+with\s+an\s+exception\./i.test(t) || /^BUILD\s+FAILED\s+in\b/i.test(t)) {
      sawBuildMarker = true;
      failCount += 1;
      currentTaskFailed = true;
      currentTaskPassed = false;
      continue;
    }

    if (/^BUILD\s+SUCCESSFUL\s+in\b/i.test(t) || /^\d+\s+actionable\s+tasks?:/i.test(t)) {
      sawBuildMarker = true;
      currentTaskFailed = false;
      currentTaskPassed = false;
      continue;
    }

    if (t.startsWith('[INFO]')) {
      const infoBody = t.slice(6).trim();
      if (/^BUILD\s+SUCCESS\b/i.test(infoBody) || /^-{10,}$/.test(infoBody) || /^Total\s+time:/i.test(infoBody) || /^Finished\s+at:/i.test(infoBody)) {
        sawBuildMarker = true;
        currentTaskFailed = false;
        continue;
      }
      if (/^BUILD\s+FAILURE\b/i.test(infoBody)) {
        sawBuildMarker = true;
        failCount += 1;
        currentTaskFailed = true;
        continue;
      }
      if (/^(?:---\s+\S+\s+@\s+\S+\s+---|Building\s+.+|Reactor\s+Summary)/i.test(infoBody) || /\bSUCCESS\s+\[\s*\d/.test(infoBody)) {
        sawBuildMarker = true;
        passedParts.push(infoBody);
        if (completedTasks.length < 6 && infoBody.length >= 3) completedTasks.push(infoBody.slice(0, 48));
        continue;
      }
      passedParts.push(infoBody);
      continue;
    }

    if (t.startsWith('[WARNING]')) {
      sawBuildMarker = true;
      passedParts.push(t.slice(9).trim());
      continue;
    }

    if (t.startsWith('[ERROR]')) {
      sawBuildMarker = true;
      const errBody = t.slice(7).trim();
      if (!errBody || /^->\s*\[Help\s+\d+\]/i.test(errBody) || /^Re-run\s+Maven\s+using/i.test(errBody) || /^For\s+more\s+information\s+about\s+the\s+errors/i.test(errBody)) {
        continue;
      }
      failCount += 1;
      currentTaskFailed = true;
      activeParts.push(errBody);
      extractJvmFilePaths(line, rawFiles);
      continue;
    }

    if (/^e:\s+/i.test(t) || /^Execution\s+failed\s+for\s+task\b/i.test(t) || /^\*\s+What\s+went\s+wrong:/i.test(t)) {
      sawBuildMarker = true;
      failCount += 1;
      currentTaskFailed = true;
      currentTaskPassed = false;
      if (!/^\*\s+What\s+went\s+wrong:/i.test(t)) {
        activeParts.push(t.replace(/^e:\s+/i, ''));
        extractJvmFilePaths(line, rawFiles);
      }
      continue;
    }

    if (/^w:\s+/i.test(t)) {
      sawBuildMarker = true;
      passedParts.push(t.slice(2).trim());
      continue;
    }

    if (/^\*\s+Try:/i.test(t) || /^>\s*Run\s+with\s+--(?:stacktrace|info|debug|scan)/i.test(t)) {
      continue;
    }

    if (currentTaskFailed) {
      activeParts.push(t);
      extractJvmFilePaths(line, rawFiles);
    } else if (currentTaskPassed && (/^(?:Note:|warning:)/i.test(t) || /^\s+/.test(line))) {
      passedParts.push(t);
    } else {
      freeTextParts.push(t);
      extractJvmFilePaths(line, rawFiles);
    }
  }

  if (!sawBuildMarker) return null;
  const mergedActive = [...activeParts, ...freeTextParts];
  const allDone = failCount === 0 && freeTextParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('jvm-build-clean-success');
  const activeText = allDone ? '' : mergedActive.join('\n').trim();
  return {
    envelopeFormatDetected: 'gradle-maven-build-log',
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

function decodeDependencyVulnAuditObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  const isNpmV2 = typeof obj.auditReportVersion === 'number' && obj.vulnerabilities && typeof obj.vulnerabilities === 'object' && !Array.isArray(obj.vulnerabilities);
  const isNpmV1 = obj.advisories && typeof obj.advisories === 'object' && !Array.isArray(obj.advisories) && obj.metadata && typeof obj.metadata === 'object';
  const isCargoAudit = obj.vulnerabilities && typeof obj.vulnerabilities === 'object' && Array.isArray(obj.vulnerabilities.list) && typeof obj.vulnerabilities.found === 'boolean';
  const isPipAuditObj = Array.isArray(obj.dependencies) && (obj.dependencies.length === 0 || (obj.dependencies[0] && typeof obj.dependencies[0] === 'object' && Array.isArray(obj.dependencies[0].vulns)));
  if (!isNpmV2 && !isNpmV1 && !isCargoAudit && !isPipAuditObj) return null;

  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];

  if (isNpmV2) {
    const entries = Object.entries(obj.vulnerabilities);
    let hasHighOrMod = false;
    for (let i = 0; i < entries.length; i += 1) {
      const sev = String(entries[i][1]?.severity || '').toLowerCase();
      if (sev === 'critical' || sev === 'high' || sev === 'moderate' || sev === 'low') { hasHighOrMod = true; break; }
    }
    for (let i = 0; i < Math.min(24, entries.length); i += 1) {
      const [pkgName, info] = entries[i];
      if (!info || typeof info !== 'object') continue;
      const sev = String(info.severity || '').toLowerCase();
      if (!sev || (hasHighOrMod && sev === 'info') || sev === 'none') {
        passedParts.push(pkgName);
        if (completedTasks.length < 6) completedTasks.push(pkgName.slice(0, 48));
        continue;
      }
      activeParts.push(`${pkgName} ${sev}`);
      if (Array.isArray(info.via)) {
        for (let v = 0; v < Math.min(3, info.via.length); v += 1) {
          const item = info.via[v];
          if (typeof item === 'string') activeParts.push(item);
          else if (item && typeof item === 'object') {
            if (typeof item.title === 'string') activeParts.push(item.title);
            if (typeof item.cvss?.vectorString === 'string') activeParts.push(item.cvss.vectorString);
          }
        }
      }
    }
    if (activeParts.length > 0) rawFiles.push('package.json');
  } else if (isNpmV1) {
    const advs = Object.values(obj.advisories);
    for (let i = 0; i < Math.min(24, advs.length); i += 1) {
      const adv = advs[i];
      if (!adv || typeof adv !== 'object') continue;
      const modName = typeof adv.module_name === 'string' ? adv.module_name : '';
      const sev = String(adv.severity || '').toLowerCase();
      if (sev === 'info' || sev === 'none') {
        if (modName) { passedParts.push(modName); if (completedTasks.length < 6) completedTasks.push(modName.slice(0, 48)); }
        continue;
      }
      if (modName) activeParts.push(modName);
      if (typeof adv.title === 'string') activeParts.push(adv.title);
      if (typeof adv.cves === 'object' && Array.isArray(adv.cves)) activeParts.push(...adv.cves.slice(0, 2).map(String));
    }
    if (activeParts.length > 0) rawFiles.push('package.json');
  } else if (isCargoAudit) {
    const list = obj.vulnerabilities.list;
    for (let i = 0; i < Math.min(24, list.length); i += 1) {
      const adv = list[i]?.advisory;
      if (!adv || typeof adv !== 'object') continue;
      if (typeof adv.id === 'string') activeParts.push(adv.id);
      if (typeof adv.package === 'string') activeParts.push(adv.package);
      if (typeof adv.title === 'string') activeParts.push(adv.title);
      if (typeof adv.cvss === 'string') activeParts.push(adv.cvss);
    }
    if (Array.isArray(obj.warnings?.unmaintained)) {
      for (let w = 0; w < Math.min(6, obj.warnings.unmaintained.length); w += 1) {
        const uPkg = obj.warnings.unmaintained[w]?.package?.name;
        if (typeof uPkg === 'string') {
          passedParts.push(uPkg);
          if (completedTasks.length < 6) completedTasks.push(uPkg.slice(0, 48));
        }
      }
    }
    if (activeParts.length > 0) rawFiles.push('Cargo.toml');
  } else if (isPipAuditObj) {
    for (let i = 0; i < Math.min(32, obj.dependencies.length); i += 1) {
      const dep = obj.dependencies[i];
      if (!dep || typeof dep !== 'object') continue;
      const name = typeof dep.name === 'string' ? dep.name : '';
      const vulns = Array.isArray(dep.vulns) ? dep.vulns : [];
      if (vulns.length === 0) {
        if (name) { passedParts.push(name); if (completedTasks.length < 6) completedTasks.push(name.slice(0, 48)); }
        continue;
      }
      if (name) activeParts.push(name);
      for (let v = 0; v < Math.min(3, vulns.length); v += 1) {
        const vu = vulns[v];
        if (vu && typeof vu === 'object') {
          if (typeof vu.id === 'string') activeParts.push(vu.id);
          if (typeof vu.description === 'string') activeParts.push(vu.description.slice(0, 180));
        }
      }
    }
  }

  if (typeof obj.prompt === 'string' && obj.prompt.trim()) activeParts.push(obj.prompt.trim());
  const allDone = activeParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('dependency-audit-zero-vulns');
  if (!allDone && !activeParts.some((p) => /\bCVSS:[34]\./.test(p) || /\bdependency-audit\b/i.test(p))) {
    activeParts.unshift('dependency-audit scan dependencies vulnerabilities outdated packages CVE');
  }
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  const initialExcl = coerceCleanStringList ? coerceCleanStringList(obj.exclude || obj.ignore, 8) : [];
  const envelopeLoadedSkills = coerceCleanStringList ? coerceCleanStringList(obj.loadedSkills, 16) : [];
  return {
    envelopeFormatDetected: 'dependency-vuln-audit-json',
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

function decodePipAuditJsonArrayEnvelope(trimmedArr, sanitizeEnvelopePaths) {
  if (trimmedArr.length < 16 || trimmedArr.length > 24576 || !trimmedArr.includes('"vulns"')) return null;
  let arr;
  try { arr = JSON.parse(trimmedArr); } catch { return null; }
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const first = arr[0];
  if (!first || typeof first !== 'object' || typeof first.name !== 'string' || !Array.isArray(first.vulns)) return null;
  return decodeDependencyVulnAuditObjectEnvelope({ dependencies: arr }, null, sanitizeEnvelopePaths);
}

function decodeXcodebuildSwiftLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 20 || query.length > 24576 || !XCODEBUILD_SWIFT_FAST_GUARD_RE.test(query)) return null;
  const lines = query.split(/\r?\n/);
  let sawMarker = false;
  let failCount = 0;
  let currentFailed = false;
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const freeTextParts = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;

    if (/^\*\*\s*(?:BUILD|TEST|ARCHIVE|CLEAN)\s+(?:SUCCEEDED)\s*\*\*$/i.test(t) || /^Build\s+complete!\s*\(\d+(?:\.\d+)?s\)/i.test(t)) {
      sawMarker = true;
      currentFailed = false;
      continue;
    }

    if (/^\*\*\s*(?:BUILD|TEST|ARCHIVE)\s+(?:FAILED|INTERRUPTED)\s*\*\*$/i.test(t)) {
      sawMarker = true;
      failCount += 1;
      currentFailed = false;
      continue;
    }

    const tcMatch = /^Test\s+Case\s+'([^']+)'\s+(started|passed|failed)\b/i.exec(t);
    if (tcMatch) {
      sawMarker = true;
      const tcName = tcMatch[1];
      const status = tcMatch[2].toLowerCase();
      if (status === 'failed') {
        failCount += 1;
        currentFailed = true;
        activeParts.push(t);
      } else {
        currentFailed = false;
        passedParts.push(tcName);
        if (status === 'passed' && completedTasks.length < 6) completedTasks.push(tcName.slice(0, 48));
      }
      continue;
    }

    if (/^Test\s+Suite\s+'[^']+'\s+(?:started|passed|failed)\b/i.test(t) || /^\s*Executed\s+\d+\s+tests?,\s+with\s+\d+\s+failures?/i.test(t)) {
      sawMarker = true;
      if (/\bfailed\b/i.test(t) || /\bwith\s+[1-9]\d*\s+failures?/i.test(t)) {
        failCount += 1;
      } else {
        passedParts.push(t);
      }
      currentFailed = false;
      continue;
    }

    if (/^[✔◇]\s+Test\s+/u.test(t)) {
      sawMarker = true;
      currentFailed = false;
      passedParts.push(t);
      if (t.startsWith('✔') && completedTasks.length < 6) completedTasks.push(t.slice(2, 50).trim());
      continue;
    }

    if (/^✘\s+Test\s+/u.test(t)) {
      sawMarker = true;
      failCount += 1;
      currentFailed = true;
      activeParts.push(t);
      extractSwiftFilePaths(line, rawFiles);
      continue;
    }

    if (/^(?:CompileSwift|CompileC|SwiftCompile|SwiftDriver|PhaseScriptExecution|CodeSign|Ld|RegisterExecutionPolicyException|ProcessInfoPlistFile)\s+/i.test(t)
      || /^Command\s+CompileSwift\s+failed/i.test(t)
      || /^Building\s+for\s+(?:debugging|production)\.\.\./i.test(t)) {
      sawMarker = true;
      if (/failed/i.test(t)) failCount += 1;
      else passedParts.push(t);
      continue;
    }

    if (/:\d+(?::\d+)?:\s*(?:error|fatal\s+error):\s*/i.test(t) || /^xcodebuild:\s*error:/i.test(t) || /^error:\s+(?!0\s+failures)/i.test(t)) {
      sawMarker = true;
      failCount += 1;
      currentFailed = true;
      activeParts.push(t);
      extractSwiftFilePaths(line, rawFiles);
      continue;
    }

    if (/:\d+(?::\d+)?:\s*(?:warning|note):\s*/i.test(t) || /^note:\s+/i.test(t) || /^warning:\s+/i.test(t)) {
      sawMarker = true;
      passedParts.push(t);
      continue;
    }

    if (/^(?:The\s+following\s+build\s+commands\s+failed:|(?:\[\d+\/\d+\])\s+Compiling\s+)/i.test(t)) {
      sawMarker = true;
      if (/Compiling\s+/i.test(t)) passedParts.push(t);
      continue;
    }

    if (currentFailed) {
      activeParts.push(t);
      extractSwiftFilePaths(line, rawFiles);
    } else {
      freeTextParts.push(t);
      extractSwiftFilePaths(line, rawFiles);
    }
  }

  if (!sawMarker) return null;
  const mergedActive = [...activeParts, ...freeTextParts];
  const allDone = failCount === 0 && freeTextParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('xcode-swift-clean-success');
  const activeText = allDone ? '' : mergedActive.join('\n').trim();
  return {
    envelopeFormatDetected: 'xcodebuild-swift-diag-log',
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

function decodeLighthouseJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  const lhr = (obj.lhr && typeof obj.lhr === 'object' && !Array.isArray(obj.lhr)) ? obj.lhr : obj;
  if (typeof lhr.lighthouseVersion !== 'string' || !lhr.audits || typeof lhr.audits !== 'object' || Array.isArray(lhr.audits)) {
    return null;
  }
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];
  let sawLcpFailure = false;
  let sawA11yFailure = false;

  const entries = Object.entries(lhr.audits);
  for (let i = 0; i < Math.min(48, entries.length); i += 1) {
    const [auditId, audit] = entries[i];
    if (!audit || typeof audit !== 'object') continue;
    const mode = String(audit.scoreDisplayMode || '').toLowerCase();
    if (mode === 'notapplicable' || mode === 'manual' || mode === 'informative') continue;
    if (typeof audit.score !== 'number') continue;
    const title = typeof audit.title === 'string' ? audit.title : '';
    if (audit.score >= 0.9) {
      passedParts.push(`${auditId} ${title}`);
      if (completedTasks.length < 6) completedTasks.push(auditId.slice(0, 48));
      continue;
    }
    if (/largest-contentful-paint|lcp-lazy-loaded|prioritize-lcp-image/i.test(auditId)) sawLcpFailure = true;
    if (/color-contrast|aria-|button-name|image-alt|label|heading-order|link-name|tabindex/i.test(auditId)) sawA11yFailure = true;
    activeParts.push(`${auditId} ${title}`);
    if (typeof audit.displayValue === 'string' && audit.displayValue.trim()) activeParts.push(audit.displayValue.trim());
    const items = audit.details && Array.isArray(audit.details.items) ? audit.details.items : [];
    for (let k = 0; k < Math.min(4, items.length); k += 1) {
      const it = items[k];
      if (!it || typeof it !== 'object') continue;
      if (typeof it.phase === 'string') activeParts.push(it.phase);
      if (typeof it.subpart === 'string') activeParts.push(it.subpart);
      if (it.node && typeof it.node === 'object') {
        if (typeof it.node.selector === 'string') activeParts.push(it.node.selector);
        if (typeof it.node.snippet === 'string') activeParts.push(it.node.snippet.slice(0, 140));
        if (typeof it.node.explanation === 'string') activeParts.push(it.node.explanation.slice(0, 160));
      }
      const srcCand = typeof it.sourceLocation?.url === 'string'
        ? it.sourceLocation.url
        : (typeof it.url === 'string' ? it.url : '');
      if (srcCand && !srcCand.includes('://')) {
        const norm = normalizeNativeFilePath(srcCand);
        if (norm && rawFiles.length < 8 && !rawFiles.includes(norm)) rawFiles.push(norm);
      }
    }
  }

  if (sawLcpFailure) activeParts.unshift('LargestContentfulPaint elementRenderDelay LCP subpart breakdown');
  if (sawA11yFailure) activeParts.push('WCAG axe-core accessibility color-contrast violation');
  if (typeof obj.prompt === 'string' && obj.prompt.trim()) activeParts.push(obj.prompt.trim());

  const allDone = activeParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('lighthouse-all-audits-green');
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  const initialExcl = coerceCleanStringList ? coerceCleanStringList(obj.exclude || obj.ignore, 8) : [];
  const envelopeLoadedSkills = coerceCleanStringList ? coerceCleanStringList(obj.loadedSkills, 16) : [];
  return {
    envelopeFormatDetected: 'lighthouse-webvitals-json',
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

module.exports = {
  GRADLE_MAVEN_FAST_GUARD_RE,
  XCODEBUILD_SWIFT_FAST_GUARD_RE,
  decodeGradleMavenBuildLogEnvelope,
  decodeDependencyVulnAuditObjectEnvelope,
  decodePipAuditJsonArrayEnvelope,
  decodeXcodebuildSwiftLogEnvelope,
  decodeLighthouseJsonObjectEnvelope,
};
