/**
 * 한국 웹툰 스튜디오 표준 8폴더 `.psd` 레이어 명명 규약 검수기,
 * `.clip -> .psd` 어시스턴트 인계 체크리스트, 그리고 브라우저 안전 바이너리 헤더 판독기.
 *
 * - 외부 라이브러리 없이 순수 TypeScript + DataView로 동작한다.
 * - 파일 드롭 시 브라우저에서는 앞 64 KiB만 슬라이스해 헤더를 읽으므로 초대형 파일도 안전하다.
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface CanonicalPsdFolderSpec {
  readonly name: string;
  readonly order: number;
  readonly required: boolean;
  readonly roleKo: string;
  readonly assistantTipKo: string;
}

export const STUDIO_CANONICAL_PSD_FOLDERS: readonly CanonicalPsdFolderSpec[] = Object.freeze([
  {
    name: "01_식자_TEXT",
    order: 1,
    required: true,
    roleKo: "말풍선·대사·나레이션 식자",
    assistantTipKo: "번역·식자팀이 텍스트만 일괄 교체할 수 있게 말풍선 배경과 문구를 분리해 보관합니다.",
  },
  {
    name: "02_효과음_SFX",
    order: 2,
    required: false,
    roleKo: "손글씨 효과음·의성어",
    assistantTipKo: "글로벌 리드로잉을 위해 인물 선화와 합치지 않고 별도 폴더에 둡니다.",
  },
  {
    name: "03_후보정_FX",
    order: 3,
    required: false,
    roleKo: "광원·블룸·색감 보정",
    assistantTipKo: "가산(발광)·스크린 등 혼합 모드 레이어를 모아 최종 톤을 조절합니다.",
  },
  {
    name: "04_명암_SHADE",
    order: 4,
    required: true,
    roleKo: "그림자·하이라이트·환경광",
    assistantTipKo: "밑색 폴더에 클리핑 마스크로 연결해 수정 시 경계가 번지지 않게 유지합니다.",
  },
  {
    name: "05_밑색_FLAT",
    order: 5,
    required: true,
    roleKo: "인물·소품 영역 분리 밑색",
    assistantTipKo: "선화 레이어와 절대 병합하지 않고, 캐릭터·의상·피부별 영역을 분리합니다.",
  },
  {
    name: "06_선화_LINE",
    order: 6,
    required: true,
    roleKo: "잉크 선화·외곽선",
    assistantTipKo: "투명 배경 위 순수 선화만 유지하며, 벡터 선화는 300dpi 이상 해상도에서 깔끔하게 변환합니다.",
  },
  {
    name: "07_3D배경_BG",
    order: 7,
    required: true,
    roleKo: "3D 렌더링·배경 리터칭",
    assistantTipKo: "3D 배경 선화·음영·원경 리터칭을 인물 폴더 아래에 배치합니다.",
  },
  {
    name: "08_콘티_ROUGH",
    order: 8,
    required: false,
    roleKo: "콘티·연출 가이드",
    assistantTipKo: "참고용으로 최하단에 보존하되, 최종 납품·슬라이스 전 비표시 상태로 잠급니다.",
  },
]);

export const RECOMMENDED_MASTER_WIDTH_PX = 1600;
export const MIN_PUBLISH_WIDTH_PX = 800;
export const RECOMMENDED_MASTER_DPI = 300;
export const MIN_SAFE_DPI = 150;
export const BROWSER_SAFE_BUDGET_MIB = 256;
export const BROWSER_SAFE_BUDGET_BYTES = BROWSER_SAFE_BUDGET_MIB * 1024 * 1024;

export type PsdValidationSeverity = "error" | "warn";
export type PsdValidationStatus = "pass" | "warn" | "fail";

export type PsdValidationRuleId =
  | "missing-required-folder"
  | "missing-recommended-folder"
  | "merged-line-and-flat"
  | "invalid-cut-folder"
  | "duplicate-cut-folder"
  | "missing-cut-folder"
  | "unnamed-default-layer"
  | "duplicate-layer-path"
  | "width-below-master"
  | "dpi-below-recommended";

export interface PsdValidationIssue {
  readonly id: PsdValidationRuleId;
  readonly severity: PsdValidationSeverity;
  readonly target: string;
  readonly messageKo: string;
  readonly fixGuideKo: string;
}

export interface ClipToPsdChecklistStep {
  readonly stepNumber: number;
  readonly titleKo: string;
  readonly settingSummaryKo: string;
  readonly whyKo: string;
}

export interface StudioPsdHandoffValidationOptions {
  readonly widthPx?: number;
  readonly dpi?: number;
}

export interface StudioPsdHandoffValidationReport {
  readonly status: PsdValidationStatus;
  readonly score: number;
  readonly totalInputLayers: number;
  readonly foundCanonicalFolders: readonly string[];
  readonly missingRequiredFolders: readonly string[];
  readonly missingRecommendedFolders: readonly string[];
  readonly detectedCuts: readonly string[];
  readonly errorCount: number;
  readonly warningCount: number;
  readonly issues: readonly PsdValidationIssue[];
  readonly clipToPsdChecklist: readonly ClipToPsdChecklistStep[];
}

export const SAMPLE_VALID_PSD_LAYERS: readonly string[] = Object.freeze([
  "CUT_001/01_식자_TEXT/B001_서연",
  "CUT_001/02_효과음_SFX/또각",
  "CUT_001/03_후보정_FX/역광_블룸",
  "CUT_001/04_명암_SHADE/서연_그림자",
  "CUT_001/05_밑색_FLAT/서연_피부_의상",
  "CUT_001/06_선화_LINE/서연_선화",
  "CUT_001/07_3D배경_BG/아카데미_복도",
  "CUT_001/08_콘티_ROUGH/1컷_러프",
  "CUT_002/01_식자_TEXT/B002_도현",
  "CUT_002/04_명암_SHADE/도현_명암",
  "CUT_002/05_밑색_FLAT/도현_밑색",
  "CUT_002/06_선화_LINE/도현_선화",
  "CUT_002/07_3D배경_BG/중앙_홀",
]);

export const SAMPLE_PROBLEMATIC_PSD_LAYERS: readonly string[] = Object.freeze([
  "CUT_1/01_식자_TEXT/대사",
  "CUT_1/선화+밑색_병합",
  "CUT_1/07_3D배경_BG/배경렌더",
  "CUT_1/레이어 1",
  "CUT_1/Layer 2 copy",
  "CUT_1/레이어 1",
]);

const VALID_CUT_PATTERN = /^CUT_(?:00[1-9]|0[1-9]\d|[1-9]\d{2})$/u;
const MALFORMED_CUT_PATTERN = /^(?:cut[_\-\s]?\d+|컷[_\-\s]?\d+|CUT_000|CUT_\d{4,})$/iu;
const MERGED_LINE_FLAT_PATTERN = /(?:선화[\s_+&-]*밑색|밑색[\s_+&-]*선화|선화[\s_+&-]*채색|채색[\s_+&-]*선화|선화[\s_-]*병합|선화[\s_-]*합침|line(?:art)?[\s_+&-]*(?:flat|color|fill|shade)|(?:flat|color)[\s_+&-]*line(?:art)?|merged[\s_-]*line)/iu;
const UNNAMED_DEFAULT_LAYER_PATTERN = /^(?:layer\s*\d+(?:\s*copy(?:\s*\d+)?)?|레이어\s*\d+(?:\s*(?:복사본?|사본)(?:\s*\d+)?)?|untitled(?:\s*\d+)?|제목\s*없음(?:\s*\d+)?)$/iu;

/**
 * Clip Studio Paint(`.clip`) 전용 포맷에서 어시스턴트가 원클릭으로 표준 `.psd`를 내보내기 위한 실무 체크리스트.
 */
