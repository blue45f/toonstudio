import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "vitest";
import { fileURLToPath } from "node:url";

const scriptPath = resolve(dirname(fileURLToPath(import.meta.url)), "check-unconnected-code.mjs");

function makeFixture(files) {
  const root = mkdtempSync(join(tmpdir(), "unconnected-code-"));
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, "apps/web/src", path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
  return root;
}

function runGate(root, extraArgs = []) {
  const result = spawnSync(
    process.execPath,
    [scriptPath, "--root", root, "--json", ...extraArgs],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function findingKeys(report) {
  return report.findings.map(
    (finding) => `${finding.category}:${finding.path}${finding.name ? `#${finding.name}` : ""}`,
  );
}

const ROUTE = "app/routes/home.routes.tsx";

test("reports a module that nothing imports as orphan-module", () => {
  const root = makeFixture({
    [ROUTE]: `export default function HomeRoute() { return null; }\n`,
    "shared/lib/orphan.ts": `export const orphanValue = 1;\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), ["orphan-module:apps/web/src/shared/lib/orphan.ts"]);
});

test("does not report a component rendered by a route", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { SaveStatusBar } from "../../domains/save/SaveStatusBar";`,
      `export default function HomeRoute() { return <SaveStatusBar />; }`,
    ].join("\n"),
    "domains/save/SaveStatusBar.tsx": `export function SaveStatusBar() { return null; }\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), []);
});

test("reports the F5.1 pattern: imported by a host but never rendered", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { EditorHost } from "../../domains/EditorHost";`,
      `export default function HomeRoute() { return <EditorHost />; }`,
    ].join("\n"),
    "domains/EditorHost.tsx": [
      `import { SaveStatusBar } from "./save/SaveStatusBar";`,
      `export function EditorHost() { return <main />; }`,
    ].join("\n"),
    "domains/save/SaveStatusBar.tsx": `export function SaveStatusBar() { return null; }\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), [
    "unmounted-component:apps/web/src/domains/save/SaveStatusBar.tsx#SaveStatusBar",
  ]);
});

test("traces component usage through a barrel re-export", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { SaveStatusBar } from "../../domains/save";`,
      `export default function HomeRoute() { return <SaveStatusBar />; }`,
    ].join("\n"),
    "domains/save/index.ts": `export { SaveStatusBar } from "./SaveStatusBar";\n`,
    "domains/save/SaveStatusBar.tsx": `export function SaveStatusBar() { return null; }\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), []);
});

test("reports a barrel re-export that nobody consumes as unmounted", () => {
  const root = makeFixture({
    [ROUTE]: `export default function HomeRoute() { return null; }\n`,
    "domains/save/index.ts": `export { SaveStatusBar } from "./SaveStatusBar";\n`,
    "domains/save/SaveStatusBar.tsx": `export function SaveStatusBar() { return null; }\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), [
    "orphan-module:apps/web/src/domains/save/index.ts",
    "unmounted-component:apps/web/src/domains/save/SaveStatusBar.tsx#SaveStatusBar",
  ]);
});

test("classifies a module imported only by tests as test-only-module", () => {
  const root = makeFixture({
    [ROUTE]: `export default function HomeRoute() { return null; }\n`,
    "shared/lib/fixture-only.ts": `export const fixtureOnly = 1;\n`,
    "shared/lib/fixture-only.test.ts": `import { fixtureOnly } from "./fixture-only";\nvoid fixtureOnly;\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), [
    "test-only-module:apps/web/src/shared/lib/fixture-only.ts",
  ]);
});

test("treats a dynamic import as a connection and a lazy mount", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { lazy } from "react";`,
      `const LazyPanel = lazy(() => import("../../domains/LazyPanel"));`,
      `export default function HomeRoute() { return <LazyPanel />; }`,
    ].join("\n"),
    "domains/LazyPanel.tsx": `export default function LazyPanel() { return null; }\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), []);
});

test("supports @/ alias imports and aliased component bindings", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { SaveStatusBar as StatusBar } from "@/domains/save/SaveStatusBar";`,
      `export default function HomeRoute() { return <StatusBar />; }`,
    ].join("\n"),
    "domains/save/SaveStatusBar.tsx": `export function SaveStatusBar() { return null; }\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), []);
});

test("gate mode passes on baseline findings and fails on new inflow", () => {
  const root = makeFixture({
    [ROUTE]: `export default function HomeRoute() { return null; }\n`,
    "shared/lib/known-orphan.ts": `export const known = 1;\n`,
  });
  writeFileSync(
    join(root, "scripts-baseline.json"),
    JSON.stringify({ entries: ["orphan-module:apps/web/src/shared/lib/known-orphan.ts"] }),
  );
  const passing = spawnSync(
    process.execPath,
    [scriptPath, "--root", root, "--baseline", "scripts-baseline.json", "--check"],
    { encoding: "utf8" },
  );
  assert.equal(passing.status, 0, passing.stderr);

  writeFileSync(
    join(root, "apps/web/src/shared/lib/new-orphan.ts"),
    `export const fresh = 1;\n`,
  );
  const failing = spawnSync(
    process.execPath,
    [scriptPath, "--root", root, "--baseline", "scripts-baseline.json", "--check"],
    { encoding: "utf8" },
  );
  assert.equal(failing.status, 1);
  assert.match(failing.stderr, /new unconnected finding/);
});

test("--write-baseline snapshots current findings", () => {
  const root = makeFixture({
    [ROUTE]: `export default function HomeRoute() { return null; }\n`,
    "shared/lib/orphan.ts": `export const orphanValue = 1;\n`,
  });
  const write = spawnSync(
    process.execPath,
    [scriptPath, "--root", root, "--baseline", "snapshot.json", "--write-baseline"],
    { encoding: "utf8" },
  );
  assert.equal(write.status, 0, write.stderr);
  const check = spawnSync(
    process.execPath,
    [scriptPath, "--root", root, "--baseline", "snapshot.json", "--check"],
    { encoding: "utf8" },
  );
  assert.equal(check.status, 0, check.stderr);
});

test("ignores UPPER_SNAKE_CASE exported constants in .tsx modules", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { SaveStatusBar } from "../../domains/save/SaveStatusBar";`,
      `export default function HomeRoute() { return <SaveStatusBar />; }`,
    ].join("\n"),
    "domains/save/SaveStatusBar.tsx": [
      `export const DEFAULT_SAVE_TIMEOUT_MS = 3000;`,
      `export const MAX_RETRIES = 5;`,
      `export function SaveStatusBar() { return null; }`,
    ].join("\n"),
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), []);
});

