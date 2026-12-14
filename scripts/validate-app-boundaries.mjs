import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, "config/architecture-boundary-ratchet.json");
const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".mts", ".ts", ".tsx"]);
const APP_SOURCE_ROOTS = {
  web: "apps/web/src",
  admin: "apps/admin-web/src",
  api: "apps/api/src",
  // 실험 앱(labs): 독립 workspace이며 다른 앱 소스와 서로 import하지 않는다.
  characterLab: "apps/character-lab/src",
  brushLab: "apps/brush-lab/src",
};
const PRODUCT_APPS = ["web", "admin", "api"];
const LAB_APPS = ["characterLab", "brushLab"];
// apps/<디렉터리> -> APP_SOURCE_ROOTS 키. 테스트의 교차 앱 경로 참조 검출에 쓴다.
const APP_DIRECTORY_KEYS = {
  web: "web",
  "admin-web": "admin",
  api: "api",
  "character-lab": "characterLab",
  "brush-lab": "brushLab",
};
const PACKAGE_SOURCE_ROOTS = fs.existsSync(path.join(ROOT, "packages"))
  ? fs.readdirSync(path.join(ROOT, "packages"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(ROOT, "packages", entry.name, "src")))
      .map((entry) => path.posix.join("packages", entry.name, "src"))
  : [];
const SOURCE_ROOTS = [...Object.values(APP_SOURCE_ROOTS), ...PACKAGE_SOURCE_ROOTS];
const CONTRACT_FORBIDDEN_IMPORT_PREFIXES = [
  "react",
  "react-dom",
  "@nestjs/",
  "drizzle-orm",
  "pg",
  "ky",
  "express",
  "socket.io",
  "node:",
];

const BARE_IMPORT_EXPORT_RE = /(?:import|export)\s+["']([^"']+)["']/g;
const FROM_SPECIFIER_RE = /\sfrom\s+["']([^"']+)["']/g;
const IMPORT_EXPORT_CLAUSE_RE = /(?:import|export)\s[\s\S]/;
const DYNAMIC_IMPORT_RE = /import\(\s*["']([^"']+)["']\s*\)/g;
const REQUIRE_SPECIFIER_RE = /require\(\s*["']([^"']+)["']\s*\)/g;
const READ_CONCURRENCY = 16;

const APP_PREFIX_ENTRIES = Object.entries(APP_SOURCE_ROOTS).map(([app, root]) => ({
  app,
  root,
  rootPrefix: `${root}/`,
  dirPrefix: `${path.posix.dirname(root)}/`,
  sharedPrefix: `${root}/shared/`,
  domainsPrefix: `${root}/domains/`,
}));
const PACKAGE_PREFIXES = PACKAGE_SOURCE_ROOTS.map((root) => `${root}/`);
const LAB_PREFIX_ENTRIES = LAB_APPS.map((lab) => ({
  lab,
  countKey: `${lab}ToApps`,
  dirPrefix: `${path.posix.dirname(APP_SOURCE_ROOTS[lab])}/`,
}));
const PRODUCT_APP_SET = new Set(PRODUCT_APPS);
const WEB_AND_ADMIN_APPS = ["web", "admin"].map((app) => ({
  app,
  sharedPrefix: `${APP_SOURCE_ROOTS[app]}/shared/`,
  domainsPrefix: `${APP_SOURCE_ROOTS[app]}/domains/`,
  sharedKey: `${app}SharedToDomain`,
  deepKey: `${app}CrossDomainDeepImport`,
}));

function walk(relativeRoot) {
  const absoluteRoot = path.join(ROOT, relativeRoot);
  let entries;
  try {
    entries = fs.readdirSync(absoluteRoot, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    const relative = path.posix.join(relativeRoot, entry.name);
    if (entry.isDirectory()) files.push(...walk(relative));
    else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) files.push(relative);
  }
  return files;
}

function collectRegexMatches(pattern, source, values) {
  pattern.lastIndex = 0;
  let match;
  while ((match = pattern.exec(source)) !== null) values.add(match[1]);
}

