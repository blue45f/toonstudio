/* eslint-disable react-refresh/only-export-components -- 분리된 프로젝트 생성 헬퍼 컴포넌트와 정적 선택지 빌더를 함께 소유한다 */
import {
  Box,
  BriefcaseBusiness,
  Clapperboard,
  FileImage,
  LayoutTemplate,
  Presentation,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import type {
  StudioProjectCollaboration,
  StudioProjectFormat,
  StudioProjectPurpose,
  StudioProjectStartPoint,
} from "../project/project-definition";
import {
  STUDIO_AUXILIARY_WORKSPACE_OPTIONS,
  STUDIO_PROJECT_COLLABORATION_OPTIONS,
  STUDIO_PROJECT_FORMAT_PROFILES,
  STUDIO_PROJECT_START_POINT_OPTIONS,
  studioProjectFormatFromLegacy,
  type StudioAuxiliaryWorkspaceOption,
} from "../project/project-format-catalog";
import {
  STUDIO_DOCUMENT_DPI_DEFAULT,
  STUDIO_DOCUMENT_DPI_MAX,
  STUDIO_DOCUMENT_DPI_MIN,
} from "../project/project-document-reader";
import type { StudioProjectKind } from "../project/project-library-store";
import { studioWorkHeightRange } from "../workspace/local-canvas-seed";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type {
  WebtoonOnboardingGoalId,
  WebtoonStartingPointId,
  WebtoonTeamModelId,
} from "@/shared/lib/webtoon-production-onboarding";

export type Choice<T extends string> = {
  readonly id: T;
  readonly labelKo: string;
  readonly labelEn: string;
};

export type AuxiliaryKind = StudioAuxiliaryWorkspaceOption["id"];

export const AUXILIARY_ICONS: Readonly<Record<AuxiliaryKind, LucideIcon>> = {
  storyboard: Clapperboard,
  image: FileImage,
  "three-d": Box,
  design: LayoutTemplate,
  slides: Presentation,
};

export const COLLABORATION_ICONS: Readonly<Record<StudioProjectCollaboration, LucideIcon>> = {
  solo: UserRound,
  team: UsersRound,
  client: BriefcaseBusiness,
};

export const CREATE_DISABLED_REASON_ID = "studio-create-disabled-reason";
export const CREATE_SIZE_REASON_ID = "studio-create-size-reason";
export const PROJECT_TITLE_INPUT_ID = "studio-mode-project-title";
export const CANVAS_WIDTH_INPUT_ID = "studio-mode-canvas-width";
export const CANVAS_HEIGHT_INPUT_ID = "studio-mode-canvas-height";
/** 이보다 넓은 그림은 브라우저가 한 장으로 만들지 못해 고른 크기로 내보낼 수 없다. */
export const CANVAS_WIDTH_MAX = 16_384;

export interface StudioCreateSizeError {
  readonly field: "width" | "height";
  readonly ko: string;
  readonly en: string;
  readonly values: Readonly<Record<string, string>>;
}

function parseCanvasDimension(raw: string): number | null {
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/** 직접 입력한 크기. 편집기가 열 수 없는 크기면 만들기 전에 까닭을 알린다. */
export function readStudioCreateSize(raw: { readonly width: string; readonly height: string }): {
  readonly width: number | null;
  readonly height: number | null;
  readonly error: StudioCreateSizeError | null;
} {
  const width = parseCanvasDimension(raw.width), height = parseCanvasDimension(raw.height);
  if (width === null || width > CANVAS_WIDTH_MAX) {
    return { width: null, height, error: {
      field: "width", values: { max: CANVAS_WIDTH_MAX.toLocaleString("en-US") },
      ko: "너비는 1~{max}px 사이의 정수로 입력해 주세요.",
      en: "Enter the width as a whole number from 1 to {max}px.",
    } };
  }
  const range = studioWorkHeightRange(width);
  if (height === null || height < range.min || height > range.max) {
    return { width, height: null, error: {
      field: "height", values: { width: width.toLocaleString("en-US"), min: range.min.toLocaleString("en-US"), max: range.max.toLocaleString("en-US") },
      ko: "너비가 {width}px이면 높이는 {min}~{max}px까지 만들 수 있어요. 더 긴 원고는 페이지를 나눠 주세요.",
      en: "At {width}px wide, the height can be {min}–{max}px. Split longer strips into pages.",
    } };
  }
  return { width, height, error: null };
}

export function studioCreateSizeErrorText(error: StudioCreateSizeError, bt: (ko: string, en: string) => string): string {
  return bt(error.ko, error.en).replace(/\{(\w+)\}/gu, (_, key: string) => error.values[key] ?? "");
}

/** ?dpi=의 인쇄 해상도를 읽는다. 없거나 범위 밖이면 표준 300 DPI를 쓴다. */
export function requestedDpi(raw: string | null): number {
  if (raw === null) return STUDIO_DOCUMENT_DPI_DEFAULT;
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < STUDIO_DOCUMENT_DPI_MIN || value > STUDIO_DOCUMENT_DPI_MAX) {
    return STUDIO_DOCUMENT_DPI_DEFAULT;
  }
  return value;
}

/** 가져온 아이디어 칩에서 제목 입력칸으로 바로 이동한다(모션 감소 설정을 따른다). */
export function focusProjectTitle(): void {
  const input = document.getElementById(PROJECT_TITLE_INPUT_ID);
  if (!(input instanceof HTMLInputElement)) return;
  const reduceMotion = typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  input.scrollIntoView?.({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
  input.focus({ preventScroll: true });
  input.select();
}

export function requestedFormat(
  format: string | null,
  kind: string | null,
  templateId: string | null,
  preset?: string | null,
): StudioProjectFormat {
  const explicit = STUDIO_PROJECT_FORMAT_PROFILES.find((profile) => profile.id === format)?.id;
  if (explicit) return explicit;
  if (preset === "instatoon-square") return "cuttoon";
  return studioProjectFormatFromLegacy(kind, templateId) ?? "vertical-webtoon";
}

export function requestedCollaboration(
  collabParam: string | null,
  onboardingTeam: WebtoonTeamModelId | undefined,
): StudioProjectCollaboration {
  const explicit = STUDIO_PROJECT_COLLABORATION_OPTIONS.find((option) => option.id === collabParam)?.id;
  return explicit ?? projectCollaborationFromOnboarding(onboardingTeam);
}

export function requestedSizeOverride(
  widthParam: string | null,
  heightParam: string | null,
  fallbackWidth: number,
  fallbackHeight: number,
): { width: string; height: string } | null {
  const parsedWidth = widthParam !== null ? parseCanvasDimension(widthParam) : null;
  const parsedHeight = heightParam !== null ? parseCanvasDimension(heightParam) : null;
  if (parsedWidth === null && parsedHeight === null) return null;
  return {
    width: String(parsedWidth ?? fallbackWidth),
    height: String(parsedHeight ?? fallbackHeight),
  };
}

export function requestedAuxiliary(
  format: string | null,
  kind: string | null,
  templateId: string | null,
): StudioAuxiliaryWorkspaceOption | null {
  if (format || studioProjectFormatFromLegacy(kind, templateId)) return null;
  return STUDIO_AUXILIARY_WORKSPACE_OPTIONS.find((option) => option.id === kind) ?? null;
}

export function normalizedRequestedTemplate(
  format: StudioProjectFormat,
  templateId: string | null,
): string | null {
  if (format === "cuttoon" && templateId === "webtoon-four-cut") return "cuttoon-square-4";
  if (format === "page-comic" && templateId === "webtoon-page") return "page-comic-digital-8";
  if (format === "motion-toon" && (templateId === "motion-webtoon" || templateId === "animation-short")) {
    return "motion-toon-vertical";
  }
  if (!templateId) return null;
  // 스토리 템플릿 id가 형식 템플릿 선택에 섞이지 않게, 해당 형식의
  // 템플릿 목록에 있는 id만 그대로 쓴다. 없으면 기본 템플릿을 쓴다.
  const profile = STUDIO_PROJECT_FORMAT_PROFILES.find((candidate) => candidate.id === format);
  return profile?.templates.some((template) => template.id === templateId) ? templateId : null;
}

/** `?start=`로 넘어온 시작점(작품 홈의 한 줄 아이디어 등). 모르는 값은 무시한다. */
export function requestedStartPoint(value: string | null): StudioProjectStartPoint | null {
  return STUDIO_PROJECT_START_POINT_OPTIONS.find((option) => option.id === value)?.id ?? null;
}

export function projectStartPointFromOnboarding(
  value: WebtoonStartingPointId | undefined,
): StudioProjectStartPoint {
  if (value === "script") return "script";
  if (value === "storyboard") return "storyboard";
  if (value === "finished-art" || value === "serializing") return "files";
  return "idea";
}

export function onboardingStartPointFromProject(
  value: StudioProjectStartPoint,
): WebtoonStartingPointId {
  if (value === "script") return "script";
  if (value === "storyboard") return "storyboard";
  if (value === "files") return "finished-art";
  return "idea";
}

export function projectPurposeFromOnboarding(
  value: WebtoonOnboardingGoalId | undefined,
): StudioProjectPurpose {
  if (value === "pitch") return "portfolio";
  if (value === "contracted") return "client-work";
  return "serial";
}

export function projectCollaborationFromOnboarding(
  value: WebtoonTeamModelId | undefined,
): StudioProjectCollaboration {
  return value && value !== "solo" ? "team" : "solo";
}

export function standaloneDocumentTitle(
  kind: StudioProjectKind,
  title: string,
  locale: "ko" | "en",
): string {
  if (kind === "slides") return locale === "ko" ? "발표 자료" : "Presentation";
  if (kind === "storyboard") return locale === "ko" ? "첫 스토리보드" : "First storyboard";
  if (kind === "three-d") return locale === "ko" ? "첫 3D 장면" : "First 3D scene";
  return locale === "ko" ? `${title} 작업 문서` : `${title} working document`;
}

export function hrefWithFormat(href: string, format: StudioProjectFormat): string {
  const [pathname = href, rawSearch = ""] = href.split("?", 2);
  const search = new URLSearchParams(rawSearch);
  search.set("format", format);
  return `${pathname}?${search.toString()}`;
}

export function OnboardingSelect<T extends string>({
  id,
  label,
  value,
  choices,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: T;
  readonly choices: readonly Choice<T>[];
  readonly onChange: (next: T) => void;
}) {
  const bt = useBilingual("StudioModeProjectCreatePage.onboardingSelect");
  return (
    <label className="text-xs font-bold text-fg-2" htmlFor={id}>
      {label}
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="mt-2 min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm font-bold text-fg outline-none focus:border-accent"
      >
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {bt(choice.labelKo, choice.labelEn)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function studioCreateStepTitle(step: 1 | 2 | 3, translate: (ko: string, en: string) => string): string {
  if (step === 1) return translate("새 작품 만들기", "Create a new work");
  if (step === 2) return translate("이름과 기본 크기", "Name and starting size");
  return translate("시작할 준비가 됐나요?", "Ready to start?");
}
