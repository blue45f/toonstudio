/**
 * `toonstudio slice` — 플랫폼 규격 프리플라이트 & 컷 안전 분할 계획기.
 *
 * - 순수 Node Buffer 헤더 파서로 실제 PNG/JPEG/WebP 치수를 읽거나 JSON 매니페스트를 검증한다.
 * - 바이너리 이미지를 임의로 위조·수정하지 않고, 결정론적 분할 좌표·용량 예산·모바일 375px 가독성 경고를 산출한다.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { inspectImageFileHeader } from "../image-header.mjs";

const MB = 1024 * 1024;
const MOBILE_VIEWPORT_WIDTH_PX = 375;
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

export const PLATFORM_SPECS = Object.freeze({
  naver: Object.freeze({
    id: "naver",
    labelKo: "네이버 웹툰",
    allowedWidthsPx: [690, 800],
    recommendedWidthPx: 690,
    maxSliceHeightPx: 1280,
    maxSliceBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    allowedFormats: ["jpg", "jpeg", "png"],
    preferredFormat: "jpg",
  }),
  kakao: Object.freeze({
    id: "kakao",
    labelKo: "카카오페이지·카카오웹툰",
    allowedWidthsPx: [720],
    recommendedWidthPx: 720,
    maxSliceHeightPx: 1280,
    maxSliceBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    allowedFormats: ["jpg", "jpeg", "png"],
    preferredFormat: "jpg",
  }),
  global: Object.freeze({
    id: "global",
    labelKo: "WEBTOON Global",
    allowedWidthsPx: [800],
    recommendedWidthPx: 800,
    maxSliceHeightPx: 1280,
    maxSliceBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    allowedFormats: ["jpg", "jpeg", "png"],
    preferredFormat: "jpg",
  }),
  ridi: Object.freeze({
    id: "ridi",
    labelKo: "리디(RIDI)",
    allowedWidthsPx: [720],
    recommendedWidthPx: 720,
    maxSliceHeightPx: 1280,
    maxSliceBytes: 2 * MB,
    maxEpisodeBytes: 20 * MB,
    allowedFormats: ["jpg", "jpeg", "png"],
    preferredFormat: "jpg",
  }),
});

export const SLICE_HELP = `사용법:
  toonstudio slice <이미지-또는-폴더-또는-매니페스트> --platform naver|kakao|global|ridi [--dry-run] [--json]

설명:
  네이버·카카오·글로벌·리디 웹툰 규격 대비 가로/세로/용량 예산과
  컷 안전 분할 계획, 모바일 375px 가독성 경고를 계산합니다.
  실제 PNG/JPEG/WebP 파일 헤더에서 치수를 직접 읽으며 원본 파일을 변조하지 않습니다.

옵션:
  --platform <플랫폼>  naver | kakao | global | ridi (필수)
  --dry-run            분할 계획만 출력(파일 쓰기 없음)
  --json               기계 판독용 JSON 출력
  -h, --help           이 도움말 표시
`;

/**
 * 컷 안전 분할 좌표 계획을 결정론적으로 산출한다.
 * @param {{ height: number; maxSliceHeight: number; totalBytes: number; safeCutYs?: number[] }} params
 */
export function planCutSafeSlices({ height, maxSliceHeight, totalBytes, safeCutYs = [] }) {
  const normalizedCuts = [...new Set(
    safeCutYs
      .filter((value) => Number.isFinite(value) && value > 0 && value < height)
      .map((value) => Math.round(value)),
  )].sort((a, b) => a - b);

  if (height <= maxSliceHeight) {
    return {
      needsSlicing: false,
      sliceCount: 1,
      slices: [
        {
          index: 0,
          startY: 0,
          endY: height,
          height,
          estimatedBytes: totalBytes,
          alignedToSafeCut: true,
        },
      ],
    };
  }

  const slices = [];
  let startY = 0;
  const minPreferredSpan = Math.floor(maxSliceHeight * 0.45);

  while (startY < height) {
    const hardLimitY = Math.min(height, startY + maxSliceHeight);
    let endY = hardLimitY;
    let alignedToSafeCut = hardLimitY === height;

    if (hardLimitY < height && normalizedCuts.length > 0) {
      const candidates = normalizedCuts.filter((cutY) => cutY > startY && cutY <= hardLimitY);
      const preferred = candidates.filter((cutY) => cutY - startY >= minPreferredSpan);
      const chosen = preferred.at(-1) ?? candidates.at(-1);
      if (chosen !== undefined) {
        endY = chosen;
        alignedToSafeCut = true;
      }
    }

    const sliceHeight = endY - startY;
    const estimatedBytes = height > 0 ? Math.round((totalBytes * sliceHeight) / height) : 0;
    slices.push({
      index: slices.length,
      startY,
      endY,
      height: sliceHeight,
      estimatedBytes,
      alignedToSafeCut,
    });
    startY = endY;
  }

  return {
    needsSlicing: true,
    sliceCount: slices.length,
    slices,
  };
}

