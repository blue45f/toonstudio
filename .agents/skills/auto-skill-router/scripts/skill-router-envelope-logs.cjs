'use strict';
/**
 * skill-router-envelope-logs.cjs: Structured Telemetry, Security, OTel Trace & CI Wire-Format Envelope Decoders for SKR4+ v5.4.0.
 * Unpacks:
 *   - `sarif-finding`      — OASIS SARIF v2.1.0 Static Analysis / Semgrep / CodeQL / axe-core Reports
 *   - `otel-trace-json`    — OpenTelemetry OTLP Trace Export JSON (`resourceSpans` / `spans` Error vs OK Polarity)
 *   - `http-exchange`      — Raw HTTP Request/Response Wire Dumps with Transport-Header Noise Scrubbing
 *   - `ci-test-report`     — JUnit XML (`<testsuite>`/`<testcase>`) & TAP v13/v14 (`ok` vs `not ok`) Polarity
 *   - `jsonl-log-stream`   — Multiline NDJSON / Pino / OpenTelemetry Structured Log Streams (Error vs Info Polarity)
 *   - `github-actions-log` — GitHub Actions & Runner Annotations (`::error file=...::` / `##[error]` vs `::notice::` / `##[group]`)
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const HTTP_REQ_LINE_RE = /^\s*(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+(\/\S*)\s+HTTP\/[123](?:\.\d)?\s*$/i;
const HTTP_STATUS_LINE_RE = /^\s*HTTP\/[123](?:\.\d)?\s+(\d{3})(?:\s+(.*))?$/i;
const HTTP_HEADER_LINE_RE = /^\s*([A-Za-z][A-Za-z0-9-]{1,42})\s*:\s*(.*)$/;
const HTTP_NOISE_HEADER_RE = /^(?:host|user-agent|accept|accept-encoding|accept-language|connection|keep-alive|cache-control|pragma|sec-[a-z0-9-]+|cookie|set-cookie|date|etag|last-modified|server|vary|via|age|alt-svc|transfer-encoding|content-length|content-encoding|content-type|x-request-id|x-correlation-id|x-amzn-[a-z0-9-]+|x-forwarded-[a-z0-9-]+|cf-ray|cf-cache-status|nel|report-to)$/i;

const JUNIT_GUARD_RE = /<(?:testsuites?|testcase)\b[^>]*>/i;
const JUNIT_TESTCASE_BLOCK_RE = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gi;
const JUNIT_FAILURE_TAG_RE = /<(?:failure|error)\b([^>]*)>([\s\S]*?)<\/(?:failure|error)>|<(?:failure|error)\b([^>]*)\/>/gi;
const XML_ATTR_RE = /\b([a-zA-Z_][a-zA-Z0-9_-]*)\s*=\s*["']([^"']*)["']/g;

const TAP_HEADER_RE = /^\s*TAP\s+version\s+1[34]\s*$/i;
const TAP_PLAN_RE = /^\s*1\.\.(\d+)\s*(?:#.*)?$/;
const TAP_RESULT_LINE_RE = /^\s*(not\s+ok|ok)\s+(\d+)(?:\s*[-–]?\s*(.*))?$/i;
const TAP_SKIP_TODO_RE = /#\s*(?:SKIP|TODO)\b/i;

const GHA_TIMESTAMP_PREFIX_RE = /^\s*\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s+/;
const GHA_WORKFLOW_CMD_RE = /^::(error|warning|notice|debug|group|endgroup)(?:\s+([^:]*?))?::(.*)$/i;
const GHA_RUNNER_TAG_RE = /^##\[(error|warning|notice|debug|group|endgroup|section|command)\](.*)$/i;

function parseXmlAttributes(attrStr) {
  const attrs = {};
  if (!attrStr) return attrs;
  XML_ATTR_RE.lastIndex = 0;
  let m;
  while ((m = XML_ATTR_RE.exec(attrStr)) !== null) {
    attrs[m[1].toLowerCase()] = m[2].trim();
  }
  return attrs;
}

function decodeSarifEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  if (!Array.isArray(obj.runs)) return null;
  const isSarifSchema = obj.version === '2.1.0'
    || (typeof obj.$schema === 'string' && /sarif/i.test(obj.$schema))
    || obj.runs.some((r) => r && typeof r === 'object' && (r.tool?.driver || Array.isArray(r.results)));
  if (!isSarifSchema) return null;

  const textParts = [];
  const rawFiles = [];
  const completedTasks = [];
  let activeCount = 0;
  let sawAnyResultArray = false;

  for (let rIdx = 0; rIdx < Math.min(4, obj.runs.length); rIdx += 1) {
    const run = obj.runs[rIdx];
    if (!run || typeof run !== 'object') continue;
    const driver = run.tool && typeof run.tool === 'object' ? run.tool.driver : null;
    const driverName = driver && typeof driver.name === 'string' ? driver.name.trim() : '';
    const ruleMap = new Map();
    if (driver && Array.isArray(driver.rules)) {
      for (let k = 0; k < Math.min(32, driver.rules.length); k += 1) {
        const rl = driver.rules[k];
        if (rl && typeof rl.id === 'string') {
          const desc = rl.shortDescription?.text || rl.fullDescription?.text || rl.name || '';
          if (desc) ruleMap.set(rl.id, String(desc).trim());
        }
      }
    }
    const results = Array.isArray(run.results) ? run.results : null;
    if (!results) continue;
    sawAnyResultArray = true;
    let driverPushed = false;
    for (let i = 0; i < Math.min(16, results.length); i += 1) {
      const item = results[i];
      if (!item || typeof item !== 'object') continue;
      const ruleId = typeof item.ruleId === 'string' ? item.ruleId.trim() : '';
      const msgText = typeof item.message?.text === 'string'
        ? item.message.text.trim()
        : (typeof item.message === 'string' ? item.message.trim() : '');
      const isSuppressed = (Array.isArray(item.suppressions) && item.suppressions.length > 0)
        || item.baselineState === 'absent'
        || item.kind === 'pass';
      if (isSuppressed) {
        const label = (ruleId || msgText || 'sarif-suppressed').slice(0, 48);
        if (completedTasks.length < 6) completedTasks.push(label);
        continue;
      }
      activeCount += 1;
      if (driverName && !driverPushed) {
        textParts.push(driverName);
        driverPushed = true;
      }
      if (ruleId) textParts.push(ruleId.replace(/[./:]+/g, ' '));
      if (msgText) textParts.push(msgText);
      else if (ruleId && ruleMap.has(ruleId)) textParts.push(ruleMap.get(ruleId));

      if (Array.isArray(item.locations)) {
        for (let l = 0; l < Math.min(4, item.locations.length); l += 1) {
          const uri = item.locations[l]?.physicalLocation?.artifactLocation?.uri;
          if (typeof uri === 'string' && uri.trim()) rawFiles.push(uri.trim());
        }
      }
    }
  }

  if (!sawAnyResultArray && textParts.length === 0) return null;
  if (typeof obj.prompt === 'string' && obj.prompt.trim()) {
    activeCount += 1;
    textParts.push(obj.prompt.trim());
  }
  const envelopeLoadedSkills = coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills || obj.activeSkills, 16);
  const completedExclusions = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip, 8);
  const allDone = activeCount === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('sarif-zero-active-findings');
  return {
    envelopeFormatDetected: 'sarif-finding',
    activeText: allDone ? '' : textParts.join('\n').trim(),
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

function readOtelAttrMap(attrs) {
  const out = {};
  if (!attrs) return out;
  if (Array.isArray(attrs)) {
    for (let i = 0; i < Math.min(24, attrs.length); i += 1) {
      const entry = attrs[i];
      if (!entry || typeof entry.key !== 'string') continue;
      const v = entry.value;
      if (typeof v === 'string' || typeof v === 'number') out[entry.key] = String(v);
      else if (v && typeof v === 'object') {
        const sv = v.stringValue ?? v.intValue ?? v.doubleValue ?? v.boolValue;
        if (sv !== undefined && sv !== null) out[entry.key] = String(sv);
      }
    }
  } else if (typeof attrs === 'object') {
    for (const [k, v] of Object.entries(attrs)) {
      if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
    }
  }
  return out;
}

function decodeOtelTraceEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  const spans = [];
  if (Array.isArray(obj.resourceSpans)) {
    for (let r = 0; r < Math.min(6, obj.resourceSpans.length); r += 1) {
      const rs = obj.resourceSpans[r];
      const scopes = Array.isArray(rs?.scopeSpans)
        ? rs.scopeSpans
        : (Array.isArray(rs?.instrumentationLibrarySpans) ? rs.instrumentationLibrarySpans : []);
      for (let s = 0; s < Math.min(8, scopes.length); s += 1) {
        const spList = Array.isArray(scopes[s]?.spans) ? scopes[s].spans : [];
        for (let k = 0; k < Math.min(16, spList.length); k += 1) {
          if (spList[k] && typeof spList[k] === 'object') spans.push(spList[k]);
        }
      }
    }
  } else if (Array.isArray(obj.spans)) {
    for (let k = 0; k < Math.min(24, obj.spans.length); k += 1) {
      const sp = obj.spans[k];
      if (sp && typeof sp === 'object' && ('traceId' in sp || 'spanId' in sp || 'status' in sp || 'events' in sp)) {
        spans.push(sp);
      }
    }
  }
  if (spans.length === 0) return null;

  const errorParts = [];
  const okParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < spans.length; i += 1) {
    const sp = spans[i];
    const spanName = typeof sp.name === 'string' ? sp.name.trim() : '';
    const st = sp.status;
    const stCode = typeof st === 'object' && st ? st.code : st;
    const stMsg = typeof st === 'object' && st && typeof st.message === 'string' ? st.message.trim() : '';
    const attrMap = readOtelAttrMap(sp.attributes);
    const events = Array.isArray(sp.events) ? sp.events : [];
    const excTexts = [];

    for (let e = 0; e < Math.min(6, events.length); e += 1) {
      const ev = events[e];
      if (!ev || typeof ev !== 'object') continue;
      const evName = typeof ev.name === 'string' ? ev.name.trim().toLowerCase() : '';
      const evAttrs = readOtelAttrMap(ev.attributes);
      if (evName === 'exception' || evAttrs['exception.message'] || evAttrs['exception.type']) {
        if (evAttrs['exception.type']) excTexts.push(evAttrs['exception.type']);
        if (evAttrs['exception.message']) excTexts.push(evAttrs['exception.message']);
        if (evAttrs['exception.stacktrace']) excTexts.push(evAttrs['exception.stacktrace']);
        if (evAttrs['code.filepath']) rawFiles.push(evAttrs['code.filepath']);
      }
    }

    const isError = stCode === 2
      || stCode === '2'
      || (typeof stCode === 'string' && /^(?:STATUS_CODE_)?ERROR$/i.test(stCode))
      || excTexts.length > 0
      || (attrMap['http.status_code'] && Number(attrMap['http.status_code']) >= 500);

    if (isError) {
      if (spanName) errorParts.push(spanName);
      if (stMsg) errorParts.push(stMsg);
      if (excTexts.length > 0) errorParts.push(...excTexts);
      for (const fk of ['code.filepath', 'file.path', 'source.file']) {
        if (attrMap[fk]) rawFiles.push(attrMap[fk]);
      }
      for (const dk of ['db.system', 'db.statement', 'rpc.service', 'error.type']) {
        if (attrMap[dk]) errorParts.push(attrMap[dk]);
      }
    } else {
      const label = (spanName || 'otel-span-ok').slice(0, 48);
      if (completedTasks.length < 6) completedTasks.push(label);
      if (spanName) okParts.push(spanName);
    }
  }

  if (typeof obj.prompt === 'string' && obj.prompt.trim()) {
    errorParts.push(obj.prompt.trim());
  }
  const allDone = errorParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('otel-all-spans-ok');
  const activeText = allDone ? '' : errorParts.join('\n').trim();
  const completedExclusions = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip, 8);
  if (!allDone && okParts.length > 0) {
    const okJoined = okParts.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(okJoined) && !rx.test(activeText) && !completedExclusions.includes(techId)) {
        completedExclusions.push(techId);
      }
    }
  }
  const envelopeLoadedSkills = coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills || obj.activeSkills, 16);
  return {
    envelopeFormatDetected: 'otel-trace-json',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

function decodeHttpExchangeEnvelope(query) {
  if (query.length < 16 || query.length > 24576) return null;
  const lines = query.split(/\r?\n/);
  let sawHttpStart = false;
  let hasErrorStatus = false;
  let hasOkStatusOnly = false;
  let hasUserInstruction = false;
  let healthOkBody = false;
  const activeParts = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    const reqM = HTTP_REQ_LINE_RE.exec(line);
    if (reqM) {
      sawHttpStart = true;
      if (reqM[1].toUpperCase() !== 'OPTIONS') {
        const routeWords = reqM[2]
          .split(/[/?&=._-]+/)
          .filter((seg) => seg.length >= 3 && !/^(?:api|v\d+|health|healthz|readyz|livez|ping|status|studio|app|web)$/i.test(seg) && !/^[0-9a-f]{8,}$/i.test(seg));
        if (routeWords.length > 0) activeParts.push(routeWords.join(' '));
      }
      continue;
    }
    const stM = HTTP_STATUS_LINE_RE.exec(line);
    if (stM) {
      sawHttpStart = true;
      const code = Number.parseInt(stM[1], 10);
      if (code >= 400) {
        hasErrorStatus = true;
        hasOkStatusOnly = false;
      } else if (code >= 200 && code < 300 && !hasErrorStatus) {
        hasOkStatusOnly = true;
      }
      continue;
    }
    if (sawHttpStart) {
      const hm = HTTP_HEADER_LINE_RE.exec(line);
      if (hm) {
        const hName = hm[1];
        const hLow = hName.toLowerCase();
        const hVal = hm[2].trim();
        if (HTTP_NOISE_HEADER_RE.test(hLow)) continue;
        if (hLow === 'stripe-signature') {
          activeParts.push('stripe webhook signature');
        } else if (hLow.startsWith('access-control-') || hLow === 'content-security-policy') {
          activeParts.push('blocked by CORS policy Content-Security-Policy security readiness');
        } else if (hLow.startsWith('cross-origin-')) {
          activeParts.push(`${hName} ${hVal}`);
        } else if (hLow === 'www-authenticate') {
          activeParts.push(`OAuthCallbackError ${hVal}`);
        } else if (hLow === 'x-csrf-token') {
          activeParts.push('CSRF token mismatch');
        } else if (hLow === 'x-file-path' || hLow === 'x-source-file') {
          activeParts.push(hVal);
        }
        continue;
      }
    }
    if (t.charCodeAt(0) === 123 && t.charCodeAt(t.length - 1) === 125) {
      try {
        const bodyObj = JSON.parse(t);
        if (bodyObj && typeof bodyObj === 'object' && !Array.isArray(bodyObj)) {
          let extracted = false;
          for (const bk of ['error', 'message', 'detail', 'reason', 'code', 'type']) {
            const bv = bodyObj[bk];
            if (typeof bv === 'string' && bv.trim()) { activeParts.push(bv.trim()); extracted = true; }
            else if (bv && typeof bv === 'object' && typeof bv.message === 'string') {
              activeParts.push(bv.message.trim());
              if (typeof bv.type === 'string') activeParts.push(bv.type.trim());
              extracted = true;
            }
          }
          if (!extracted && (bodyObj.ok === true || bodyObj.healthy === true || /^(?:ok|healthy|up)$/i.test(String(bodyObj.status || '')))) {
            healthOkBody = true;
          }
          continue;
        }
      } catch {}
    }
    hasUserInstruction = true;
    activeParts.push(t);
  }

  if (!sawHttpStart) return null;
  const isCleanHealthPass = hasOkStatusOnly && !hasErrorStatus && !hasUserInstruction && (healthOkBody || activeParts.length === 0);
  return {
    envelopeFormatDetected: 'http-exchange',
    activeText: isCleanHealthPass ? '' : activeParts.join('\n').trim(),
    inferredPriorQuery: null,
    completedTasksDetected: isCleanHealthPass ? ['http-2xx-healthcheck-ok'] : [],
    completedExclusions: [],
    transcriptTurnsDetected: 0,
    allTasksCompleted: isCleanHealthPass,
    envelopeFiles: [],
    envelopeLoadedSkills: [],
  };
}

function decodeJunitXmlEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 20 || query.length > 24576 || !JUNIT_GUARD_RE.test(query)) return null;
  const textParts = [];
  const rawFiles = [];
  const completedTasks = [];
  const passedDescriptions = [];
  let sawTestSuiteOrCase = false;
  let failedCount = 0;

  JUNIT_TESTCASE_BLOCK_RE.lastIndex = 0;
  let residual = query.replace(/<\/?testsuites?\b[^>]*>/gi, ' ');
  let m;
  while ((m = JUNIT_TESTCASE_BLOCK_RE.exec(query)) !== null) {
    sawTestSuiteOrCase = true;
    residual = residual.replace(m[0], ' ');
    const attrs = parseXmlAttributes(m[1]);
    const body = m[2] || '';
    const tcName = attrs.name || '';
    const tcFile = attrs.file || (attrs.classname && /[/.]/.test(attrs.classname) ? attrs.classname : '');
    const failures = [];
    if (body && /<(?:failure|error)\b/i.test(body)) {
      JUNIT_FAILURE_TAG_RE.lastIndex = 0;
      let fm;
      while ((fm = JUNIT_FAILURE_TAG_RE.exec(body)) !== null) {
        const fAttrs = parseXmlAttributes(fm[1] || fm[3] || '');
        const fInner = (fm[2] || '').trim();
        if (fAttrs.type) failures.push(fAttrs.type);
        if (fAttrs.message) failures.push(fAttrs.message);
        if (fInner) failures.push(fInner);
      }
    }
    if (failures.length > 0) {
      failedCount += 1;
      if (tcName) textParts.push(tcName);
      textParts.push(...failures);
      if (tcFile) rawFiles.push(tcFile);
    } else {
      const label = (tcName || tcFile || 'junit-passed').slice(0, 48);
      if (completedTasks.length < 6) completedTasks.push(label);
      if (tcName) passedDescriptions.push(tcName);
    }
  }

  if (!sawTestSuiteOrCase && /<testsuites?\b/i.test(query)) {
    sawTestSuiteOrCase = true;
  }
  if (!sawTestSuiteOrCase) return null;

  const cleanResidual = residual.replace(/<\?xml[^>]*\?>/gi, ' ').trim();
  if (cleanResidual) {
    failedCount += 1;
    textParts.push(cleanResidual);
  }
  const allDone = failedCount === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('junit-all-tests-passed');
  const activeText = allDone ? '' : textParts.join('\n').trim();
  const completedExclusions = [];
  if (!allDone && passedDescriptions.length > 0) {
    const passedJoined = passedDescriptions.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(passedJoined) && !rx.test(activeText)) completedExclusions.push(techId);
    }
  }
  return {
    envelopeFormatDetected: 'ci-test-report',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodeTapEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 10 || query.length > 24576) return null;
  const lines = query.split(/\r?\n/);
  let sawTapHeaderOrPlan = false;
  let resultLineCount = 0;
  let failedCount = 0;
  let inYamlDiag = false;
  let lastResultFailed = false;
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    if (TAP_HEADER_RE.test(line) || TAP_PLAN_RE.test(line)) {
      sawTapHeaderOrPlan = true;
      continue;
    }
    if (inYamlDiag) {
      if (t === '...') { inYamlDiag = false; continue; }
      if (lastResultFailed) {
        const fileM = /^(?:file|at|location)\s*:\s*["']?([^"'\s:]+)["']?/i.exec(t);
        if (fileM) rawFiles.push(fileM[1]);
        else activeParts.push(t);
      }
      continue;
    }
    if (t === '---' && resultLineCount > 0) {
      inYamlDiag = true;
      continue;
    }
    const rm = TAP_RESULT_LINE_RE.exec(line);
    if (rm) {
      resultLineCount += 1;
      const isNotOk = rm[1].toLowerCase().startsWith('not');
      const desc = (rm[3] || '').trim();
      const isSkipped = TAP_SKIP_TODO_RE.test(desc);
      if (isNotOk && !isSkipped) {
        failedCount += 1;
        lastResultFailed = true;
        if (desc) activeParts.push(desc);
      } else {
        lastResultFailed = false;
        const cleanDesc = desc.replace(TAP_SKIP_TODO_RE, '').trim();
        if (cleanDesc) {
          passedParts.push(cleanDesc);
          if (completedTasks.length < 6) completedTasks.push(cleanDesc.slice(0, 48));
        }
      }
      continue;
    }
    if (t.startsWith('#')) {
      if (lastResultFailed && t.length > 2) activeParts.push(t.slice(1).trim());
      continue;
    }
    failedCount += 1;
    activeParts.push(t);
  }

  if (!sawTapHeaderOrPlan && resultLineCount < 2) return null;
  if (resultLineCount === 0) return null;
  const allDone = failedCount === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('tap-all-tests-passed');
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  const completedExclusions = [];
  if (!allDone && passedParts.length > 0) {
    const passedJoined = passedParts.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(passedJoined) && !rx.test(activeText)) completedExclusions.push(techId);
    }
  }
  return {
    envelopeFormatDetected: 'ci-test-report',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function classifyLogSeverity(obj) {
  const lvl = obj.level ?? obj.severity ?? obj.severityText ?? obj.lvl;
  if (typeof lvl === 'number') {
    if (lvl >= 50) return 'error';
    if (lvl >= 40) return 'warn';
    return 'info';
  }
  if (typeof lvl === 'string') {
    const s = lvl.trim().toLowerCase();
    if (s === 'error' || s === 'err' || s === 'fatal' || s === 'critical' || s === 'crit' || s === 'panic' || s === 'emerg') return 'error';
    if (s === 'warn' || s === 'warning') return 'warn';
    if (s === 'info' || s === 'debug' || s === 'trace' || s === 'verbose') return 'info';
  }
  if (obj.err || obj.error || obj.exception || obj.stack || obj.stacktrace || (typeof obj.status === 'number' && obj.status >= 400)) {
    return 'error';
  }
  return 'info';
}

function extractLogLineSummary(obj, rawFiles) {
  const parts = [];
  for (const k of ['msg', 'message', 'body', 'event', 'reason', 'code']) {
    if (typeof obj[k] === 'string' && obj[k].trim()) parts.push(obj[k].trim());
  }
  for (const ek of ['err', 'error', 'exception']) {
    const ev = obj[ek];
    if (typeof ev === 'string' && ev.trim()) parts.push(ev.trim());
    else if (ev && typeof ev === 'object' && !Array.isArray(ev)) {
      for (const sub of ['code', 'name', 'type', 'message', 'stack']) {
        if (typeof ev[sub] === 'string' && ev[sub].trim()) parts.push(ev[sub].trim());
      }
    }
  }
  for (const fk of ['file', 'filename', 'path', 'sourceFile']) {
    if (typeof obj[fk] === 'string' && obj[fk].trim()) rawFiles.push(obj[fk].trim());
  }
  return parts.join(' ').trim();
}

function decodeJsonlLogStreamEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 24 || query.length > 24576) return null;
  const lines = query.split(/\r?\n/);
  let jsonLineCount = 0;
  let sawLogField = false;
  const errorParts = [];
  const warnParts = [];
  const infoLabels = [];
  const freeTextParts = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (!t) continue;
    if (t.charCodeAt(0) === 123 && t.charCodeAt(t.length - 1) === 125) {
      let obj;
      try { obj = JSON.parse(t); } catch { return null; }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
      jsonLineCount += 1;
      if ('level' in obj || 'severity' in obj || 'severityText' in obj || 'msg' in obj || 'message' in obj || 'err' in obj || 'error' in obj || 'timestamp' in obj || 'time' in obj) {
        sawLogField = true;
      }
      const sev = classifyLogSeverity(obj);
      const summary = extractLogLineSummary(obj, rawFiles);
      if (sev === 'error') {
        if (summary) errorParts.push(summary);
      } else if (sev === 'warn') {
        if (summary) warnParts.push(summary);
      } else if (summary && infoLabels.length < 6) {
        infoLabels.push(summary.slice(0, 48));
      }
    } else {
      freeTextParts.push(t);
    }
  }

  if (jsonLineCount < 2 || !sawLogField) return null;
  const chosenLogs = errorParts.length > 0 ? errorParts : warnParts;
  const activeParts = [...chosenLogs, ...freeTextParts];
  const allHealthy = activeParts.length === 0;
  return {
    envelopeFormatDetected: 'jsonl-log-stream',
    activeText: allHealthy ? '' : activeParts.join('\n').trim(),
    inferredPriorQuery: null,
    completedTasksDetected: allHealthy ? (infoLabels.length > 0 ? infoLabels : ['jsonl-healthy-info-stream']) : [],
    completedExclusions: [],
    transcriptTurnsDetected: 0,
    allTasksCompleted: allHealthy,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function parseGhaCommandProps(propStr) {
  const props = {};
  if (!propStr) return props;
  const items = propStr.split(',');
  for (let i = 0; i < items.length; i += 1) {
    const eq = items[i].indexOf('=');
    if (eq > 0) {
      props[items[i].slice(0, eq).trim().toLowerCase()] = items[i].slice(eq + 1).trim();
    }
  }
  return props;
}

function decodeGithubActionsLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 12 || query.length > 24576) return null;
  const lines = query.split(/\r?\n/);
  let sawGhaAnnotation = false;
  const errorParts = [];
  const warnParts = [];
  const freeTextParts = [];
  const infoParts = [];
  const completedTasks = [];
  const errorFiles = [];
  const warnFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const stripped = lines[i].replace(GHA_TIMESTAMP_PREFIX_RE, '').trim();
    if (!stripped) continue;
    const cm = GHA_WORKFLOW_CMD_RE.exec(stripped);
    if (cm) {
      sawGhaAnnotation = true;
      const kind = cm[1].toLowerCase();
      const props = parseGhaCommandProps(cm[2]);
      const msg = (cm[3] || '').trim();
      const summary = [props.title || '', msg].filter(Boolean).join(' ').trim();
      if (kind === 'error') {
        if (summary) errorParts.push(summary);
        if (props.file) errorFiles.push(props.file);
      } else if (kind === 'warning') {
        if (summary) warnParts.push(summary);
        if (props.file) warnFiles.push(props.file);
      } else if (kind === 'notice' || kind === 'group') {
        if (summary) {
          infoParts.push(summary);
          if (completedTasks.length < 6) completedTasks.push(summary.slice(0, 48));
        }
      }
      continue;
    }
    const rm = GHA_RUNNER_TAG_RE.exec(stripped);
    if (rm) {
      sawGhaAnnotation = true;
      const kind = rm[1].toLowerCase();
      const msg = (rm[2] || '').trim();
      if (kind === 'error') {
        if (msg && !/^Process completed with exit code \d+\.?$/i.test(msg)) errorParts.push(msg);
      } else if (kind === 'warning') {
        if (msg) warnParts.push(msg);
      } else if (kind === 'notice' || kind === 'group' || kind === 'section') {
        if (msg) {
          infoParts.push(msg);
          if (completedTasks.length < 6) completedTasks.push(msg.slice(0, 48));
        }
      }
      continue;
    }
    if (!/^Run\s+/i.test(stripped)) {
      freeTextParts.push(stripped);
    }
  }

  if (!sawGhaAnnotation) return null;
  const chosenDiag = errorParts.length > 0 ? errorParts : warnParts;
  const chosenFiles = errorParts.length > 0 ? errorFiles : warnFiles;
  const activeParts = [...chosenDiag, ...freeTextParts];
  const allHealthy = activeParts.length === 0;
  if (allHealthy && completedTasks.length === 0) completedTasks.push('gha-workflow-green');
  const activeText = allHealthy ? '' : activeParts.join('\n').trim();
  const completedExclusions = [];
  if (!allHealthy && infoParts.length > 0) {
    const infoJoined = infoParts.join('\n');
    for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
      const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
      if (rx.test(infoJoined) && !rx.test(activeText)) completedExclusions.push(techId);
    }
  }
  return {
    envelopeFormatDetected: 'github-actions-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: allHealthy,
    envelopeFiles: sanitizeEnvelopePaths(chosenFiles),
    envelopeLoadedSkills: [],
  };
}

module.exports = {
  JUNIT_GUARD_RE,
  decodeSarifEnvelopeObject,
  decodeOtelTraceEnvelopeObject,
  decodeHttpExchangeEnvelope,
  decodeJunitXmlEnvelope,
  decodeTapEnvelope,
  decodeJsonlLogStreamEnvelope,
  decodeGithubActionsLogEnvelope,
};
