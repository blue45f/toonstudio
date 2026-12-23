/**
 * 외부 연재처 납품 규격 검사 — 플랫폼별 규격·크레딧·다국어 묶음의 기준 검사.
 *
 * 기존 `studio-export-presets`는 이미지 1장(폭·포맷·높이·용량)만 검증하고,
 * `studio-global-distribution-engine`의 W47(권역 플랫폼 규격)은 호출자가
 * `platformSpecMatched: boolean`을 직접 넣어 주는 형태라 실제 규격 판정이 없었다.
 * 이 모듈이 그 공백을 메운다 — 회차 단위로 이미지 목록·컷 수·색상 모드·DPI·
 * 여백·크레딧·메타데이터·다국어 파일을 한 번에 검사해 통과/차단 항목을 보고한다.
 *
 * 심각도 정책(문서화):
 * - 오류(차단): 플랫폼이 거부하는 항목 — 허용되지 않은 포맷, 장별/회차 용량 초과,
 *   CMYK 색상 모드, 이미지 0장, 제목·회차 표기 누락, 크레딧 없음/저자 크레딧 없음,
 *   선언한 로케일의 대사 TXT·현지 제목 누락.
 * - 경고: 권장 기준 미달 — 이미지 높이·폭 권장치, 권장 DPI 미달, 컷 수 연기준 초과,
 *   컷 간격 범위 이탈, 흑백 원고, 원작/작화 중 한쪽만 있는 크레딧.
 *
 * 규격 값은 각 플랫폼 업로드·공모전 가이드의 일반 기준값이다. 플랫폼 가이드는
 * 바뀌므로 값은 주기적으로 다시 확인해야 하며, 이 모듈은 값을 고정하지 않고
 * `PLATFORM_DELIVERY_SPECS` 한 곳에 모아 둔다. 전부 순수·결정적이라 node
 * 단위 테스트가 가능하다. 사용자 노출 문자열은 한글.
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  findExportPreset,
  validateExport,
  type ExportPreset,
} from "./studio-export-presets";
import {
  formatStudioByteSize,
  planStudioEpisodeByteBudget,
  type StudioEpisodeByteBudget,
} from "./studio-episode-byte-budget";
import type { ExportFormat } from "./studio-export-slice-helpers";

/** 연재처 납품 검사가 다루는 색상 모드. */
export type PlatformDeliveryColorMode = "rgb" | "grayscale" | "cmyk";

/** 납품 묶음에 들어가는 크레딧 1건. 역할은 원작/작화/채색/레터링/각색/번역 등 자유 표기. */
export interface PlatformDeliveryCredit {
  readonly role: string;
  readonly name: string;
}

/** 다국어 묶음에 들어가는 로케일 1건. */
export interface PlatformDeliveryLocale {
  /** 로케일 코드(예: "ko-KR", "en-US"). 글로벌 배급 엔진의 로케일 코드와 같은 표기. */
  readonly locale: string;
  /** 현지 제목. 비어 있으면 해당 로케일 묶음은 제목 누락 오류. */
  readonly title: string;
  /** 해당 로케일의 대사 TXT 포함 여부. */
  readonly dialogueTxtIncluded: boolean;
}

/** 납품 검사에 들어가는 이미지 1장. */
export interface PlatformDeliveryImageInput {
  readonly fileName: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly format: ExportFormat;
  /** 실제 저장 바이트. 없으면 용량 검사는 건너뛴다. */
  readonly bytes?: number;
  /** 실제 DPI. 없으면 DPI 검사는 건너뛴다. */
  readonly dpi?: number;
  /** 색상 모드. 없으면 색상 검사는 건너뛴다. */
  readonly colorMode?: PlatformDeliveryColorMode;
}

export interface PlatformDeliveryCheckInput {
  /** 프리셋 id(예: "naver-challenge"). 연재처 프리셋 4종만 납품 검사 대상이다. */
  readonly presetId: string;
  readonly seriesTitle: string;
  readonly episodeLabel: string;
  readonly images: readonly PlatformDeliveryImageInput[];
  /** 회차 컷 수. 없으면 컷 수 검사는 건너뛴다. */
  readonly cutCount?: number;
  /** 컷 간격(px). 없으면 간격 검사는 건너뛴다. */
  readonly gutterPx?: number;
  readonly credits: readonly PlatformDeliveryCredit[];
  /** 다국어 묶음 로케일. 없으면 다국어 검사는 건너뛴다. */
  readonly locales?: readonly PlatformDeliveryLocale[];
}