function normalizeFormat(rawFormat, fileName) {
  const value = String(rawFormat || extname(fileName).replace(/^\./u, "")).toLowerCase();
  if (value === "jpeg") return "jpg";
  return value || "unknown";
}

function loadInputsFromPath(targetPath) {
  const stats = statSync(targetPath);

  if (stats.isFile()) {
    const ext = extname(targetPath).toLowerCase();
    if (ext === ".json") {
      const raw = JSON.parse(readFileSync(targetPath, "utf8"));
      const rawEntries = Array.isArray(raw)
        ? raw
        : (raw.images ?? raw.files ?? raw.pages ?? []);
      const manifestDir = resolve(targetPath, "..");
      return rawEntries.map((entry, idx) => {
        const label = entry.fileName ?? entry.path ?? entry.name ?? `page-${idx + 1}`;
        const maybeDiskPath = entry.path ? resolve(manifestDir, entry.path) : null;
        const header =
          (!entry.width || !entry.height) && maybeDiskPath && existsSync(maybeDiskPath)
            ? inspectImageFileHeader(maybeDiskPath)
            : null;
        return {
          fileName: label,
          width: Number(entry.width ?? entry.widthPx ?? header?.width ?? 0),
          height: Number(entry.height ?? entry.heightPx ?? header?.height ?? 0),
          bytes: Number(entry.bytes ?? entry.sizeBytes ?? header?.bytes ?? 0),
          format: normalizeFormat(entry.format ?? header?.format, label),
          safeCutYs: Array.isArray(entry.safeCutYs) ? entry.safeCutYs : [],
          source: "manifest",
          headerError: header && !header.ok ? header.error : null,
        };
      });
    }

    const header = inspectImageFileHeader(targetPath);
    return [
      {
        fileName: basename(targetPath),
        width: header.ok ? header.width : 0,
        height: header.ok ? header.height : 0,
        bytes: header.bytes,
        format: header.ok ? header.format : normalizeFormat("", targetPath),
        safeCutYs: [],
        source: "file-header",
        headerError: header.ok ? null : header.error,
      },
    ];
  }

  if (stats.isDirectory()) {
    const entries = readdirSync(targetPath, { withFileTypes: true })
      .filter((entry) => entry.isFile() && IMAGE_EXTENSIONS.has(extname(entry.name).toLowerCase()))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, "en"));

    if (entries.length > 0) {
      return entries.map((name) => {
        const fullPath = join(targetPath, name);
        const header = inspectImageFileHeader(fullPath);
        return {
          fileName: name,
          width: header.ok ? header.width : 0,
          height: header.ok ? header.height : 0,
          bytes: header.bytes,
          format: header.ok ? header.format : normalizeFormat("", name),
          safeCutYs: [],
          source: "file-header",
          headerError: header.ok ? null : header.error,
        };
      });
    }

    const episodeManifestPath = join(targetPath, "episode.json");
    if (existsSync(episodeManifestPath)) {
      return loadInputsFromPath(episodeManifestPath);
    }
    return [];
  }

  return [];
}

/**
 * 입력 파일·폴더·매니페스트를 지정 플랫폼 규격으로 검증하고 분할 계획을 계산한다.
 * @param {{ inputPath: string; platform: string; dryRun?: boolean; cwd?: string }} options
 */
