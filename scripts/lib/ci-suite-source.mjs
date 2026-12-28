import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Pre-install policy checks cannot require a YAML parser. Read the actual domain
// job blocks and the selector's event filters; never keep parallel fixture YAML.
// jsdom test environments replace the global URL, so resolve plain filesystem paths instead.
const github = join(dirname(fileURLToPath(import.meta.url)), "../../.github");
const read = (path) => readFileSync(join(github, path), "utf8");
const index = new Map();
for (const file of readdirSync(join(github, "ci")).filter((file) => file.endsWith(".suites.json"))) {
  const domain = basename(file, ".suites.json");
  for (const [name, suite] of Object.entries(JSON.parse(read(`ci/${file}`)))) {
    if (index.has(name)) throw new Error(`Duplicate CI suite: ${name}`);
    index.set(name, { domain, suite });
  }
}

export function domainFile(name) {
  const id = basename(name, ".yml");
  return `.github/workflows/${index.get(id)?.domain ?? id}.yml`;
}

function triggers(suite, header) {
  let text = "on:\n";
  for (const event of ["pull_request", "push"]) {
    const filter = suite[event];
    if (!filter) continue;
    text += `  ${event}:\n`;
    for (const key of ["types", "branches"]) {
      if (filter[key]) text += `    ${key}: [${filter[key].join(", ")}]\n`;
    }
    for (const key of ["paths", "paths-ignore"]) {
      if (filter[key]) {
        text += `    ${key}:\n`;
        for (const path of filter[key]) text += `      - '${path.replaceAll("'", "''")}'\n`;
      }
    }
  }
  if (suite.cron) text += `  schedule:\n${suite.cron.map((cron) => `    - cron: "${cron}"\n`).join("")}`;
  if (suite.manual) text += header.slice(header.indexOf("  workflow_dispatch:"));
  return text;
}

export function suiteSource(path) {
  const name = basename(path, ".yml");
  const entry = index.get(name);
  if (!entry) return read(`workflows/${name}.yml`);
  const { domain, suite } = entry;
  const source = read(`workflows/${domain}.yml`);
  const [header, rest] = source.split("\npermissions:\n");
  const [policy, jobs] = rest.split("\njobs:\n");
  let body;
  if (suite.matrix) {
    const callee = suite.matrix === "node" ? "node-check" : "e2e";
    const workflow = read(`workflows/_reusable-${callee}.yml`);
    const action = `./.github/actions/${name}`;
    if (!workflow.includes(`if: inputs.suite == '${name}'\n        uses: ${action}`)) throw new Error(`Unwired ${name}`);
    const shared = workflow.split("\njobs:\n")[1].split("      - if: inputs.suite")[0];
    const steps = read(`actions/${name}/action.yml`).split("\n  steps:\n")[1];
    body = shared + steps.replace(/^(?=.)/gmu, "  ");
  } else {
    body = jobs.split(`  # suite: ${name}\n`)[1]?.split("\n  # suite: ")[0];
    if (!body?.includes(`contains(fromJSON(needs.select.outputs.jobs), '${name}')`)) throw new Error(`Unwired ${name}`);
  }
  const nameLine = header.split("\n", 1)[0];
  return `${nameLine}\n${triggers(suite, header)}\npermissions:\n${policy}\njobs:\n${body}`;
}

export function suiteSources() {
  return Object.fromEntries([...index.keys()].map((name) => [`${name}.yml`, suiteSource(name)]));
}
