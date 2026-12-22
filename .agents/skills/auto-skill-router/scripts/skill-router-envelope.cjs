'use strict';
/**
 * skill-router-envelope.cjs: 29-Format Universal Structured Prompt & Telemetry Envelope Decoder with 16-Slot Ring Cache.
 * Unpacks:
 *   1.  `json-task`                     — Structured JSON Tasks, GitHub Issues, Webhooks & Generic Error Logs
 *   2.  `yaml-ticket`                   — YAML Frontmatter & Linear/Jira/GitHub Issue-Form YAML Tickets
 *   3.  `xml-prompt`                    — XML / Claude-Style Structured Agent Tag Envelopes (<task>, <files>, <exclude>, etc.)
 *   4.  `markdown-checklist`            — Markdown Checklist State Polarity (- [x] Completed vs - [ ] / - [/] Pending)
 *   5.  `chat-transcript`               — Multi-Turn Pasted Transcript Auto-Turn Splitter (User: / Assistant: / 이전: / 지금:)
 *   6.  `sarif-finding`                 — OASIS SARIF v2.1.0 Static Analysis / Semgrep / CodeQL Security Reports
 *   7.  `http-exchange`                 — Raw HTTP Request/Response Wire Dumps with Transport-Header Noise Scrubbing
 *   8.  `ci-test-report`                — JUnit XML (`<testsuite>`/`<testcase>`) & TAP v13/v14 (`ok` vs `not ok`) Reports
 *   9.  `jsonl-log-stream`              — Multiline NDJSON / Pino / OpenTelemetry Log Streams (Error vs Info Polarity)
 *   10. `github-actions-log`            — GitHub Actions & Runner Annotations (`::error file=...::` / `##[error]`)
 *   11. `otel-trace-json`               — OpenTelemetry OTLP Trace Export JSON (`resourceSpans` / `spans` Error vs OK)
 *   12. `playwright-report-json`        — Playwright JSON Reporter (`suites[].specs[].tests[].results[]` Failing vs Passing)
 *   13. `gitlab-ci-log`                 — GitLab CI Collapsible Section Logs (`section_start:` / `section_end:` + ANSI strip)
 *   14. `vitest-jest-json`              — Vitest & Jest JSON Test Reports (`testResults[].assertionResults[]` Failing vs Passing)
 *   15. `cargo-rustc-json`              — Cargo & Rustc Compiler JSON Diagnostics (`compiler-message` / `$message_type: diagnostic`)
 *   16. `eslint-biome-json`             — ESLint JSON Array Reports (`[{ filePath, messages }]`) & Biome JSON Reports (`{ diagnostics }`)
 *   17. `tsc-compiler-log`              — TypeScript (`tsc` / `tsgo`) Compiler Diagnostics (`file(line,col): error TSxxxx:` / `:line:col - error TSxxxx:`)
 *   18. `pytest-console-log`            — Pytest Terminal Session/Failure/Summary Logs (`=== FAILURES ===`, `E   ...`, `FAILED a.py::fn`)
 *   19. `ruff-mypy-pyright-log`         — Ruff JSON Array, Pyright JSON (`generalDiagnostics`) & Mypy/Ruff Concise CLI Diagnostics
 *   20. `go-test-golangci-log`          — Go Test (`go test -json` / CLI `--- FAIL:`) & GolangCI-Lint JSON (`{ Issues, Report }`)
 *   21. `apple-crash-ips-log`           — Apple CrashReporter `.ips` (2-header/single JSON) & `.crash` Crash Logs
 *   22. `gradle-maven-build-log`        — Gradle (`> Task :app:... FAILED`) & Maven (`[ERROR] Failed to execute goal`) CLI Logs
 *   23. `dependency-vuln-audit-json`    — npm/pnpm/yarn Audit JSON, Cargo Audit JSON, & pip-audit JSON Vulnerability Reports
 *   24. `xcodebuild-swift-diag-log`     — xcodebuild / swift build / swift test CLI Logs (`** BUILD FAILED **`, `.swift:line:col: error:`)
 *   25. `lighthouse-webvitals-json`     — Google Lighthouse LHR JSON (`{ lighthouseVersion, audits }` / `{ lhr }`)
 *   26. `docker-buildkit-compose-log`   — Docker BuildKit / Buildx & Docker Compose CLI Logs (`#7 ERROR:`, `✘ Container ... Error`)
 *   27. `sentry-crashlytics-event-json` — Sentry Event/Issue JSON (`{ event_id, exception }`) & Firebase Crashlytics JSON
 *   28. `kubernetes-kubectl-events-log` — Kubernetes `kubectl get pods` / `kubectl describe` Events & Helm Release Logs
 *   29. `terraform-iac-plan-log`        — Terraform / OpenTofu `plan` / `apply` / `validate` Box-Drawing & JSON Logs
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));
const {
  JUNIT_GUARD_RE,
  decodeSarifEnvelopeObject,
  decodeOtelTraceEnvelopeObject,
  decodeHttpExchangeEnvelope,
  decodeJunitXmlEnvelope,
  decodeTapEnvelope,
  decodeJsonlLogStreamEnvelope,
  decodeGithubActionsLogEnvelope,
} = require(path.join(__dirname, 'skill-router-envelope-logs.cjs'));
const {
  decodePlaywrightJsonEnvelopeObject,
  decodeGitlabCiLogEnvelope,
  decodeVitestJestJsonEnvelopeObject,
  decodeCargoRustcJsonEnvelope,
} = require(path.join(__dirname, 'skill-router-envelope-ci.cjs'));
const {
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
} = require(path.join(__dirname, 'skill-router-envelope-lint.cjs'));
const {
  GO_TEST_CLI_FAST_GUARD_RE,
  APPLE_CRASH_TEXT_GUARD_RE,
  decodeGoTestJsonStreamEnvelope,
  decodeGolangciLintJsonObjectEnvelope,
  decodeGoTestCliLogEnvelope,
  decodeAppleIpsStreamOrJsonEnvelope,
  decodeAppleCrashTextEnvelope,
} = require(path.join(__dirname, 'skill-router-envelope-systems.cjs'));
const {
  GRADLE_MAVEN_FAST_GUARD_RE,
  XCODEBUILD_SWIFT_FAST_GUARD_RE,
  decodeGradleMavenBuildLogEnvelope,
  decodeDependencyVulnAuditObjectEnvelope,
  decodePipAuditJsonArrayEnvelope,
  decodeXcodebuildSwiftLogEnvelope,
  decodeLighthouseJsonObjectEnvelope,
} = require(path.join(__dirname, 'skill-router-envelope-native.cjs'));
const {
  DOCKER_BUILDKIT_COMPOSE_FAST_GUARD_RE,
  decodeDockerBuildkitComposeLogEnvelope,
  decodeSentryCrashlyticsJsonObjectEnvelope,
} = require(path.join(__dirname, 'skill-router-envelope-cloud.cjs'));
const {
  KUBECTL_EVENTS_FAST_GUARD_RE,
  TERRAFORM_PLAN_FAST_GUARD_RE,
  decodeKubernetesKubectlEventsEnvelope,
  decodeTerraformValidateJsonObjectEnvelope,
  decodeTerraformJsonStreamEnvelope,
  decodeTerraformPlanLogEnvelope,
} = require(path.join(__dirname, 'skill-router-envelope-infra.cjs'));

const CONTINUATION_ANAPHORA_RE = /(?:(?:^|\s)(?:거기에|거기다|여기에|여기다|그거|이거|저거|그것|이것|방금|아까|이어서|추가로|덧붙여|마저|위에서|앞에서)(?=\s|[은는을를이가도만]|$)|그\s*(?:위|다음|뒤|안|스키마|컴포넌트|셰이더|화면|코드|패치)에|\b(?:for|on|to|in)\s+(?:it|that|this|them)\b|\b(?:from\s+earlier|previous\s+(?:one|step|turn|schema|component|shader|file|patch)|also\s+(?:add|check|audit|optimize|verify|polish|run)|now\s+(?:add|check|audit|optimize|verify|polish|run))\b)/i;

const CHECKLIST_LINE_RE = /^\s*(?:[-*+]|\d+\.)\s*\[([xX /\-])\]\s+(.+)$/;
const TRANSCRIPT_USER_RE = /^\s*(?:\[?(?:Turn\s*\d+|User|Human|사용자|질문|이전(?:\s*턴)?|직전(?:\s*턴)?|지금|현재(?:\s*턴)?)\]?)\s*:\s*(.+)$/i;
const TRANSCRIPT_ASSISTANT_RE = /^\s*(?:\[?(?:Assistant|Claude|Gemini|AI|Bot|어시스턴트|답변|응답)\]?)\s*:\s*(.*)$/i;
const TRANSCRIPT_GUARD_RE = /(?:^|\n)\s*(?:\[?(?:Turn\s*\d+|User|Human|Assistant|Claude|Gemini|사용자|어시스턴트|이전(?:\s*턴)?|직전(?:\s*턴)?|지금|현재(?:\s*턴)?)\]?)\s*:/i;

const JSON_NON_TASK_DOC_RE = /^\{[\s\S]{0,200}(?:"(?:devDependencies|peerDependencies|scripts|compilerOptions|openapi|swagger)"\s*:|"dependencies"\s*:\s*\{)/;
const YAML_NON_TICKET_RE = /(?:^|\n)\s*(?:runs-on|workflow_dispatch|openapi|swagger|apiVersion|services|rules)\s*:|\buses:\s*actions\//i;
const YAML_KEY_LINE_RE = /^([a-zA-Z][a-zA-Z0-9_-]{1,26})\s*:\s*(.*)$/;
const XML_ENVELOPE_GUARD_RE = /<(?:task|user_request|query|prompt|issue|bug_report|error_log|files|changed_files|loaded_skills|prior_query|exclude|ignore)\b[^>]*>/i;
const XML_NOISE_BLOCK_RE = /<(?:system_reminder|assistant_response|assistant|example_only|scratchpad)\b[^>]*>[\s\S]*?<\/(?:system_reminder|assistant_response|assistant|example_only|scratchpad)>/gi;
const XML_TAG_BLOCK_RE = /<([a-zA-Z][a-zA-Z0-9_-]{1,26})\b[^>]*>([\s\S]*?)<\/\1>/g;

const GENERIC_ISSUE_LABELS = new Set([
  'bug', 'feat', 'feature', 'chore', 'task', 'todo', 'urgent', 'high', 'medium', 'low',
  'p0', 'p1', 'p2', 'p3', 'open', 'closed', 'in-progress', 'enhancement', 'ticket', 'issue',
]);

function coerceCleanStringList(val, maxItems = 8) {
  if (!val) return [];
  const arr = Array.isArray(val) ? val : (typeof val === 'string' ? val.split(/[\n,;]+/) : []);
  const out = [];
  for (let i = 0; i < arr.length && out.length < maxItems; i += 1) {
    let s = typeof arr[i] === 'string' ? arr[i].trim() : '';
    if (!s) continue;
    s = s.replace(/^[-*+]\s+/, '').replace(/^["']|["']$/g, '').trim();
    if (s) out.push(s);
  }
  return out;
}

function sanitizeEnvelopePaths(rawList) {
  const out = [];
  for (let i = 0; i < rawList.length && out.length < 8; i += 1) {
    let fp = String(rawList[i] || '').trim();
    if (!fp) continue;
    if (fp.startsWith('file://')) fp = fp.slice(7).replace(/^\/+/, '');
    if (fp.startsWith('%SRCROOT%/')) fp = fp.slice(10);
    if (fp.startsWith('./')) fp = fp.slice(2);
    if (fp.length >= 3 && !fp.includes('\0') && !fp.includes('..') && !fp.startsWith('/')) {
      if (!out.includes(fp)) out.push(fp);
    }
  }
  return out;
}

function isCompletedStatusValue(statusVal, boolDone = false) {
  if (boolDone === true) return true;
  if (typeof statusVal !== 'string') return false;
  const s = statusVal.trim().toLowerCase().replace(/^["']|["']$/g, '');
  return s === 'completed' || s === 'done' || s === 'resolved' || s === 'closed';
}

function decodeStructuredJsonEnvelope(trimmed) {
  if (trimmed.length < 10 || trimmed.length > 24576 || trimmed.charCodeAt(0) !== 123 || trimmed.charCodeAt(trimmed.length - 1) !== 125) return null;
  if (JSON_NON_TASK_DOC_RE.test(trimmed)) return null;
  let obj;
  try { obj = JSON.parse(trimmed); } catch { return null; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (Array.isArray(obj.runs)) {
    const sarifEnv = decodeSarifEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (sarifEnv) return sarifEnv;
  }
  if (Array.isArray(obj.resourceSpans) || Array.isArray(obj.spans)) {
    const otelEnv = decodeOtelTraceEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (otelEnv) return otelEnv;
  }
  if (Array.isArray(obj.suites)) {
    const pwEnv = decodePlaywrightJsonEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (pwEnv) return pwEnv;
  }
  if (Array.isArray(obj.testResults)) {
    const vjEnv = decodeVitestJestJsonEnvelopeObject(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (vjEnv) return vjEnv;
  }
  if (typeof obj.valid === 'boolean' && typeof obj.error_count === 'number' && Array.isArray(obj.diagnostics)) {
    const tfValEnv = decodeTerraformValidateJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (tfValEnv) return tfValEnv;
  }
  if (Array.isArray(obj.diagnostics)) {
    const biomeEnv = decodeBiomeJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (biomeEnv) return biomeEnv;
  }
  if (Array.isArray(obj.generalDiagnostics)) {
    const pyrightEnv = decodePyrightJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (pyrightEnv) return pyrightEnv;
  }
  if (Object.prototype.hasOwnProperty.call(obj, 'Issues')) {
    const gciEnv = decodeGolangciLintJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (gciEnv) return gciEnv;
  }
  if (typeof obj.lighthouseVersion === 'string' || (obj.lhr && typeof obj.lhr === 'object' && typeof obj.lhr.lighthouseVersion === 'string')) {
    const lhEnv = decodeLighthouseJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (lhEnv) return lhEnv;
  }
  if (obj.auditReportVersion || obj.advisories || (obj.vulnerabilities && typeof obj.vulnerabilities === 'object') || Array.isArray(obj.dependencies)) {
    const auditEnv = decodeDependencyVulnAuditObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (auditEnv) return auditEnv;
  }
  if (obj.bug_type || (obj.exception && typeof obj.exception === 'object' && Array.isArray(obj.threads)) || (Array.isArray(obj.threads) && (obj.procName || obj.faultingThread !== undefined))) {
    const ipsEnv = decodeAppleIpsStreamOrJsonEnvelope(trimmed, coerceCleanStringList, sanitizeEnvelopePaths);
    if (ipsEnv) return ipsEnv;
  }
  if (typeof obj.event_id === 'string' || typeof obj.crashlytics_issue_id === 'string' || typeof obj.crashlyticsIssueId === 'string') {
    const scEnv = decodeSentryCrashlyticsJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths);
    if (scEnv) return scEnv;
  }
  const textKeys = ['title', 'summary', 'query', 'prompt', 'task', 'issue', 'body', 'description', 'goal', 'objective', 'message', 'errorMessage'];
  const textParts = [];
  let hasEnvelopeField = false;
  for (let i = 0; i < textKeys.length; i += 1) {
    const k = textKeys[i];
    if (Object.prototype.hasOwnProperty.call(obj, k) && typeof obj[k] === 'string') {
      hasEnvelopeField = true;
      if (obj[k].trim()) textParts.push(obj[k].trim());
    }
  }
  for (const errKey of ['error', 'err', 'exception']) {
    const ev = obj[errKey];
    if (typeof ev === 'string') { hasEnvelopeField = true; if (ev.trim()) textParts.push(ev.trim()); }
    else if (ev && typeof ev === 'object' && !Array.isArray(ev)) {
      hasEnvelopeField = true;
      for (const sub of ['code', 'name', 'type', 'message', 'stack']) {
        if (typeof ev[sub] === 'string' && ev[sub].trim()) textParts.push(ev[sub].trim());
      }
    }
  }
  for (const stKey of ['stack', 'stacktrace']) {
    if (typeof obj[stKey] === 'string' && obj[stKey].trim()) { hasEnvelopeField = true; textParts.push(obj[stKey].trim()); }
  }
  for (const lblKey of ['labels', 'tags']) {
    if (Array.isArray(obj[lblKey])) {
      hasEnvelopeField = true;
      const domainLabels = coerceCleanStringList(obj[lblKey], 8).filter((l) => !GENERIC_ISSUE_LABELS.has(l.toLowerCase()));
      if (domainLabels.length > 0) textParts.push(domainLabels.join(' '));
    }
  }
  const rawFiles = coerceCleanStringList(obj.files || obj.changedFiles || obj.activeFiles || obj.filePaths || obj.paths, 8);
  const envelopeFiles = sanitizeEnvelopePaths(rawFiles);
  if (rawFiles.length > 0) hasEnvelopeField = true;
  const envelopeLoadedSkills = coerceCleanStringList(obj.loadedSkills || obj.alreadyLoadedSkills || obj.activeSkills, 16);
  if (envelopeLoadedSkills.length > 0) hasEnvelopeField = true;
  const completedExclusions = coerceCleanStringList(obj.exclude || obj.ignore || obj.skip || obj.negate || obj.untouched, 8);
  if (completedExclusions.length > 0) hasEnvelopeField = true;
  let inferredPriorQuery = null;
  for (const pk of ['priorQuery', 'previousQuery', 'parentTask']) {
    if (typeof obj[pk] === 'string' && obj[pk].trim()) { hasEnvelopeField = true; inferredPriorQuery = obj[pk].trim(); break; }
  }
  if (!hasEnvelopeField) return null;
  const isDone = isCompletedStatusValue(obj.status, obj.completed === true || obj.done === true);
  const activeText = isDone ? '' : textParts.join('\n').trim();
  return {
    envelopeFormatDetected: 'json-task',
    activeText,
    inferredPriorQuery,
    completedTasksDetected: isDone && textParts.length > 0 ? [textParts[0].slice(0, 48)] : [],
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: isDone,
    envelopeFiles,
    envelopeLoadedSkills,
  };
}

const YAML_TEXT_KEYS = new Set(['title', 'summary', 'query', 'prompt', 'task', 'issue', 'body', 'description', 'goal', 'objective', 'message', 'error', 'stack']);
const YAML_FILE_KEYS = new Set(['files', 'changedfiles', 'changed_files', 'activefiles', 'filepaths', 'paths']);
const YAML_LOADED_KEYS = new Set(['loadedskills', 'loaded_skills', 'alreadyloadedskills', 'activeskills']);
const YAML_EXCLUDE_KEYS = new Set(['exclude', 'ignore', 'skip', 'negate', 'untouched']);
const YAML_PRIOR_KEYS = new Set(['priorquery', 'prior_query', 'previousquery', 'parenttask']);
const YAML_LABEL_KEYS = new Set(['labels', 'tags']);

function parseYamlInlineList(rawVal) {
  const v = rawVal.trim();
  if (!v) return [];
  if (v.startsWith('[') && v.endsWith(']')) return coerceCleanStringList(v.slice(1, -1), 16);
  return coerceCleanStringList(v, 16);
}

function decodeStructuredYamlEnvelope(query) {
  const trimmed = query.trim();
  if (trimmed.length < 14 || trimmed.length > 24576 || YAML_NON_TICKET_RE.test(trimmed)) return null;
  let yamlPart = trimmed;
  let trailingBody = '';
  let isFrontmatter = false;
  if (trimmed.startsWith('---\n') || trimmed.startsWith('---\r\n')) {
    const closeIdx = trimmed.indexOf('\n---', 3);
    if (closeIdx > 4) {
      isFrontmatter = true;
      yamlPart = trimmed.slice(4, closeIdx);
      const afterClose = trimmed.indexOf('\n', closeIdx + 4);
      trailingBody = afterClose > 0 ? trimmed.slice(afterClose + 1).trim() : '';
    }
  }
  const lines = yamlPart.split(/\r?\n/);
  const textParts = [];
  const rawFiles = [];
  const envelopeLoadedSkills = [];
  const completedExclusions = [];
  const rawLabels = [];
  let inferredPriorQuery = null;
  let statusStr = '';
  let boolDone = false;
  let matchedKeys = 0;
  let activeKey = '';
  let blockScalarMode = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    if (/^\s+-\s+/.test(line) && activeKey) {
      const item = t.replace(/^-\s+/, '').replace(/^["']|["']$/g, '').trim();
      if (!item) continue;
      if (YAML_FILE_KEYS.has(activeKey)) rawFiles.push(item);
      else if (YAML_LOADED_KEYS.has(activeKey)) envelopeLoadedSkills.push(item);
      else if (YAML_EXCLUDE_KEYS.has(activeKey)) completedExclusions.push(item);
      else if (YAML_LABEL_KEYS.has(activeKey)) rawLabels.push(item);
      else if (YAML_TEXT_KEYS.has(activeKey)) textParts.push(item);
      continue;
    }
    if (blockScalarMode && /^\s{2,}\S/.test(line) && activeKey) {
      if (YAML_TEXT_KEYS.has(activeKey)) textParts.push(t);
      else if (YAML_PRIOR_KEYS.has(activeKey)) inferredPriorQuery = inferredPriorQuery ? `${inferredPriorQuery}\n${t}` : t;
      continue;
    }
    const km = YAML_KEY_LINE_RE.exec(line);
    if (!km) {
      if (!isFrontmatter) return null;
      continue;
    }
    blockScalarMode = false;
    const keyLow = km[1].toLowerCase();
    let val = km[2].trim();
    if (val === '|' || val === '>' || val === '|-' || val === '>-') {
      activeKey = keyLow;
      blockScalarMode = true;
      matchedKeys += 1;
      continue;
    }
    val = val.replace(/^["']|["']$/g, '').trim();
    activeKey = keyLow;
    if (YAML_TEXT_KEYS.has(keyLow)) {
      matchedKeys += 1;
      if (val) textParts.push(val);
    } else if (YAML_FILE_KEYS.has(keyLow)) {
      matchedKeys += 1;
      if (val) rawFiles.push(...parseYamlInlineList(val));
    } else if (YAML_LOADED_KEYS.has(keyLow)) {
      matchedKeys += 1;
      if (val) envelopeLoadedSkills.push(...parseYamlInlineList(val));
    } else if (YAML_EXCLUDE_KEYS.has(keyLow)) {
      matchedKeys += 1;
      if (val) completedExclusions.push(...parseYamlInlineList(val));
    } else if (YAML_PRIOR_KEYS.has(keyLow)) {
      matchedKeys += 1;
      if (val) inferredPriorQuery = val;
    } else if (YAML_LABEL_KEYS.has(keyLow)) {
      matchedKeys += 1;
      if (val) rawLabels.push(...parseYamlInlineList(val));
    } else if (keyLow === 'status' || keyLow === 'state') {
      matchedKeys += 1;
      statusStr = val;
    } else if (keyLow === 'completed' || keyLow === 'done') {
      matchedKeys += 1;
      if (val.toLowerCase() === 'true') boolDone = true;
    }
  }

  if (matchedKeys < (isFrontmatter ? 1 : 2)) return null;
  if (rawLabels.length > 0) {
    const domainLabels = rawLabels.filter((l) => !GENERIC_ISSUE_LABELS.has(l.toLowerCase()));
    if (domainLabels.length > 0) textParts.push(domainLabels.join(' '));
  }
  if (trailingBody) textParts.push(trailingBody);
  const isDone = isCompletedStatusValue(statusStr, boolDone);
  const activeText = isDone ? '' : textParts.join('\n').trim();
  return {
    envelopeFormatDetected: 'yaml-ticket',
    activeText,
    inferredPriorQuery,
    completedTasksDetected: isDone && textParts.length > 0 ? [textParts[0].slice(0, 48)] : [],
    completedExclusions: completedExclusions.slice(0, 8),
    transcriptTurnsDetected: 0,
    allTasksCompleted: isDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: envelopeLoadedSkills.slice(0, 16),
  };
}

function decodeStructuredXmlEnvelope(query) {
  if (query.length < 15 || query.length > 24576 || !XML_ENVELOPE_GUARD_RE.test(query)) return null;
  const scrubbed = query.replace(XML_NOISE_BLOCK_RE, ' ');
  const textParts = [];
  const rawFiles = [];
  const envelopeLoadedSkills = [];
  const completedExclusions = [];
  let inferredPriorQuery = null;
  let statusStr = '';
  let sawRecognizedTag = false;

  XML_TAG_BLOCK_RE.lastIndex = 0;
  let residual = scrubbed;
  let m;
  while ((m = XML_TAG_BLOCK_RE.exec(scrubbed)) !== null) {
    const tagLow = m[1].toLowerCase();
    const inner = m[2].trim();
    if (tagLow === 'task' || tagLow === 'user_request' || tagLow === 'query' || tagLow === 'prompt'
      || tagLow === 'issue' || tagLow === 'bug_report' || tagLow === 'error' || tagLow === 'error_log'
      || tagLow === 'stacktrace' || tagLow === 'description' || tagLow === 'context') {
      sawRecognizedTag = true;
      if (inner) textParts.push(inner);
      residual = residual.replace(m[0], ' ');
    } else if (tagLow === 'files' || tagLow === 'changed_files' || tagLow === 'active_files') {
      sawRecognizedTag = true;
      rawFiles.push(...coerceCleanStringList(inner, 8));
      residual = residual.replace(m[0], ' ');
    } else if (tagLow === 'loaded_skills' || tagLow === 'already_loaded_skills' || tagLow === 'active_skills') {
      sawRecognizedTag = true;
      envelopeLoadedSkills.push(...coerceCleanStringList(inner, 16));
      residual = residual.replace(m[0], ' ');
    } else if (tagLow === 'exclude' || tagLow === 'ignore' || tagLow === 'skip') {
      sawRecognizedTag = true;
      completedExclusions.push(...coerceCleanStringList(inner, 8));
      residual = residual.replace(m[0], ' ');
    } else if (tagLow === 'prior_query' || tagLow === 'previous_query') {
      sawRecognizedTag = true;
      if (inner) inferredPriorQuery = inner;
      residual = residual.replace(m[0], ' ');
    } else if (tagLow === 'status') {
      sawRecognizedTag = true;
      statusStr = inner;
      residual = residual.replace(m[0], ' ');
    } else if (tagLow === 'labels' || tagLow === 'tags') {
      sawRecognizedTag = true;
      const domainLabels = coerceCleanStringList(inner, 8).filter((l) => !GENERIC_ISSUE_LABELS.has(l.toLowerCase()));
      if (domainLabels.length > 0) textParts.push(domainLabels.join(' '));
      residual = residual.replace(m[0], ' ');
    }
  }
  if (!sawRecognizedTag) return null;
  const cleanResidual = residual.trim();
  if (cleanResidual) textParts.push(cleanResidual);
  const isDone = isCompletedStatusValue(statusStr, false);
  const activeText = isDone ? '' : textParts.join('\n').trim();
  return {
    envelopeFormatDetected: 'xml-prompt',
    activeText,
    inferredPriorQuery,
    completedTasksDetected: isDone && textParts.length > 0 ? [textParts[0].slice(0, 48)] : [],
    completedExclusions,
    transcriptTurnsDetected: 0,
    allTasksCompleted: isDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

const envelopeRingKeys = new Array(16);
const envelopeRingVals = new Array(16);
let envelopeRingPtr = 0;

function cacheEnvelopeResult(query, val) {
  envelopeRingKeys[envelopeRingPtr] = query;
  envelopeRingVals[envelopeRingPtr] = val;
  envelopeRingPtr = (envelopeRingPtr + 1) & 15;
  return val;
}

const ENVELOPE_OUTER_FAST_GUARD_RE = /[{}[\]<>:#=*╷│✘✔/]|TAP version|1\.\.|(?:not\s+)?ok\s+1\b|Found 0 errors|FAILED |0 errors|Test Case |CompileSwift |Build complete!|BUILD |Container |RESTARTS|CrashLoopBackOff|ImagePullBackOff|ErrImagePull|OOMKilled|CreateContainerConfigError|Back-off restarting|kubelet|Planning failed\.|Your infrastructure|The configuration|Refreshing state/i;

function analyzeStructuredPromptEnvelope(query) {
  if (!query) return null;
  for (let i = 0; i < 16; i += 1) {
    if (envelopeRingKeys[i] === query) return envelopeRingVals[i];
  }
  if (!ENVELOPE_OUTER_FAST_GUARD_RE.test(query)) return cacheEnvelopeResult(query, null);
  const c0 = query.charCodeAt(0);
  const firstNonWs = c0 <= 32 ? query.trimStart().charCodeAt(0) : c0;
  const hasBrace = firstNonWs === 123;
  const hasJsonArray = firstNonWs === 91;
  const hasAngle = query.includes('<') && (query.includes('</') || query.includes('/>'));
  const hasTapCue = (c0 === 84 && query.startsWith('TAP version'))
    || (c0 === 49 && query.startsWith('1..'))
    || ((c0 === 111 || c0 === 110 || c0 === 79 || c0 === 78) && /^(?:not\s+)?ok\s+1\b/i.test(query));
  const hasHttpWire = query.includes('HTTP/');
  const hasTscZeroCue = query.includes('Found 0 errors');
  const hasPytestBanner = query.includes('===') || query.includes('FAILED ');
  const hasPyStaticBanner = query.includes('0 errors, 0 warnings') || query.includes('Success: no issues found');
  const hasGoTestCliCue = query.includes('--- FAIL:') || query.includes('--- PASS:') || query.includes('=== RUN ') || (query.includes('ok  ') && query.includes('/')) || (query.includes('FAIL\t') && query.includes('/'));
  const hasXcodeCue = query.includes('** BUILD ') || query.includes('** TEST ') || query.includes('** ARCHIVE ') || query.includes('Test Case ') || query.includes('CompileSwift ') || query.includes('Build complete!') || ((query.includes('.swift:') || query.includes('.pbxproj:')) && query.includes('error:')) || query.includes('✘ Test ') || query.includes('✔ Test ');
  const hasDockerCue = query.includes('[+] Building') || query.includes('[+] Running') || query.includes('failed to solve:') || query.includes('failed to compute cache key:') || query.includes('Container ') || (query.includes('#') && (query.includes('CACHED') || query.includes('DONE ') || query.includes('ERROR: ')));
  const hasK8sCue = query.includes('RESTARTS') || query.includes('CrashLoopBackOff') || query.includes('ImagePullBackOff') || query.includes('ErrImagePull') || query.includes('OOMKilled') || query.includes('CreateContainerConfigError') || query.includes('Back-off restarting') || query.includes('probe failed:') || query.includes('UPGRADE FAILED:') || query.includes('INSTALLATION FAILED:') || ((query.includes('Normal ') || query.includes('Warning ')) && query.includes('kubelet'));
  const hasTfCue = query.includes('╷') || query.includes('│ Error:') || query.includes('Planning failed.') || query.includes('Your infrastructure matches the configuration.') || query.includes('The configuration is valid.') || query.includes('Apply complete! Resources:') || query.includes('Refreshing state...');
  const hasBracketOrColon = hasJsonArray || hasTscZeroCue || hasPytestBanner || hasPyStaticBanner || hasGoTestCliCue || hasXcodeCue || hasDockerCue || hasK8sCue || hasTfCue || query.includes('[') || query.includes(':') || query.includes('BUILD ');
  if (!hasBrace && !hasAngle && !hasHttpWire && !hasTapCue && !hasBracketOrColon) return null;
  if (hasBrace) {
    const trimmed = (c0 === 123 && query.charCodeAt(query.length - 1) === 125) ? query : query.trim();
    if (trimmed.charCodeAt(0) === 123) {
      if (
        trimmed.includes('"compiler-message"')
        || trimmed.includes('"compiler-artifact"')
        || trimmed.includes('"$message_type"')
        || trimmed.includes('"build-finished"')
      ) {
        const cargoEnv = decodeCargoRustcJsonEnvelope(trimmed, sanitizeEnvelopePaths);
        if (cargoEnv) return cacheEnvelopeResult(query, cargoEnv);
      }
      if (trimmed.includes('"Action"') && (trimmed.includes('"Package"') || trimmed.includes('"Test"'))) {
        const goJsonEnv = decodeGoTestJsonStreamEnvelope(trimmed, sanitizeEnvelopePaths);
        if (goJsonEnv) return cacheEnvelopeResult(query, goJsonEnv);
      }
      if (trimmed.includes('"bug_type"') && (trimmed.includes('}\n') || trimmed.includes('}\r\n'))) {
        const ipsStreamEnv = decodeAppleIpsStreamOrJsonEnvelope(trimmed, coerceCleanStringList, sanitizeEnvelopePaths);
        if (ipsStreamEnv) return cacheEnvelopeResult(query, ipsStreamEnv);
      }
      if (trimmed.includes('"@level"') && (trimmed.includes('}\n') || trimmed.includes('}\r\n') || trimmed.includes('"diagnostic"'))) {
        const tfJsonStreamEnv = decodeTerraformJsonStreamEnvelope(trimmed, sanitizeEnvelopePaths);
        if (tfJsonStreamEnv) return cacheEnvelopeResult(query, tfJsonStreamEnv);
      }
      if (trimmed.includes('}\n') || trimmed.includes('}\r\n')) {
        const jsonlEnv = decodeJsonlLogStreamEnvelope(trimmed, sanitizeEnvelopePaths);
        if (jsonlEnv) return cacheEnvelopeResult(query, jsonlEnv);
      }
      const jsonEnv = decodeStructuredJsonEnvelope(trimmed);
      if (jsonEnv) return cacheEnvelopeResult(query, jsonEnv);
    }
  }
  if (hasJsonArray) {
    const trimmedArr = (c0 === 91 && query.charCodeAt(query.length - 1) === 93) ? query : query.trim();
    if (trimmedArr.charCodeAt(0) === 91 && trimmedArr.charCodeAt(trimmedArr.length - 1) === 93) {
      const eslintEnv = decodeEslintJsonArrayEnvelope(trimmedArr, sanitizeEnvelopePaths);
      if (eslintEnv) return cacheEnvelopeResult(query, eslintEnv);
      const ruffEnv = decodeRuffJsonArrayEnvelope(trimmedArr, sanitizeEnvelopePaths);
      if (ruffEnv) return cacheEnvelopeResult(query, ruffEnv);
      const pipArrEnv = decodePipAuditJsonArrayEnvelope(trimmedArr, sanitizeEnvelopePaths);
      if (pipArrEnv) return cacheEnvelopeResult(query, pipArrEnv);
    }
  }
  if (hasAngle) {
    if (JUNIT_GUARD_RE.test(query)) {
      const junitEnv = decodeJunitXmlEnvelope(query, sanitizeEnvelopePaths);
      if (junitEnv) return cacheEnvelopeResult(query, junitEnv);
    }
    const xmlEnv = decodeStructuredXmlEnvelope(query);
    if (xmlEnv) return cacheEnvelopeResult(query, xmlEnv);
  }
  if (hasTapCue) {
    const tapEnv = decodeTapEnvelope(query, sanitizeEnvelopePaths);
    if (tapEnv) return cacheEnvelopeResult(query, tapEnv);
  }
  if (hasHttpWire) {
    const httpEnv = decodeHttpExchangeEnvelope(query);
    if (httpEnv) return cacheEnvelopeResult(query, httpEnv);
  }
  if (!hasBracketOrColon) return cacheEnvelopeResult(query, null);
  if (query.includes('::') || query.includes('##[')) {
    const ghaEnv = decodeGithubActionsLogEnvelope(query, sanitizeEnvelopePaths);
    if (ghaEnv) return cacheEnvelopeResult(query, ghaEnv);
  }
  if (query.includes('section_start:') || query.includes('section_end:')) {
    const gitlabEnv = decodeGitlabCiLogEnvelope(query, sanitizeEnvelopePaths);
    if (gitlabEnv) return cacheEnvelopeResult(query, gitlabEnv);
  }
  if ((query.includes('> Task :') || query.includes('BUILD ') || query.includes('[ERROR] Failed to execute goal')) && GRADLE_MAVEN_FAST_GUARD_RE.test(query)) {
    const gmEnv = decodeGradleMavenBuildLogEnvelope(query, sanitizeEnvelopePaths);
    if (gmEnv) return cacheEnvelopeResult(query, gmEnv);
  }
  if (hasXcodeCue && XCODEBUILD_SWIFT_FAST_GUARD_RE.test(query)) {
    const xcEnv = decodeXcodebuildSwiftLogEnvelope(query, sanitizeEnvelopePaths);
    if (xcEnv) return cacheEnvelopeResult(query, xcEnv);
  }
  if (hasDockerCue && DOCKER_BUILDKIT_COMPOSE_FAST_GUARD_RE.test(query)) {
    const dkEnv = decodeDockerBuildkitComposeLogEnvelope(query, sanitizeEnvelopePaths);
    if (dkEnv) return cacheEnvelopeResult(query, dkEnv);
  }
  if (hasK8sCue && KUBECTL_EVENTS_FAST_GUARD_RE.test(query)) {
    const k8sEnv = decodeKubernetesKubectlEventsEnvelope(query, sanitizeEnvelopePaths);
    if (k8sEnv) return cacheEnvelopeResult(query, k8sEnv);
  }
  if (hasTfCue && TERRAFORM_PLAN_FAST_GUARD_RE.test(query)) {
    const tfEnv = decodeTerraformPlanLogEnvelope(query, sanitizeEnvelopePaths);
    if (tfEnv) return cacheEnvelopeResult(query, tfEnv);
  }
  if (hasGoTestCliCue && GO_TEST_CLI_FAST_GUARD_RE.test(query)) {
    const goCliEnv = decodeGoTestCliLogEnvelope(query, sanitizeEnvelopePaths);
    if (goCliEnv) return cacheEnvelopeResult(query, goCliEnv);
  }
  if ((query.includes('Incident Identifier:') || query.includes('CrashReporter Key:') || query.includes('Exception Type:')) && APPLE_CRASH_TEXT_GUARD_RE.test(query)) {
    const appleCrashEnv = decodeAppleCrashTextEnvelope(query, sanitizeEnvelopePaths);
    if (appleCrashEnv) return cacheEnvelopeResult(query, appleCrashEnv);
  }
  if (hasPytestBanner && PYTEST_FAST_GUARD_RE.test(query)) {
    const pytestEnv = decodePytestConsoleLogEnvelope(query, sanitizeEnvelopePaths);
    if (pytestEnv) return cacheEnvelopeResult(query, pytestEnv);
  }
  if ((query.includes('.py') || hasPyStaticBanner) && RUFF_MYPY_CLI_FAST_GUARD_RE.test(query)) {
    const pyStaticEnv = decodeRuffMypyCliLogEnvelope(query, sanitizeEnvelopePaths);
    if (pyStaticEnv) return cacheEnvelopeResult(query, pyStaticEnv);
  }
  if ((query.includes('TS') || hasTscZeroCue) && TSC_FAST_GUARD_RE.test(query)) {
    const tscEnv = decodeTscCompilerLogEnvelope(query, sanitizeEnvelopePaths);
    if (tscEnv) return cacheEnvelopeResult(query, tscEnv);
  }

  const hasChecklistCue = /\[[xX /\-]\]/.test(query);
  const hasTranscriptCue = query.includes('\n') && TRANSCRIPT_GUARD_RE.test(query);
  if (!hasChecklistCue && !hasTranscriptCue && query.includes('\n') && query.includes(':')) {
    const yamlEnv = decodeStructuredYamlEnvelope(query);
    if (yamlEnv) return cacheEnvelopeResult(query, yamlEnv);
  }
  if (!hasChecklistCue && !hasTranscriptCue) return cacheEnvelopeResult(query, null);

  const lines = query.split(/\r?\n/);
  if (hasChecklistCue) {
    const completedTasks = [];
    const completedLines = [];
    const pendingLines = [];
    const otherLines = [];
    let sawChecklist = false;
    for (let i = 0; i < lines.length; i += 1) {
      const m = CHECKLIST_LINE_RE.exec(lines[i]);
      if (m) {
        sawChecklist = true;
        const mark = m[1].toLowerCase();
        const body = m[2].trim();
        if (!body) continue;
        if (mark === 'x') {
          completedLines.push(body);
          if (completedTasks.length < 6) completedTasks.push(body.slice(0, 48));
        } else {
          pendingLines.push(body);
        }
      } else if (lines[i].trim() && !/^#{1,4}\s+/.test(lines[i].trim())) {
        otherLines.push(lines[i]);
      }
    }
    if (sawChecklist && completedLines.length > 0) {
      const activeParts = pendingLines.length > 0 ? [...pendingLines, ...otherLines] : otherLines;
      const activeText = activeParts.join('\n').trim();
      const completedJoined = completedLines.join('\n');
      const completedExclusions = [];
      if (activeText && !CONTINUATION_ANAPHORA_RE.test(activeText)) {
        for (let i = 0; i < CHECKLIST_COMPLETED_TECH_SIGNATURES.length; i += 1) {
          const [techId, rx] = CHECKLIST_COMPLETED_TECH_SIGNATURES[i];
          if (rx.test(completedJoined) && !rx.test(activeText)) completedExclusions.push(techId);
        }
      }
      return cacheEnvelopeResult(query, {
        envelopeFormatDetected: 'markdown-checklist',
        activeText,
        inferredPriorQuery: completedJoined,
        completedTasksDetected: completedTasks,
        completedExclusions,
        transcriptTurnsDetected: 0,
        allTasksCompleted: activeText.length === 0,
        envelopeFiles: [],
        envelopeLoadedSkills: [],
      });
    }
  }

  if (hasTranscriptCue) {
    const userTurns = [];
    let currentSpeaker = null;
    let currentBuf = [];
    let sawSpeaker = false;
    const flushTurn = () => {
      if (currentSpeaker === 'user' && currentBuf.length > 0) {
        const joined = currentBuf.join('\n').trim();
        if (joined) userTurns.push(joined);
      }
      currentBuf = [];
    };
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const um = TRANSCRIPT_USER_RE.exec(line);
      if (um) {
        flushTurn();
        sawSpeaker = true;
        currentSpeaker = 'user';
        if (um[1].trim()) currentBuf.push(um[1].trim());
        continue;
      }
      const am = TRANSCRIPT_ASSISTANT_RE.exec(line);
      if (am) {
        flushTurn();
        sawSpeaker = true;
        currentSpeaker = 'assistant';
        continue;
      }
      if (sawSpeaker) {
        if (currentSpeaker === 'user') currentBuf.push(line);
      } else if (line.trim()) {
        currentSpeaker = 'user';
        currentBuf.push(line);
      }
    }
    flushTurn();
    if (sawSpeaker && userTurns.length >= 1) {
      const latestTurn = userTurns[userTurns.length - 1];
      const priorTurns = userTurns.length >= 2 ? userTurns.slice(0, -1).join('\n') : null;
      return cacheEnvelopeResult(query, {
        envelopeFormatDetected: 'chat-transcript',
        activeText: latestTurn,
        inferredPriorQuery: priorTurns,
        completedTasksDetected: [],
        completedExclusions: [],
        transcriptTurnsDetected: userTurns.length,
        allTasksCompleted: false,
        envelopeFiles: [],
        envelopeLoadedSkills: [],
      });
    }
  }
  return cacheEnvelopeResult(query, null);
}

function hasAnaphoricFollowUp(query) {
  if (!query || query.length < 4) return false;
  return CONTINUATION_ANAPHORA_RE.test(query);
}

module.exports = {
  CONTINUATION_ANAPHORA_RE,
  analyzeStructuredPromptEnvelope,
  hasAnaphoricFollowUp,
};
