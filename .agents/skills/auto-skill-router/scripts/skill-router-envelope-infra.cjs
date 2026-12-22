'use strict';
/**
 * skill-router-envelope-infra.cjs: Kubernetes Kubectl/Helm Events Log & Terraform/OpenTofu IaC Plan Log Envelope Decoders.
 * Unpacks:
 *   28. `kubernetes-kubectl-events-log` — `kubectl get pods` tabular output, `kubectl describe pod/deployment` Events tables,
 *                                         container CrashLoopBackOff/ImagePullBackOff/OOMKilled states & Helm release errors
 *   29. `terraform-iac-plan-log`        — Terraform / OpenTofu `plan` / `apply` / `validate` box-drawing (`│ Error:`) CLI logs,
 *                                         `terraform validate -json` objects & `terraform plan -json` NDJSON streams
 */
const path = require('node:path');
const { CHECKLIST_COMPLETED_TECH_SIGNATURES } = require(path.join(__dirname, 'skill-router-lexicon.cjs'));

const KUBECTL_EVENTS_FAST_GUARD_RE = /(?:^|\n)\s*(?:NAME\s+READY\s+STATUS\s+RESTARTS(?:\s+AGE)?\b|NAMESPACE\s+NAME\s+READY\s+STATUS\b|(?:Normal|Warning)\s+[A-Z][A-Za-z]{2,28}\s+\d+[smhd](?:\s+\(x\d+\s+over\s+\S+\))?\s+[A-Za-z0-9_.-]+|State:\s+(?:Waiting|Running|Terminated)\b|Last\s+State:\s+Terminated\b|Reason:\s+(?:CrashLoopBackOff|ImagePullBackOff|ErrImagePull|OOMKilled|CreateContainerConfigError|FailedMount)\b|Back-off\s+restarting\s+failed\s+container\b|(?:Readiness|Liveness|Startup)\s+probe\s+failed:|Error:\s+(?:UPGRADE|INSTALLATION)\s+FAILED:|[a-z0-9][a-z0-9.-]{2,62}\s+\d+\/\d+\s+(?:Running|Completed|CrashLoopBackOff|ImagePullBackOff|ErrImagePull|OOMKilled|CreateContainerConfigError|Init:[A-Za-z]+|Error|Evicted)\s+\d+)/;

