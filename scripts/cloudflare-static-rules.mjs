import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const RESPONSE_POLICY_PATH = "config/http-response-headers.json";
const CLOUDFLARE_HEADERS_PATH = "apps/web/public/_headers";
const CLOUDFLARE_WORKER_PATH = "deploy/cloudflare-static/src/index.ts";
const CONTENT_SECURITY_POLICY_KEY = "Content-Security-Policy";
const WORKER_CSP_PATTERN = /("Content-Security-Policy":\s*)"[^"]*",/u;

function mapPattern(source) {
  if (source === "/(.*)") return "/*";
  return source.replaceAll("(.*)", "*");
}

function sourceRegExp(source) {
  const escaped = source.split("(.*)").map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  return new RegExp(`^${escaped.join(".*")}$`, "u");
}

/**
 * 정책 파일은 더 좁은 규칙이 같은 헤더를 덮어쓴다는 뜻으로 쓰지만(Vercel 의미), Cloudflare `_headers` 는 겹치는
 * 규칙의 값을 쉼표로 이어 붙인다. 그래서 `/assets/(.*)` 의 1년 immutable 과 매니페스트의 must-revalidate 가
 * 한 Cache-Control 에 함께 나갔다. 다른 규칙이 이미 붙인 헤더를 좁은 규칙이 다시 정하면 `! 이름` 으로 먼저 뗀다
 * (2026-10-23 미리보기 실측: 같은 블록에서 떼고 다시 쓰면 값 하나만 남고, 떼기만 하면 헤더가 아예 사라진다).
 */
function headersOverriddenByRule(responsePolicy, rule) {
  const samplePath = rule.source.replaceAll("(.*)", "sample");
  const overridden = new Set();
  for (const other of responsePolicy.headers ?? []) {
    if (other === rule || !other || typeof other.source !== "string" || !Array.isArray(other.headers)) continue;
    if (!sourceRegExp(other.source).test(samplePath)) continue;
    for (const header of other.headers) {
      if (rule.headers.some((own) => own?.key?.toLowerCase() === header?.key?.toLowerCase())) {
        overridden.add(header.key.toLowerCase());
      }
    }
  }
  return overridden;
}

export function renderCloudflareHeaders(responsePolicy) {
  const blocks = [
    `# Generated from ${RESPONSE_POLICY_PATH} by scripts/cloudflare-static-rules.mjs.`,
    "# Run `pnpm run generate:cloudflare-static-rules` after changing response headers.",
  ];
  for (const rule of responsePolicy.headers ?? []) {
    if (!rule || typeof rule.source !== "string" || !Array.isArray(rule.headers)) continue;
    blocks.push("", mapPattern(rule.source));
    const overridden = headersOverriddenByRule(responsePolicy, rule);
    for (const header of rule.headers) {
      if (typeof header?.key !== "string" || typeof header?.value !== "string") {
        throw new Error(`invalid response header rule for ${rule.source}`);
      }
      if (overridden.has(header.key.toLowerCase())) blocks.push(`  ! ${header.key}`);
      blocks.push(`  ${header.key}: ${header.value}`);
    }
  }
  return `${blocks.join("\n")}\n`;
}

function rootResponseHeader(responsePolicy, key) {
  const rootRule = responsePolicy.headers?.find((rule) => rule?.source === "/(.*)");
  const header = rootRule?.headers?.find((candidate) => candidate?.key === key);
  if (typeof header?.value !== "string" || header.value.trim() === "") {
    throw new Error(`${RESPONSE_POLICY_PATH} must define ${key} for /(.*)`);
  }
  return header.value;
}

