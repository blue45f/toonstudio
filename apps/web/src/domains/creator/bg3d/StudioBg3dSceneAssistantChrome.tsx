import {
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  ArrowRightLeft,
} from "lucide-react";
import { useId, type Ref } from "react";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { resolveStudioMobileTouchPlan } from "../hardware/mobile-touch-flow";
import { describeStudioBg3dEnvironmentUse } from "./studio-bg3d-environment-display";

import {
  formatHeroBg3dMegabytes,
  readBrowserHeroBg3dDeliveryContext,
  resolveHeroBg3dDeliveryAsset,
} from "./studio-bg3d-hero-tier-selector";
import {
  STUDIO_BG3D_ASSISTANT_STEPS,
  studioBg3dAssistantStepIndex,
  type StudioBg3dAssistantGoal,
  type StudioBg3dAssistantScenePreset,
  type StudioBg3dAssistantSheetState,
  type StudioBg3dAssistantStep,
} from "./studio-bg3d-scene-assistant";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function SceneAssistantTouchGuide() {
  const bt = useBilingual("SceneAssistantTouchGuide");
  const { canDo, cannotDo, tier } = resolveStudioMobileTouchPlan("bg3d");
  return (
    <details
      data-studio-mobile-touch-tier={tier}
      className="mx-3 hidden border-b border-line text-sm text-fg max-lg:block [@media(pointer:coarse)_and_(max-width:1366px)]:block"
    >
      <summary className="min-h-11 cursor-pointer py-3 font-semibold focus-visible:outline-accent">
        {bt("터치 작업 안내", "Touch editing guide")}
      </summary>
      <ul className="list-disc space-y-1 pb-2 ps-5">
        {canDo.map((entry) => <li key={entry.ko}>{bt(entry.ko, entry.en)}</li>)}
      </ul>
      {cannotDo.map((entry) => <p className="pb-3 text-fg-2" key={entry.ko}>{bt(entry.ko, entry.en)}</p>)}
    </details>
  );
}

export interface StudioBg3dAssistantAssetItem {
  readonly id: string;
  readonly contentHash?: string | null;
  readonly name: string;
  readonly thumbnail: string | null;
  readonly canUse: boolean;
}

const STEP_DOMAINS: Readonly<Record<StudioBg3dAssistantStep, "3d" | "character" | "draw" | "market">> = {
  choose: "3d",
  arrange: "character",
  frame: "draw",
  finish: "market",
};

const GOALS: readonly {
  readonly id: StudioBg3dAssistantGoal;
  readonly title: string;
  readonly iconSrc: string;
  readonly domain: "3d" | "character" | "market";
}[] = Object.freeze([
  { id: "background", title: "배경·구도", iconSrc: "/brand/toonstudio-premium-icons/background.webp", domain: "3d" },
  { id: "character", title: "인물·포즈", iconSrc: "/brand/toonstudio-premium-icons/character.webp", domain: "character" },
  { id: "props", title: "소품", iconSrc: "/brand/toonstudio-premium-icons/assets.webp", domain: "market" },
]);

export function SheetHandle({
  state,
  onChange,
  buttonRef,
  placementActive,
  onOpenInsertSettings,
  onOpenTools,
}: {
  readonly state: StudioBg3dAssistantSheetState;
  readonly onChange: (state: StudioBg3dAssistantSheetState) => void;
  readonly buttonRef: Ref<HTMLButtonElement>;
  readonly placementActive: boolean;
  readonly onOpenInsertSettings: (() => void) | undefined;
  readonly onOpenTools?: () => void;
}) {
  const bt = useBilingual("StudioBg3dSceneAssistantChrome");
  const sidePanel = useMediaQuery("(pointer: coarse) and (orientation: landscape) and (max-height: 500px) and (min-width: 560px) and (max-width: 1023px)");
  const collapse = state === "full" || (sidePanel && state === "half");
  const next = state === "peek" ? "half" : collapse ? "peek" : "full";
  const revealPlacement = placementActive && state !== "peek";
  const holdInsertSettings = placementActive && state === "peek" && Boolean(onOpenInsertSettings);
  const actionLabel = revealPlacement
    ? bt("배치 화면 보기", "Show placement")
    : holdInsertSettings ? bt("배치 확정 또는 취소 필요", "Confirm or cancel placement")
      : onOpenInsertSettings ? bt("삽입 설정 열기", "Open insert settings")
        : onOpenTools ? bt("도구 패널 펼치기", "Expand tool panel") : null;
  return (
    <button
      ref={buttonRef}
      type="button"
      className="scene-assistant__sheet-handle"
      aria-label={actionLabel ?? (collapse ? "도구 패널 접기" : "도구 패널 펼치기")}
      aria-disabled={holdInsertSettings || undefined}
      onClick={holdInsertSettings ? undefined : onOpenInsertSettings ?? onOpenTools ?? (() => onChange(revealPlacement ? "peek" : next))}
    >
      {actionLabel ? <strong className="scene-assistant__crop-preview-return-label">{actionLabel}</strong> : <span aria-hidden />}
      {!holdInsertSettings ? (revealPlacement || collapse ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />) : null}
    </button>
  );
}