function collectFromSpecifiers(source, values) {
  FROM_SPECIFIER_RE.lastIndex = 0;
  let minStart = 0;
  let match;
  while ((match = FROM_SPECIFIER_RE.exec(source)) !== null) {
    const idx = match.index;
    const prevDouble = idx > 0 ? source.lastIndexOf('"', idx - 1) : -1;
    const prevSingle = idx > 0 ? source.lastIndexOf("'", idx - 1) : -1;
    const windowStart = Math.max(minStart, prevDouble + 1, prevSingle + 1);
    if (IMPORT_EXPORT_CLAUSE_RE.test(source.slice(windowStart, idx))) {
      values.add(match[1]);
    }
    minStart = idx + match[0].length;
  }
}

function importsFrom(source) {
  const hasImportOrExport = source.includes("import") || source.includes("export");
  const hasRequire = source.includes("require");
  if (!hasImportOrExport && !hasRequire) return [];
  const values = new Set();
  if (hasImportOrExport) {
    collectRegexMatches(BARE_IMPORT_EXPORT_RE, source, values);
    collectFromSpecifiers(source, values);
    collectRegexMatches(DYNAMIC_IMPORT_RE, source, values);
  }
  if (hasRequire) {
    collectRegexMatches(REQUIRE_SPECIFIER_RE, source, values);
  }
  return [...values];
}

