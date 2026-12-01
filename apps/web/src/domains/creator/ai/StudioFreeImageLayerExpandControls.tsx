/**
 * 그림 레이어 AI 넓히기 컨트롤(REA 8회차): 컷 테두리·페이지 폭 프리셋, 화면 방향(위·아래·왼쪽·오른쪽)과 양(25·50·100%),
 * 넓힌 크기 미리보기와 막힌 이유. 계산은 studio-free-image-layer-edit-plan.ts가 하고 이 컴포넌트는 고르기만 한다.
 * 돌린 그림은 화면 방향과 레이어의 변이 달라 방향·양 버튼을 잠그고 이유를 보인다(프리셋은 이미 감춘다).
 */
import type {
  StudioFreeLayerExpandPlan,
  StudioFreeLayerExpandRatio,
  StudioFreeLayerExpandRequest,
  StudioFreeLayerExpandSides,
} from "./studio-free-image-layer-edit-plan";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-free-image-layer-edit-i18n";

export interface StudioFreeImageLayerExpandControlsProps {
  readonly request: StudioFreeLayerExpandRequest;
  readonly onChange: (next: StudioFreeLayerExpandRequest) => void;
  readonly plan: StudioFreeLayerExpandPlan | null;
  readonly presets: { readonly frame: boolean; readonly page: boolean; readonly sides: boolean };
  readonly disabled: boolean;
}

const NO_SIDES: StudioFreeLayerExpandSides = { top: false, bottom: false, left: false, right: false };
const RATIOS: readonly StudioFreeLayerExpandRatio[] = [0.25, 0.5, 1];

const CHIP = "min-h-11 rounded-lg border px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const chipState = (active: boolean) => (active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised");

export function StudioFreeImageLayerExpandControls({ request, onChange, plan, presets, disabled }: StudioFreeImageLayerExpandControlsProps) {
  const t = useT();
  const sidesDisabled = disabled || !presets.sides;
  const sides = request.kind === "sides" ? request.sides : NO_SIDES;
  const ratio = request.kind === "sides" ? request.ratio : 0.5;
  const sideLabels: ReadonlyArray<readonly [keyof StudioFreeLayerExpandSides, string]> = [
    ["top", t("studio.freeImageLayerEdit.expand.side.top", "위")],
    ["bottom", t("studio.freeImageLayerEdit.expand.side.bottom", "아래")],
    ["left", t("studio.freeImageLayerEdit.expand.side.left", "왼쪽")],
    ["right", t("studio.freeImageLayerEdit.expand.side.right", "오른쪽")],
  ];
  let summary: string | null = null;
  if (plan?.ok) {
    summary = t("studio.freeImageLayerEdit.expand.result", { width: plan.width.toLocaleString(), height: plan.height.toLocaleString() }, "넓힌 크기 {width}×{height}px");
  } else if (plan?.reason === "tooLarge") {
    summary = t("studio.freeImageLayerEdit.expand.tooLarge", { limit: plan.limit.toLocaleString() }, "넓힌 그림이 {limit}px를 넘어 한 번에 넓힐 수 없어요. 넓힐 만큼을 줄이거나 컷 자동 감지로 나눈 뒤 해 주세요.");
  } else if (plan?.reason === "rotated") {
    summary = t("studio.freeImageLayerEdit.expand.rotated", "돌린 그림은 넓힐 수 없어요. 회전을 0°로 되돌린 뒤 다시 해 주세요.");
  } else if (plan?.reason === "noFrame") {
    summary = t("studio.freeImageLayerEdit.expand.noFrame", "컷에 넣은 그림이 아니에요.");
  } else if (plan?.reason === "none") {
    summary = t("studio.freeImageLayerEdit.expand.none", "넓힐 방향을 골라 주세요.");
  }

  return (
    <div className="space-y-2" data-studio-free-layer-expand-controls="true">
      {presets.frame || presets.page ? (
        <div className="flex flex-wrap gap-1.5">
          {presets.frame ? (
            <button type="button" aria-pressed={request.kind === "frame"} disabled={disabled} onClick={() => onChange({ kind: "frame" })} className={cn(CHIP, chipState(request.kind === "frame"))}>
              {t("studio.freeImageLayerEdit.expand.frame", "컷 테두리까지")}
            </button>
          ) : null}
          {presets.page ? (
            <button type="button" aria-pressed={request.kind === "page"} disabled={disabled} onClick={() => onChange({ kind: "page" })} className={cn(CHIP, chipState(request.kind === "page"))}>
              {t("studio.freeImageLayerEdit.expand.pageWidth", "페이지 폭까지")}
            </button>
          ) : null}
        </div>
      ) : null}
      <div role="group" aria-label={t("studio.freeImageLayerEdit.expand.direction", "넓힐 방향")} className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-fg-2" aria-hidden="true">{t("studio.freeImageLayerEdit.expand.direction", "넓힐 방향")}</span>
        {sideLabels.map(([side, label]) => (
          <button
            key={side}
            type="button"
            aria-pressed={sides[side]}
            disabled={sidesDisabled}
            onClick={() => onChange({ kind: "sides", sides: { ...sides, [side]: !sides[side] }, ratio })}
            className={cn(CHIP, chipState(sides[side]))}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t("studio.freeImageLayerEdit.expand.amount", "넓힐 만큼")} className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-fg-2" aria-hidden="true">{t("studio.freeImageLayerEdit.expand.amount", "넓힐 만큼")}</span>
        {RATIOS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={request.kind === "sides" && ratio === value}
            disabled={sidesDisabled}
            onClick={() => onChange({ kind: "sides", sides, ratio: value })}
            className={cn(CHIP, chipState(request.kind === "sides" && ratio === value))}
          >
            {t("studio.freeImageLayerEdit.expand.amountOption", { percent: Math.round(value * 100) }, "{percent}%")}
          </button>
        ))}
      </div>
      {summary ? (
        <p className={cn("text-xs leading-relaxed", plan?.ok ? "text-fg-2" : "text-warn")} role="status" aria-live="polite" data-testid="free-layer-expand-summary">
          {summary}
        </p>
      ) : null}
    </div>
  );
}