/** 플랫폼 납품 규격(프리셋 1개에 대한 납품 단위 규칙). */
export interface PlatformDeliverySpec {
  readonly presetId: string;
  readonly platformLabel: string;
  /** 권장 DPI. 미달이면 경고(권장 기준이라 차단하지 않는다). */
  readonly recommendedDpi: number;
  /** 허용 색상 모드. CMYK는 연재용이 아니라 오류. */
  readonly allowedColorModes: readonly PlatformDeliveryColorMode[];
  /** 반드시 있어야 하는 크레딧 역할. 원작/작화 중 하나라도 없으면 경고, 둘 다 없으면 오류. */
  readonly requiredCreditRoles: readonly string[];
}

/** 컷 수 연기준(일반 기준값). 회차당 컷이 이 수를 넘으면 경고한다. */
export const PLATFORM_DELIVERY_MAX_CUT_COUNT = 100;
/** 컷 간격 허용 범위(px). 글로벌 배급 엔진 W40의 로케일 레이아웃 검증과 같은 범위. */
export const PLATFORM_DELIVERY_GUTTER_PX_RANGE = { min: 24, max: 240 } as const;

/**
 * 외부 연재처 납품 규격. 폭·포맷·높이·용량 기준은 `EXPORT_PRESETS`에 이미 있고
 * 여기서는 납품 단위에서만 필요한 권장 DPI·색상 모드·필수 크레딧을 덧붙인다.
 * 인스타그램·원본 프리셋은 연재처가 아니라 납품 검사 대상이 아니다.
 */
export const PLATFORM_DELIVERY_SPECS: readonly PlatformDeliverySpec[] = Object.freeze([
  {
    presetId: "naver-challenge",
    platformLabel: "네이버 도전만화",
    recommendedDpi: 72,
    allowedColorModes: ["rgb", "grayscale"],
    requiredCreditRoles: ["원작", "작화"],
  },
  {
    presetId: "webtoon-canvas",
    platformLabel: "웹툰 캔버스",
    recommendedDpi: 72,
    allowedColorModes: ["rgb", "grayscale"],
    requiredCreditRoles: ["원작", "작화"],
  },
  {
    presetId: "lezhin",
    platformLabel: "레진코믹스",
    recommendedDpi: 300,
    allowedColorModes: ["rgb", "grayscale"],
    requiredCreditRoles: ["원작", "작화"],
  },
  {
    presetId: "kakaopage",
    platformLabel: "카카오페이지",
    recommendedDpi: 72,
    allowedColorModes: ["rgb", "grayscale"],
    requiredCreditRoles: ["원작", "작화"],
  },
]);

export function findPlatformDeliverySpec(
  presetId: string,
): PlatformDeliverySpec | undefined {
  return PLATFORM_DELIVERY_SPECS.find((spec) => spec.presetId === presetId);
}

export type PlatformDeliveryIssueCode =
  | "PRESET_NOT_FOUND"
  | "PRESET_NOT_DELIVERY_PLATFORM"
  | "IMAGE_COUNT_INVALID"
  | "FORMAT_NOT_ALLOWED"
  | "FILE_BYTES_OVER"
  | "EPISODE_BYTES_OVER"
  | "IMAGE_HEIGHT_OVER"
  | "WIDTH_MISMATCH"
  | "DPI_BELOW_RECOMMENDED"
  | "COLOR_MODE_CMYK"
  | "COLOR_MODE_GRAYSCALE"
  | "CUT_COUNT_OVER"
  | "GUTTER_OUT_OF_RANGE"
  | "TITLE_MISSING"
  | "EPISODE_LABEL_MISSING"
  | "CREDITS_EMPTY"
  | "CREDITS_AUTHOR_MISSING"
  | "CREDITS_ROLE_PARTIAL"
  | "LOCALE_DIALOGUE_MISSING"
  | "LOCALE_TITLE_MISSING";

