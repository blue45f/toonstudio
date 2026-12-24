import { STUDIO_INTERCHANGE_CAPABILITIES } from "../studio-interchange-capabilities";

import type { StudioInterchangeCapability } from "../studio-interchange-capabilities";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type StudioFileControlActionId =
  | "archive-copy"
  | "archive-recovery"
  | "interchange-import"
  | "named-version"
  | "new-work"
  | "project-json-import"
  | "psd-import";

export interface StudioFileControlActionSpec {
  readonly id: StudioFileControlActionId;
  readonly label: string;
  readonly description: string;
  /**
   * Each entry is an AND matcher; the first matcher whose terms are all present
   * in an existing Project Center button wins. This delegates execution to the
   * established owner instead of creating a second save/import implementation.
   */
  readonly buttonMatchers: readonly (readonly string[])[];
}

export const STUDIO_FILE_CONTROL_ACTIONS: readonly StudioFileControlActionSpec[] =
  Object.freeze([
    Object.freeze({
      id: "new-work",
      label: "새 작업 준비",
      description: "템플릿이나 웹툰 마법사로 새 작업을 준비해요.",
      buttonMatchers: Object.freeze([
        Object.freeze(["빠른 시작", "새 작업"]),
        Object.freeze(["빠른 시작"]),
      ]),
    }),
    Object.freeze({
      id: "named-version",
      label: "이름 붙인 버전",
      description: "지금 그림을 남겨 두고, 나중에 이전 그림을 다시 열어요.",
      buttonMatchers: Object.freeze([
        Object.freeze(["저장 기록"]),
        Object.freeze(["버전 체크포인트"]),
        Object.freeze(["체크포인트"]),
      ]),
    }),
    Object.freeze({
      id: "archive-copy",
      label: "이 기기에 완전 사본",
      description: "원본 소재까지 담은 .toonproject.zip 아카이브를 저장해요.",
      buttonMatchers: Object.freeze([Object.freeze(["아카이브 백업"])]),
    }),
    Object.freeze({
      id: "archive-recovery",
      label: "아카이브에서 복구",
      description: "무결성을 확인한 프로젝트 아카이브를 열어요.",
      buttonMatchers: Object.freeze([
        Object.freeze(["아카이브 복구"]),
        Object.freeze(["프로젝트 아카이브", "가져오기"]),
      ]),
    }),
    Object.freeze({
      id: "project-json-import",
      label: "JSON 백업 가져오기",
      description: "가벼운 ToonStudio 프로젝트 JSON 백업을 열어요.",
      buttonMatchers: Object.freeze([
        Object.freeze(["프로젝트", "가져오기"]),
        Object.freeze(["JSON", "가져오기"]),
      ]),
    }),
    Object.freeze({
      id: "psd-import",
      label: "PSD 가져오기",
      description: "PSD의 레이어 구조와 호환성을 진단한 뒤 가져와요.",
      buttonMatchers: Object.freeze([Object.freeze(["PSD", "가져오기"])]),
    }),
    Object.freeze({
      id: "interchange-import",
      label: "ORA · CBZ · WILL · CLIP 가져오기",
      description: "공개 교환 형식의 문서를 형식별 변환기로 열어요.",
      buttonMatchers: Object.freeze([
        Object.freeze(["ORA", "CBZ", "WILL", "가져오기"]),
        Object.freeze(["ORA", "가져오기"]),
        Object.freeze(["CLIP", "가져오기"]),
      ]),
    }),
  ] satisfies readonly StudioFileControlActionSpec[]);

export function studioFileControlAction(
  id: StudioFileControlActionId,
): StudioFileControlActionSpec {
  const action = STUDIO_FILE_CONTROL_ACTIONS.find((candidate) => candidate.id === id);
  if (!action) throw new Error(`Unknown Studio file action: ${id}`);
  return action;
}

export type StudioFileCompatibilityTier =
  | "blocked"
  | "bridge"
  | "native"
  | "structured"
  | "unsupported";

export interface StudioFileCandidate {
  readonly name: string;
  readonly size: number;
  readonly type?: string;
}

export interface StudioFileCompatibilityReport {
  readonly name: string;
  readonly extension: string;
  readonly sizeBytes: number;
  readonly sizeLabel: string;
  readonly capabilityId: string | null;
  readonly capabilityLabel: string;
  readonly tier: StudioFileCompatibilityTier;
  readonly tierLabel: string;
  readonly summary: string;
  readonly risks: readonly string[];
  readonly recommendations: readonly string[];
  readonly maxFileBytes: number | null;
  readonly withinSizeBudget: boolean;
  readonly importSupport: StudioInterchangeCapability["import"] | "unknown";
  readonly uiWiring: StudioInterchangeCapability["uiWiring"]["import"] | "unknown";
  readonly actionId: StudioFileControlActionId | null;
}