const TERRAFORM_PLAN_FAST_GUARD_RE = /(?:^|\n)\s*(?:╷\s*$|│\s*Error:\s+|│\s+on\s+[A-Za-z0-9_./-]+\.tf(?:vars)?\s+line\s+\d+|Planning\s+failed\.\s+Terraform\s+encountered\s+an\s+error|No\s+changes\.\s+Your\s+infrastructure\s+matches\s+the\s+configuration\.|Success!\s+The\s+configuration\s+is\s+valid\.|Apply\s+complete!\s+Resources:\s+\d+\s+added|[a-z][a-z0-9_]*(?:\.[A-Za-z0-9_[\]/"-]+)+:\s+(?:Refreshing\s+state|Creating|Modifying|Creation\s+complete|Modifications\s+complete)\b)/;

const POD_TABLE_ROW_RE = /^\s*(?:([a-z0-9][a-z0-9-]{0,38})\s+)?([a-z0-9][a-z0-9.-]{1,62})\s+(\d+)\/(\d+)\s+(Running|Completed|Succeeded|Pending|CrashLoopBackOff|ImagePullBackOff|ErrImagePull|OOMKilled|CreateContainerConfigError|CreateContainerError|RunContainerError|ContainerCannotRun|Evicted|Error|Terminating|Init:[A-Za-z0-9-]+)\s+(\d+)(?:\s+\([^)]+\))?\s+([0-9]+[smhd][0-9smhd]*)\s*$/;
const K8S_EVENT_ROW_RE = /^\s*(Normal|Warning)\s+([A-Z][A-Za-z0-9]{2,30})\s+(\d+[smhd][0-9smhd]*(?:\s+\(x\d+\s+over\s+\S+\))?)\s+([A-Za-z0-9_./-]+)\s+(.+)$/;
const TF_BOX_ON_LINE_RE = /^\s*│\s+on\s+([A-Za-z0-9_./-]+\.(?:tf|tfvars|hcl))\s+line\s+(\d+)(?:,\s*in\s+(.+))?$/;
const TF_RESOURCE_STATE_RE = /^\s*([a-z][a-z0-9_]*(?:\.[A-Za-z0-9_[\]/"-]+)+):\s+(Refreshing\s+state|Creating|Modifying|Destroying|Creation\s+complete|Modifications\s+complete|Destruction\s+complete)(.*)$/i;
const INFRA_PATH_RE = /(?:^|[\s"'`(])((?:[A-Za-z0-9_.-]+\/)+(?:[A-Za-z0-9_.-]+\.(?:ya?ml|tf|tfvars|hcl|ts|tsx|js|mjs|cjs|rs|py|go|sql|wgsl)|Dockerfile(?:\.[A-Za-z0-9_.-]+)?)|[A-Za-z0-9_.-]+\.(?:tf|tfvars))(?:(?::\d+){0,2})(?=$|[\s"'`),:;])/g;

function normalizeInfraFilePath(rawFp) {
  let fp = String(rawFp || '').trim().replace(/\\/g, '/').replace(/:\d+(?::\d+)?$/, '');
  if (!fp) return '';
  if (fp.startsWith('file://')) fp = fp.slice(7);
  if (fp.startsWith('./')) fp = fp.slice(2);
  if (fp.startsWith('/') || fp.startsWith('~')) {
    const relMatch = /\/((?:apps|packages|crates|tools|src|infra|terraform|k8s|kubernetes|helm|charts|deploy|manifests|modules|services|server)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,10})$/.exec(fp);
    if (relMatch) fp = relMatch[1];
  }
  return fp;
}

function extractInfraPaths(text, rawFiles) {
  if (!text) return;
  INFRA_PATH_RE.lastIndex = 0;
  let m;
  while ((m = INFRA_PATH_RE.exec(text)) !== null) {
    const norm = normalizeInfraFilePath(m[1]);
    if (norm && rawFiles.length < 8 && !rawFiles.includes(norm)) rawFiles.push(norm);
  }
}

function computeInfraCompletedExclusions(passedParts, activeText, initialExclusions = []) {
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

function decodeKubernetesKubectlEventsEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 24 || query.length > 24576 || !KUBECTL_EVENTS_FAST_GUARD_RE.test(query)) return null;
  const lines = query.split(/\r?\n/);
  let sawMarker = false;
  let failCount = 0;
  let inFailureStateBlock = false;
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const freeTextParts = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;

    if (/^(?:NAMESPACE\s+)?NAME\s+READY\s+STATUS\s+RESTARTS(?:\s+AGE)?$/i.test(t)
      || /^TYPE\s+REASON\s+AGE\s+FROM\s+MESSAGE$/i.test(t)
      || /^Events:\s*$/i.test(t)
      || /^-{4,}$/.test(t)) {
      sawMarker = true;
      continue;
    }

    const podRow = POD_TABLE_ROW_RE.exec(line);
    if (podRow) {
      sawMarker = true;
      const podName = podRow[2];
      const readyNow = Number(podRow[3]);
      const readyTarget = Number(podRow[4]);
      const status = podRow[5];
      const isHealthy = status === 'Completed' || status === 'Succeeded' || (status === 'Running' && readyNow === readyTarget && readyTarget > 0);
      if (isHealthy) {
        passedParts.push(`${podName} ${status}`);
        if (completedTasks.length < 6) completedTasks.push(`${podName}:${status}`.slice(0, 48));
      } else {
        failCount += 1;
        activeParts.push(`Pod ${podName} ${status} (${readyNow}/${readyTarget})`);
      }
      continue;
    }

    const evRow = K8S_EVENT_ROW_RE.exec(line);
    if (evRow) {
      sawMarker = true;
      const evType = evRow[1];
      const reason = evRow[2];
      const msg = evRow[5].trim();
      if (evType === 'Warning' || /^(?:Failed|BackOff|Unhealthy|OOMKilling|Evicted|FailedMount|FailedScheduling)/i.test(reason)) {
        failCount += 1;
        activeParts.push(`${reason}: ${msg}`);
        extractInfraPaths(msg, rawFiles);
      } else {
        passedParts.push(`${reason}: ${msg}`);
        if (completedTasks.length < 6) completedTasks.push(`${reason}:${msg}`.slice(0, 48));
      }
      continue;
    }

    if (/^(?:State|Last\s+State):\s+(Waiting|Terminated|Running)\b/i.test(t)) {
      sawMarker = true;
      inFailureStateBlock = !/State:\s+Running\b/i.test(t);
      if (!inFailureStateBlock) passedParts.push(t);
      continue;
    }

    if (/^Reason:\s+(CrashLoopBackOff|ImagePullBackOff|ErrImagePull|OOMKilled|CreateContainerConfigError|Error|FailedMount)\b/i.test(t)) {
      sawMarker = true;
      failCount += 1;
      inFailureStateBlock = true;
      activeParts.push(t);
      continue;
    }

    if (/^(?:Message:\s+|Back-off\s+restarting\s+failed\s+container\b|(?:Readiness|Liveness|Startup)\s+probe\s+failed:|Error:\s+(?:UPGRADE|INSTALLATION)\s+FAILED:|Error\s+from\s+server\b)/i.test(t)) {
      sawMarker = true;
      failCount += 1;
      activeParts.push(t);
      extractInfraPaths(t, rawFiles);
      continue;
    }

    if (/^(?:Exit\s+Code:\s+[1-9]\d*|Signal:\s+\d+)/i.test(t) && inFailureStateBlock) {
      sawMarker = true;
      failCount += 1;
      activeParts.push(t);
      continue;
    }

    if (/^(?:Namespace|Node|Labels|Annotations|Controlled\s+By|Image|Image\s+ID|Port|Host\s+Port|Ready|Restart\s+Count|Started|Finished):\s*/i.test(t)) {
      sawMarker = true;
      extractInfraPaths(t, rawFiles);
      continue;
    }

    freeTextParts.push(t);
    extractInfraPaths(t, rawFiles);
  }

  if (!sawMarker) return null;
  if (failCount > 0 && rawFiles.length === 0) {
    rawFiles.push(/UPGRADE\s+FAILED|INSTALLATION\s+FAILED|charts\//i.test(query) ? 'charts/app/values.yaml' : 'k8s/deployment.yaml');
  }
  const mergedActive = [...activeParts, ...freeTextParts];
  const allDone = failCount === 0 && freeTextParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('kubernetes-pods-healthy');
  if (!allDone && activeParts.length > 0 && !mergedActive.some((p) => /\b(?:deployment|container|docker|kubernetes)\b/i.test(p))) {
    mergedActive.push('deployment-and-ops container runtime');
  }
  const activeText = allDone ? '' : mergedActive.join('\n').trim();
  return {
    envelopeFormatDetected: 'kubernetes-kubectl-events-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeInfraCompletedExclusions(passedParts, activeText),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodeTerraformValidateJsonObjectEnvelope(obj, coerceCleanStringList, sanitizeEnvelopePaths) {
  const hasTfValidateShape = typeof obj.valid === 'boolean'
    && typeof obj.error_count === 'number'
    && Array.isArray(obj.diagnostics);
  if (!hasTfValidateShape) return null;

  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < Math.min(20, obj.diagnostics.length); i += 1) {
    const d = obj.diagnostics[i];
    if (!d || typeof d !== 'object') continue;
    const sev = String(d.severity || 'error').toLowerCase();
    const summary = typeof d.summary === 'string' ? d.summary.trim() : '';
    const detail = typeof d.detail === 'string' ? d.detail.trim() : '';
    const rangeFile = d.range && typeof d.range.filename === 'string' ? normalizeInfraFilePath(d.range.filename) : '';
    const snippetCode = d.snippet && typeof d.snippet.code === 'string' ? d.snippet.code.trim() : '';
    if (sev === 'error') {
      if (summary || detail) activeParts.push(`${summary}${summary && detail ? ': ' : ''}${detail}`);
      if (snippetCode) activeParts.push(snippetCode);
      if (rangeFile && rawFiles.length < 8 && !rawFiles.includes(rangeFile)) rawFiles.push(rangeFile);
    } else {
      if (summary) passedParts.push(summary);
      if (rangeFile) passedParts.push(rangeFile);
    }
  }

  const allDone = obj.valid === true && obj.error_count === 0 && activeParts.length === 0;
  if (allDone) completedTasks.push('terraform-validate-clean');
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  const initialExcl = coerceCleanStringList ? coerceCleanStringList(obj.exclude || obj.ignore, 8) : [];
  const envelopeLoadedSkills = coerceCleanStringList ? coerceCleanStringList(obj.loadedSkills, 16) : [];
  return {
    envelopeFormatDetected: 'terraform-iac-plan-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeInfraCompletedExclusions(passedParts, activeText, initialExcl),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills,
  };
}

function decodeTerraformJsonStreamEnvelope(trimmed, sanitizeEnvelopePaths) {
  if (!trimmed.includes('"@level"') || (!trimmed.includes('"terraform') && !trimmed.includes('"diagnostic"') && !trimmed.includes('"change_summary"'))) {
    return null;
  }
  const lines = trimmed.split(/\r?\n/);
  let sawTfJson = false;
  let failCount = 0;
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (!t || t.charCodeAt(0) !== 123) continue;
    let obj;
    try { obj = JSON.parse(t); } catch { return null; }
    if (!obj || typeof obj['@level'] !== 'string' || typeof obj['@message'] !== 'string') return null;
    sawTfJson = true;
    const lvl = obj['@level'].toLowerCase();
    const msg = obj['@message'].trim();
    if (lvl === 'error') {
      failCount += 1;
      if (msg) activeParts.push(msg);
      const diag = obj.diagnostic;
      if (diag && typeof diag === 'object') {
        if (typeof diag.summary === 'string' && diag.summary.trim()) activeParts.push(diag.summary.trim());
        if (typeof diag.detail === 'string' && diag.detail.trim()) activeParts.push(diag.detail.trim());
        if (diag.snippet && typeof diag.snippet.code === 'string') activeParts.push(diag.snippet.code.trim());
        const rf = diag.range && typeof diag.range.filename === 'string' ? normalizeInfraFilePath(diag.range.filename) : '';
        if (rf && rawFiles.length < 8 && !rawFiles.includes(rf)) rawFiles.push(rf);
      }
    } else {
      if (msg) passedParts.push(msg);
      if (msg && completedTasks.length < 6) completedTasks.push(msg.slice(0, 48));
    }
  }
  if (!sawTfJson) return null;
  const allDone = failCount === 0 && activeParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('terraform-plan-json-clean');
  const activeText = allDone ? '' : activeParts.join('\n').trim();
  return {
    envelopeFormatDetected: 'terraform-iac-plan-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeInfraCompletedExclusions(passedParts, activeText),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

function decodeTerraformPlanLogEnvelope(query, sanitizeEnvelopePaths) {
  if (query.length < 24 || query.length > 24576 || !TERRAFORM_PLAN_FAST_GUARD_RE.test(query)) return null;
  const lines = query.split(/\r?\n/);
  let sawMarker = false;
  let failCount = 0;
  let inErrorBox = false;
  const activeParts = [];
  const passedParts = [];
  const completedTasks = [];
  const freeTextParts = [];
  const rawFiles = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;

    if (t === '╷') {
      sawMarker = true;
      inErrorBox = false;
      continue;
    }
    if (t === '╵') {
      sawMarker = true;
      inErrorBox = false;
      continue;
    }

    const onLine = TF_BOX_ON_LINE_RE.exec(line);
    if (onLine) {
      sawMarker = true;
      const normFp = normalizeInfraFilePath(onLine[1]);
      if (inErrorBox) {
        if (normFp && rawFiles.length < 8 && !rawFiles.includes(normFp)) rawFiles.push(normFp);
        if (onLine[3]) activeParts.push(onLine[3].trim());
      } else if (normFp) {
        passedParts.push(normFp);
      }
      continue;
    }

    if (/^\s*│\s*Error:\s*(.+)$/i.test(line)) {
      sawMarker = true;
      inErrorBox = true;
      failCount += 1;
      activeParts.push(line.replace(/^\s*│\s*/, '').trim());
      extractInfraPaths(line, rawFiles);
      continue;
    }

    if (/^\s*│\s*Warning:\s*(.+)$/i.test(line)) {
      sawMarker = true;
      inErrorBox = false;
      passedParts.push(line.replace(/^\s*│\s*Warning:\s*/i, '').trim());
      continue;
    }

    if (/^\s*│/.test(line)) {
      sawMarker = true;
      const body = line.replace(/^\s*│\s*/, '').trim();
      if (body) {
        if (inErrorBox) {
          activeParts.push(body);
          extractInfraPaths(body, rawFiles);
        } else {
          passedParts.push(body);
        }
      }
      continue;
    }

    const rs = TF_RESOURCE_STATE_RE.exec(line);
    if (rs) {
      sawMarker = true;
      passedParts.push(`${rs[1]} ${rs[2]}`);
      if (completedTasks.length < 6) completedTasks.push(`${rs[1]}:${rs[2]}`.slice(0, 48));
      continue;
    }

    if (/^(?:No\s+changes\.\s+Your\s+infrastructure\s+matches\s+the\s+configuration\.|Success!\s+The\s+configuration\s+is\s+valid\.|The\s+configuration\s+is\s+valid\.|Apply\s+complete!\s+Resources:|(?:Terraform|OpenTofu)\s+used\s+the\s+selected\s+providers|(?:Terraform|OpenTofu)\s+has\s+compared\s+your\s+real\s+infrastructure)/i.test(t)) {
      sawMarker = true;
      passedParts.push(t);
      if (completedTasks.length < 6) completedTasks.push(t.slice(0, 48));
      continue;
    }

    if (/^Planning\s+failed\.\s+Terraform\s+encountered\s+an\s+error/i.test(t)) {
      sawMarker = true;
      failCount += 1;
      continue;
    }

    freeTextParts.push(t);
    extractInfraPaths(t, rawFiles);
  }

  if (!sawMarker) return null;
  if (failCount > 0 && rawFiles.length === 0) rawFiles.push('infra/main.tf');
  const mergedActive = [...activeParts, ...freeTextParts];
  const allDone = failCount === 0 && freeTextParts.length === 0;
  if (allDone && completedTasks.length === 0) completedTasks.push('terraform-plan-clean');
  const activeText = allDone ? '' : mergedActive.join('\n').trim();
  return {
    envelopeFormatDetected: 'terraform-iac-plan-log',
    activeText,
    inferredPriorQuery: null,
    completedTasksDetected: completedTasks,
    completedExclusions: computeInfraCompletedExclusions(passedParts, activeText),
    transcriptTurnsDetected: 0,
    allTasksCompleted: allDone,
    envelopeFiles: sanitizeEnvelopePaths(rawFiles),
    envelopeLoadedSkills: [],
  };
}

module.exports = {
  KUBECTL_EVENTS_FAST_GUARD_RE,
  TERRAFORM_PLAN_FAST_GUARD_RE,
  decodeKubernetesKubectlEventsEnvelope,
  decodeTerraformValidateJsonObjectEnvelope,
  decodeTerraformJsonStreamEnvelope,
  decodeTerraformPlanLogEnvelope,
};
