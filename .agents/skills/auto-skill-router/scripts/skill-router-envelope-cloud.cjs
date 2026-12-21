'use strict';
/**
 * skill-router-envelope-cloud.cjs: Docker BuildKit/Compose Log & Sentry/Crashlytics Event JSON Envelope Decoders.
 * Unpacks:
 *   26. `docker-buildkit-compose-log`   — Docker BuildKit / Buildx (`#7 [builder 3/5] RUN ...`, `ERROR: failed to solve:`)
 *                                         & Docker Compose CLI logs (`✔ Container ... Healthy` vs `✘ Container ... Error`)
 *   27. `sentry-crashlytics-event-json` — Sentry Event/Issue JSON (`{ event_id, exception: { values }, breadcrumbs }`)
 *                                         & Firebase Crashlytics Crash JSON (`{ crashlytics_issue_id, fatal, frames }`)
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const DOCKER_BUILDKIT_COMPOSE_FAST_GUARD_RE = /(?:^|\n)\s*(?:#\d+\s+(?:\[[^\]]+\]|CACHED\b|DONE\s+\d+(?:\.\d+)?s\b|ERROR:\s+|\d+(?:\.\d+)?\s+)|\[\+\]\s+(?:Building|Running)\s+\d+|ERROR:\s*failed\s+to\s+solve:|failed\s+to\s+compute\s+cache\s+key:|[✔✘⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s+(?:Container|Network|Volume|Service)\s+[A-Za-z0-9_.-]+\s+(?:Created|Started|Running|Healthy|Stopped|Removed|Error|Exited|Unhealthy)\b|dependency\s+failed\s+to\s+start:\s+container\b)/;

const BUILDKIT_STEP_HEADER_RE = /^\s*#(\d+)\s+\[([^\]]+)\]\s*(.*)$/;
const BUILDKIT_STEP_STATUS_RE = /^\s*#(\d+)\s+(CACHED|DONE\s+\d+(?:\.\d+)?s)\s*$/i;
const BUILDKIT_STEP_ERROR_RE = /^\s*#(\d+)\s+ERROR:\s*(.+)$/i;
const BUILDKIT_STEP_OUTPUT_RE = /^\s*#(\d+)\s+\d+(?:\.\d+)?\s+(.*)$/;
const COMPOSE_RESOURCE_LINE_RE = /^\s*([✔✘])\s+(Container|Network|Volume|Service)\s+([A-Za-z0-9_.-]+)\s+(Created|Started|Running|Healthy|Waiting|Error|Exited|Unhealthy)(.*)$/i;
const CONTAINER_SOURCE_PATH_RE = /(?:^|[\s"'`(])((?:[A-Za-z0-9_.-]+\/)*(?:Dockerfile(?:\.[A-Za-z0-9_.-]+)?|(?:docker-)?compose\.ya?ml|devcontainer\.json)|(?:apps|packages|crates|tools|src|server|services|docker|\.devcontainer)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8})(?=$|[\s"'`):,])/g;

function normalizeCloudFilePath(rawFp) {
  let fp = String(rawFp || '').trim().replace(/\\/g, '/');
  if (!fp) return '';
  if (fp.startsWith('file://')) fp = fp.slice(7);
  if (fp.startsWith('app:///')) fp = fp.slice(7);
  if (fp.startsWith('%SRCROOT%/')) fp = fp.slice(10);
  if (fp.startsWith('./')) fp = fp.slice(2);
  if (fp.startsWith('/') || fp.startsWith('~')) {
    const relMatch = /\/((?:apps|packages|crates|tools|src|app|server|services|android|ios|modules|core|e2e|tests?|Sources|\.devcontainer)\/[A-Za-z0-9_./+-]+\.[A-Za-z0-9]{1,10}|Dockerfile(?:\.[A-Za-z0-9_.-]+)?|(?:docker-)?compose\.ya?ml)$/.exec(fp);
    if (relMatch) fp = relMatch[1];
  }
  return fp;
}

function computeCloudCompletedExclusions(passedParts, activeText, initialExclusions = []) {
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

function extractContainerPaths(text, rawFiles) {
  if (!text) return;
  CONTAINER_SOURCE_PATH_RE.lastIndex = 0;
  let m;
  while ((m = CONTAINER_SOURCE_PATH_RE.exec(text)) !== null) {
    const norm = normalizeCloudFilePath(m[1]);
    if (norm && rawFiles.length < 8 && !rawFiles.includes(norm)) rawFiles.push(norm);
  }
}

function decodeDockerBuildkitComposeLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 22 || query.length > 24576 || !DOCKER_BUILDKIT_COMPOSE_FAST_GUARD_RE.test(query)) return null;
  const lines = query.split(/\r?\n/);
  let sawMarker = false;
  let failCount = 0;
  const stepHeaders = new Map();
  const stepOutputs = new Map();
  const stepFailed = new Set();
  const stepPassed = new Set();
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const freeTextParts = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;

    if (/^\[\+\]\s+(?:Building|Running)\s+\d+/i.test(t)) {
      sawMarker = true;
      if (/\bFINISHED\b/i.test(t) && !/ERROR/i.test(query)) {
        passedParts.push(t);
      }
      continue;
    }

    const sh = BUILDKIT_STEP_HEADER_RE.exec(line);
    if (sh) {
      sawMarker = true;
      const stepId = sh[1];
      const stageDesc = `[${sh[2]}] ${sh[3] || ''}`.trim();
      stepHeaders.set(stepId, stageDesc);
      continue;
    }

    const ss = BUILDKIT_STEP_STATUS_RE.exec(line);
    if (ss) {
      sawMarker = true;
      const stepId = ss[1];
      if (!stepFailed.has(stepId)) {
        stepPassed.add(stepId);
        const hdr = stepHeaders.get(stepId) || `step-${stepId}`;
        passedParts.push(hdr);
        const outs = stepOutputs.get(stepId);
        if (outs) passedParts.push(...outs);
        if (completedTasks.length < 6) completedTasks.push(hdr.slice(0, 48));
      }
      continue;
    }

    const se = BUILDKIT_STEP_ERROR_RE.exec(line);
    if (se) {
      sawMarker = true;
      failCount += 1;
      const stepId = se[1];
      stepFailed.add(stepId);
      stepPassed.delete(stepId);
      const hdr = stepHeaders.get(stepId);
      if (hdr) {
        activeParts.push(hdr);
        extractContainerPaths(hdr, rawFiles);
      }
      const outs = stepOutputs.get(stepId);
      if (outs) {
        for (let k = 0; k < outs.length; k += 1) {
          activeParts.push(outs[k]);
          extractContainerPaths(outs[k], rawFiles);
        }
      }
      activeParts.push(se[2].trim());
      extractContainerPaths(se[2], rawFiles);
      continue;
    }

    const so = BUILDKIT_STEP_OUTPUT_RE.exec(line);
    if (so) {
      sawMarker = true;
      const stepId = so[1];
      const body = so[2].trim();
      if (body) {
        let arr = stepOutputs.get(stepId);
        if (!arr) { arr = []; stepOutputs.set(stepId, arr); }
        if (arr.length < 16) arr.push(body);
        if (stepFailed.has(stepId)) {
          activeParts.push(body);
          extractContainerPaths(body, rawFiles);
        }
      }
      continue;
    }

    if (/^\s*#\d+\s+(?:exporting\s+to\s+image|naming\s+to\s+|transferring\s+(?:dockerfile|context):|=>\s+)/i.test(line)) {
      sawMarker = true;
      const dfMatch = /transferring\s+dockerfile:\s*([A-Za-z0-9_./-]+Dockerfile[A-Za-z0-9_.-]*)/i.exec(line);
      if (dfMatch) extractContainerPaths(dfMatch[1], rawFiles);
      continue;
    }

    const cm = COMPOSE_RESOURCE_LINE_RE.exec(line);
    if (cm) {
      sawMarker = true;
      const mark = cm[1];
      const resName = cm[3];
      const state = cm[4];
      const tail = (cm[5] || '').trim();
      if (mark === '✘' || /^(?:Error|Exited|Unhealthy)$/i.test(state)) {
        failCount += 1;
        activeParts.push(`Container ${resName} ${state} ${tail}`.trim());
      } else {
        passedParts.push(`${resName} ${state}`);
        if (completedTasks.length < 6) completedTasks.push(`${resName}:${state}`.slice(0, 48));
      }
      continue;
    }

    if (/^(?:ERROR:\s*failed\s+to\s+solve:|failed\s+to\s+compute\s+cache\s+key:|executor\s+failed\s+running\b|dependency\s+failed\s+to\s+start:\s+container\b|(?:Dockerfile|compose\.ya?ml|docker-compose\.ya?ml):\d+)/i.test(t)) {
      sawMarker = true;
      failCount += 1;
      activeParts.push(t);
      extractContainerPaths(t, rawFiles);
      continue;
    }

    if (/^------$/.test(t) || /^\s*>\s*\[[^\]]+\]:$/.test(t)) {
      sawMarker = true;
      continue;
    }

    freeTextParts.push(t);
    extractContainerPaths(t, rawFiles);
  }

  if (!sawMarker) return null;
  if (failCount > 0 && rawFiles.length === 0) {
    if (stepHeaders.size > 0 || /failed\s+to\s+solve|Dockerfile/i.test(query)) rawFiles.push('Dockerfile');
    else if (/Container\s+|dependency\s+failed\s+to\s+start/i.test(query)) rawFiles.push('docker-compose.yml');
  }
  const mergedActive = [...activeParts, ...freeTextParts];
  const allDone = failCount === 0 && freeTextParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('docker-buildkit-compose-clean');
  if (!allDone && activeParts.length > 0 && !mergedActive.some((p) => /\bdocker\b|\bdevcontainer\b/i.test(p))) {
    mergedActive.push('docker container build deployment');
  }
  const activeText = allDone ? '' : mergedActive.join('\n').trim();
  return {
    envelopeFormatDetected: 'docker-buildkit-compose-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeCloudCompletedExclusions(passedParts, activeText),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function isThirdPartyPath(fp) {
  return /(?:^|\/)(?:node_modules|\.pnpm|site-packages|dist-packages|vendor|Pods|Carthage)\//i.test(fp)
    || /^node:(?:internal|\w+)/i.test(fp);
}

function decodeSentryCrashlyticsJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  const hasSentryEventId = typeof obj.event_id === 'string' && /^[0-9a-fA-F-]{8,64}$/.test(obj.event_id.trim());
  const hasSentryStructure = hasSentryEventId && Boolean(
    (obj.exception && typeof obj.exception === 'object' && Array.isArray(obj.exception.values))
    || typeof obj.culprit === 'string'
    || (obj.breadcrumbs && (Array.isArray(obj.breadcrumbs) || Array.isArray(obj.breadcrumbs.values)))
    || typeof obj.platform === 'string',
  );
  const crashIssueId = typeof obj.crashlytics_issue_id === 'string'
    ? obj.crashlytics_issue_id
    : (typeof obj.crashlyticsIssueId === 'string' ? obj.crashlyticsIssueId : '');
  const hasCrashlyticsStructure = Boolean(crashIssueId) && (
    typeof obj.fatal === 'boolean'
    || Array.isArray(obj.frames)
    || Array.isArray(obj.exceptions)
    || typeof obj.crash_type === 'string'
  );
  if (!hasSentryStructure && !hasCrashlyticsStructure) return null;

  const statusLow = typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : '';
  const isResolved = statusLow === 'resolved' || statusLow === 'ignored' || statusLow === 'archived' || statusLow === 'closed';
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];

  if (typeof obj.culprit === 'string' && obj.culprit.trim()) {
    activeParts.push(obj.culprit.trim());
  }
  if (typeof obj.title === 'string' && obj.title.trim()) {
    activeParts.push(obj.title.trim());
  }
  if (typeof obj.message === 'string' && obj.message.trim()) {
    const lvl = String(obj.level || 'error').toLowerCase();
    if (lvl === 'info' || lvl === 'debug') passedParts.push(obj.message.trim());
    else activeParts.push(obj.message.trim());
  }

  const excValues = (obj.exception && Array.isArray(obj.exception.values))
    ? obj.exception.values
    : (Array.isArray(obj.exceptions) ? obj.exceptions : []);
  for (let i = 0; i < Math.min(8, excValues.length); i += 1) {
    const ex = excValues[i];
    if (!ex || typeof ex !== 'object') continue;
    const exType = typeof ex.type === 'string' ? ex.type.trim() : '';
    const exVal = typeof ex.value === 'string' ? ex.value.trim() : (typeof ex.message === 'string' ? ex.message.trim() : '');
    if (exType || exVal) activeParts.push(`${exType}${exType && exVal ? ': ' : ''}${exVal}`);
    const frames = (ex.stacktrace && Array.isArray(ex.stacktrace.frames))
      ? ex.stacktrace.frames
      : (Array.isArray(ex.frames) ? ex.frames : []);
    for (let f = 0; f < Math.min(20, frames.length); f += 1) {
      const fr = frames[f];
      if (!fr || typeof fr !== 'object') continue;
      const rawFile = typeof fr.filename === 'string' ? fr.filename : (typeof fr.abs_path === 'string' ? fr.abs_path : (typeof fr.file === 'string' ? fr.file : ''));
      const normFile = normalizeCloudFilePath(rawFile);
      const inApp = fr.in_app === true || (fr.in_app !== false && normFile && !isThirdPartyPath(rawFile));
      const fnName = typeof fr.function === 'string' ? fr.function : (typeof fr.symbol === 'string' ? fr.symbol : '');
      const ctxLine = typeof fr.context_line === 'string' ? fr.context_line.trim() : '';
      if (!inApp) {
        if (rawFile) passedParts.push(rawFile);
        if (fnName) passedParts.push(fnName);
        continue;
      }
      if (normFile && rawFiles.length < 8 && !rawFiles.includes(normFile)) rawFiles.push(normFile);
      if (fnName) activeParts.push(fnName);
      if (ctxLine) activeParts.push(ctxLine);
    }
  }

  if (Array.isArray(obj.frames)) {
    for (let f = 0; f < Math.min(20, obj.frames.length); f += 1) {
      const fr = obj.frames[f];
      if (!fr || typeof fr !== 'object') continue;
      const rawFile = typeof fr.file === 'string' ? fr.file : (typeof fr.filename === 'string' ? fr.filename : '');
      const normFile = normalizeCloudFilePath(rawFile);
      const inApp = fr.in_app !== false && (!rawFile || !isThirdPartyPath(rawFile));
      const sym = typeof fr.symbol === 'string' ? fr.symbol : (typeof fr.function === 'string' ? fr.function : '');
      if (!inApp) {
        if (rawFile) passedParts.push(rawFile);
        if (sym) passedParts.push(sym);
        continue;
      }
      if (normFile && rawFiles.length < 8 && !rawFiles.includes(normFile)) rawFiles.push(normFile);
      if (sym) activeParts.push(sym);
    }
  }

  const crumbs = Array.isArray(obj.breadcrumbs)
    ? obj.breadcrumbs
    : (obj.breadcrumbs && Array.isArray(obj.breadcrumbs.values)
      ? obj.breadcrumbs.values
      : (Array.isArray(obj.logs) ? obj.logs : []));
  for (let c = 0; c < Math.min(24, crumbs.length); c += 1) {
    const cr = crumbs[c];
    if (!cr || typeof cr !== 'object') continue;
    const lvl = String(cr.level || 'info').toLowerCase();
    const msg = typeof cr.message === 'string' ? cr.message.trim() : '';
    const cat = typeof cr.category === 'string' ? cr.category.trim() : '';
    if (lvl === 'error' || lvl === 'fatal' || lvl === 'critical') {
      if (msg) activeParts.push(msg);
    } else {
      if (msg) passedParts.push(msg);
      if (cat) passedParts.push(cat);
      if (msg && completedTasks.length < 6) completedTasks.push(msg.slice(0, 48));
    }
  }

  if (hasCrashlyticsStructure && obj.fatal !== false && activeParts.length > 0 && typeof obj.crash_type === 'string') {
    activeParts.push(obj.crash_type);
  }
  if (typeof obj.prompt === 'string' && obj.prompt.trim()) activeParts.push(obj.prompt.trim());

  const allDone = isResolved || (activeParts.length === 0 && excValues.length === 0 && obj.fatal !== true);
  if (allDone && completedTasks.length === 0) {
    completedTasks.push((crashIssueId || obj.event_id || 'telemetry-issue-resolved').slice(0, 48));
  }
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  const initialExcl = coerceCleanStringList ? coerceCleanStringList(obj.exclude || obj.ignore, 8) : [];
  const envelopeLoadedSkills = coerceCleanStringList ? coerceCleanStringList(obj.loadedSkills, 16) : [];
  return {
    envelopeFormatDetected: 'sentry-crashlytics-event-json',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeCloudCompletedExclusions(passedParts, activeText, initialExcl),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

module.exports = {
  DOCKER_BUILDKIT_COMPOSE_FAST_GUARD_RE,
  decodeDockerBuildkitComposeLogEnvelope,
  decodeSentryCrashlyticsJsonObjectEnvelope,
};
