import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, "config/architecture-source-ratchet.json");

function normalize(value) {
  return value.split(path.sep).join("/").replace(/^\.\//u, "");
}

export function repositoryFiles(root = ROOT) {
  const result = spawnSync(
    "git",
    ["-c", "core.quotepath=false", "ls-files", "-t", "-c", "-d", "-o", "--exclude-standard", "-z"],
    {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`git ls-files failed: ${result.stderr.trim()}`);
  }
  // 스테이징 여부와 무관하게 현재 소스를 검사해 삭제 전 경로나 새 위반을 놓치지 않는다.
  const present = new Set();
  const excluded = new Set();
  for (const entry of result.stdout.split("\0")) {
    if (!entry) continue;
    const tag = entry[0];
    const file = normalize(entry.slice(2));
    if (tag === "R" || tag === "S") excluded.add(file);
    else present.add(file);
  }
  for (const file of excluded) present.delete(file);
  return [...present];
}

const CREATOR_ROOT_PREFIX = "apps/web/src/domains/creator/";
const PREFIX_COUNTERS = [
  ["webAdminFiles", "apps/web/src/domains/admin/"],
  ["desktopSyncAgentFiles", "apps/desktop-sync-agent/"],
  ["trackedQaFiles", ".qa/"],
  ["trackedArtifactFiles", "artifacts/"],
  ["webCompatFiles", "apps/web/src/compat/"],
  ["webComponentsFiles", "apps/web/src/components/"],
  ["webHooksFiles", "apps/web/src/hooks/"],
  ["webInfrastructureFiles", "apps/web/src/infrastructure/"],
  ["webGeneratedFiles", "apps/web/src/generated/"],
  ["webStylesFiles", "apps/web/src/styles/"],
  ["webTypesFiles", "apps/web/src/types/"],
  ["rootAndroidFiles", "android/"],
  ["rootIosFiles", "ios/"],
  ["rootMobileShellFiles", "mobile-shell/"],
  ["rootMobileResourcesFiles", "resources/"],
  ["rootMediaFiles", "media/"],
  ["rootAutomationFiles", "automation/"],
  ["rootMarketplaceBenchmarkFiles", "marketplace-benchmark/"],
];

export function measureSourceLayout(files) {
  // 레거시 평면 남용·이관 잔재와 퇴역 디렉터리 재유입만 차단한다.
  // 정상 기능 확장·마이그레이션 추가·대형 파일 분할이 일어나는 활성 폴더(apps/api/**, packages/contracts/**)는 파일 수 상한으로 묶지 않는다.
  const counts = {
    creatorRootFiles: 0,
    webAdminFiles: 0,
    desktopSyncAgentFiles: 0,
    trackedQaFiles: 0,
    trackedArtifactFiles: 0,
    webCompatFiles: 0,
    webComponentsFiles: 0,
    webHooksFiles: 0,
    webInfrastructureFiles: 0,
    webGeneratedFiles: 0,
    webStylesFiles: 0,
    webTypesFiles: 0,
    rootAndroidFiles: 0,
    rootIosFiles: 0,
    rootMobileShellFiles: 0,
    rootMobileResourcesFiles: 0,
    rootCapacitorConfigFiles: 0,
    rootMediaFiles: 0,
    rootAutomationFiles: 0,
    rootMarketplaceBenchmarkFiles: 0,
    rootViteConfigFiles: 0,
    rootDrizzleConfigFiles: 0,
  };
  for (const rawFile of files) {
    const file = normalize(rawFile);
    if (file.startsWith(CREATOR_ROOT_PREFIX)) {
      if (!file.slice(CREATOR_ROOT_PREFIX.length).includes("/")) counts.creatorRootFiles += 1;
      continue;
    }
    if (file === "capacitor.config.ts") { counts.rootCapacitorConfigFiles = 1; continue; }
    if (file === "vite.config.ts") { counts.rootViteConfigFiles = 1; continue; }
    if (file === "drizzle.config.ts") { counts.rootDrizzleConfigFiles = 1; continue; }
    for (const [key, prefix] of PREFIX_COUNTERS) {
      if (file.startsWith(prefix)) {
        counts[key] += 1;
        break;
      }
    }
  }
  return counts;
}

export function validateSourceLayout({ files, budgets }) {
  const counts = measureSourceLayout(files);
  const failures = [];
  for (const [key, value] of Object.entries(counts)) {
    const budget = budgets[key];
    if (!Number.isInteger(budget) || budget < 0) {
      failures.push(`${key} has no valid non-negative integer budget`);
      continue;
    }
    console.log(`${key}: ${value}/${budget}`);
    if (value > budget) failures.push(`${key} increased to ${value} (budget ${budget})`);
  }
  return { counts, failures };
}

function main() {
  const files = repositoryFiles();
  const budgets = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  const { counts, failures } = validateSourceLayout({ files, budgets });
  if (process.argv.includes("--write-baseline")) {
    const next = Number.isInteger(budgets.lintStrictMaxWarnings)
      ? { lintStrictMaxWarnings: budgets.lintStrictMaxWarnings, ...counts }
      : counts;
    fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`source layout baseline written to ${path.relative(ROOT, CONFIG_PATH)}`);
    return;
  }
  if (failures.length > 0) {
    console.error(`source layout validation failed: ${failures.length} issue(s)`);
    for (const failure of failures) console.error(` - ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log("source layout validation passed");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
