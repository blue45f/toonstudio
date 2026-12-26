export function runTimestamp(run) {
  return Date.parse(run?.created_at ?? run?.run_started_at ?? 0) || 0;
}

function markdownCell(value) {
  return String(value ?? '')
    .replaceAll('|', '\\|')
    .replaceAll('\n', ' ')
    .trim();
}

function compactDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return String(value);
  return date.toISOString().replace('T', ' ').replace(/:\d{2}\.\d{3}Z$/u, ' UTC');
}

function link(label, url) {
  return url ? `[${markdownCell(label)}](${url})` : markdownCell(label);
}

function table(headers, rows) {
  if (rows.length === 0) return '_No data._\n';
  const head = `| ${headers.join(' | ')} |`;
  const divider = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.map(markdownCell).join(' | ')} |`).join('\n');
  return `${head}\n${divider}\n${body}\n`;
}

export function renderMarkdownReport(summary, context = {}) {
  const generatedAt = context.generatedAt ?? new Date().toISOString();
  const repository = context.repository ?? 'unknown/unknown';
  const lookbackLabel = context.lookbackDays > 0
    ? `${context.lookbackDays} days`
    : 'all retained history';
  const coverage = summary.truncated
    ? `${summary.fetchedRuns.toLocaleString()} fetched of ${summary.totalCount.toLocaleString()} matching runs (truncated)`
    : `${summary.fetchedRuns.toLocaleString()} matching runs fetched`;

  const workflowRows = summary.workflows.slice(0, 25).map((workflow) => [
    link(workflow.workflow, workflow.latestUrl),
    workflow.failures,
    workflow.commits.size,
    workflow.branches.size,
    compactDate(workflow.latestAt),
  ]);

  const causeRows = summary.causes.slice(0, 30).map((cause) => [
    cause.category,
    link(cause.signature, cause.latestUrl),
    cause.occurrences,
    cause.runs.size,
    cause.workflows.size,
    compactDate(cause.latestAt),
  ]);

  const stepRows = summary.steps.slice(0, 25).map((step) => [
    step.step,
    step.failures,
    step.workflows.size,
    compactDate(step.latestAt),
  ]);

  const fanout = summary.causes
    .filter((cause) => cause.workflows.size > 1)
    .slice(0, 15);

  const latestRows = [...summary.actionableRuns]
    .sort((left, right) => runTimestamp(right) - runTimestamp(left))
    .slice(0, 30)
    .map((run) => [
      link(run.name || run.path || 'unknown', run.html_url),
      run.event || 'unknown',
      run.head_branch || 'unknown',
      String(run.head_sha ?? '').slice(0, 8),
      compactDate(run.created_at),
    ]);

  const recommendations = [];
  const duplicatedGlobalGates = summary.steps.filter((step) => (
    /typecheck|production build|\btsc\b/iu.test(step.step)
    && [...step.workflows].some((workflow) => workflow !== 'CI')
  ));
  if (duplicatedGlobalGates.length > 0) {
    recommendations.push(
      `Centralize repository-wide typecheck/build in the required core workflow; ${duplicatedGlobalGates.reduce((total, step) => total + step.failures, 0)} sampled failed jobs repeated a global gate in product workflows.`,
    );
  }
  if (fanout.length > 0) {
    recommendations.push(
      `${fanout.length} normalized root-cause signatures fanned out across multiple workflows; fix the shared cause before rerunning downstream jobs.`,
    );
  }
  if (summary.dynamicRuns.length > 0) {
    recommendations.push(
      `Keep ${summary.dynamicRuns.length.toLocaleString()} dynamic/security-bot failures separate from repository-authored CI reliability metrics.`,
    );
  }
  if (summary.unavailableLogs > 0) {
    recommendations.push(
      `${summary.unavailableLogs} sampled failed jobs no longer had readable logs; retain this report artifact so normalized signatures survive Actions log expiry.`,
    );
  }
  if (summary.truncated) {
    recommendations.push('Increase CI_FAILURE_MAX_RUNS for a complete metadata census; log analysis remains intentionally sampled.');
  }
  if (recommendations.length === 0) {
    recommendations.push('No systemic fan-out pattern was detected in the sampled failed-job logs.');
  }

  return [
    '# CI failure analytics',
    '',
    `- Repository: \`${repository}\``,
    `- Generated: ${compactDate(generatedAt)}`,
    `- Window: ${lookbackLabel}`,
    `- Coverage: ${coverage}`,
    `- Repository-authored failures: **${summary.actionableRuns.length.toLocaleString()}** across **${summary.workflows.length.toLocaleString()}** workflows and **${summary.uniqueCommits.toLocaleString()}** commits`,
    `- Separated dynamic/security-bot failures: **${summary.dynamicRuns.length.toLocaleString()}**`,
    `- Root-cause sample: **${summary.sampledRuns.toLocaleString()}** runs / **${summary.sampledJobs.toLocaleString()}** failed jobs; unavailable logs: **${summary.unavailableLogs.toLocaleString()}**`,
    '',
    '## Top failing workflows',
    '',
    table(['Workflow', 'Failures', 'Commits', 'Branches', 'Latest'], workflowRows),
    '## Normalized root-cause signatures',
    '',
    table(['Category', 'Signature', 'Jobs', 'Runs', 'Workflows', 'Latest'], causeRows),
    '## Failed steps',
    '',
    table(['Step', 'Failed jobs', 'Workflows', 'Latest'], stepRows),
    '## Cross-workflow fan-out',
    '',
    fanout.length > 0
      ? fanout.map((cause) => `- **${cause.occurrences} jobs / ${cause.workflows.size} workflows** — \`${cause.category}\`: ${cause.signature}`).join('\n')
      : '_No normalized signature appeared in more than one workflow in the sampled logs._',
    '',
    '## Latest repository-authored failures',
    '',
    table(['Workflow', 'Event', 'Branch', 'SHA', 'Created'], latestRows),
    '## Recommended actions',
    '',
    recommendations.map((recommendation) => `- ${recommendation}`).join('\n'),
    '',
  ].join('\n');
}

export function serializableSummary(summary, context) {
  return {
    generatedAt: context.generatedAt,
    repository: context.repository,
    lookbackDays: context.lookbackDays,
    totalCount: summary.totalCount,
    fetchedRuns: summary.fetchedRuns,
    truncated: summary.truncated,
    actionableFailures: summary.actionableRuns.length,
    dynamicFailures: summary.dynamicRuns.length,
    selfRunsExcluded: summary.selfRuns.length,
    uniqueCommits: summary.uniqueCommits,
    sampledRuns: summary.sampledRuns,
    sampledJobs: summary.sampledJobs,
    unavailableLogs: summary.unavailableLogs,
    workflows: summary.workflows.map((workflow) => ({
      ...workflow,
      commits: [...workflow.commits],
      branches: [...workflow.branches],
    })),
    events: summary.events.map(([event, failures]) => ({ event, failures })),
    branches: summary.branches.map(([branch, failures]) => ({ branch, failures })),
    steps: summary.steps.map((step) => ({
      ...step,
      workflows: [...step.workflows],
    })),
    causes: summary.causes.map((cause) => ({
      ...cause,
      runs: [...cause.runs],
      jobs: [...cause.jobs],
      workflows: [...cause.workflows],
      steps: [...cause.steps],
    })),
  };
}