export function buildClipToPsdHandoffChecklist(): readonly ClipToPsdChecklistStep[] {
  return Object.freeze([
    {
      stepNumber: 1,
      titleKo: "파일 형식: .psd(30,000px 초과 장편은 .psb) 지정",
      settingSummaryKo: "파일 > 다른 이름으로 저장(복제 저장) → Photoshop 문서(.psd) / 대형 문서(.psb)",
      whyKo: "`.clip`은 전용 SQLite 포맷이라 외부 도구·브라우저에서 직접 열리지 않으므로, 레이어가 살아있는 표준 `.psd`/`.psb`로 인계해야 합니다.",
    },
    {
      stepNumber: 2,
      titleKo: "8대 표준 폴더·컷 폴더(CUT_001~999) 트리 유지",
      settingSummaryKo: "`01_식자_TEXT` ~ `08_콘티_ROUGH` 폴더와 `CUT_001` 번호 규칙 유지(통합 저장 해제)",
      whyKo: "선화·밑색·명암·식자 어시스턴트가 서로의 작업을 덮어쓰지 않고 병렬 분업할 수 있습니다.",
    },
    {
      stepNumber: 3,
      titleKo: "벡터 선화 레이어 → 300dpi 이상 해상도 래스터 변환 확인",
      settingSummaryKo: "가로 1600px 이상 · 300dpi 마스터 해상도 유지 + 안티에일리어싱 켬",
      whyKo: "`.clip` 전용 벡터 제어점은 `.psd` 변환 시 래스터화되므로, 저해상도로 줄이기 전에 마스터 해상도로 내보내야 선 끝이 깨지지 않습니다.",
    },
    {
      stepNumber: 4,
      titleKo: "색상 공간 sRGB(8bit RGB) 고정 · CMYK 혼입 차단",
      settingSummaryKo: "표현색 RGB · 8bit/채널 · ICC 프로파일 `sRGB IEC61966-2.1` 포함",
      whyKo: "CMYK나 16bit 파일은 웹툰 플랫폼 업로드 시 색 변질과 브라우저 메모리 폭증의 주요 원인이 됩니다.",
    },
    {
      stepNumber: 5,
      titleKo: "식자 텍스트 분리 및 콘티·스크린톤 정리",
      settingSummaryKo: "텍스트는 `01_식자_TEXT`에 유지, `08_콘티_ROUGH`는 눈 끄기, 스크린톤은 모이레 방지 래스터화 점검",
      whyKo: "글로벌 번역·식자팀이 그림 손상 없이 대사만 교체하고, 모바일 축소 뷰에서 톤 깨짐을 막습니다.",
    },
  ]);
}

