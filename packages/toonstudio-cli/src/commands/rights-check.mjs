/**
 * `toonstudio rights-check` — Rights BOM 상업 연재 출고 권리 검증기.
 *
 * 종료 코드:
 *   0: 상업 출고 차단 에셋 없음 (CC0 / 상업 허용 / 출처 표기 조건)
 *   2: 상업 출고 차단 에셋(CC-BY-NC, 비상업, GPL, 미확인 라이선스 등) 발견
 *   1: rights-bom.json 누락 또는 파싱 오류
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

export const RIGHTS_CHECK_HELP = `사용법:
  toonstudio rights-check [프로젝트-디렉터리] [--json]

설명:
  rights-bom.json(및 assets/ 메타데이터)을 검사해 상업 연재 출고 가능 여부를 판정합니다.

종료 코드:
  0  모든 에셋 상업 출고 가능 (출처 표기 권고 포함)
  2  비상업·미확인 등 상업 출고 차단 에셋 발견
  1  rights-bom.json 없음 또는 형식 오류

옵션:
  --json       기계 판독용 JSON 출력
  -h, --help   이 도움말 표시
`;

const CC0_LICENSES = new Set(["cc0", "cc0-1.0", "public-domain", "pd", "unlicense", "wtfpl"]);
const COMMERCIAL_CLEARED_LICENSES = new Set([
  "commercial-cleared",
  "commercial",
  "commercial-safe",
  "commercial-license",
  "own-original",
  "original",
  "mit",
  "apache-2.0",
  "bsd-2-clause",
  "bsd-3-clause",
  "isc",
  "ofl-1.0",
  "sil-ofl-1.1",
]);
const ATTRIBUTION_LICENSES = new Set([
  "attribution-required",
  "cc-by",
  "cc-by-3.0",
  "cc-by-4.0",
  "cc-by-sa",
  "cc-by-sa-4.0",
]);

/**
 * 개별 에셋 라이선스를 상업 출고 등급으로 분류한다.
 * @param {string | undefined | null} rawLicense
 * @param {boolean | undefined} commercialAllowed
 */
export function classifyLicense(rawLicense, commercialAllowed) {
  const normalized = String(rawLicense ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/gu, "-");

  if (commercialAllowed === false) {
    return {
      bucket: "blocked-non-commercial",
      commercialOk: false,
      requiresAttribution: false,
      reasonKo: "commercialAllowed가 false로 명시되어 상업 출고가 차단되었습니다.",
    };
  }

  if (!normalized || normalized === "unknown" || normalized === "none" || normalized === "unverified") {
    return {
      bucket: "blocked-non-commercial",
      commercialOk: false,
      requiresAttribution: false,
      reasonKo: "라이선스가 비어 있거나 확인되지 않아 상업 출고가 차단되었습니다.",
    };
  }

  if (
    normalized.includes("non-commercial")
    || normalized.includes("noncommercial")
    || normalized.includes("-nc")
    || normalized === "nc"
    || normalized === "blocked-non-commercial"
    || normalized.includes("editorial-only")
    || normalized.includes("personal-only")
    || normalized.startsWith("gpl")
    || normalized.startsWith("agpl")
  ) {
    return {
      bucket: "blocked-non-commercial",
      commercialOk: false,
      requiresAttribution: false,
      reasonKo: `비상업 또는 카피레프트 제한 라이선스(${rawLicense})는 상업 연재 출고 전 대체가 필요합니다.`,
    };
  }

  if (CC0_LICENSES.has(normalized)) {
    return {
      bucket: "cc0",
      commercialOk: true,
      requiresAttribution: false,
      reasonKo: "CC0 / 퍼블릭 도메인 — 별도 표기 없이 상업 연재 가능",
    };
  }

  if (COMMERCIAL_CLEARED_LICENSES.has(normalized)) {
    return {
      bucket: "commercial-cleared",
      commercialOk: true,
      requiresAttribution: false,
      reasonKo: "상업 이용 확인 완료",
    };
  }

  if (ATTRIBUTION_LICENSES.has(normalized)) {
    return {
      bucket: "attribution-required",
      commercialOk: true,
      requiresAttribution: true,
      reasonKo: "상업 이용 가능하나 크레딧·출처 표기가 필요합니다.",
    };
  }

  return {
    bucket: "blocked-non-commercial",
    commercialOk: false,
    requiresAttribution: false,
    reasonKo: `미등록 라이선스(${rawLicense}) — 상업 이용 가능 여부를 확인한 뒤 허용 코드로 갱신하세요.`,
  };
}

function collectExtraAssetMetadata(projectDir) {
  const assetsDir = join(projectDir, "assets");
  if (!existsSync(assetsDir) || !statSync(assetsDir).isDirectory()) return [];

  const discovered = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && (entry.name.endsWith(".rights.json") || entry.name.endsWith(".meta.json"))) {
        try {
          const parsed = JSON.parse(readFileSync(fullPath, "utf8"));
          const items = Array.isArray(parsed) ? parsed : (parsed.assets ?? [parsed]);
          for (const item of items) {
            if (!item || typeof item !== "object") continue;
            discovered.push({
              ...item,
              metadataFile: relative(projectDir, fullPath).replaceAll("\\", "/"),
            });
          }
        } catch {
          discovered.push({
            id: relative(projectDir, fullPath).replaceAll("\\", "/"),
            label: entry.name,
            license: "unknown",
            notes: "메타데이터 JSON 파싱 실패",
            metadataFile: relative(projectDir, fullPath).replaceAll("\\", "/"),
          });
        }
      }
    }
  };
  walk(assetsDir);
  return discovered;
}