const UNSUPPORTED_BRIDGES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  ".clip": Object.freeze([
    "원본 .clip 문서는 프로젝트에 보관되지 않아요. CSP에서 다시 열려면 원본을 따로 보관하세요.",
  ]),
  ".cmc": Object.freeze([
    "CLIP STUDIO의 다중 페이지 프로젝트를 페이지별 PSD/ORA와 원본 .cmc 폴더로 함께 보관하세요.",
  ]),
  ".kra": Object.freeze([
    "Krita에서 ORA 또는 PSD 사본을 만들고, 원본 .kra는 편집 기준본으로 별도 보관하세요.",
  ]),
  ".pdf": Object.freeze([
    "페이지별 PNG나 PSD로 변환한 뒤 가져오세요. PDF의 폰트, 벡터, 페이지 상자는 아직 직접 복원하지 않아요.",
  ]),
  ".ppt": Object.freeze(["슬라이드를 PNG 또는 PDF로 내보낸 뒤 페이지별로 가져오세요."]),
  ".pptx": Object.freeze(["슬라이드를 PNG 또는 PDF로 내보낸 뒤 페이지별로 가져오세요."]),
  ".doc": Object.freeze(["문서 페이지를 PDF 또는 이미지로 내보낸 뒤 가져오세요."]),
  ".docx": Object.freeze(["문서 페이지를 PDF 또는 이미지로 내보낸 뒤 가져오세요."]),
  ".ai": Object.freeze(["Illustrator에서 SVG 또는 PSD 사본을 내보낸 뒤 가져오세요."]),
  ".afdesign": Object.freeze(["Affinity Designer에서 SVG, PSD 또는 PNG 사본을 내보낸 뒤 가져오세요."]),
});

const MULTI_PART_EXTENSIONS = Object.freeze([".toonproject.zip"] as const);
const LOW_INFORMATION_MIME_TYPES = Object.freeze([
  "application/octet-stream",
  "application/zip",
  "binary/octet-stream",
] as const);

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

export function studioFileExtension(name: string): string {
  const normalized = normalizeText(name);
  const multiPart = MULTI_PART_EXTENSIONS.find((extension) => normalized.endsWith(extension));
  if (multiPart) return multiPart;
  const slash = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  const baseName = normalized.slice(slash + 1);
  const dot = baseName.lastIndexOf(".");
  if (dot <= 0 || dot === baseName.length - 1) return "";
  return baseName.slice(dot);
}

function capabilityFor(
  extension: string,
  mime: string | undefined,
): StudioInterchangeCapability | null {
  if (extension.length > 0) {
    const extensionMatch = STUDIO_INTERCHANGE_CAPABILITIES.find((capability) =>
      capability.extensions.some((candidate) => normalizeText(candidate) === extension),
    );
    if (extensionMatch) return extensionMatch;

    // A concrete but unknown extension is stronger evidence than a browser's
    // generic or spoofable MIME value. Fail closed instead of reclassifying a
    // proprietary document as the first registry entry sharing that MIME.
    return null;
  }

  const normalizedMime = normalizeText(mime ?? "");
  const lowInformationMime = LOW_INFORMATION_MIME_TYPES.some(
    (candidate) => candidate === normalizedMime,
  );
  if (normalizedMime.length === 0 || lowInformationMime) return null;

  return STUDIO_INTERCHANGE_CAPABILITIES.find((capability) =>
    capability.mime.some((candidate) => normalizeText(candidate) === normalizedMime),
  ) ?? null;
}

function importActionForExtension(extension: string): StudioFileControlActionId | null {
  if (extension === ".toonproject.zip") return "archive-recovery";
  if (extension === ".json") return "project-json-import";
  if (extension === ".psd") return "psd-import";
  if (extension === ".ora" || extension === ".cbz" || extension === ".will" || extension === ".clip" || extension === ".cmc") {
    return "interchange-import";
  }
  return null;
}

function compatibilityTier(
  capability: StudioInterchangeCapability | null,
  withinSizeBudget: boolean,
): StudioFileCompatibilityTier {
  if (!withinSizeBudget) return "blocked";
  if (!capability || capability.import === "unsupported") return "unsupported";
  if (capability.import === "engine-ready" || capability.uiWiring.import === "not-wired") {
    return "bridge";
  }
  if (capability.id === "toonproject-archive") {
    return "native";
  }
  return "structured";
}

function tierLabel(tier: StudioFileCompatibilityTier): string {
  switch (tier) {
    case "native":
      return "정식 복구 형식";
    case "structured":
      return "가져오기 가능 · 손실 확인";
    case "bridge":
      return "변환 또는 런타임 필요";
    case "blocked":
      return "용량 한도 초과";
    case "unsupported":
      return "직접 가져오기 미지원";
  }
}

