import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import {
  Circle,
  CheckCircle2,
  ChevronRight,
  ImagePlus,
  Lasso,
  Layers3,
  Loader2,
  Paintbrush,
  Pentagon,
  Pipette,
  Square,
  Compass,
} from "lucide-react";
import { useId, type ReactElement } from "react";

// Vocabulary only. `studio-filter-menu` re-exports the same labels/kinds, but it also owns the
// draft engine and therefore statically pulls the whole filter pack (blur/curves/auto-adjust/
// color-to-alpha kernels). This panel renders a <select> of names, so it reads them from the
// dependency-free registry that is already part of the eager Studio graph.
import {
  STUDIO_FILTER_ALL_KINDS,
  STUDIO_FILTER_ALL_LABELS,
} from "./filter/studio-filter-pack-registry";
import { studioFilterTitle } from "./filter/studio-filter-names";
import { imageToolReason } from "./inspector/image-tool-reasons";
import { preloadStudioRasterRetouchRuntime } from "./render/studio-raster-retouch-preload";
import { localizeStudioInspectorRasterPolicy, localizeStudioRasterToolAvailability } from "./render/studio-raster-tool-reason-localization";
import {
  resolveStudioInspectorRasterToolPolicy,
  type StudioInspectorRasterToolPolicy,
} from "./studio-inspector-raster-tool-policy";
import { STUDIO_EASE, STUDIO_FOCUS_RING, StudioContextPill } from "./studio-panel-ui";
import { useStudioFilterDialogIntent } from "./filter/filter-dialog-intent";

import type { StudioFilterKind } from "./filter/studio-filter-menu";
import type {
  StudioRasterRecoveryAction,
  StudioRasterToolAvailability,
} from "./render/studio-raster-tool-availability";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n, useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioRasterRecoveryRequest = Readonly<{
  toolId: StudioRasterToolAvailability["tool"]["id"];
  action: StudioRasterRecoveryAction;
}>;

export interface StudioRasterToolRecoveryPanelProps {
  entries: readonly StudioRasterToolAvailability[];
  busy?: boolean;
  onRecover: (request: StudioRasterRecoveryRequest) => void;
}

/** 도구 이름과 까닭, 단추 글을 화면 언어로 바꿔 준다. 켜짐과 복구 방법은 원래 값 그대로다. */
function useRasterToolWords() {
  const t = useT();
  const korean = useI18n((state) => state.lang).startsWith("ko");
  return {
    entry: (source: StudioRasterToolAvailability): StudioRasterToolAvailability => {
      const shown = localizeStudioRasterToolAvailability(source, t);
      return { ...shown, entry: { ...shown.entry, reason: imageToolReason(shown.entry.reason, korean) } };
    },
    policy: (source: StudioRasterToolAvailability): StudioInspectorRasterToolPolicy => {
      const shown = localizeStudioInspectorRasterPolicy(resolveStudioInspectorRasterToolPolicy(source), t);
      return {
        ...shown,
        description: imageToolReason(shown.description, korean) ?? shown.description,
        unavailableReason: imageToolReason(shown.unavailableReason, korean),
      };
    },
  };
}

function gateTone(
  entry: StudioRasterToolAvailability,
): "neutral" | "accent" | "good" | "warn" {
  const policy = resolveStudioInspectorRasterToolPolicy(entry);
  if (policy.state === "ready") return "good";
  if (policy.selectable) return "accent";
  return entry.entry.action ? "warn" : "neutral";
}

function recoveryButtonLabel(
  entry: StudioRasterToolAvailability,
  policy: StudioInspectorRasterToolPolicy,
): string {
  if (policy.state === "prepare-page-composite") {
    return policy.actionLabel;
  }
  return entry.entry.action?.label ?? policy.actionLabel;
}

