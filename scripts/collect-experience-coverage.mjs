#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

import { collectDeclaredAuditRoutes, expandAuditRouteInventory } from "./lib/sitewide-audit-route-inventory.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const modules = new Map();
function unwrap(node) {
  while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))) node = node.expression;
  if (node && ts.isCallExpression(node) && node.expression.getText() === "Object.freeze") return unwrap(node.arguments[0]);
  return node;
}
function property(node, name) {
  return node?.properties?.find((entry) => ts.isPropertyAssignment(entry) && entry.name.getText().replace(/^["']|["']$/gu, "") === name)?.initializer;
}
function literal(node) { node = unwrap(node); return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null; }
async function load(filename) {
  if (!modules.has(filename)) {
    const text = await readFile(path.join(root, filename), "utf8");
    const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
    const variables = new Map();
    for (const statement of source.statements) if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer) variables.set(declaration.name.text, declaration.initializer);
    }
    modules.set(filename, { filename, text, source, variables });
  }
  return modules.get(filename);
}
function value(node) {
  node = unwrap(node);
  if (!node) return null;
  const text = literal(node);
  if (text !== null) return text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(value);
  if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).map((entry) => [entry.name.getText().replace(/^["']|["']$/gu, ""), value(entry.initializer)]));
  return { expression: node.getText() };
}
function declaration(module, name) {
  const node = module.variables.get(name);
  if (!node) throw new Error(`${module.filename}: ${name} 정본 선언을 찾을 수 없습니다.`);
  return node;
}
function at(module, node) { return { source: module.filename, line: module.source.getLineAndCharacterOfPosition(node.getStart(module.source)).line + 1 }; }
function visit(node, callback) { callback(node); ts.forEachChild(node, (child) => visit(child, callback)); }
function counts(rows, key) {
  const result = {};
  for (const row of rows) { const name = row[key] ?? "unspecified"; result[name] = (result[name] ?? 0) + 1; }
  return result;
}
const declared = await collectDeclaredAuditRoutes(root);
const expanded = expandAuditRouteInventory(declared.records);
const governanceModule = await load("apps/web/src/app/routes/route-manifest.ts");
const governance = value(declaration(governanceModule, "appRoutes"));
const governanceByPath = new Map(governance.map((entry) => [entry.path, entry]));
const appEntries = [];
for (const record of declared.records.filter((entry) => entry.kind === "app-route")) {
  const module = await load(record.source);
  let node;
  visit(module.source, (candidate) => {
    if (at(module, candidate).line !== record.line) return;
    if (ts.isObjectLiteralExpression(candidate) && literal(property(candidate, "id")) === record.id) node = candidate;
    if (ts.isCallExpression(candidate) && candidate.expression.getText(module.source) === "route" && literal(candidate.arguments[0]) === record.id) node = candidate;
  });
  if (!node) throw new Error(`${record.source}:${record.line}: 라우트 요소를 다시 찾을 수 없습니다.`);
  const element = ts.isObjectLiteralExpression(node) ? property(node, "element") : node.arguments[2];
  const tags = [], targets = [];
  if (element) visit(element, (candidate) => {
    if (ts.isJsxSelfClosingElement(candidate) || ts.isJsxOpeningElement(candidate)) {
      tags.push(candidate.tagName.getText(module.source));
      for (const attribute of candidate.attributes.properties) if (ts.isJsxAttribute(attribute) && ["to", "pathname", "href"].includes(attribute.name.getText())) {
        const target = ts.isJsxExpression(attribute.initializer) ? attribute.initializer.expression : attribute.initializer;
        targets.push({ attribute: attribute.name.getText(), value: value(target) });
      }
    }
  });
  const meta = governanceByPath.get(record.pattern) ?? null;
  const explicitRedirect = tags.some((tag) => tag === "Navigate" || tag.includes("Redirect")) || meta?.tier === "redirect";
  appEntries.push({ ...record, element: element?.getText(module.source) ?? null, tags, redirectTargets: targets,
    routeKind: record.pattern.includes("*") ? "wildcard-owner" : explicitRedirect ? "explicit-redirect" : "page-registration",
    dynamic: record.pattern.includes(":"), governance: meta,
    authClassification: record.pattern.startsWith("/admin") ? "admin-role-required" : "not-inferred-from-route-registration",
  });
}
const explicitAliasPatterns = new Set([
  ...declared.records.filter((entry) => entry.kind.endsWith("-alias")).map((entry) => entry.pattern),
  ...appEntries.filter((entry) => entry.routeKind === "explicit-redirect").map((entry) => entry.pattern),
]);
const uniquePatterns = [...new Set(declared.records.map((entry) => entry.pattern))].sort().map((pattern) => {
  const records = declared.records.filter((entry) => entry.pattern === pattern);
  const contentInstance = records.every((entry) => entry.kind === "learning-content-id");
  return { pattern, kind: pattern.includes("*") ? "wildcard-owner" : explicitAliasPatterns.has(pattern) ? "declared-alias-or-redirect" : contentInstance ? "learning-content-instance" : "canonical-registration", dynamic: pattern.includes(":"), records };
});
const adminModule = await load("packages/contracts/src/admin-routes.ts");
const independentAdminModule = await load("apps/admin-web/src/domains/navigation/admin-route-manifest.ts");
const adminRoutes = value(declaration(adminModule, "ADMIN_ROUTES"));
const independentAdminReexported = independentAdminModule.text.includes("@toonstudio/contracts/admin-routes")
  && independentAdminModule.text.includes("ADMIN_ROUTES");
const independentAdminRoutes = independentAdminReexported
  ? adminRoutes
  : value(declaration(independentAdminModule, "ADMIN_ROUTES"));
const adminBuild = await load("apps/web/config/vite-admin-quality-entry.ts");
const documentEntries = [...adminBuild.variables].filter(([name, node]) => name.startsWith("ADMIN_") && name.endsWith("_BASE") && literal(node)).map(([name, node]) => ({ id: name, path: literal(node), ...at(adminBuild, node) }));
const adminApp = await load("apps/admin-web/src/app/shell/AdminApp.tsx");
const adminNavigation = new Map();
const addAdminNavigation = (target, node) => {
  if (target?.startsWith("/admin/")) adminNavigation.set(target, { href: target, pathname: new URL(target, "https://audit.invalid").pathname, query: new URL(target, "https://audit.invalid").search, auth: "server-verified-admin-identity-required", ...at(adminApp, node) });
};
visit(adminApp.source, (node) => {
  // 탐색 그룹 배열로 옮긴 정적 href도 실제 JSX 링크와 같은 권위로 읽는다.
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "navigationGroups" && node.initializer) {
    visit(node.initializer, (entry) => {
      if (ts.isObjectLiteralExpression(entry)) addAdminNavigation(literal(property(entry, "href")), entry);
    });
  }
  if (!(ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) || node.tagName.getText() !== "a") return;
  const href = node.attributes.properties.find((entry) => ts.isJsxAttribute(entry) && entry.name.getText() === "href");
  const target = literal(href?.initializer);
  addAdminNavigation(target, node);
});
const settings = await load("apps/web/src/domains/account/SettingsPageSubSections.tsx");
const settingTabs = value(declaration(settings, "SETTINGS_TABS"));
const settingHashes = value(declaration(settings, "SETTINGS_HASH_TABS"));
const relatedSettings = value(declaration(settings, "RELATED_SETTINGS"));
const settingsSearch = value(declaration(settings, "SETTINGS_SEARCH_SECTIONS"));
// 아래 모듈은 렌더러·저장소를 실행하지 않는 정적 명령 데이터 정본이다. tsx는 타입 제거만 맡는다.
const catalog = await import(pathToFileURL(path.join(root, "apps/web/src/domains/creator/studio-command-catalog.ts")));
const graph = await import(pathToFileURL(path.join(root, "apps/web/src/shared/architecture/studio-feature-graph.ts")));
const origins = catalog.STUDIO_COMMAND_CATALOG.flatMap((command) => command.origins.map((origin) => ({ commandId: command.id, ...origin })));
const commands = catalog.STUDIO_COMMAND_CATALOG.map((command) => ({
  ...command,
  sourceAuthority: "apps/web/src/domains/creator/studio-command-catalog.ts#STUDIO_COMMAND_CATALOG",
  originAuthorities: command.origins.map((origin) => ({ ...origin, authority: catalog.STUDIO_COMMAND_SOURCES[origin.source] })),
  staticCatalogCovered: true,
  runtimeAvailability: { status: "not-observed", enabled: null, reason: "실제 편집기 문서·선택 상태에서 메뉴와 검색 바인딩을 관측해야 합니다." },
  interaction: { status: "not-performed", outcomeEvidence: [] },
}));
const surfaceCounts = {};
for (const entry of catalog.STUDIO_COMMAND_INVENTORY) for (const surface of entry.surfaces) surfaceCounts[surface] = (surfaceCounts[surface] ?? 0) + 1;
const reachabilityAuthority = "scripts/verify-toonstudio-feature-reachability.mjs";
const reachabilityOutput = execFileSync(process.execPath, [path.join(root, reachabilityAuthority)], { cwd: root, encoding: "utf8" }).trim();
const reachabilityCounts = /passed \((\d+) required modules, (\d+) reachable source modules\)/u.exec(reachabilityOutput);
if (!reachabilityCounts) throw new Error("기존 feature reachability 검사의 결과 형식을 확인하세요. 성공 출력 없이 도달성 완료로 기록하지 않습니다.");
const report = {
  schemaVersion: 1, status: "current-source-inventory-not-functional-completion",
  sourceSha: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  sourceEvidence: await experienceAuditSource(root),
  countingContract: {
    canonical: "수집한 권위의 고유 등록 패턴에서 명시 alias/redirect, wildcard owner, 독립 학습콘텐츠 ID를 뺀 수. 내용이 같은 별개 화면은 자동 합치지 않는다.",
    dynamic: "콜론 매개변수가 있는 고유 등록 패턴. 생성된 visual-audit URL은 성공한 실데이터 상세 화면이 아니다.",
    authentication: "Admin 정본의 강제 gate만 소스로 확정한다. 나머지는 브라우저 관측 및 기능별 서버 계약이 필요하며 public으로 간주하지 않는다.",
    commands: "catalog ID, origin 관계, 표면 행은 서로 다른 단위다. wired/역사 메타나 import 도달성은 실제 행동 성공이 아니다.",
  },
  summary: {
    declaredRecords: declared.records.length, uniquePatterns: uniquePatterns.length,
    patternKinds: counts(uniquePatterns, "kind"), dynamicPatterns: uniquePatterns.filter((entry) => entry.dynamic).length,
    appRegistrations: appEntries.length, appKinds: counts(appEntries, "routeKind"), appDynamic: appEntries.filter((entry) => entry.dynamic).length,
    browserUrls: expanded.entries.length, placeholderUrls: expanded.entries.filter((entry) => entry.usesPlaceholder).length,
    publicNavigationDeclarations: governance.length, navigationTiers: counts(governance, "tier"), navigationGroups: counts(governance, "canonicalSurfaceId"),
    adminCanonical: adminRoutes.length, adminIndependentDocuments: documentEntries.length, adminNavigationStates: adminNavigation.size, adminQueryVariants: [...adminNavigation.values()].filter((entry) => entry.query).length,
    settingsTabs: settingTabs.length, settingsHashStates: Object.keys(settingHashes).length, settingsRelatedPages: relatedSettings.length, settingsSearchSections: settingsSearch.length,
    commands: commands.length, uniqueCommandIds: new Set(commands.map((command) => command.id)).size, commandCategories: counts(commands, "category"),
    commandOrigins: origins.length, originSources: counts(origins, "source"), historicalOriginStatuses: counts(origins, "status"),
    nativeRows: Object.fromEntries(Object.keys(catalog.STUDIO_COMMAND_SOURCES).map((source) => [source, catalog.catalogNativeIds(source).length])),
    commandSurfaceInventory: catalog.STUDIO_COMMAND_INVENTORY.length, surfaceCounts,
    declaredConflicts: catalog.COMMAND_CONFLICTS.length, declaredUncoveredRows: catalog.STUDIO_COMMAND_CATALOG_UNCOVERED.length,
    featureGraphNodes: graph.STUDIO_FEATURE_NODES.length, featureGraphEntryRoots: graph.STUDIO_FEATURE_ENTRY_ROOTS.length,
  },
  appEntries, patterns: uniquePatterns, routeInventory: expanded, navigation: governance,
  admin: { routes: adminRoutes, independentManifestMatches: JSON.stringify(adminRoutes) === JSON.stringify(independentAdminRoutes), documentEntries, navigationStates: [...adminNavigation.values()], webGate: "apps/web/src/domains/admin/router/AdminRouter.tsx#AdminRouter", independentGate: "apps/admin-web/src/app/shell/AdminAccess.tsx#loadAdminIdentity", existingWebRunnerGap: "독립 관리자 문서 조립은 apply:build이므로 Web Vite의 /admin/* 방문으로 별도 앱 본문을 검증할 수 없다." },
  settings: { tabs: settingTabs, hashes: settingHashes, relatedPages: relatedSettings, searchSections: settingsSearch },
  commands, commandSurfaceInventory: catalog.STUDIO_COMMAND_INVENTORY, declaredCommandConflicts: catalog.COMMAND_CONFLICTS,
  featureGraph: { nodes: graph.STUDIO_FEATURE_NODES, entryRoots: graph.STUDIO_FEATURE_ENTRY_ROOTS, integrity: graph.verifyFeatureGraphIntegrity() },
  featureImportReachability: { authority: reachabilityAuthority, requiredModules: Number(reachabilityCounts[1]), reachableSourceModules: Number(reachabilityCounts[2]), output: reachabilityOutput, scope: "정적 import 도달성만 검증하며 실제 기능 실행은 별도다." },
  evidenceLimits: ["guest/API503 시각 관측", "dynamic placeholder 실제자료 미검증", "로그인·권한·결제·게시·메일·동기화 서버 결과 미검증", "GPU/WASM/외부장치 실동작 별도", "직접URL방문은 클릭깊이·기능성공 증거가 아님"],
};
const outputIndex = process.argv.indexOf("--output");
if (outputIndex >= 0) {
  const output = path.resolve(process.argv[outputIndex + 1] || "");
  if (!process.argv[outputIndex + 1]) throw new Error("--output 다음에 감사 JSON 경로를 지정하세요.");
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
}
console.log(JSON.stringify({ sourceSha: report.sourceSha, sourceEvidence: report.sourceEvidence, summary: report.summary, adminManifestMatches: report.admin.independentManifestMatches, featureGraphIntegrity: report.featureGraph.integrity }, null, 2));