function summaryFor(
  capability: StudioInterchangeCapability | null,
  tier: StudioFileCompatibilityTier,
  extension: string,
): string {
  if (extension === ".zip" && !capability) {
    return "일반 ZIP은 프로젝트 파일인지 알 수 없어요. ToonStudio가 만든 .toonproject.zip만 복구하세요.";
  }
  if (!capability) {
    return `${extension || "확장자 없는 파일"} 형식은 검증을 마친 가져오기 형식 목록에 없어요.`;
  }
  switch (tier) {
    case "native":
      return resolveJosa(`${capability.label}은(는) 프로젝트 구조와 포함된 소재를 그대로 옮기고 복구하는 정식 경로예요.`);
    case "structured":
      return resolveJosa(`${capability.label}은(는) 가져올 수 있지만 원본 앱 전용 기능은 바뀌거나 빠질 수 있어요.`);
    case "bridge":
      return `${capability.label} 가져오기는 아직 화면에 다 연결되지 않았거나, 브라우저 환경에 따라 동작이 달라져요.`;
    case "blocked":
      return `${capability.label} 파일이 한 파일당 용량 한도를 넘었어요.`;
    case "unsupported":
      return resolveJosa(`${capability.label}은(는) 아직 직접 가져올 수 없어요.`);
  }
}

export function formatStudioFileBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "알 수 없음";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"] as const;
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const fractionDigits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(fractionDigits)} ${units[unitIndex]}`;
}

export function inspectStudioFileCandidate(
  file: StudioFileCandidate,
): StudioFileCompatibilityReport {
  const extension = studioFileExtension(file.name);
  const capability = capabilityFor(extension, file.type);
  const maxFileBytes = capability?.sizeBudget.maxFileBytes ?? null;
  const withinSizeBudget = maxFileBytes === null || file.size <= maxFileBytes;
  const tier = compatibilityTier(capability, withinSizeBudget);
  const bridgeRecommendations = UNSUPPORTED_BRIDGES[extension] ?? [];
  const recommendations = [
    // Lead with the actual conversion step before general preservation advice.
    ...bridgeRecommendations,
    ...(capability?.recommendedBridge ?? []),
  ];
  const risks = capability?.lossModel ?? [];
  const actionId = tier === "blocked" || tier === "bridge" || tier === "unsupported"
    ? null
    : importActionForExtension(extension);

  return Object.freeze({
    name: file.name,
    extension,
    sizeBytes: file.size,
    sizeLabel: formatStudioFileBytes(file.size),
    capabilityId: capability?.id ?? null,
    capabilityLabel: capability?.label ?? (extension ? extension.toUpperCase() : "확장자 없는 파일"),
    tier,
    tierLabel: tierLabel(tier),
    summary: summaryFor(capability, tier, extension),
    risks: Object.freeze([...risks]),
    recommendations: Object.freeze([...recommendations]),
    maxFileBytes,
    withinSizeBudget,
    importSupport: capability?.import ?? "unknown",
    uiWiring: capability?.uiWiring.import ?? "unknown",
    actionId,
  });
}

export interface StudioRecentLocalFile {
  readonly name: string;
  readonly extension: string;
  readonly sizeBytes: number;
  readonly inspectedAt: string;
  readonly actionId: StudioFileControlActionId | null;
}

const MAX_RECENT_LOCAL_FILES = 5;

function isRecentLocalFile(value: unknown): value is StudioRecentLocalFile {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<StudioRecentLocalFile>;
  return typeof candidate.name === "string"
    && typeof candidate.extension === "string"
    && typeof candidate.sizeBytes === "number"
    && Number.isFinite(candidate.sizeBytes)
    && candidate.sizeBytes >= 0
    && typeof candidate.inspectedAt === "string"
    && Number.isFinite(Date.parse(candidate.inspectedAt))
    && (candidate.actionId === null
      || STUDIO_FILE_CONTROL_ACTIONS.some((action) => action.id === candidate.actionId));
}

export function parseStudioRecentLocalFiles(raw: string | null): readonly StudioRecentLocalFile[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Object.freeze(parsed.filter(isRecentLocalFile).slice(0, MAX_RECENT_LOCAL_FILES));
  } catch {
    return [];
  }
}

export function addStudioRecentLocalFile(
  current: readonly StudioRecentLocalFile[],
  report: StudioFileCompatibilityReport,
  inspectedAt = new Date().toISOString(),
): readonly StudioRecentLocalFile[] {
  const normalizedName = normalizeText(report.name);
  const next: StudioRecentLocalFile[] = [
    Object.freeze({
      name: report.name,
      extension: report.extension,
      sizeBytes: report.sizeBytes,
      inspectedAt,
      actionId: report.actionId,
    }),
    ...current.filter((entry) => normalizeText(entry.name) !== normalizedName),
  ];
  return Object.freeze(next.slice(0, MAX_RECENT_LOCAL_FILES));
}