export function AssistantStepper({
  step,
  onStepChange,
  finishDisabled,
  picking = false,
}: {
  readonly step: StudioBg3dAssistantStep;
  readonly onStepChange: (step: StudioBg3dAssistantStep) => void;
  readonly finishDisabled: boolean;
  /** 아직 놓은 것이 없어 다음 단계로 갈 수 없는 첫 화면. 순서 막대만 보인다. */
  readonly picking?: boolean;
}) {
  const activeIndex = studioBg3dAssistantStepIndex(step);
  return (
    <div className="border-b border-line bg-panel">
      <div aria-hidden="true" className="grid grid-cols-4 gap-1 px-3 pt-2">
        {STUDIO_BG3D_ASSISTANT_STEPS.map((item, index) => (
          <span
            key={item.id}
            data-spectrum-domain={STEP_DOMAINS[item.id]}
            className="block h-1.5 rounded-full"
            style={{ backgroundColor: index <= activeIndex ? "var(--spectrum-domain-pigment)" : "var(--color-line)" }}
          />
        ))}
      </div>
      {picking ? <div className="h-2" /> : <nav className="scene-assistant__steps !border-b-0" aria-label="장면 제작 단계">
        {STUDIO_BG3D_ASSISTANT_STEPS.map((item, index) => {
          const current = item.id === step;
          const complete = index < activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              data-spectrum-domain={STEP_DOMAINS[item.id]}
              aria-label={`${item.number}. ${item.label}`}
              aria-current={current ? "step" : undefined}
              disabled={finishDisabled && item.id === "finish"}
              className="scene-assistant__step"
              data-current={current || undefined}
              data-complete={complete || undefined}
              style={current ? { borderColor: "var(--spectrum-domain-pigment)", backgroundColor: "var(--spectrum-domain-pigment-soft)" } : undefined}
              onClick={() => onStepChange(item.id)}
            >
              <span
                className="scene-assistant__step-number"
                style={current || complete ? { borderColor: "var(--spectrum-domain-pigment)", backgroundColor: "var(--spectrum-domain-pigment)", color: "var(--spectrum-domain-pigment-on)" } : undefined}
              >
                {complete ? <Check size={13} aria-hidden /> : item.number}
              </span>
              <span className="scene-assistant__step-copy">
                <span>{item.shortLabel}</span>
                <small>{item.label}</small>
              </span>
            </button>
          );
        })}
      </nav>}
    </div>
  );
}