export function analyzeSliceInput(options) {
  const platformKey = String(options.platform ?? "").toLowerCase();
  const spec = PLATFORM_SPECS[platformKey];
  if (!spec) {
    return {
      ok: false,
      exitCode: 2,
      error: `지원하지 않는 플랫폼입니다: ${options.platform || "(미지정)"} (허용: ${Object.keys(PLATFORM_SPECS).join(", ")})`,
    };
  }

  const cwd = options.cwd ?? process.cwd();
  const resolvedInput = resolve(cwd, options.inputPath);
  if (!existsSync(resolvedInput)) {
    return {
      ok: false,
      exitCode: 1,
      error: `입력 경로를 찾을 수 없습니다: ${resolvedInput}`,
    };
  }

  let items;
  try {
    items = loadInputsFromPath(resolvedInput);
  } catch (error) {
    return {
      ok: false,
      exitCode: 1,
      error: `입력을 읽는 중 오류가 발생했습니다: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (items.length === 0) {
    return {
      ok: false,
      exitCode: 1,
      error: `검사할 PNG/JPEG/WebP 이미지나 매니페스트 항목이 없습니다: ${resolvedInput}`,
    };
  }

  const files = [];
  const blockingIssues = [];
  const warnings = [];
  let totalBytes = 0;
  let totalPlannedSlices = 0;

  for (const item of items) {
    const fileBlocking = [];
    const fileWarnings = [];
    totalBytes += item.bytes;

    if (item.headerError || item.width <= 0 || item.height <= 0) {
      fileBlocking.push({
        code: "INVALID_IMAGE_HEADER",
        message: item.headerError ?? `${item.fileName}: 유효한 가로·세로(px) 치수가 없습니다.`,
      });
    }

    if (item.width > 0 && !spec.allowedWidthsPx.includes(item.width)) {
      fileBlocking.push({
        code: "WIDTH_MISMATCH",
        message: `${item.fileName}: 가로 ${item.width}px는 ${spec.labelKo} 허용 폭(${spec.allowedWidthsPx.join("/")}px)과 다릅니다.`,
      });
    }

    if (!spec.allowedFormats.includes(item.format)) {
      fileBlocking.push({
        code: "UNSUPPORTED_FORMAT",
        message: `${item.fileName}: ${item.format.toUpperCase()} 형식은 ${spec.labelKo} 권장 업로드 형식(${spec.allowedFormats.join("/").toUpperCase()})이 아닙니다.`,
      });
    } else if (spec.id === "global" && item.format === "png") {
      fileWarnings.push({
        code: "PREFER_JPEG_FOR_GLOBAL",
        message: `${item.fileName}: WEBTOON Global은 장당 2MB 예산 유지를 위해 JPEG(sRGB) 업로드를 권장합니다.`,
      });
    }

    const plan = item.height > 0
      ? planCutSafeSlices({
          height: item.height,
          maxSliceHeight: spec.maxSliceHeightPx,
          totalBytes: item.bytes,
          safeCutYs: item.safeCutYs,
        })
      : { needsSlicing: false, sliceCount: 0, slices: [] };

    totalPlannedSlices += plan.sliceCount;

    if (plan.needsSlicing) {
      fileWarnings.push({
        code: "NEEDS_VERTICAL_SLICING",
        message: `${item.fileName}: 세로 ${item.height}px가 기준(${spec.maxSliceHeightPx}px)을 넘어 ${plan.sliceCount}장으로 분할해야 합니다.`,
      });
      if (item.safeCutYs.length === 0) {
        fileWarnings.push({
          code: "FIXED_HEIGHT_SPLIT_ADVISORY",
          message: `${item.fileName}: 컷 여백 좌표(safeCutYs)가 없어 ${spec.maxSliceHeightPx}px 고정 분할로 계획했습니다. 말풍선 경계를 스튜디오에서 확인하세요.`,
        });
      }
    }

    const oversizedSlices = plan.slices.filter((slice) => slice.estimatedBytes > spec.maxSliceBytes);
    if (oversizedSlices.length > 0) {
      fileBlocking.push({
        code: "SLICE_SIZE_OVER_BUDGET",
        message: `${item.fileName}: 예상 분할 파일 용량이 장당 상한(${(spec.maxSliceBytes / MB).toFixed(1)}MB)을 초과합니다.`,
      });
    } else if (item.bytes > spec.maxSliceBytes && !plan.needsSlicing) {
      fileBlocking.push({
        code: "FILE_SIZE_OVER_BUDGET",
        message: `${item.fileName}: 파일 크기(${(item.bytes / MB).toFixed(2)}MB)가 장당 상한(${(spec.maxSliceBytes / MB).toFixed(1)}MB)을 초과합니다.`,
      });
    }

    // Mobile 375px readability estimation
    const mobileScaleRatio = item.width > 0 ? Number((MOBILE_VIEWPORT_WIDTH_PX / item.width).toFixed(3)) : 0;
    const minRecommendedDialoguePx = mobileScaleRatio > 0 ? Math.ceil(12 / mobileScaleRatio) : 0;
    if (item.width > 1080) {
      fileWarnings.push({
        code: "MOBILE_375_READABILITY_RISK",
        message: `${item.fileName}: 모바일 375px 화면에서 ${(mobileScaleRatio * 100).toFixed(1)}%로 축소됩니다. 대사 폰트를 ${minRecommendedDialoguePx}px 이상으로 유지하세요.`,
      });
    } else if (item.width > 0 && item.width < 690) {
      fileWarnings.push({
        code: "MOBILE_375_UPSCALE_BLUR",
        message: `${item.fileName}: 가로 ${item.width}px는 고해상도 모바일(2x~3x DPR)에서 선화가 흐려질 수 있습니다.`,
      });
    }

    for (const issue of fileBlocking) blockingIssues.push({ fileName: item.fileName, ...issue });
    for (const warning of fileWarnings) warnings.push({ fileName: item.fileName, ...warning });

    files.push({
      fileName: item.fileName,
      source: item.source,
      format: item.format,
      widthPx: item.width,
      heightPx: item.height,
      bytes: item.bytes,
      mobileReadability: {
        viewportWidthPx: MOBILE_VIEWPORT_WIDTH_PX,
        scaleRatio: mobileScaleRatio,
        minRecommendedDialoguePx,
      },
      slicePlan: plan,
      blockingIssues: fileBlocking,
      warnings: fileWarnings,
    });
  }

  if (totalBytes > spec.maxEpisodeBytes) {
    blockingIssues.push({
      fileName: "(episode-total)",
      code: "EPISODE_SIZE_OVER_BUDGET",
      message: `회차 전체 용량(${(totalBytes / MB).toFixed(2)}MB)이 플랫폼 상한(${(spec.maxEpisodeBytes / MB).toFixed(1)}MB)을 초과합니다.`,
    });
  }

  const passed = blockingIssues.length === 0;
  return {
    ok: passed,
    exitCode: passed ? 0 : 1,
    mode: options.dryRun ? "dry-run" : "plan-only",
    binaryModified: false,
    platform: spec,
    inputPath: resolvedInput,
    summary: {
      inputFiles: files.length,
      totalPlannedSlices,
      totalBytes,
      blockingCount: blockingIssues.length,
      warningCount: warnings.length,
    },
    files,
    blockingIssues,
    warnings,
    note: "원본 이미지 바이너리는 수정하지 않았습니다. 실제 분할 파일 렌더링은 웹·데스크톱 스튜디오 내보내기에서 진행하세요.",
  };
}

/**
 * `toonstudio slice` CLI 핸들러.
 * @param {string[]} argv
 * @param {{ cwd?: string; stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export function runSliceCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        platform: { type: "string", short: "p" },
        "dry-run": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${SLICE_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(SLICE_HELP);
    return 0;
  }

  const inputPath = parsed.positionals[0];
  if (!inputPath) {
    io.stderr(`오류: 검사할 이미지, 폴더 또는 매니페스트 경로를 지정하세요.\n${SLICE_HELP}`);
    return 2;
  }

  if (!parsed.values.platform) {
    io.stderr(`오류: --platform 옵션이 필요합니다 (naver | kakao | global | ridi).\n${SLICE_HELP}`);
    return 2;
  }

  const result = analyzeSliceInput({
    cwd: io.cwd,
    inputPath,
    platform: parsed.values.platform,
    dryRun: parsed.values["dry-run"],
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
    `플랫폼 규격 분할 계획 [${result.platform.labelKo}] (${result.mode})`,
    `  허용 폭: ${result.platform.allowedWidthsPx.join("/")}px · 슬라이스 최대 높이: ${result.platform.maxSliceHeightPx}px · 장당 상한: ${(result.platform.maxSliceBytes / MB).toFixed(1)}MB`,
    `  입력 파일: ${result.summary.inputFiles}개 · 예상 분할 장수: ${result.summary.totalPlannedSlices}장 · 합계 용량: ${(result.summary.totalBytes / MB).toFixed(2)}MB`,
    "",
  ];

  for (const file of result.files) {
    lines.push(
      `  • ${file.fileName} (${file.widthPx}×${file.heightPx}px · ${file.format.toUpperCase()} · ${file.slicePlan.sliceCount}장 계획 · 모바일 375px 배율 ${(file.mobileReadability.scaleRatio * 100).toFixed(1)}%)`,
    );
    for (const slice of file.slicePlan.slices) {
      lines.push(
        `      - 슬라이스 #${slice.index + 1}: y=${slice.startY}..${slice.endY} (${slice.height}px, 예상 ${(slice.estimatedBytes / 1024).toFixed(1)}KB${slice.alignedToSafeCut ? ", 컷 안전" : ""})`,
      );
    }
  }

  if (result.warnings.length > 0) {
    lines.push("", `경고 (${result.warnings.length}건):`);
    for (const warning of result.warnings) lines.push(`  ! ${warning.message}`);
  }

  if (result.blockingIssues.length > 0) {
    lines.push("", `차단 항목 (${result.blockingIssues.length}건):`);
    for (const issue of result.blockingIssues) lines.push(`  ✗ ${issue.message}`);
  } else {
    lines.push("", "결과: 규격 프리플라이트 통과");
  }

  io.stdout(`${lines.join("\n")}\n`);
  return result.exitCode;
}