function normalizeTarget(fileDir, owner, specifier) {
  const clean = specifier.split(/[?#]/, 1)[0];
  if (clean.startsWith("@admin/")) return path.posix.join("apps/admin-web/src", clean.slice(7));
  if (clean.startsWith("@/")) {
    // 각 앱의 `@/*`는 자기 src를 가리킨다. 패키지·미분류 파일은 루트 tsconfig처럼 Web src로 해석한다.
    const ownerRoot = owner && owner !== "package" ? APP_SOURCE_ROOTS[owner] : null;
    return path.posix.join(ownerRoot ?? APP_SOURCE_ROOTS.web, clean.slice(2));
  }
  if (clean.startsWith("apps/")) return clean;
  if (!clean.startsWith(".")) return null;
  const resolved = path.posix.normalize(path.posix.join(fileDir, clean));
  return resolved === "." ? "" : resolved;
}

function domainOfPrefix(file, domainsPrefix) {
  if (!file.startsWith(domainsPrefix)) return null;
  return file.slice(domainsPrefix.length).split("/", 1)[0] || null;
}

function packageSource(file) {
  return PACKAGE_PREFIXES.some((prefix) => file.startsWith(prefix));
}

const TEST_MODULE_PATTERN = /(?:^|\/)(?:__tests__\/.*|[^/]+\.(?:test|spec|integration)\.[cm]?[jt]sx?)$/u;
const APP_DIRECTORY_ALTERNATION = Object.keys(APP_DIRECTORY_KEYS).join("|");
const APP_SOURCE_REFERENCE_PATTERNS = [
  new RegExp(`apps/(${APP_DIRECTORY_ALTERNATION})/src(?:/|["'\`])`, "gu"),
  new RegExp(`(?:\\.\\./)+(${APP_DIRECTORY_ALTERNATION})/src(?:/|["'\`])`, "gu"),
];

function applicationOwner(file) {
  for (const entry of APP_PREFIX_ENTRIES) {
    if (file.startsWith(entry.rootPrefix)) return entry.app;
  }
  return packageSource(file) ? "package" : null;
}

function crossApplicationTestReferences(file, owner, source) {
  if (!owner || !TEST_MODULE_PATTERN.test(file)) return [];
  const references = new Set();
  for (const pattern of APP_SOURCE_REFERENCE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of source.matchAll(pattern)) {
      const referenced = APP_DIRECTORY_KEYS[match[1]];
      if (owner === "package" || referenced !== owner) references.add(referenced);
    }
  }
  return [...references];
}

const counts = {
  webToAdmin: 0,
  webToApi: 0,
  adminToWeb: 0,
  adminToApi: 0,
  apiToWeb: 0,
  apiToAdmin: 0,
  characterLabToApps: 0,
  brushLabToApps: 0,
  appsToLabs: 0,
  packagesToApps: 0,
  adminSharedToDomain: 0,
  adminCrossDomainDeepImport: 0,
  webSharedToDomain: 0,
  webCrossDomainDeepImport: 0,
  contractsToApps: 0,
  contractsForbiddenImport: 0,
  crossAppTestOutsideIntegration: 0,
};
const examples = new Map(Object.keys(counts).map((key) => [key, []]));

function record(key, file, target) {
  counts[key] += 1;
  const bucket = examples.get(key);
  if (bucket.length < 5) bucket.push(`${file} -> ${target}`);
}

function checkCrossAppAndLabImports(file, owner, target) {
  const isContracts = file.startsWith("packages/contracts/src/");
  if (isContracts && target.startsWith("apps/")) record("contractsToApps", file, target);
  if (owner === "web" && target.startsWith("apps/admin-web/")) record("webToAdmin", file, target);
  if (owner === "web" && target.startsWith("apps/api/")) record("webToApi", file, target);
  if (owner === "admin" && target.startsWith("apps/web/")) record("adminToWeb", file, target);
  if (owner === "admin" && target.startsWith("apps/api/")) record("adminToApi", file, target);
  if (owner === "api" && target.startsWith("apps/web/")) record("apiToWeb", file, target);
  if (owner === "api" && target.startsWith("apps/admin-web/")) record("apiToAdmin", file, target);
  if (owner === "package" && target.startsWith("apps/")) record("packagesToApps", file, target);

  // 실험 앱은 다른 앱 소스를 import하지 않고, 제품 앱도 실험 앱 소스를 import하지 않는다.
  for (const entry of LAB_PREFIX_ENTRIES) {
    if (owner === entry.lab && target.startsWith("apps/") && !target.startsWith(entry.dirPrefix)) {
      record(entry.countKey, file, target);
    }
  }
  if (PRODUCT_APP_SET.has(owner) && LAB_PREFIX_ENTRIES.some((entry) => target.startsWith(entry.dirPrefix))) {
    record("appsToLabs", file, target);
  }
}

function checkDomainBoundaries(file, target) {
  for (const cfg of WEB_AND_ADMIN_APPS) {
    if (file.startsWith(cfg.sharedPrefix) && target.startsWith(cfg.domainsPrefix)) {
      record(cfg.sharedKey, file, target);
    }
    const sourceDomain = domainOfPrefix(file, cfg.domainsPrefix);
    const targetDomain = domainOfPrefix(target, cfg.domainsPrefix);
    if (sourceDomain && targetDomain && sourceDomain !== targetDomain) {
      if (!target.includes(`/domains/${targetDomain}/public`) && !target.includes("/integrations/")) {
        record(cfg.deepKey, file, target);
      }
    }
  }
}

function inspectFile(file, source) {
  const owner = applicationOwner(file);
  const isContracts = file.startsWith("packages/contracts/src/");
  const fileDir = path.posix.dirname(file);
  for (const referencedApp of crossApplicationTestReferences(file, owner, source)) {
    record("crossAppTestOutsideIntegration", file, `apps/${referencedApp}/src`);
  }
  for (const specifier of importsFrom(source)) {
    if (isContracts && CONTRACT_FORBIDDEN_IMPORT_PREFIXES.some((p) => specifier === p || specifier.startsWith(p))) {
      record("contractsForbiddenImport", file, specifier);
    }
    const target = normalizeTarget(fileDir, owner, specifier);
    if (!target) continue;
    checkCrossAppAndLabImports(file, owner, target);
    checkDomainBoundaries(file, target);
  }
}

const allFiles = SOURCE_ROOTS.flatMap(walk);
let nextFileIndex = 0;
await Promise.all(
  Array.from({ length: Math.min(READ_CONCURRENCY, allFiles.length) }, async () => {
    while (nextFileIndex < allFiles.length) {
      const file = allFiles[nextFileIndex];
      nextFileIndex += 1;
      inspectFile(file, await fsp.readFile(path.join(ROOT, file), "utf8"));
    }
  }),
);

const budgets = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
if (process.argv.includes("--write-baseline")) {
  for (const key of Object.keys(counts)) budgets[key] = counts[key];
  fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(budgets, null, 2)}\n`);
  console.log(`architecture boundary baseline written to ${path.relative(ROOT, CONFIG_PATH)}`);
  process.exit(0);
}

const failures = [];
for (const [key, value] of Object.entries(counts)) {
  const budget = budgets[key];
  const status = typeof budget === "number" ? `${value}/${budget}` : `${value}/observe`;
  console.log(`${key}: ${status}`);
  if (typeof budget === "number" && value > budget) {
    failures.push(`${key} increased to ${value} (budget ${budget})`);
    for (const example of examples.get(key)) console.error(`  ${example}`);
  }
}

if (failures.length > 0) {
  console.error(`architecture boundary validation failed: ${failures.length} ratchet(s) exceeded`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}

console.log("architecture boundary validation passed");