test("excludes dedicated test-fixture, test-support, test-utils, and __fixtures__ helpers", () => {
  const root = makeFixture({
    [ROUTE]: `export default function HomeRoute() { return null; }\n`,
    "domains/save/sample.test-fixture.ts": `export const sampleFixture = 1;\n`,
    "domains/save/sample-test-fixture.ts": `export const hyphenFixture = 2;\n`,
    "domains/save/sample.test-support.ts": `export const supportHelper = 3;\n`,
    "domains/save/sample.test-utils.tsx": `export const utilsHelper = 4;\n`,
    "domains/save/__fixtures__/seed.ts": `export const seedData = 5;\n`,
    "domains/save/real-unwired.ts": `export const unwired = 6;\n`,
    "domains/save/sample.test.ts": [
      `import { sampleFixture } from "./sample.test-fixture";`,
      `import { hyphenFixture } from "./sample-test-fixture";`,
      `import { supportHelper } from "./sample.test-support";`,
      `import { utilsHelper } from "./sample.test-utils";`,
      `import { seedData } from "./__fixtures__/seed";`,
      `import { unwired } from "./real-unwired";`,
      `void [sampleFixture, hyphenFixture, supportHelper, utilsHelper, seedData, unwired];`,
    ].join("\n"),
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), [
    "test-only-module:apps/web/src/domains/save/real-unwired.ts",
  ]);
});

test("recognizes bare side-effect imports placed before subsequent from-imports", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { SaveStatusBar } from "../../domains/save/SaveStatusBar";`,
      `export default function HomeRoute() { return <SaveStatusBar />; }`,
    ].join("\n"),
    "domains/save/SaveStatusBar.tsx": [
      `import "./save-i18n";`,
      `import { label } from "./save-label";`,
      `export function SaveStatusBar() { return <span>{label}</span>; }`,
    ].join("\n"),
    "domains/save/save-i18n.ts": `export const registered = true;\n`,
    "domains/save/save-label.ts": `export const label = "저장";\n`,
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), []);
});

test("ignores type specifiers inside export lists and handles self-rendered helpers, dynamic barrel imports, and extended test helpers", () => {
  const root = makeFixture({
    [ROUTE]: [
      `import { SavePanel } from "../../domains/save/SavePanel";`,
      `export async function loadShare() {`,
      `  const { ShareDialog } = await import("../../domains/share/public/dialog-barrel");`,
      `  return ShareDialog;`,
      `}`,
      `export default function HomeRoute() { return <SavePanel />; }`,
    ].join("\n"),
    "domains/save/SavePanel.tsx": [
      `interface SavePanelProps { readonly label?: string }`,
      `export function SaveHelperBadge() { return <span />; }`,
      `export function SavePanel({ label }: SavePanelProps) { return <div>{label}<SaveHelperBadge /></div>; }`,
      `export { type SavePanelProps };`,
    ].join("\n"),
    "domains/share/public/dialog-barrel.ts": `export { ShareDialog, type ShareDialogProps } from "../ShareDialog";\n`,
    "domains/share/ShareDialog.tsx": [
      `export interface ShareDialogProps { readonly open: boolean }`,
      `export function ShareDialog({ open }: ShareDialogProps) { return open ? <div /> : null; }`,
    ].join("\n"),
    "domains/save/save-world-test-support.ts": `export const worldSupport = 1;\n`,
    "domains/save/save-bg3d-test-host.ts": `export const bg3dHost = 1;\n`,
    "domains/save/save-test-utils.ts": `export const saveUtils = 1;\n`,
    "domains/save/save-test-kit.ts": `export const saveKit = 1;\n`,
    "domains/save/authority.test-helper.ts": `export const authHelper = 1;\n`,
    "domains/save/test-fixtures/seed-job.ts": `export const seedJob = 1;\n`,
    "domains/save/long-image-browser-fixture.ts": `export const browserProof = 1;\n`,
    "domains/save/read-studio-panel-source.ts": `export const readPanelSource = () => "";\n`,
    "domains/save/save.test.ts": [
      `import { worldSupport } from "./save-world-test-support";`,
      `import { bg3dHost } from "./save-bg3d-test-host";`,
      `import { saveUtils } from "./save-test-utils";`,
      `import { saveKit } from "./save-test-kit";`,
      `import { authHelper } from "./authority.test-helper";`,
      `import { seedJob } from "./test-fixtures/seed-job";`,
      `import { browserProof } from "./long-image-browser-fixture";`,
      `import { readPanelSource } from "./read-studio-panel-source";`,
      `void [worldSupport, bg3dHost, saveUtils, saveKit, authHelper, seedJob, browserProof, readPanelSource];`,
    ].join("\n"),
  });
  const report = runGate(root);
  assert.deepEqual(findingKeys(report), []);
});
