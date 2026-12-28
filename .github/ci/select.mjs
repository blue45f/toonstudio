import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { pathToFileURL } from 'node:url';

// No dependency install and no shell interpolation of paths, refs or dispatch inputs.
function changedPaths(event, payload) {
  const pr = payload.pull_request;
  const base = pr?.base.sha ?? payload.before;
  const head = pr?.head.sha ?? payload.after;
  if (![base, head].every(sha => /^[a-f0-9]{40}$/.test(sha) && !/^0+$/.test(sha))) return null;
  try {
    const range = event === 'pull_request' ? `${base}...${head}` : `${base}..${head}`;
    return execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', range, '--'], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    }).split('\0').filter(Boolean);
  } catch {
    // Force push or incomplete history: widen the checks rather than silently skipping.
    return null;
  }
}

export function select(suites, event, payload, files) {
  const result = { jobs: [], node: [], e2e: [] };
  const requested = payload.inputs?.target;
  for (const [name, suite] of Object.entries(suites)) {
    if (event === 'workflow_dispatch') {
      if (!suite.manual || (requested !== name && requested !== 'all')) continue;
    } else if (event === 'schedule') {
      if (!suite.cron?.includes(payload.schedule)) continue;
    } else {
      const trigger = suite[event];
      if (!trigger) continue;
      const branch = payload.pull_request?.base.ref ?? payload.ref?.replace(/^refs\/heads\//, '');
      if (trigger.branches && !trigger.branches.includes(branch)) continue;
      if (trigger.types && !trigger.types.includes(payload.action)) continue;
      if (files) {
        const ignored = trigger['paths-ignore'];
        const relevant = ignored
          ? files.filter(file => !ignored.some(pattern => matchesGlob(file, pattern)))
          : files;
        if (ignored && files.length && !relevant.length) continue;
        if (trigger.paths && !relevant.some(file => trigger.paths.some(pattern => matchesGlob(file, pattern)))) continue;
      }
    }
    if (suite.matrix) result[suite.matrix].push({ suite: name, timeout: suite.timeout, runner: suite.runner });
    else result.jobs.push(name);
  }
  if (event === 'workflow_dispatch' && !Object.values(result).some(items => items.length)) {
    throw new Error('No such dispatch target');
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH, GITHUB_OUTPUT } = process.env;
  const payload = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
  const suites = JSON.parse(readFileSync(new URL(`./${process.argv[2]}.suites.json`, import.meta.url), 'utf8'));
  const files = ['pull_request', 'push'].includes(event) ? changedPaths(event, payload) : null;
  for (const [key, value] of Object.entries(select(suites, event, payload, files))) {
    appendFileSync(GITHUB_OUTPUT, `${key}=${JSON.stringify(value)}\n`);
  }
}