function splitLayerSegments(rawPath: string): readonly string[] {
  return rawPath
    .split(/[\\/|>]+/u)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

/**
 * 스튜디오 표준 8폴더 `.psd` 레이어 명명 규약과 마스터 해상도·DPI를 검수한다.
 */
export function validateStudioPsdHandoffLayers(
  layerNames: readonly string[],
  options: StudioPsdHandoffValidationOptions = {},
): StudioPsdHandoffValidationReport {
  const cleanedEntries = layerNames
    .map((entry) => entry.trim())
    .filter(Boolean);

  const canonicalSet = new Set(STUDIO_CANONICAL_PSD_FOLDERS.map((f) => f.name));
  const foundCanonicalSet = new Set<string>();
  const detectedCutsSet = new Set<string>();
  const standaloneCutCounts = new Map<string, number>();
  const seenNormalizedPaths = new Set<string>();
  const duplicatePaths = new Set<string>();
  const invalidCuts = new Set<string>();
  const mergedLineLayers = new Set<string>();
  const unnamedLayers = new Set<string>();

  for (const rawEntry of cleanedEntries) {
    const segments = splitLayerSegments(rawEntry);
    if (segments.length === 0) continue;

    const normalizedPath = segments.join("/");
    if (seenNormalizedPaths.has(normalizedPath)) {
      duplicatePaths.add(normalizedPath);
    } else {
      seenNormalizedPaths.add(normalizedPath);
    }

    if (segments.length === 1 && VALID_CUT_PATTERN.test(segments[0])) {
      standaloneCutCounts.set(segments[0], (standaloneCutCounts.get(segments[0]) ?? 0) + 1);
    }

    for (const seg of segments) {
      if (canonicalSet.has(seg)) {
        foundCanonicalSet.add(seg);
      }

      if (VALID_CUT_PATTERN.test(seg)) {
        detectedCutsSet.add(seg);
      } else if (MALFORMED_CUT_PATTERN.test(seg)) {
        invalidCuts.add(seg);
      }

      if (MERGED_LINE_FLAT_PATTERN.test(seg)) {
        mergedLineLayers.add(normalizedPath);
      }

      if (UNNAMED_DEFAULT_LAYER_PATTERN.test(seg)) {
        unnamedLayers.add(normalizedPath);
      }
    }
  }

  const issues: PsdValidationIssue[] = [];

  // 1. 표준 8폴더 누락 검사
  const missingRequiredFolders: string[] = [];
  const missingRecommendedFolders: string[] = [];

  for (const folder of STUDIO_CANONICAL_PSD_FOLDERS) {
    if (foundCanonicalSet.has(folder.name)) continue;
    if (folder.required) {
      missingRequiredFolders.push(folder.name);
      issues.push({
        id: "missing-required-folder",
        severity: "error",
        target: folder.name,
        messageKo: `필수 표준 폴더 \`${folder.name}\`(${folder.roleKo})가 없습니다.`,
        fixGuideKo: folder.assistantTipKo,
      });
    } else {
      missingRecommendedFolders.push(folder.name);
      issues.push({
        id: "missing-recommended-folder",
        severity: "warn",
        target: folder.name,
        messageKo: `권장 표준 폴더 \`${folder.name}\`(${folder.roleKo})가 비어 있거나 누락되었습니다.`,
        fixGuideKo: folder.assistantTipKo,
      });
    }
  }

  // 2. 선화 + 밑색 병합 실수 감지
  for (const mergedTarget of mergedLineLayers) {
    issues.push({
      id: "merged-line-and-flat",
      severity: "error",
      target: mergedTarget,
      messageKo: `선화와 밑색·채색이 합쳐진 레이어("${mergedTarget}")가 감지되었습니다.`,
      fixGuideKo: "채색·수정 어시스턴트가 영역을 다시 따지 않도록 `06_선화_LINE`과 `05_밑색_FLAT`으로 반드시 분리해 주세요.",
    });
  }

  // 3. 컷 폴더 명명 일관성 (`CUT_001`..`CUT_999`)
  for (const badCut of invalidCuts) {
    issues.push({
      id: "invalid-cut-folder",
      severity: "error",
      target: badCut,
      messageKo: `컷 폴더 이름("${badCut}")이 3자리 표준 패턴(\`CUT_001\`~\`CUT_999\`)과 다릅니다.`,
      fixGuideKo: "정렬 깨짐을 막기 위해 `CUT_001`, `CUT_002`처럼 0을 채운 3자리 대문자 패턴으로 통일해 주세요.",
    });
  }

  for (const [cutName, count] of standaloneCutCounts.entries()) {
    if (count > 1) {
      issues.push({
        id: "duplicate-cut-folder",
        severity: "warn",
        target: cutName,
        messageKo: resolveJosa(`컷 폴더 \`${cutName}\`이(가) ${count}번 중복 선언되었습니다.`),
        fixGuideKo: "동일 컷 번호 폴더를 하나로 합치거나 다음 컷 번호로 정리해 주세요.",
      });
    }
  }

  if (cleanedEntries.length > 0 && detectedCutsSet.size === 0 && invalidCuts.size === 0) {
    issues.push({
      id: "missing-cut-folder",
      severity: "warn",
      target: "CUT_001",
      messageKo: "`CUT_001`~`CUT_999` 컷 폴더 구분이 없습니다(단일 컷 파일이 아니면 컷별 폴더 분리를 권장합니다).",
      fixGuideKo: "장편 에피소드 원본은 최상위에 `CUT_001`, `CUT_002` 폴더를 두면 부분 패치와 어시 배정이 쉬워집니다.",
    });
  }

  // 4. 기본 미명명 레이어(`Layer 1` / `레이어 1`) 및 중복 경로 경고
  for (const unnamed of unnamedLayers) {
    issues.push({
      id: "unnamed-default-layer",
      severity: "warn",
      target: unnamed,
      messageKo: `기본 이름 그대로인 레이어("${unnamed}")가 남아 있습니다.`,
      fixGuideKo: "인물·부위·역할이 드러나는 이름으로 바꿔 다음 공정 담당자가 바로 찾게 해 주세요.",
    });
  }

  for (const dup of duplicatePaths) {
    issues.push({
      id: "duplicate-layer-path",
      severity: "warn",
      target: dup,
      messageKo: `동일한 레이어 경로("${dup}")가 중복 존재합니다.`,
      fixGuideKo: "불필요한 사본 레이어를 정리하거나 구분 가능한 이름으로 수정해 주세요.",
    });
  }

  // 5. 마스터 가로 폭(>= 1600px 권장) 및 해상도(>= 300 dpi 권장) 검사
  if (typeof options.widthPx === "number" && Number.isFinite(options.widthPx) && options.widthPx > 0) {
    if (options.widthPx < MIN_PUBLISH_WIDTH_PX) {
      issues.push({
        id: "width-below-master",
        severity: "error",
        target: `${options.widthPx}px`,
        messageKo: `원고 가로 폭(${options.widthPx}px)이 최소 연재 규격(${MIN_PUBLISH_WIDTH_PX}px)보다 작습니다.`,
        fixGuideKo: `확대·레티나 대응을 위해 최소 ${RECOMMENDED_MASTER_WIDTH_PX}px 이상 마스터 캔버스로 작업해 주세요.`,
      });
    } else if (options.widthPx < RECOMMENDED_MASTER_WIDTH_PX) {
      issues.push({
        id: "width-below-master",
        severity: "warn",
        target: `${options.widthPx}px`,
        messageKo: `원고 가로 폭(${options.widthPx}px)이 스튜디오 마스터 권장 폭(${RECOMMENDED_MASTER_WIDTH_PX}px)보다 좁습니다.`,
        fixGuideKo: "플랫폼 리사이즈·단행본 확대 시 선화가 뭉개지지 않게 1600px 이상 마스터 작업을 권장합니다.",
      });
    }
  }

  if (typeof options.dpi === "number" && Number.isFinite(options.dpi) && options.dpi > 0) {
    if (options.dpi < MIN_SAFE_DPI) {
      issues.push({
        id: "dpi-below-recommended",
        severity: "error",
        target: `${options.dpi}dpi`,
        messageKo: `해상도(${options.dpi}dpi)가 확대·인쇄 안전 최소선(${MIN_SAFE_DPI}dpi) 미만입니다.`,
        fixGuideKo: `단행본·굿즈·확대 연출 대응을 위해 ${RECOMMENDED_MASTER_DPI}dpi 이상으로 설정해 주세요.`,
      });
    } else if (options.dpi < RECOMMENDED_MASTER_DPI) {
      issues.push({
        id: "dpi-below-recommended",
        severity: "warn",
        target: `${options.dpi}dpi`,
        messageKo: `해상도(${options.dpi}dpi)가 마스터 권장 해상도(${RECOMMENDED_MASTER_DPI}dpi)보다 낮습니다.`,
        fixGuideKo: "출판·굿즈 확장과 벡터 선화 래스터 변환 품질을 위해 300dpi 작업을 권장합니다.",
      });
    }
  }

  const errorCount = issues.filter((item) => item.severity === "error").length;
  const warningCount = issues.filter((item) => item.severity === "warn").length;
  const penalty = errorCount * 18 + warningCount * 6;
  const score = Math.max(0, 100 - penalty);
  const status: PsdValidationStatus =
    errorCount > 0 ? "fail" : warningCount > 0 ? "warn" : "pass";

  return {
    status,
    score,
    totalInputLayers: cleanedEntries.length,
    foundCanonicalFolders: STUDIO_CANONICAL_PSD_FOLDERS.map((f) => f.name).filter((name) =>
      foundCanonicalSet.has(name),
    ),
    missingRequiredFolders,
    missingRecommendedFolders,
    detectedCuts: [...detectedCutsSet].sort(),
    errorCount,
    warningCount,
    issues,
    clipToPsdChecklist: buildClipToPsdHandoffChecklist(),
  };
}

export interface BrowserDroppedAssetInspection {
  readonly fileName: string;
  readonly format: "psd" | "psb" | "glb" | "skp" | "unknown";
  readonly validHeader: boolean;
  readonly fileSizeBytes: number;
  readonly fileSizeMiB: number;
  readonly exceeds256MiB: boolean;
  readonly budgetLabelKo: string;
  readonly summaryKo: string;
  readonly widthPx?: number;
  readonly heightPx?: number;
  readonly colorMode?: string;
  readonly bitDepth?: number;
  readonly glbMeshCount?: number;
  readonly glbNodeCount?: number;
  readonly glbMaterialCount?: number;
  readonly glbImageCount?: number;
  readonly skpVersion?: string | null;
  readonly warnings: readonly string[];
}

const PSD_COLOR_MODE_NAMES: Readonly<Record<number, string>> = Object.freeze({
  0: "Bitmap",
  1: "Grayscale",
  2: "Indexed",
  3: "RGB",
  4: "CMYK",
  7: "Multichannel",
  8: "Duotone",
  9: "Lab",
});

function decodeAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  const limit = Math.min(end, bytes.length);
  for (let i = start; i < limit; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeUtf16Le(bytes: Uint8Array, start: number, maxBytes: number): string {
  const end = Math.min(bytes.length, start + maxBytes);
  let out = "";
  for (let i = start; i + 1 < end; i += 2) {
    out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
  }
  return out;
}

/**
 * 브라우저 드래그&드롭 파일 앞부분(최대 64 KiB)만 읽어 `.psd`/`.psb`/`.glb`/`.skp` 헤더와
 * 256 MiB 브라우저 직접 로드 예산을 즉시 판정한다.
 */
export function inspectBrowserDroppedAssetHeader(
  bytes: Uint8Array,
  fileName: string,
  fileSizeBytes: number,
): BrowserDroppedAssetInspection {
  const ext = (fileName.match(/\.([^.]+)$/u)?.[1] ?? "").toLowerCase();
  const safeSize = Math.max(0, fileSizeBytes);
  const fileSizeMiB = Number((safeSize / (1024 * 1024)).toFixed(2));
  const exceeds256MiB = safeSize > BROWSER_SAFE_BUDGET_BYTES;
  const budgetLabelKo = exceeds256MiB
    ? "브라우저 한도 초과 (> 256 MiB)"
    : "브라우저 직접 로드 가능 (<= 256 MiB)";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const warnings: string[] = [];

  if (exceeds256MiB) {
    warnings.push(
      `파일 크기(${fileSizeMiB} MiB)가 브라우저 한도(256 MiB)를 넘었습니다. 레이어를 줄이거나 원고를 여러 파일로 나눠 주세요.`,
    );
  }

  // 1. PSD / PSB (8BPS)
  if (ext === "psd" || ext === "psb" || (bytes.length >= 4 && decodeAscii(bytes, 0, 4) === "8BPS")) {
    if (bytes.length < 26 || decodeAscii(bytes, 0, 4) !== "8BPS") {
      return {
        fileName,
        format: ext === "psb" ? "psb" : "psd",
        validHeader: false,
        fileSizeBytes: safeSize,
        fileSizeMiB,
        exceeds256MiB,
        budgetLabelKo,
        summaryKo: "8BPS 헤더를 확인하지 못했습니다.",
        warnings: [...warnings, "유효한 PSD/PSB 매직 바이트(8BPS)가 아닙니다."],
      };
    }

    const version = view.getUint16(4, false);
    const channels = view.getUint16(12, false);
    const heightPx = view.getUint32(14, false);
    const widthPx = view.getUint32(18, false);
    const bitDepth = view.getUint16(22, false);
    const colorModeCode = view.getUint16(24, false);
    const colorMode = PSD_COLOR_MODE_NAMES[colorModeCode] ?? `Unknown(${colorModeCode})`;
    const format = version === 2 ? "psb" : "psd";

    if (colorModeCode === 4) {
      warnings.push("CMYK 컬러 모드입니다. 웹툰 납품 전 sRGB(RGB)로 변환하세요.");
    }
    if (bitDepth > 8) {
      warnings.push(`${bitDepth}bit 채널 파일입니다. 웹툰 편집에는 8bit 채널을 권장합니다.`);
    }
    if (widthPx < RECOMMENDED_MASTER_WIDTH_PX) {
      warnings.push(`가로 폭(${widthPx}px)이 마스터 권장 폭(${RECOMMENDED_MASTER_WIDTH_PX}px)보다 좁습니다.`);
    }

    return {
      fileName,
      format,
      validHeader: version === 1 || version === 2,
      fileSizeBytes: safeSize,
      fileSizeMiB,
      exceeds256MiB,
      budgetLabelKo,
      summaryKo: `${format.toUpperCase()} v${version} · ${widthPx}×${heightPx}px · ${channels}채널 · ${bitDepth}bit · ${colorMode}`,
      widthPx,
      heightPx,
      colorMode,
      bitDepth,
      warnings,
    };
  }

  // 2. GLB (glTF 2.0 binary)
  if (ext === "glb" || (bytes.length >= 4 && view.getUint32(0, true) === 0x46546c67)) {
    if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67) {
      return {
        fileName,
        format: "glb",
        validHeader: false,
        fileSizeBytes: safeSize,
        fileSizeMiB,
        exceeds256MiB,
        budgetLabelKo,
        summaryKo: "glTF v2 매직(0x46546C67)과 일치하지 않습니다.",
        warnings: [...warnings, "유효한 GLB 파일 헤더가 아닙니다."],
      };
    }

    const version = view.getUint32(4, true);
    const jsonChunkLength = view.getUint32(12, true);
    const jsonChunkType = view.getUint32(16, true);
    let meshCount = 0;
    let nodeCount = 0;
    let materialCount = 0;
    let imageCount = 0;

    if (jsonChunkType === 0x4e4f534a && 20 + jsonChunkLength <= bytes.length) {
      try {
        const rawJson = new TextDecoder("utf-8")
          .decode(bytes.subarray(20, 20 + jsonChunkLength))
          .replace(/[\0\s]+$/u, "");
        const parsed = JSON.parse(rawJson) as Record<string, unknown>;
        meshCount = Array.isArray(parsed.meshes) ? parsed.meshes.length : 0;
        nodeCount = Array.isArray(parsed.nodes) ? parsed.nodes.length : 0;
        materialCount = Array.isArray(parsed.materials) ? parsed.materials.length : 0;
        imageCount = Array.isArray(parsed.images) ? parsed.images.length : 0;
      } catch {
        warnings.push("GLB JSON 메타데이터 일부를 해석하지 못했습니다.");
      }
    } else if (20 + jsonChunkLength > bytes.length) {
      warnings.push("GLB JSON 청크가 앞 64 KiB 미리보기 범위를 넘어 전체 검사는 CLI로 확인하세요.");
    }

    return {
      fileName,
      format: "glb",
      validHeader: version === 2,
      fileSizeBytes: safeSize,
      fileSizeMiB,
      exceeds256MiB,
      budgetLabelKo,
      summaryKo: `GLB v${version} · 메시 ${meshCount} · 노드 ${nodeCount} · 머티리얼 ${materialCount} · 이미지 ${imageCount}`,
      glbMeshCount: meshCount,
      glbNodeCount: nodeCount,
      glbMaterialCount: materialCount,
      glbImageCount: imageCount,
      warnings,
    };
  }

  // 3. SKP (SketchUp)
  if (ext === "skp") {
    const utf16Even = decodeUtf16Le(bytes, 0, 1024);
    const utf16Odd = decodeUtf16Le(bytes, 1, 1024);
    const ascii = decodeAscii(bytes, 0, Math.min(bytes.length, 1024));
    const matchedSource = utf16Even.includes("SketchUp Model")
      ? utf16Even
      : utf16Odd.includes("SketchUp Model")
        ? utf16Odd
        : ascii.includes("SketchUp")
          ? ascii
          : null;

    if (!matchedSource) {
      return {
        fileName,
        format: "skp",
        validHeader: false,
        fileSizeBytes: safeSize,
        fileSizeMiB,
        exceeds256MiB,
        budgetLabelKo,
        summaryKo: "SketchUp(.skp) 헤더 시그니처를 확인하지 못했습니다.",
        warnings: [...warnings, "유효한 .skp 헤더 시그니처가 아닙니다."],
      };
    }

    const tail = matchedSource.replace(/^[\s\S]*?SketchUp(?:\s+Model)?/iu, "");
    const verMatch = tail.match(/\{?(\d{1,4}(?:\.\d+){1,3})\}?/u);
    const skpVersion = verMatch ? verMatch[1] : null;

    return {
      fileName,
      format: "skp",
      validHeader: true,
      fileSizeBytes: safeSize,
      fileSizeMiB,
      exceeds256MiB,
      budgetLabelKo,
      summaryKo: `SketchUp Model${skpVersion ? ` v${skpVersion}` : ""} 헤더 확인`,
      skpVersion,
      warnings,
    };
  }

  return {
    fileName,
    format: "unknown",
    validHeader: false,
    fileSizeBytes: safeSize,
    fileSizeMiB,
    exceeds256MiB,
    budgetLabelKo,
    summaryKo: "미지원 파일 형식(.psd, .psb, .glb, .skp 대상)",
    warnings: [...warnings, "지원 확장자(.psd, .psb, .glb, .skp) 파일을 올려 주세요."],
  };
}
