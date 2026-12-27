import type { ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { FormStepSection } from "@/shared/components/layout/FormStepSection";
import { cn } from "@/shared/lib/utils";
import { STUDIO_AUXILIARY_WORKSPACE_OPTIONS, STUDIO_PROJECT_COLLABORATION_OPTIONS, STUDIO_PROJECT_FORMAT_PROFILES,
  STUDIO_PROJECT_PURPOSE_OPTIONS, STUDIO_PROJECT_START_POINT_OPTIONS, studioFormatPigmentDomain,
  type StudioAuxiliaryWorkspaceOption, type StudioProjectFormatProfile } from "../project/project-format-catalog";
import type { StudioProjectCollaboration, StudioProjectFormat, StudioProjectPurpose, StudioProjectStartPoint } from "../project/project-definition";
import { StudioProjectFormatVisual } from "./StudioProjectFormatPreview";
import {
  persistStudioFormatStarterBundle,
  resolveStudioFormatStarterBundle,
} from "./studio-workflow-stage-desk";

type PigmentDomain = "draw" | "3d" | "character" | "market" | "collab";

const FORMAT_EMBLEMS: Readonly<Record<StudioProjectFormat, string>> = {
  "vertical-webtoon": "/brand/toonstudio-premium-icons/canvas.webp",
  cuttoon: "/brand/toonstudio-premium-icons/story.webp",
  "page-comic": "/brand/toonstudio-premium-icons/projects.webp",
  "motion-toon": "/brand/toonstudio-premium-icons/create.webp",
  illustration: "/brand/toonstudio-premium-icons/character.webp",
};

const AUXILIARY_META: Readonly<Record<string, { readonly icon: string; readonly domain: PigmentDomain }>> = {
  storyboard: { icon: "/brand/toonstudio-premium-icons/story.webp", domain: "character" },
  image: { icon: "/brand/toonstudio-premium-icons/canvas.webp", domain: "draw" },
  "three-d": { icon: "/brand/toonstudio-premium-icons/background.webp", domain: "3d" },
  design: { icon: "/brand/toonstudio-premium-icons/materials.webp", domain: "market" },
  slides: { icon: "/brand/toonstudio-premium-icons/projects.webp", domain: "collab" },
};

const PURPOSE_META: Readonly<Record<StudioProjectPurpose, { readonly icon: string; readonly domain: PigmentDomain }>> = {
  serial: { icon: "/brand/toonstudio-premium-icons/projects.webp", domain: "draw" },
  portfolio: { icon: "/brand/toonstudio-premium-icons/assets.webp", domain: "3d" },
  brand: { icon: "/brand/toonstudio-premium-icons/create.webp", domain: "character" },
  "client-work": { icon: "/brand/toonstudio-premium-icons/materials.webp", domain: "market" },
};

const COLLAB_META: Readonly<Record<StudioProjectCollaboration, { readonly icon: string; readonly domain: PigmentDomain }>> = {
  solo: { icon: "/brand/toonstudio-premium-icons/space.webp", domain: "draw" },
  team: { icon: "/brand/toonstudio-premium-icons/team.webp", domain: "collab" },
  client: { icon: "/brand/toonstudio-premium-icons/community.webp", domain: "3d" },
};

function ChoiceEmblem({ src, domain, size = "sm" }: { readonly src: string; readonly domain: PigmentDomain; readonly size?: "xs" | "sm" }) {
  return (
    <span
      aria-hidden="true"
      data-spectrum-domain={domain}
      className={cn("atelier-emblem-stage", size === "xs" ? "size-8 p-1" : "size-10 p-1.5")}
    >
      <img src={src} alt="" width={size === "xs" ? 24 : 32} height={size === "xs" ? 24 : 32} loading="lazy" decoding="async" className="size-full object-contain" />
    </span>
  );
}

const PRIMARY_FORMAT_IDS: ReadonlySet<StudioProjectFormat> = new Set([
  "vertical-webtoon",
  "cuttoon",
  "page-comic",
]);

/** 형식 선택 UI만 분리한다. 생성·템플릿·착지 상태의 권위는 부모에 남긴다. */
export function StudioCreateFormatStep({ format, auxiliary, locale, onFormat, onAuxiliary, primaryAction }: {
  readonly format: StudioProjectFormatProfile; readonly auxiliary: StudioAuxiliaryWorkspaceOption | null;
  readonly locale: "ko" | "en"; readonly onFormat: (profile: StudioProjectFormatProfile) => void;
  readonly onAuxiliary: (option: StudioAuxiliaryWorkspaceOption) => void;
  readonly primaryAction: ReactNode;
}) {
  const bt = useBilingual("StudioModeProjectCreatePage");
  const primaryFormats = STUDIO_PROJECT_FORMAT_PROFILES.filter((profile) => PRIMARY_FORMAT_IDS.has(profile.id));
  const secondaryFormats = STUDIO_PROJECT_FORMAT_PROFILES.filter((profile) => !PRIMARY_FORMAT_IDS.has(profile.id));
  const secondaryFormatSelected = !auxiliary && !PRIMARY_FORMAT_IDS.has(format.id);
  const starterBundle = resolveStudioFormatStarterBundle(format.id);

  function renderFormatButton(profile: StudioProjectFormatProfile) {
    const active = !auxiliary && profile.id === format.id;
    const pigment = studioFormatPigmentDomain(profile.id);
    return (
      <button
        key={profile.id}
        type="button"
        aria-pressed={active}
        data-studio-create-format={profile.id}
        data-format-pigment={pigment}
        data-spectrum-domain={pigment}
        onClick={() => {
          persistStudioFormatStarterBundle(profile.id);
          onFormat(profile);
        }}
        className={cn(
          "atelier-chromatic-card studio-create-format-card relative min-h-11 min-w-0 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [word-break:keep-all]",
          active
            ? "is-active border-accent bg-panel"
            : "border-line bg-panel hover:border-line-strong hover:bg-raised",
        )}
      >
        <span className="studio-create-format-art relative block" aria-hidden="true">
          <StudioProjectFormatVisual profile={profile} active={active} className="studio-create-format-preview" />
        </span>
        <span className="mt-3 flex items-center gap-2">
          <img
            src={FORMAT_EMBLEMS[profile.id]}
            alt=""
            width={22}
            height={22}
            loading="lazy"
            decoding="async"
            aria-hidden="true"
            className="size-5 shrink-0 object-contain"
          />
          <strong className="min-w-0 break-words text-sm text-fg [word-break:keep-all]">{bt(profile.titleKo, profile.titleEn)}</strong>
        </span>
        {active ? (
          <span className="studio-create-format-selected inline-flex items-center gap-1">
            <Check size={12} aria-hidden="true" />
            {bt("선택됨", "Selected")}
          </span>
        ) : null}
      </button>
    );
  }

  return (
          <FormStepSection
            step={1}
            titleId="studio-format-title"
            title={bt("만들 작품 형식을 골라 주세요", "Choose the format to create")}
            className="studio-create-format-section"
          >
            <div
              className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3"
              data-studio-format-count={primaryFormats.length}
              data-first-screen-cards="3"
            >
              {primaryFormats.map(renderFormatButton)}
            </div>

            <p
              className="studio-create-format-description [word-break:keep-all]"
              role="status"
              aria-atomic="true"
              data-testid={auxiliary ? undefined : "studio-format-starter-summary"}
              data-starter-format={auxiliary ? undefined : starterBundle.formatId}
              data-starter-canvas={auxiliary ? undefined : `${starterBundle.canvasWidth}x${starterBundle.canvasHeight}`}
              data-starter-pen-width={auxiliary ? undefined : starterBundle.penWidth}
              data-starter-balloon-font-size={auxiliary ? undefined : starterBundle.balloonFontSize}
              data-starter-export-preset={auxiliary ? undefined : starterBundle.exportPresetId}
            >
              {auxiliary
                ? `${bt(auxiliary.titleKo, auxiliary.titleEn)} · ${bt(auxiliary.descriptionKo, auxiliary.descriptionEn)}`
                : locale === "ko" ? starterBundle.summaryKo : starterBundle.summaryEn}
            </p>

            {primaryAction}

            <details
              className="group mt-4 border-t border-line pt-1"
              open={Boolean(auxiliary) || secondaryFormatSelected || undefined}
              data-studio-auxiliary-workspaces="true"
            >
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-1 text-sm font-bold text-fg-2 transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="text-fg">{bt("직접 고르기", "Choose manually")}</span>
                  <span className="ml-2 text-xs font-medium text-fg-2">
                    {bt("모션툰·일러스트 · 단일 작업실", "Motion toon, illustration & standalone workspaces")}
                  </span>
                </span>
                <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
              </summary>
              <div className="grid gap-4 border-t border-line py-3">
                <div>
                  <p className="mb-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                    {bt("다른 형식", "Other formats")}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 sm:max-w-lg">
                    {secondaryFormats.map(renderFormatButton)}
                  </div>
                </div>
                <div className="border-t border-line pt-3">
                  <p className="mb-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                    {bt("작품 프로젝트가 아닌 단일 작업실로 시작", "Start with a standalone workspace")}
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    {STUDIO_AUXILIARY_WORKSPACE_OPTIONS.map((option) => {
                      const meta = AUXILIARY_META[option.id] ?? { icon: "/brand/toonstudio-premium-icons/create.webp", domain: "draw" as const };
                      const active = auxiliary?.id === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={active}
                          data-studio-auxiliary-kind={option.id}
                          data-spectrum-domain={meta.domain}
                          onClick={(event) => {
                            onAuxiliary(option);
                            event.currentTarget.closest("section")?.querySelector<HTMLElement>("[data-studio-create-step-next]")?.focus();
                          }}
                          className={cn(
                            "atelier-chromatic-card min-h-24 rounded-xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [word-break:keep-all]",
                            active ? "border-accent bg-card" : "border-line bg-card hover:bg-raised",
                          )}
                        >
                          <ChoiceEmblem src={meta.icon} domain={meta.domain} size="sm" />
                          <strong className="mt-2.5 block text-xs font-semibold text-fg">{bt(option.titleKo, option.titleEn)}</strong>
                          <span className="mt-1 line-clamp-2 block text-xs leading-5 text-fg-2">
                            {bt(option.descriptionKo, option.descriptionEn)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </details>
          </FormStepSection>
  );
}

export type StudioCreateStartChoice = StudioProjectStartPoint | "editor";

const EDITOR_START = {
  id: "editor", titleKo: "편집기에서 바로 시작", titleEn: "Start in the editor",
  descriptionKo: "선택한 크기로 첫 문서를 열어요.", descriptionEn: "Open the first document at the selected size.",
} as const;

const START_WORKSPACES: Record<StudioCreateStartChoice, { readonly icon: string; readonly domain: PigmentDomain; readonly ko: string; readonly en: string }> = {
  editor: { icon: "/brand/toonstudio-premium-icons/canvas.webp", domain: "draw", ko: EDITOR_START.titleKo, en: EDITOR_START.titleEn },
  idea: { icon: "/brand/toonstudio-premium-icons/story.webp", domain: "character", ko: "이야기 기획", en: "Story planning" },
  script: { icon: "/brand/toonstudio-premium-icons/create.webp", domain: "collab", ko: "대본 작성", en: "Script writing" },
  storyboard: { icon: "/brand/toonstudio-premium-icons/projects.webp", domain: "3d", ko: "콘티·이미지 배치", en: "Storyboard and image layout" },
  files: { icon: "/brand/toonstudio-premium-icons/assets.webp", domain: "market", ko: "파일 가져오기", en: "Import files" },
};

export function StudioCreateStartStep({ selected, editorEntry, allowEditor = editorEntry, onStartPoint }: {
  readonly selected: StudioCreateStartChoice;
  readonly editorEntry: boolean;
  readonly allowEditor?: boolean;
  readonly onStartPoint: (value: StudioCreateStartChoice) => void;
}) {
  const bt = useBilingual("StudioModeProjectCreatePage");
  const options = allowEditor ? [EDITOR_START, ...STUDIO_PROJECT_START_POINT_OPTIONS] : STUDIO_PROJECT_START_POINT_OPTIONS;
  const choices = (
    <div className="mt-3 grid gap-2.5 sm:grid-cols-2" data-studio-start-options>
      {options.map((option) => {
        const meta = START_WORKSPACES[option.id];
        return (
          <button
            key={option.id} type="button" aria-pressed={selected === option.id} data-studio-start-point={option.id}
            data-spectrum-domain={meta.domain}
            onClick={() => onStartPoint(option.id)}
            className={cn(
              "atelier-chromatic-card flex min-h-14 min-w-0 items-center gap-3 rounded-xl border p-3 text-left focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]",
              selected === option.id ? "border-accent bg-card" : "border-line bg-card hover:bg-raised",
            )}
          >
            <ChoiceEmblem src={meta.icon} domain={meta.domain} size="sm" />
            <span className="min-w-0 flex-1">
              <strong className="block text-sm text-fg">
                {editorEntry ? bt(meta.ko, meta.en) : bt(option.titleKo, option.titleEn)}
              </strong>
              <span className="mt-0.5 block text-xs leading-5 text-fg-2">{bt(option.descriptionKo, option.descriptionEn)}</span>
            </span>
            {selected === option.id && <Check size={17} className="shrink-0 text-fg" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
  const choice = options.find((option) => option.id === selected);
  return (
    <FormStepSection step={3} titleId="studio-start-point-title"
      title={editorEntry ? bt("첫 작업 화면", "First workspace") : bt("지금 어디서부터 시작할까요?", "Where would you like to start?")}>
      {editorEntry && choice ? (
        <details data-studio-start-disclosure className="group mt-2">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl border border-line bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent">
            <ChoiceEmblem src={START_WORKSPACES[choice.id].icon} domain={START_WORKSPACES[choice.id].domain} size="xs" />
            <strong className="min-w-0 flex-1 text-fg [word-break:keep-all]">{bt(START_WORKSPACES[choice.id].ko, START_WORKSPACES[choice.id].en)}</strong>
            <span className="text-xs font-semibold text-fg-2">{bt("변경", "Change")}</span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
          </summary>
          {choices}
        </details>
      ) : choices}
    </FormStepSection>
  );
}

/** 작품 목적·작업 방식 선택 필드셋 — 생성 페이지 길이 예산을 유지한다. */
export function StudioCreatePurposeFieldsets({ purpose, collaboration, onPurpose, onCollaboration }: {
  readonly purpose: StudioProjectPurpose;
  readonly collaboration: StudioProjectCollaboration;
  readonly onPurpose: (value: StudioProjectPurpose) => void;
  readonly onCollaboration: (value: StudioProjectCollaboration) => void;
}) {
  const bt = useBilingual("StudioModeProjectCreatePage");
  return (
    <div className="mt-4 grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
      <fieldset>
        <legend className="text-xs font-semibold text-fg-2">{bt("제작 목적", "Production purpose")}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {STUDIO_PROJECT_PURPOSE_OPTIONS.map((option) => {
            const active = purpose === option.id;
            const meta = PURPOSE_META[option.id];
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                data-spectrum-domain={meta.domain}
                onClick={() => onPurpose(option.id)}
                className={cn(
                  "atelier-chromatic-card min-h-11 rounded-xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [word-break:keep-all]",
                  active ? "border-accent bg-accent-soft/45" : "border-line bg-panel/45 hover:bg-raised",
                )}
              >
                <span className="flex items-center gap-2">
                  <ChoiceEmblem src={meta.icon} domain={meta.domain} size="xs" />
                  <strong className="block text-xs font-semibold text-fg">{bt(option.titleKo, option.titleEn)}</strong>
                </span>
                <span className="mt-1.5 block text-xs leading-5 text-fg-2">
                  {bt(option.descriptionKo, option.descriptionEn)}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="text-xs font-semibold text-fg-2">{bt("작업 방식", "Collaboration")}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {STUDIO_PROJECT_COLLABORATION_OPTIONS.map((option) => {
            const active = collaboration === option.id;
            const meta = COLLAB_META[option.id];
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                data-spectrum-domain={meta.domain}
                onClick={() => onCollaboration(option.id)}
                className={cn(
                  "atelier-chromatic-card min-h-11 rounded-xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 [word-break:keep-all]",
                  active ? "border-accent bg-accent-soft/45" : "border-line bg-panel/45 hover:bg-raised",
                )}
              >
                <ChoiceEmblem src={meta.icon} domain={meta.domain} size="xs" />
                <strong className="mt-2 block text-xs font-semibold text-fg">{bt(option.titleKo, option.titleEn)}</strong>
                <span className="mt-1 line-clamp-2 block text-xs leading-5 text-fg-2">
                  {bt(option.descriptionKo, option.descriptionEn)}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