/**
 * 프로젝트 디렉터리(또는 rights-bom.json 파일)의 상업 권리 원장을 검증한다.
 * @param {{ projectDir?: string; cwd?: string }} options
 */
export function evaluateRightsBom(options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const resolvedTarget = resolve(cwd, options.projectDir ?? ".");
  if (!existsSync(resolvedTarget)) {
    return {
      ok: false,
      exitCode: 1,
      error: `대상 경로를 찾을 수 없습니다: ${resolvedTarget}`,
    };
  }

  const isFile = statSync(resolvedTarget).isFile();
  const projectDir = isFile ? resolve(resolvedTarget, "..") : resolvedTarget;
  const bomPath = isFile ? resolvedTarget : join(projectDir, "rights-bom.json");

  if (!existsSync(bomPath)) {
    return {
      ok: false,
      exitCode: 1,
      projectDir,
      bomPath,
      error: `rights-bom.json 파일을 찾을 수 없습니다: ${bomPath} (먼저 \`toonstudio init\`으로 프로젝트를 초기화하거나 rights-bom.json을 작성하세요.)`,
    };
  }

  let parsedBom;
  try {
    parsedBom = JSON.parse(readFileSync(bomPath, "utf8"));
  } catch (error) {
    return {
      ok: false,
      exitCode: 1,
      projectDir,
      bomPath,
      error: `rights-bom.json 파싱 실패: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const rawAssets = Array.isArray(parsedBom)
    ? parsedBom
    : (parsedBom.assets ?? parsedBom.rightsBom ?? parsedBom.entries ?? []);

  if (!Array.isArray(rawAssets)) {
    return {
      ok: false,
      exitCode: 1,
      projectDir,
      bomPath,
      error: "rights-bom.json의 assets 항목은 배열이어야 합니다.",
    };
  }

  const extraAssets = isFile ? [] : collectExtraAssetMetadata(projectDir);
  const allAssets = [...rawAssets, ...extraAssets];

  const evaluated = allAssets.map((asset, index) => {
    const id = String(asset.id ?? asset.assetId ?? `asset-${index + 1}`);
    const label = String(asset.label ?? asset.assetLabel ?? asset.name ?? id);
    const license = asset.license ?? asset.licenseCode ?? "";
    const verdict = classifyLicense(license, asset.commercialAllowed);
    return {
      id,
      label,
      category: String(asset.category ?? "unspecified"),
      license: String(license || "unknown"),
      source: asset.source ? String(asset.source) : undefined,
      attributionText: asset.attribution ?? asset.credit ?? undefined,
      metadataFile: asset.metadataFile,
      ...verdict,
    };
  });

  const counts = {
    total: evaluated.length,
    cc0: evaluated.filter((item) => item.bucket === "cc0").length,
    commercialCleared: evaluated.filter((item) => item.bucket === "commercial-cleared").length,
    attributionRequired: evaluated.filter((item) => item.bucket === "attribution-required").length,
    blocked: evaluated.filter((item) => item.bucket === "blocked-non-commercial").length,
  };

  const blockedAssets = evaluated.filter((item) => item.bucket === "blocked-non-commercial");
  const attributionAssets = evaluated.filter((item) => item.bucket === "attribution-required");
  const cleared = counts.blocked === 0;

  return {
    ok: cleared,
    exitCode: cleared ? 0 : 2,
    projectDir,
    bomPath,
    counts,
    assets: evaluated,
    blockedAssets,
    attributionAssets,
    summaryKo: cleared
      ? counts.attributionRequired > 0
        ? `상업 출고 통과 (총 ${counts.total}건 · 출처 표기 필요 ${counts.attributionRequired}건)`
        : `상업 출고 통과 (총 ${counts.total}건 모두 클린)`
      : `상업 출고 차단: 제한·미확인 에셋 ${counts.blocked}건 발견`,
  };
}

/**
 * `toonstudio rights-check` CLI 핸들러.
 * @param {string[]} argv
 * @param {{ cwd?: string; stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export function runRightsCheckCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${RIGHTS_CHECK_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(RIGHTS_CHECK_HELP);
    return 0;
  }

  const result = evaluateRightsBom({
    cwd: io.cwd,
    projectDir: parsed.positionals[0] ?? ".",
  });

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    return result.exitCode;
  }

  if (result.error) {
    io.stderr(`오류: ${result.error}\n`);
    return result.exitCode;
  }

  const lines = [
    `Rights BOM 상업 출고 검증: ${result.summaryKo}`,
    `  기준 파일: ${result.bomPath}`,
    `  CC0: ${result.counts.cc0} · 상업 허용: ${result.counts.commercialCleared} · 출처 표기 필요: ${result.counts.attributionRequired} · 차단: ${result.counts.blocked}`,
  ];

  if (result.attributionAssets.length > 0) {
    lines.push("", "출처 표기 필요 항목:");
    for (const item of result.attributionAssets) {
      lines.push(`  ! [${item.license}] ${item.label} (${item.id})`);
    }
  }

  if (result.blockedAssets.length > 0) {
    lines.push("", "상업 출고 차단 항목:");
    for (const item of result.blockedAssets) {
      lines.push(`  ✗ [${item.license}] ${item.label} (${item.id}) — ${item.reasonKo}`);
    }
  }

  io.stdout(`${lines.join("\n")}\n`);
  return result.exitCode;
}