function sha256Token(text) {
  return `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
}

/**
 * 공개 페이지가 주입하는 안전 Speculation Rules 문자열(`/studio/*` prefetch + `/catalog/*` prerender, `/studio/*` prerender 금지).
 * 앱의 `buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, CATALOG_PRERENDER_URLS)`
 * (apps/web/src/shared/lib/speculation-rules.ts)와 바이트까지 같아야 하며 시험이 일치를 고정한다.
 * script-src 에 해시가 하나라도 있으면 'inline-speculation-rules' 키워드는 무시되므로(2026-10-23 Chromium 156
 * 실측: 키워드만으로는 프리렌더 요청조차 나가지 않음) 규칙 해시로 허용한다.
 */
export const STUDIO_SPECULATION_RULES_JSON = JSON.stringify({
  prefetch: [
    {
      source: "document",
      where: {
        and: [
          { href_matches: ["/studio", "/studio/*"] },
          { not: { selector_matches: "[data-no-speculate]" } },
        ],
      },
      eagerness: "moderate",
    },
  ],
  prerender: [
    {
      source: "document",
      where: {
        and: [
          { href_matches: "/catalog/*" },
          { not: { selector_matches: "[data-no-speculate]" } },
        ],
      },
      eagerness: "moderate",
    },
  ],
});

export const STUDIO_PREFETCH_ONLY_SPECULATION_RULES_JSON = JSON.stringify({
  prefetch: [
    {
      source: "document",
      where: {
        and: [
          { href_matches: ["/studio", "/studio/*"] },
          { not: { selector_matches: "[data-no-speculate]" } },
        ],
      },
      eagerness: "moderate",
    },
  ],
});

export const ALLOWED_SPECULATION_RULES_JSONS = Object.freeze([
  STUDIO_SPECULATION_RULES_JSON,
  STUDIO_PREFETCH_ONLY_SPECULATION_RULES_JSON,
]);

// 낡은 해시를 제거하기 전에 원본을 검사한다. 필수 해시가 빠져도 두 출력은 서로 일치할 수 있다.
function inspectInlineScriptHashes(responsePolicy, root) {
  const ldJson = readFileSync(resolve(root, "apps/web/index.html"), "utf8")
    .match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/u);
  if (!ldJson) {
    throw new Error("apps/web/index.html JSON-LD data block is missing");
  }
  const keep = new Set([
    sha256Token(ldJson[1]),
    ...ALLOWED_SPECULATION_RULES_JSONS.map((json) => sha256Token(json)),
  ]);
  const policy = JSON.parse(JSON.stringify(responsePolicy));
  const rootRule = policy.headers?.find((rule) => rule?.source === "/(.*)");
  const csp = rootRule?.headers?.find((header) => header?.key === CONTENT_SECURITY_POLICY_KEY);
  if (typeof csp?.value !== "string" || csp.value.trim() === "") {
    throw new Error(`${RESPONSE_POLICY_PATH} must define ${CONTENT_SECURITY_POLICY_KEY} for /(.*)`);
  }
  const directives = csp.value.split(";").map((directive) => directive.trim());
  const sources = directives.filter((directive) => /^script-src(?:\s|$)/iu.test(directive));
  if (sources.length !== 1) {
    throw new Error(`${RESPONSE_POLICY_PATH}의 /(.*)에 script-src 지시문을 하나만 지정하세요.`);
  }
  const [scriptSrc] = sources;
  const original = scriptSrc.split(/\s+/u);
  const hashes = original.filter((token) => /^'sha(?:256|384|512)-/iu.test(token));
  const issues = [];
  if (hashes.length !== keep.size || [...keep].some((hash) => !hashes.includes(hash))) {
    issues.push(
      `${RESPONSE_POLICY_PATH}의 script-src에 JSON-LD와 /studio 프리렌더 해시를 각각 한 번만 지정하세요. `
      + `필요한 해시: ${[...keep].join(" ")}. 검토 후 pnpm run generate:cloudflare-static-rules를 실행하세요.`,
    );
  }
  const tokens = original.filter((token) => !hashes.includes(token) || keep.has(token));
  csp.value = directives
    .map((directive) => directive === scriptSrc ? tokens.join(" ") : directive)
    .join("; ");
  return { policy, issues };
}

// 기존 호출자는 허용되지 않은 해시만 제거한다. 새 해시는 자동으로 승인하지 않는다.
export function withInlineScriptHashes(responsePolicy, root = process.cwd()) {
  return inspectInlineScriptHashes(responsePolicy, root).policy;
}

export function renderCloudflareWorkerSecurityPolicy(source, responsePolicy) {
  const contentSecurityPolicy = rootResponseHeader(
    responsePolicy,
    CONTENT_SECURITY_POLICY_KEY,
  );
  if (!WORKER_CSP_PATTERN.test(source)) {
    throw new Error(
      `${CLOUDFLARE_WORKER_PATH} must expose COMMON_SECURITY_HEADERS.${CONTENT_SECURITY_POLICY_KEY}`,
    );
  }
  return source.replace(
    WORKER_CSP_PATTERN,
    (_match, prefix) => `${prefix}${JSON.stringify(contentSecurityPolicy)},`,
  );
}

export function loadResponseHeaderPolicy(root = process.cwd()) {
  const policy = JSON.parse(
    readFileSync(resolve(root, RESPONSE_POLICY_PATH), "utf8"),
  );
  if (policy?.version !== 1 || !Array.isArray(policy.headers)) {
    throw new Error(`${RESPONSE_POLICY_PATH} must contain version 1 header rules`);
  }
  return policy;
}

export function verifyCloudflareStaticRules(root = process.cwd()) {
  const { policy, issues } = inspectInlineScriptHashes(loadResponseHeaderPolicy(root), root);
  const expectedHeaders = renderCloudflareHeaders(policy);
  const actualHeaders = readFileSync(resolve(root, CLOUDFLARE_HEADERS_PATH), "utf8");
  const workerSource = readFileSync(resolve(root, CLOUDFLARE_WORKER_PATH), "utf8");
  const expectedWorkerSource = renderCloudflareWorkerSecurityPolicy(workerSource, policy);
  if (actualHeaders !== expectedHeaders) {
    issues.push(
      `${CLOUDFLARE_HEADERS_PATH} is stale; run pnpm run generate:cloudflare-static-rules`,
    );
  }
  if (workerSource !== expectedWorkerSource) {
    issues.push(
      `${CLOUDFLARE_WORKER_PATH} has a stale Content-Security-Policy; run pnpm run generate:cloudflare-static-rules`,
    );
  }

  return issues;
}

const invoked = process.argv[1]
  && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (invoked) {
  const root = process.cwd();
  const headersTarget = resolve(root, CLOUDFLARE_HEADERS_PATH);
  const workerTarget = resolve(root, CLOUDFLARE_WORKER_PATH);
  if (process.argv.includes("--check")) {
    const issues = verifyCloudflareStaticRules(root);
    if (issues.length > 0) {
      for (const issue of issues) console.error(issue);
      process.exit(1);
    }
    console.log("Cloudflare headers and edge worker match the provider-neutral response policy");
  } else {
    const { policy, issues } = inspectInlineScriptHashes(loadResponseHeaderPolicy(root), root);
    if (issues.length > 0) {
      for (const issue of issues) console.error(issue);
      process.exit(1);
    }
    const workerSource = readFileSync(workerTarget, "utf8");
    const renderedWorker = renderCloudflareWorkerSecurityPolicy(workerSource, policy);
    writeFileSync(headersTarget, renderCloudflareHeaders(policy));
    writeFileSync(workerTarget, renderedWorker);
    console.log(`wrote ${headersTarget}`);
    console.log(`updated ${workerTarget}`);
  }
}