export type PlatformDeliveryIssueSeverity = "error" | "warning";

export interface PlatformDeliveryIssue {
  readonly code: PlatformDeliveryIssueCode;
  readonly severity: PlatformDeliveryIssueSeverity;
  readonly message: string;
  /** 해당 파일이 있는 항목에만 들어간다. */
  readonly fileName?: string;
}

export interface PlatformDeliveryCheckResult {
  readonly presetId: string;
  readonly platformLabel: string;
  /** 차단(오류) 항목이 없으면 true. 경고만 있으면 통과로 본다. */
  readonly passed: boolean;
  readonly blockerCount: number;
  readonly warningCount: number;
  readonly issues: readonly PlatformDeliveryIssue[];
  readonly imageCount: number;
  readonly totalBytes: number;
  readonly byteBudget: StudioEpisodeByteBudget;
  readonly summaryKo: string;
}

function issue(
  code: PlatformDeliveryIssueCode,
  severity: PlatformDeliveryIssueSeverity,
  message: string,
  fileName?: string,
): PlatformDeliveryIssue {
  return fileName === undefined
    ? { code, severity, message }
    : { code, severity, message, fileName };
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

/** 검사 결과의 결정적 식별자 — 같은 입력이면 같은 해시가 나온다. */
export function platformDeliveryCheckHash(result: PlatformDeliveryCheckResult): string {
  return fnv1aHex(
    JSON.stringify({
      presetId: result.presetId,
      passed: result.passed,
      blockerCount: result.blockerCount,
      warningCount: result.warningCount,
      issues: result.issues.map((entry) => `${entry.code}:${entry.severity}:${entry.fileName ?? ""}`),
      imageCount: result.imageCount,
      totalBytes: result.totalBytes,
    }),
  );
}

/**
 * 회차 1편을 외부 연재처 납품 규격에 대해 검사한다.
 *
 * 이미지별 프리셋 검증(`validateExport`)은 그대로 재사용하되 심각도를 납품
 * 기준으로 다시 매긴다 — 형식·용량은 플랫폼이 거부하므로 오류, 높이·폭은
 * 권장이라 경고. 회차 합계 용량·메타데이터·크레딧·다국어 파일은 여기서 검사한다.
 */
export function checkPlatformDeliverySpec(
  input: PlatformDeliveryCheckInput,
): PlatformDeliveryCheckResult {
  const preset: ExportPreset | undefined = findExportPreset(input.presetId);
  const spec = findPlatformDeliverySpec(input.presetId);
  const platformLabel = spec?.platformLabel ?? preset?.label ?? input.presetId;

  const issues: PlatformDeliveryIssue[] = [];
  const fileBytes: number[] = [];
  let totalBytes = 0;

  if (preset === undefined) {
    issues.push(
      issue(
        "PRESET_NOT_FOUND",
        "error",
        `알 수 없는 내보내기 프리셋이에요: ${input.presetId}.`,
      ),
    );
  } else if (spec === undefined) {
    issues.push(
      issue(
        "PRESET_NOT_DELIVERY_PLATFORM",
        "error",
        resolveJosa(`${preset.label}은(는) 외부 연재처 납품 검사 대상이 아니에요. 네이버 도전만화·웹툰 캔버스·레진코믹스·카카오페이지 중에서 고르세요.`),
      ),
    );
  }

  if (input.images.length === 0) {
    issues.push(
      issue("IMAGE_COUNT_INVALID", "error", "납품할 이미지가 없어요. 이미지 1장 이상을 넣어 주세요."),
    );
  }

  if (preset !== undefined && spec !== undefined) {
    for (const image of input.images) {
      const bytes = image.bytes !== undefined && Number.isFinite(image.bytes) && image.bytes > 0
        ? Math.floor(image.bytes)
        : 0;
      fileBytes.push(bytes);
      totalBytes += bytes;

      // 이미지별 프리셋 검증 재사용 — 심각도만 납품 기준으로 다시 매긴다.
      const validation = validateExport(
        { width: image.widthPx, height: image.heightPx, format: image.format, ...(bytes > 0 ? { bytes } : {}) },
        preset,
      );
      for (const warning of validation.warnings) {
        if (warning.code === "format") {
          issues.push(
            issue(
              "FORMAT_NOT_ALLOWED",
              "error",
              resolveJosa(`${preset.label}은(는) ${image.format.toUpperCase()} 형식을 받지 않아요. ${preset.recommendedFormat.toUpperCase()}로 내보내세요.`),
              image.fileName,
            ),
          );
        } else if (warning.code === "filesize") {
          issues.push(
            issue(
              "FILE_BYTES_OVER",
              "error",
              `${image.fileName} 용량이 ${preset.label} 장별 상한을 넘어요. 품질을 낮추거나 분할하세요.`,
              image.fileName,
            ),
          );
        } else if (warning.code === "height") {
          issues.push(
            issue(
              "IMAGE_HEIGHT_OVER",
              "warning",
              `${image.fileName} 높이가 ${preset.label} 권장 높이를 넘어요. 여러 장으로 나눠 내보내는 걸 권장해요.`,
              image.fileName,
            ),
          );
        } else {
          issues.push(
            issue(
              "WIDTH_MISMATCH",
              "warning",
              `${image.fileName} 출력 폭이 ${preset.label} 권장 폭과 달라요.`,
              image.fileName,
            ),
          );
        }
      }

      if (
        image.dpi !== undefined
        && Number.isFinite(image.dpi)
        && image.dpi > 0
        && image.dpi < spec.recommendedDpi
      ) {
        issues.push(
          issue(
            "DPI_BELOW_RECOMMENDED",
            "warning",
            `${image.fileName} 해상도가 ${Math.round(image.dpi)}DPI예요. ${preset.label} 권장 ${spec.recommendedDpi}DPI보다 낮아요.`,
            image.fileName,
          ),
        );
      }

      if (image.colorMode === "cmyk") {
        issues.push(
          issue(
            "COLOR_MODE_CMYK",
            "error",
            `${image.fileName} 색상 모드가 CMYK예요. 웹툰 연재는 RGB로 내보내세요.`,
            image.fileName,
          ),
        );
      } else if (image.colorMode === "grayscale") {
        issues.push(
          issue(
            "COLOR_MODE_GRAYSCALE",
            "warning",
            `${image.fileName} 흑백 원고예요. 컬러 연재 규격과 달라 플랫폼 심사에서 따로 안내받을 수 있어요.`,
            image.fileName,
          ),
        );
      }
    }
  } else {
    for (const image of input.images) {
      const bytes = image.bytes !== undefined && Number.isFinite(image.bytes) && image.bytes > 0
        ? Math.floor(image.bytes)
        : 0;
      fileBytes.push(bytes);
      totalBytes += bytes;
    }
  }

  const byteBudget = planStudioEpisodeByteBudget(fileBytes, {
    ...(preset?.maxFileBytes !== undefined ? { maxFileBytes: preset.maxFileBytes } : {}),
    ...(preset?.maxEpisodeBytes !== undefined ? { maxEpisodeBytes: preset.maxEpisodeBytes } : {}),
  });
  if (byteBudget.episodeOverBytes !== undefined) {
    issues.push(
      issue(
        "EPISODE_BYTES_OVER",
        "error",
        `회차 합계 ${formatStudioByteSize(byteBudget.totalBytes)}로 상한 ${formatStudioByteSize(byteBudget.episodeBudgetBytes ?? 0)}를 ${formatStudioByteSize(byteBudget.episodeOverBytes)} 넘었어요. 이 회차는 업로드가 반려될 수 있어요.`,
      ),
    );
  }

  if (
    input.cutCount !== undefined
    && Number.isFinite(input.cutCount)
    && input.cutCount > PLATFORM_DELIVERY_MAX_CUT_COUNT
  ) {
    issues.push(
      issue(
        "CUT_COUNT_OVER",
        "warning",
        `컷이 ${Math.floor(input.cutCount)}개예요. 회차당 연기준 ${PLATFORM_DELIVERY_MAX_CUT_COUNT}컷을 넘어요. 길면 회차를 나누는 걸 권장해요.`,
      ),
    );
  }

  if (
    input.gutterPx !== undefined
    && Number.isFinite(input.gutterPx)
    && (input.gutterPx < PLATFORM_DELIVERY_GUTTER_PX_RANGE.min
      || input.gutterPx > PLATFORM_DELIVERY_GUTTER_PX_RANGE.max)
  ) {
    issues.push(
      issue(
        "GUTTER_OUT_OF_RANGE",
        "warning",
        `컷 간격이 ${input.gutterPx}px예요. 권장 범위 ${PLATFORM_DELIVERY_GUTTER_PX_RANGE.min}~${PLATFORM_DELIVERY_GUTTER_PX_RANGE.max}px를 벗어났어요.`,
      ),
    );
  }

  if (input.seriesTitle.trim().length === 0) {
    issues.push(
      issue("TITLE_MISSING", "error", "작품 제목이 없어요. 납품 묶음에는 작품 제목이 반드시 들어가요."),
    );
  }
  if (input.episodeLabel.trim().length === 0) {
    issues.push(
      issue("EPISODE_LABEL_MISSING", "error", "회차 표기가 없어요. 납품 묶음에는 회차(예: 1화)가 반드시 들어가요."),
    );
  }

  const credits = input.credits.filter(
    (credit) => credit.role.trim().length > 0 && credit.name.trim().length > 0,
  );
  if (credits.length === 0) {
    issues.push(
      issue("CREDITS_EMPTY", "error", "크레딧이 없어요. 작가·각색·작화 등 납품 크레딧을 1건 이상 넣어 주세요."),
    );
  } else if (spec !== undefined) {
    const roles = new Set(credits.map((credit) => credit.role.trim()));
    const hasStory = roles.has("원작");
    const hasArt = roles.has("작화");
    if (!hasStory && !hasArt) {
      issues.push(
        issue(
          "CREDITS_AUTHOR_MISSING",
          "error",
          "저자 크레딧이 없어요. 원작·작화 중 최소 1개 역할은 반드시 들어가야 해요.",
        ),
      );
    } else if (!hasStory || !hasArt) {
      issues.push(
        issue(
          "CREDITS_ROLE_PARTIAL",
          "warning",
          `원작·작화 중 ${hasStory ? "작화" : "원작"} 크레딧이 없어요. 단독 창작이면 같은 이름을 두 역할에 모두 적어 주세요.`,
        ),
      );
    }
  }

  for (const locale of input.locales ?? []) {
    if (!locale.dialogueTxtIncluded) {
      issues.push(
        issue(
          "LOCALE_DIALOGUE_MISSING",
          "error",
          `${locale.locale} 로케일의 대사 TXT가 없어요. 다국어 묶음에는 로케일별 대사 파일이 들어가야 해요.`,
        ),
      );
    }
    if (locale.title.trim().length === 0) {
      issues.push(
        issue(
          "LOCALE_TITLE_MISSING",
          "error",
          `${locale.locale} 로케일의 현지 제목이 없어요. 번역 제목을 넣어 주세요.`,
        ),
      );
    }
  }

  const blockerCount = issues.filter((entry) => entry.severity === "error").length;
  const warningCount = issues.filter((entry) => entry.severity === "warning").length;
  const passed = blockerCount === 0;
  const summaryKo = passed
    ? `${platformLabel} 납품 규격 검사 통과 — 이미지 ${input.images.length}장 · 합계 ${formatStudioByteSize(totalBytes)}${warningCount > 0 ? ` · 경고 ${warningCount}건` : ""}.`
    : `${platformLabel} 납품 규격 검사 차단 ${blockerCount}건 · 경고 ${warningCount}건 — 이미지 ${input.images.length}장 · 합계 ${formatStudioByteSize(totalBytes)}.`;

  return Object.freeze({
    presetId: input.presetId,
    platformLabel,
    passed,
    blockerCount,
    warningCount,
    issues: Object.freeze(issues),
    imageCount: input.images.length,
    totalBytes,
    byteBudget,
    summaryKo,
  });
}

/**
 * 글로벌 배급 엔진의 론칭 게이트가 받는 `platformSpecMatched` 불리언을
 * 이 검사 결과에서 구한다. 엔진이 직접 규격을 알 필요 없이, 검사 통과
 * 여부만 넘기면 된다.
 */
export function isPlatformDeliverySpecSatisfied(
  result: PlatformDeliveryCheckResult,
): boolean {
  return result.passed;
}
