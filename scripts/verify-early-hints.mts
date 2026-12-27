#!/usr/bin/env tsx
/**
 * 경로별 `103 Early Hints`·교차 출처 격리(COOP/COEP) 계약 게이트.
 *
 * Cloudflare는 HTML 응답의 `Link: rel=preload` 헤더로 103을 만든다. 이 스크립트는 그 원천인 경로별 Link와
 * `/studio`·`/draw-app`의 `SharedArrayBuffer` 격리 헤더가 엣지 Worker·정적 `_headers`·
 * `config/http-response-headers.json` 세 곳에서 어긋나지 않는지 확인한다.
 *
 *   pnpm run verify:early-hints                          오프라인 계약(기본)
 *   pnpm run verify:early-hints -- --dist dist           빌드 산출물에 힌트 대상이 모두 있는지까지 확인
 *   pnpm run verify:early-hints -- --url https://www.toonstudio.cloud   배포 응답 실측
 *   옵션: --json 기계 판독 출력
 *
 * 종료 코드: 0 통과 / 1 계약 위반 / 2 사용법 오류.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  BUILD_GENERATED_EARLY_HINT_TARGETS,
  CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES,
  CROSS_ORIGIN_ISOLATION_HEADERS,
  MATERIALIZED_WASM_EARLY_HINT_TARGETS,
  MAX_ROUTE_SPECIFIC_EARLY_HINTS,
  ROUTE_EARLY_HINT_RULES,
  readEarlyHintTarget,
  resolveRouteEarlyHintLinks,
} from "../deploy/cloudflare-static/src/route-early-hints";
import { applyDocumentRouteHeaders } from "../deploy/cloudflare-static/src/static-navigation";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface EarlyHintsReport {
  readonly mode: "offline" | "live";
  readonly checkedRoutes: readonly string[];
  readonly violations: readonly string[];
}

function staticHeaderBlock(headersText: string, source: string): string {
  return headersText.split(/\r?\n(?=\S)/u).find((block) => block.split(/\r?\n/u)[0]?.trim() === source) ?? "";
}

function configHeaders(root: string, source: string): Map<string, string> {
  const policy = JSON.parse(readFileSync(path.join(root, "config/http-response-headers.json"), "utf8")) as {
    headers?: Array<{ source?: string; headers?: Array<{ key?: string; value?: string }> }>;
  };
  const rule = policy.headers?.find((candidate) => candidate.source === source);
  return new Map((rule?.headers ?? []).map((entry) => [String(entry.key).toLowerCase(), String(entry.value)]));
}

export function verifyEarlyHintsOffline(options: { readonly root?: string; readonly dist?: string } = {}): EarlyHintsReport {
  const root = options.root ?? DEFAULT_ROOT;
  const violations: string[] = [];
  const checkedRoutes: string[] = [];
  const staticHeaders = readFileSync(path.join(root, "apps/web/public/_headers"), "utf8");
  const generator = readFileSync(path.join(root, "scripts/build-static-catalog.ts"), "utf8");
  const wasmArtifacts = readFileSync(path.join(root, "config/studio-wasm-artifacts.json"), "utf8");

  for (const rule of ROUTE_EARLY_HINT_RULES) {
    checkedRoutes.push(rule.prefix);
    const links = resolveRouteEarlyHintLinks(rule.prefix);
    if (rule.links.length > MAX_ROUTE_SPECIFIC_EARLY_HINTS) {
      violations.push(`${rule.prefix}: 경로 전용 힌트 ${rule.links.length}개가 상한 ${MAX_ROUTE_SPECIFIC_EARLY_HINTS}개를 넘습니다.`);
    }
    const headers = new Headers();
    applyDocumentRouteHeaders(rule.exact ? rule.prefix : `${rule.prefix}/sample`, headers);
    for (const link of links) {
      const target = readEarlyHintTarget(link) ?? "";
      if (!/; rel=preload(?:;|$)/u.test(link)) violations.push(`${rule.prefix}: preload가 아닌 힌트 -> ${link}`);
      if (link.includes("as=fetch") && !/; crossorigin$/u.test(link)) {
        violations.push(`${rule.prefix}: as=fetch 힌트에 crossorigin이 없어 preload 캐시가 재사용되지 않습니다 -> ${target}`);
      }
      if (!headers.get("link")?.includes(`<${target}>`)) violations.push(`${rule.prefix}: 엣지 문서 응답 Link에 ${target}이 없습니다.`);
      const generated = BUILD_GENERATED_EARLY_HINT_TARGETS.includes(target);
      const materialized = MATERIALIZED_WASM_EARLY_HINT_TARGETS.includes(target);
      const base = options.dist ? path.resolve(root, options.dist) : path.join(root, "apps/web/public");
      if (generated && !options.dist) {
        if (!generator.includes(`"${target.replace(/^\/data\//u, "")}"`)) violations.push(`${rule.prefix}: 생성기 출력에 없는 힌트 대상 -> ${target}`);
      } else if (materialized && !options.dist) {
        if (!wasmArtifacts.includes(`"path": "apps/web/public${target}"`)) violations.push(`${rule.prefix}: WASM 매니페스트에 없는 힌트 대상 -> ${target}`);
      } else if (!existsSync(path.join(base, target))) {
        violations.push(`${rule.prefix}: 힌트 대상 파일이 없습니다(404 preload) -> ${path.relative(root, path.join(base, target))}`);
      }
    }
  }

  for (const prefix of CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES) {
    checkedRoutes.push(prefix);
    const headers = new Headers();
    applyDocumentRouteHeaders(prefix, headers);
    for (const [name, value] of Object.entries(CROSS_ORIGIN_ISOLATION_HEADERS)) {
      if (headers.get(name) !== value) violations.push(`${prefix}: 엣지 문서 응답 ${name}=${value} 누락`);
      for (const source of [prefix, `${prefix}/*`]) {
        const block = staticHeaderBlock(staticHeaders, source).toLowerCase();
        if (!block.includes(`${name}: ${value}`)) violations.push(`apps/web/public/_headers ${source}: ${name}: ${value} 누락`);
      }
      for (const source of [prefix, `${prefix}/(.*)`]) {
        if (configHeaders(root, source).get(name) !== value) violations.push(`config/http-response-headers.json ${source}: ${name}=${value} 누락`);
      }
    }
  }
  return { mode: "offline", checkedRoutes: [...new Set(checkedRoutes)], violations };
}

export async function verifyEarlyHintsLive(options: {
  readonly origin: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<EarlyHintsReport> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = new URL(options.origin).origin;
  const violations: string[] = [];
  const routes = [...ROUTE_EARLY_HINT_RULES.map((rule) => rule.prefix), ...CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES];
  const checkedRoutes = [...new Set(routes)];
  for (const route of checkedRoutes) {
    const response = await fetchImpl(`${origin}${route}`, {
      headers: { accept: "text/html", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
      redirect: "manual",
    });
    await response.body?.cancel();
    if (!response.ok) {
      violations.push(`${route}: HTTP ${response.status}`);
      continue;
    }
    const link = response.headers.get("link") ?? "";
    for (const expected of resolveRouteEarlyHintLinks(route)) {
      const target = readEarlyHintTarget(expected);
      if (target && !link.includes(`<${target}>`)) violations.push(`${route}: 배포 응답 Link에 ${target} 없음(103 Early Hints 미생성)`);
    }
    if (CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES.some((prefix) => prefix === route)) {
      for (const [name, value] of Object.entries(CROSS_ORIGIN_ISOLATION_HEADERS)) {
        if (response.headers.get(name) !== value) violations.push(`${route}: 배포 응답 ${name}=${response.headers.get(name) ?? "(없음)"} (기대 ${value})`);
      }
    }
  }
  return { mode: "live", checkedRoutes, violations };
}

function parseArguments(argv: readonly string[]): { url?: string; dist?: string; json: boolean } {
  const options: { url?: string; dist?: string; json: boolean } = { json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    const [flag, inline] = argument.split("=", 2) as [string, string | undefined];
    const value = () => inline ?? argv[++index] ?? "";
    if (flag === "--json") options.json = true;
    else if (flag === "--url") options.url = value();
    else if (flag === "--dist") options.dist = value();
    else if (flag === "--") continue;
    else throw new Error(`알 수 없는 인자: ${argument}`);
  }
  return options;
}

async function main(): Promise<number> {
  let options: ReturnType<typeof parseArguments>;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const report = options.url
    ? await verifyEarlyHintsLive({ origin: options.url })
    : verifyEarlyHintsOffline(options.dist ? { dist: options.dist } : {});
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.violations.length === 0) {
    console.log(`Early Hints·COOP/COEP 계약 통과 (${report.mode}, 경로 ${report.checkedRoutes.length}개)`);
  } else {
    console.error(`Early Hints·COOP/COEP 계약 위반 ${report.violations.length}건 (${report.mode}):`);
    for (const violation of report.violations) console.error(`  - ${violation}`);
  }
  return report.violations.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