/** 첫 화면에서는 고른 갈래의 이름만 보이고, 누르면 세 갈래가 펼쳐진다. */
export function GoalToggle({ goal, open, onToggle, buttonRef }: {
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly goal: StudioBg3dAssistantGoal;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const bt = useBilingual("StudioBg3dGoalToggle");
  const title = GOALS.find((item) => item.id === goal)?.title;
  return (
    <button ref={buttonRef} type="button" className="scene-assistant__precision" data-scene-goal-toggle aria-expanded={open} onClick={onToggle}
      aria-label={`${bt("놓을 것", "What to place")}: ${title}`}>
      <span>{title}</span>{open ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
    </button>
  );
}

export function GoalPicker({
  goal,
  onChange,
}: {
  readonly goal: StudioBg3dAssistantGoal;
  readonly onChange: (goal: StudioBg3dAssistantGoal) => void;
}) {
  return (
    <div className="scene-assistant__goal-grid" role="group" aria-label="만들 장면 종류">
      {GOALS.map((item) => {
        const selected = goal === item.id;
        return (
          <button
            key={item.id}
            type="button"
            data-spectrum-domain={item.domain}
            className="scene-assistant__goal atelier-chromatic-card min-h-11 [word-break:keep-all]"
            data-scene-goal={item.id}
            aria-pressed={selected}
            style={selected ? { borderColor: "var(--spectrum-domain-pigment)", backgroundColor: "var(--spectrum-domain-pigment-soft)" } : undefined}
            onClick={() => onChange(item.id)}
          >
            <span className="atelier-emblem-stage size-10 rounded-xl p-1" aria-hidden="true">
              <img src={item.iconSrc} alt="" width={28} height={28} loading="lazy" decoding="async" className="size-7 object-contain" />
            </span>
            <span><strong>{item.title}</strong></span>
          </button>
        );
      })}
    </div>
  );
}

export function ScenePresetCard({
  preset,
  selected,
  disabled,
  onSelect,
}: {
  readonly preset: StudioBg3dAssistantScenePreset;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: (preset: StudioBg3dAssistantScenePreset) => void;
}) {
  return (
    <button
      type="button"
      className="scene-assistant__scene-card"
      aria-pressed={selected}
      disabled={disabled}
      onClick={() => onSelect(preset)}
    >
      <img src={preset.image} alt="" loading="lazy" decoding="async" />
      <span className="scene-assistant__scene-card-shade" aria-hidden />
      <span className="scene-assistant__scene-card-copy">
        <span className="scene-assistant__badge">{preset.badge}</span>
        <strong>{preset.title}</strong>
        <small>{preset.description}</small>
      </span>
      {selected ? <span className="scene-assistant__scene-check"><Check size={14} aria-hidden /></span> : null}
    </button>
  );
}

export function AssetCard({
  asset, replacing, fitting,
  disabled,
  onAdd,
}: {
  readonly asset: StudioBg3dAssistantAssetItem;
  readonly replacing?: boolean;
  readonly fitting?: boolean;
  readonly disabled: boolean;
  readonly onAdd: (asset: StudioBg3dAssistantAssetItem) => void;
}) {
  const bt = useBilingual("StudioBg3dEnvironmentUse");
  const purposeId = useId();
  const purpose = describeStudioBg3dEnvironmentUse(asset, bt);
  const action = fitting ? bt("인물에 맞춰 배치", "Fit to character")
    : replacing ? bt("이 장소로 바꾸기", "Use this location") : bt("장면에 놓고 위치를 정해요", "Place in the scene and adjust the position");
  const delivery = resolveHeroBg3dDeliveryAsset(asset.id, readBrowserHeroBg3dDeliveryContext());
  const deliveredAsset = delivery.asset;
  const resolvedItem = delivery.isHeroV1 && deliveredAsset && deliveredAsset.id !== asset.id
    ? { ...asset, id: deliveredAsset.id }
    : asset;
  const savings = delivery.isHeroV1 && delivery.tier === "mobile" && delivery.savedBytes > 0
    ? `모바일 경량 -${delivery.savedPercent.toFixed(1)}% (${formatHeroBg3dMegabytes(delivery.savedBytes)} 절감)`
    : null;

  return (
    <button
      type="button"
      className="scene-assistant__asset-card"
      aria-label={purpose || fitting ? [asset.name, action, savings].filter(Boolean).join(" ") : undefined}
      aria-describedby={purpose ? purposeId : undefined}
      data-bg3d-delivery-tier={delivery.isHeroV1 ? delivery.tier : undefined}
      data-bg3d-delivery-url={delivery.isHeroV1 ? deliveredAsset?.url : undefined}
      data-bg3d-saved-bytes={delivery.isHeroV1 ? delivery.savedBytes : undefined}
      disabled={disabled || !asset.canUse}
      onClick={() => onAdd(resolvedItem)}
    >
      <span className="scene-assistant__asset-thumb">
        {asset.thumbnail
          ? <img src={asset.thumbnail} alt="" loading="lazy" decoding="async" />
          : <Box size={28} aria-hidden />}
      </span>
      <span className="[word-break:keep-all]">
        <strong>{asset.name}</strong>
        <small id={purposeId}>{purpose ?? action}</small>
        {savings ? (
          <span
            data-testid={`bg3d-asset-mobile-savings-${asset.id}`}
            className="mt-1 inline-flex items-center rounded-md border border-accent bg-accent-soft px-1.5 py-0.5 text-xs font-semibold tabular-nums text-accent"
          >
            {savings}
          </span>
        ) : null}
      </span>
      {replacing ? <ArrowRightLeft size={16} aria-hidden /> : <ImagePlus size={16} aria-hidden />}
    </button>
  );
}