function prewarmStudioRasterRecoveryIntent(
  request: StudioRasterRecoveryRequest,
): void {
  if (request.action.id !== "create-editable-raster-copy") return;
  switch (request.toolId) {
    case "smudge":
    case "dodge-burn":
    case "wet-mix":
    case "heal":
    case "crop":
    case "pixel-transform":
    case "puppet-warp":
      void preloadStudioRasterRetouchRuntime().catch(() => undefined);
      return;
    case "liquify":
      void preloadStudioRasterRetouchRuntime({ liquify: true }).catch(() => undefined);
      return;
    default:
      return;
  }
}

function recoveryIntentProps(request: StudioRasterRecoveryRequest) {
  return {
    onPointerEnter: () => prewarmStudioRasterRecoveryIntent(request),
    onPointerDown: () => prewarmStudioRasterRecoveryIntent(request),
    onFocus: () => prewarmStudioRasterRecoveryIntent(request),
  };
}

/**
 * 픽셀 도구의 숨은 전제조건을 한곳에서 보여 주고, 가능한 복구는 같은 자리에서 실행한다.
 * 원본을 파괴하는 자동 변환은 하지 않으며 canonical availability의 문구와 액션만 표시한다.
 */
export function StudioRasterToolRecoveryPanel({
  entries: sourceEntries,
  busy = false,
  onRecover,
}: StudioRasterToolRecoveryPanelProps): ReactElement | null {
  const bt = useBilingual("studio.pixelToolSetup");
  const words = useRasterToolWords();
  if (sourceEntries.length === 0) return null;
  const entries = sourceEntries.map(words.entry);
  const firstRecovery = entries[0]?.entry.action ?? null;
  const sharedRecovery =
    entries.length > 1 &&
    firstRecovery !== null &&
    entries.every(
      (entry) =>
        !entry.entry.enabled &&
        entry.entry.action?.id === firstRecovery.id,
    )
      ? firstRecovery
      : null;

  return (
    <section
      aria-label={bt("픽셀 편집 준비", "Get ready to edit pixels")}
      aria-busy={busy}
      data-studio-raster-tool-recovery="true"
      className="overflow-hidden rounded-xl border border-line bg-card/50"
    >
      <header className="flex items-start gap-2 border-b border-line/60 px-3 py-2.5">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          {busy ? (
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Layers3 className="size-3.5" aria-hidden />
          )}
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-semibold tracking-tight text-fg">
            {bt("픽셀 편집 대상", "What you'll edit")}
          </span>
          <span
            role="status"
            aria-live="polite"
            className="mt-0.5 block text-xs leading-relaxed text-fg-3"
          >
            {busy
              ? r3c07StatusText("studio.panelStatus.r3c07.rasterToolRecovery.preparingCopy", "편집용 래스터 복사본을 준비 중이에요. Esc를 누르면 준비를 취소할 수 있어요.")
              : bt("원본 레이어는 그대로 두고 필요한 대상만 안전하게 준비해요.", "Your original layers stay as they are. Only what a tool needs is prepared.")}
          </span>
        </span>
      </header>

      <div className="divide-y divide-line/50">
        {entries.map((entry) => {
          const recovery = entry.entry.action;
          const policy = words.policy(entry);
          const showRecovery =
            recovery !== null &&
            (!entry.entry.enabled || policy.state === "prepare-page-composite") &&
            sharedRecovery === null;
          const reasonId = `studio-raster-${entry.tool.id}-reason`;
          return (
            <div
              key={entry.tool.id}
              data-studio-raster-tool={entry.tool.id}
              className="space-y-2 px-3 py-2.5"
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg-2">
                  {entry.entry.enabled ? (
                    <CheckCircle2 className="size-3.5 shrink-0 text-good" aria-hidden />
                  ) : (
                    <ImagePlus className="size-3.5 shrink-0 text-fg-3" aria-hidden />
                  )}
                  <span className="truncate">{entry.tool.label}</span>
                </span>
                <StudioContextPill tone={gateTone(entry)}>{policy.statusLabel}</StudioContextPill>
              </div>

              {entry.entry.reason ? (
                <p
                  id={reasonId}
                  role={entry.entry.enabled ? "status" : undefined}
                  className="text-xs leading-relaxed text-fg-3"
                >
                  {entry.entry.reason}
                </p>
              ) : null}

              {showRecovery ? (
                <button
                  type="button"
                  disabled={busy}
                  aria-describedby={entry.entry.reason ? reasonId : undefined}
                  title={policy.unavailableReason ?? undefined}
                  {...recoveryIntentProps({ toolId: entry.tool.id, action: recovery })}
                  onClick={() => onRecover({ toolId: entry.tool.id, action: recovery })}
                  className={buttonClass({
                    size: "sm",
                    variant: recovery.safety === "non-destructive-copy" ? "solid" : "quiet",
                    className: "min-h-10 w-full justify-between gap-2 pointer-coarse:min-h-11",
                  })}
                >
                  <span>{recoveryButtonLabel(entry, policy)}</span>
                  <ChevronRight className="size-3.5 shrink-0" aria-hidden />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {sharedRecovery ? (
        <footer className="border-t border-line/60 p-2.5">
          <button
            type="button"
            disabled={busy}
            {...recoveryIntentProps({
              toolId: entries[0]!.tool.id,
              action: sharedRecovery,
            })}
            onClick={() =>
              onRecover({
                toolId: entries[0]!.tool.id,
                action: sharedRecovery,
              })
            }
            className={buttonClass({
              size: "sm",
              variant:
                sharedRecovery.safety === "non-destructive-copy"
                  ? "solid"
                  : "quiet",
              className:
                "min-h-10 w-full justify-between gap-2 pointer-coarse:min-h-11",
            })}
          >
            <span>
              {formatI18nTemplate(bt("{count}개 도구용 · {action}", "For {count} tools · {action}"), {
                count: entries.length,
                action: resolveStudioInspectorRasterToolPolicy(entries[0]!).state === "prepare-page-composite"
                  ? words.policy(entries[0]!).actionLabel
                  : sharedRecovery.label,
              })}
            </span>
            <ChevronRight className="size-3.5 shrink-0" aria-hidden />
          </button>
        </footer>
      ) : null}
    </section>
  );
}

const STUDIO_INSPECTOR_PIXEL_SELECTION_TOOL_IDS = [
  "rect",
  "ellipse",
  "circle",
  "lasso",
  "poly-lasso",
  "brush",
  "wand",
  "quick-select",
  "color-range",
] as const;

export type StudioInspectorPixelSelectionToolId =
  (typeof STUDIO_INSPECTOR_PIXEL_SELECTION_TOOL_IDS)[number];

const STUDIO_INSPECTOR_PIXEL_SELECTION_TOOLS: Readonly<
  Record<
    StudioInspectorPixelSelectionToolId,
    Readonly<{
      label: readonly [ko: string, en: string];
      shortDescription: readonly [ko: string, en: string];
      icon: typeof Square;
      iconClassName?: string;
    }>
  >
> = {
  rect: {
    label: ["사각 선택", "Rectangle"],
    shortDescription: ["드래그한 사각 영역", "The box you drag"],
    icon: Square,
  },
  ellipse: {
    label: ["타원 선택", "Ellipse"],
    shortDescription: ["드래그한 타원 영역", "The ellipse you drag"],
    icon: Circle,
    iconClassName: "scale-x-125",
  },
  circle: {
    label: ["원형 선택", "Circle"],
    shortDescription: ["가로·세로가 같은 정원", "A perfect circle"],
    icon: Circle,
  },
  lasso: {
    label: ["자유 올가미", "Lasso"],
    shortDescription: ["손으로 그린 자유 영역", "The area you draw"],
    icon: Lasso,
  },
  "poly-lasso": {
    label: ["다각형 올가미", "Polygon lasso"],
    shortDescription: ["꼭짓점을 잇는 다각형", "Joins the corners you click"],
    icon: Pentagon,
  },
  brush: {
    label: ["선택 브러시", "Brush"],
    shortDescription: ["붓으로 칠한 선택 영역", "The area you paint"],
    icon: Paintbrush,
  },
  wand: {
    label: ["마술봉", "Magic wand"],
    shortDescription: ["이어진 비슷한 색 영역", "Connected similar colors"],
    icon: Compass,
  },
  "quick-select": {
    label: ["빠른 선택", "Quick select"],
    shortDescription: ["가장자리와 질감을 따라 선택", "Follows edges and texture"],
    icon: Compass,
  },
  "color-range": {
    label: ["색상 범위", "Color range"],
    shortDescription: ["추출한 색과 비슷한 영역", "Areas like the picked color"],
    icon: Pipette,
  },
};

export interface StudioInspectorPixelSelectionLauncherProps {
  availability: StudioRasterToolAvailability;
  activeTool: StudioInspectorPixelSelectionToolId | null;
  busy?: boolean;
  heading?: string;
  toolIds?: readonly StudioInspectorPixelSelectionToolId[];
  onPickTool: (tool: StudioInspectorPixelSelectionToolId) => void;
  onRecover: (request: StudioRasterRecoveryRequest) => void;
}

/**
 * Inspector의 픽셀 선택 도구 팔레트. 도구 선택과 대상 준비를 분리하여, 정확하게 합성할
 * 수 있는 벡터-only 페이지에서는 버튼을 죽이지 않고 같은 클릭으로 합성본 준비까지 잇는다.
 * 진짜 차단 상태는 `aria-disabled`로 포커스 가능한 채 유지해 정확한 사유를 읽을 수 있다.
 */
export function StudioInspectorPixelSelectionLauncher({
  availability,
  activeTool,
  busy = false,
  heading,
  toolIds = STUDIO_INSPECTOR_PIXEL_SELECTION_TOOL_IDS,
  onPickTool,
  onRecover,
}: StudioInspectorPixelSelectionLauncherProps): ReactElement {
  const bt = useBilingual("studio.pixelToolSetup");
  const words = useRasterToolWords();
  const descriptionId = useId();
  const titleId = `${descriptionId}-title`;
  const policy = words.policy(availability);
  const recovery = words.entry(availability).entry.action;
  const statusDescription = busy && policy.selectable
    ? r3c07StatusText("studio.panelStatus.r3c07.rasterToolRecovery.preparingComposite", "페이지 합성본을 준비 중이에요. 다른 선택 도구를 누르면 마지막에 고른 도구로 이어서 실행해요.")
    : policy.description;

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={busy}
      data-studio-inspector-selection-launcher="true"
      data-studio-raster-entry-state={policy.state}
      className="space-y-2.5 rounded-xl border border-line bg-card/50 p-2.5"
    >
      <header className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span
            id={titleId}
            className="flex items-center gap-1.5 text-xs font-semibold tracking-tight text-fg"
          >
            {busy ? (
              <Loader2
                className="size-3.5 shrink-0 animate-spin text-accent motion-reduce:animate-none"
                aria-hidden
              />
            ) : (
              <Square className="size-3.5 shrink-0 text-accent" aria-hidden />
            )}
            {heading ?? bt("선택 도구", "Selection tools")}
          </span>
          <span
            id={descriptionId}
            role="status"
            aria-live="polite"
            className="mt-0.5 block text-xs leading-relaxed text-fg-3"
          >
            {statusDescription}
          </span>
        </span>
        <StudioContextPill
          tone={
            policy.state === "ready"
              ? "good"
              : policy.selectable
                ? "accent"
                : availability.entry.action
                  ? "warn"
                  : "neutral"
          }
        >
          {policy.statusLabel}
        </StudioContextPill>
      </header>

      <div
        role="toolbar"
        aria-label={bt("픽셀 선택 도구", "Pixel selection tools")}
        aria-describedby={descriptionId}
        className="grid grid-cols-2 gap-1.5"
      >
        {toolIds.map((toolId) => {
          const tool = STUDIO_INSPECTOR_PIXEL_SELECTION_TOOLS[toolId];
          const label = bt(tool.label[0], tool.label[1]);
          const Icon = tool.icon;
          const active = activeTool === toolId;
          const buttonTitle = policy.selectable
            ? `${label} · ${policy.actionLabel}`
            : policy.unavailableReason ?? policy.description;
          return (
            <button
              key={toolId}
              type="button"
              aria-label={label}
              aria-pressed={active}
              aria-disabled={!policy.selectable}
              aria-describedby={descriptionId}
              title={buttonTitle}
              onClick={() => {
                if (!policy.selectable) return;
                onPickTool(toolId);
              }}
              className={cn(
                "group min-h-11 rounded-lg border px-2.5 py-2 text-left pointer-coarse:min-h-11",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
                active
                  ? "border-accent bg-accent-soft text-accent shadow-sm"
                  : policy.selectable
                    ? "border-line bg-canvas/60 text-fg-2 hover:border-line-strong hover:bg-raised"
                    : "cursor-not-allowed border-line/70 bg-canvas/35 text-fg-3 opacity-65",
              )}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon
                  className={cn("size-3.5 shrink-0", tool.iconClassName)}
                  aria-hidden
                />
                <span className="truncate">{label}</span>
              </span>
              <span className="mt-0.5 block truncate pl-5 text-xs font-medium text-fg-3">
                {active ? bt("선택됨", "Selected") : bt(tool.shortDescription[0], tool.shortDescription[1])}
              </span>
            </button>
          );
        })}
      </div>

      <p className="rounded-lg border border-line/70 bg-canvas/45 px-2.5 py-2 text-xs leading-relaxed text-fg-3">
        <span className="font-semibold text-fg-2">{policy.actionLabel}</span>
        {policy.selectable && policy.state !== "ready"
          ? bt(" · 원본 레이어는 그대로 남아요.", " · your original layers stay as they are.")
          : null}
      </p>

      {!policy.selectable && recovery ? (
        <button
          type="button"
          aria-describedby={descriptionId}
          onClick={() =>
            onRecover({
              toolId: availability.tool.id,
              action: recovery,
            })
          }
          className={buttonClass({
            size: "sm",
            variant:
              recovery.safety === "non-destructive-copy"
                ? "solid"
                : "quiet",
            className:
              "min-h-10 w-full justify-between gap-2 pointer-coarse:min-h-11",
          })}
        >
          <span>{recovery.label}</span>
          <ChevronRight className="size-3.5 shrink-0" aria-hidden />
        </button>
      ) : null}
    </section>
  );
}

export interface StudioInspectorFilterLauncherProps {
  availability: StudioRasterToolAvailability;
  busy?: boolean;
  onRecover: (request: StudioRasterRecoveryRequest) => void;
  onSelect: (kind: StudioFilterKind) => void;
}

/**
 * 이미지가 선택되지 않아도 페이지 합성본으로 필터를 시작할 수 있는 Inspector 진입점.
 * 벡터/선 선택에서는 자동 준비와 명시적 복사본 준비를 함께 보여 주어 숨은 래스터 전환을 없앤다.
 */
export function StudioInspectorFilterLauncher({
  availability,
  busy = false,
  onRecover,
  onSelect,
}: StudioInspectorFilterLauncherProps): ReactElement {
  const bt = useBilingual("studio.pixelToolSetup");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const preloadStudioFilterDialog = useStudioFilterDialogIntent();
  const words = useRasterToolWords();
  const descriptionId = useId();
  const shown = words.entry(availability);
  const gate = shown.entry;
  const policy = words.policy(availability);
  const disabled = busy || !policy.selectable;
  const recovery = gate.action;
  const targetLabel = policy.targetLabel;
  const preparesEffectCopy =
    policy.state === "prepare-page-composite" &&
    recovery?.id === "create-editable-raster-copy";
  const description = busy
    ? preparesEffectCopy
      ? bt("효과용 이미지 복사본을 만드는 중이에요. 다 만들면 고른 효과가 자동으로 열려요. Esc를 누르면 취소할 수 있어요.", "Making an image copy for the effect. The effect opens when it's ready. Press Esc to cancel.")
      : bt("원본은 그대로 두고 필터 미리보기를 준비하고 있어요.", "Getting the filter preview ready. The original stays as it is.")
    : preparesEffectCopy
      ? bt("효과를 고르면 지금 보이는 결과를 새 이미지 복사본으로 준비하고 바로 미리보기를 열어요.", "Pick an effect, and what you see now is copied into a new image with a preview.")
      : policy.description;

  return (
    <section
      aria-labelledby={`${descriptionId}-title`}
      aria-busy={busy}
      data-studio-inspector-filter-launcher="true"
      data-studio-raster-entry-state={policy.state}
      className="space-y-2.5 rounded-xl border border-line bg-card/50 p-2.5"
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3
            id={`${descriptionId}-title`}
            className="flex items-center gap-1.5 text-xs font-semibold tracking-tight text-fg"
          >
            <Compass className="size-3.5 text-accent" aria-hidden />
            {bt("필터 갤러리", "Filter gallery")}
          </h3>
          <p id={descriptionId} className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {description}
          </p>
        </div>
        <StudioContextPill
          tone={
            policy.state === "ready"
              ? "good"
              : policy.selectable
                ? "accent"
                : recovery
                  ? "warn"
                  : "neutral"
          }
        >
          {preparesEffectCopy ? bt("자동 준비", "Set up for you") : policy.statusLabel}
        </StudioContextPill>
      </header>

      {preparesEffectCopy ? (
        <div
          role="note"
          aria-label={bt("효과 적용 안내", "How effects are applied")}
          className="space-y-2 rounded-xl border border-accent/30 bg-accent-soft/45 px-2.5 py-2.5"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-fg">
                {bt("선과 도형 원본은 그대로 남아요", "Your lines and shapes stay as they are")}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                {bt("필요하면 지금 화면을 새 이미지(래스터) 레이어로 준비해요. 원본을 덮어쓰거나 삭제하지 않아 나중에 선을 다시 수정할 수 있어요.", "If needed, what you see now becomes a new image layer. The originals aren't replaced or deleted, so you can still edit the lines later.")}
              </p>
            </div>
          </div>
          <ol
            aria-label={bt("효과 적용 단계", "Steps")}
            className="grid grid-cols-3 gap-1.5 text-center text-xs font-semibold text-fg-2"
          >
            <li className="rounded-md border border-line/70 bg-canvas/65 px-1.5 py-1.5">
              <span className="mr-1 text-accent">1</span>{bt("효과 선택", "Pick an effect")}
            </li>
            <li className="rounded-md border border-line/70 bg-canvas/65 px-1.5 py-1.5">
              <span className="mr-1 text-accent">2</span>{bt("복사본 준비", "Make a copy")}
            </li>
            <li className="rounded-md border border-line/70 bg-canvas/65 px-1.5 py-1.5">
              <span className="mr-1 text-accent">3</span>{bt("미리보기 조절", "Adjust it")}
            </li>
          </ol>
        </div>
      ) : null}

      <label
        title={
          policy.selectable
            ? preparesEffectCopy
              ? bt("효과를 고르면 이미지 복사본을 자동으로 준비하고 미리보기를 열어요.", "Pick an effect, and a copy is made and previewed for you.")
              : policy.actionLabel
            : policy.unavailableReason ?? undefined
        }
        className={cn(
          "flex min-h-10 items-center gap-2 rounded-lg border border-line bg-canvas/65 px-2.5",
          STUDIO_EASE,
          "focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30 pointer-coarse:min-h-11",
          disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-line-strong hover:bg-raised/70",
        )}
      >
        {busy ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-accent motion-reduce:animate-none" aria-hidden />
        ) : (
          <Compass className="size-4 shrink-0 text-accent" aria-hidden />
        )}
        <select
          data-select-native
          aria-describedby={descriptionId}
          aria-label={say("{target} 필터 선택", "Pick a filter for: {target}", { target: targetLabel })}
          defaultValue=""
          disabled={disabled}
          onFocus={disabled ? undefined : preloadStudioFilterDialog}
          onPointerDown={disabled ? undefined : preloadStudioFilterDialog}
          onPointerEnter={disabled ? undefined : preloadStudioFilterDialog}
          onChange={(event) => {
            const kind = event.currentTarget.value as StudioFilterKind;
            if (!kind) return;
            onSelect(kind);
            event.currentTarget.value = "";
          }}
          className={cn(
            "min-w-0 flex-1 cursor-pointer appearance-none bg-transparent text-xs font-semibold text-fg outline-none",
            disabled && "cursor-not-allowed",
          )}
        >
          <option value="" disabled>
            {busy
              ? r3c07StatusText("studio.panelStatus.r3c07.rasterToolRecovery.preparingPreview", "미리보기 준비 중…")
              : preparesEffectCopy
                ? bt("효과를 고르세요. 복사본은 자동으로 준비돼요", "Pick an effect. A copy is made for you")
                : bt("필터 선택…", "Pick a filter…")}
          </option>
          {STUDIO_FILTER_ALL_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {studioFilterTitle(bt, kind, STUDIO_FILTER_ALL_LABELS[kind])}
            </option>
          ))}
        </select>
        <ChevronRight className="size-3.5 shrink-0 rotate-90 text-fg-3" aria-hidden />
      </label>

      {gate.reason && !preparesEffectCopy ? (
        <p
          role="status"
          className="rounded-lg border border-line/70 bg-canvas/45 px-2.5 py-2 text-xs leading-relaxed text-fg-3"
        >
          {gate.reason}
        </p>
      ) : null}

      {preparesEffectCopy && recovery ? (
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={busy}
            aria-describedby={descriptionId}
            title={bt("효과를 고르기 전에 이미지(래스터) 복사본을 직접 준비해요.", "Make the image copy yourself before picking an effect.")}
            {...recoveryIntentProps({ toolId: availability.tool.id, action: recovery })}
            onClick={() => onRecover({ toolId: availability.tool.id, action: recovery })}
            className={cn(
              buttonClass({
                size: "sm",
                variant: "solid",
                className: "min-h-10 w-full justify-between gap-2 pointer-coarse:min-h-11",
              }),
              STUDIO_FOCUS_RING,
            )}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {busy ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : (
                <ImagePlus className="size-3.5 shrink-0" aria-hidden />
              )}
              <span className="truncate">
                {busy ? r3c07StatusText("studio.panelStatus.r3c07.rasterToolRecovery.preparingEffectCopy", "효과용 이미지 복사본 준비 중…") : bt("효과용 이미지 복사본 먼저 만들기", "Make the image copy first")}
              </span>
            </span>
            <ChevronRight className="size-3.5 shrink-0" aria-hidden />
          </button>
          <p className="px-1 text-xs leading-relaxed text-fg-3">
            {bt("‘래스터 변환’이 필요할 때 쓰는 안전한 방식이에요. 새 레이어만 만들고 원본은 그대로 둬요.", "A safe way to rasterize. It only adds a new layer and leaves the originals alone.")}
          </p>
        </div>
      ) : !policy.selectable && recovery ? (
        <button
          type="button"
          disabled={busy}
          aria-describedby={descriptionId}
          title={policy.unavailableReason ?? undefined}
          onClick={() => onRecover({ toolId: availability.tool.id, action: recovery })}
          className={cn(
            buttonClass({
              size: "sm",
              variant: recovery.safety === "non-destructive-copy" ? "solid" : "quiet",
              className: "min-h-10 w-full justify-between gap-2 pointer-coarse:min-h-11",
            }),
            STUDIO_FOCUS_RING,
          )}
        >
          <span>{recoveryButtonLabel(shown, policy)}</span>
          <ChevronRight className="size-3.5 shrink-0" aria-hidden />
        </button>
      ) : null}
    </section>
  );
}
