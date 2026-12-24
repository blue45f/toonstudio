/**
 * 영역 도구 패널 — 선택 분리, 개체·배경 분리, 낙서 화풍 승인 게이트,
 * 리퀴파이 진입.
 *
 * - 선택 모양(사각·올가미·브러시)은 기존 선택 도구 상태를 그대로 쓴다.
 * - 복사·잘라내기·개체 분리·배경만 남기기는 호출자 콜백으로 실제
 *   레이어 분리를 실행한다. 콜백이 없는 동작은 버튼을 보여주지 않는다.
 * - 낙서 화풍은 서버 처리가 필요해 견적과 승인만 여기서 받고, 실행은
 *   호출자 몫이다. 승인 전 진행률이나 결과를 지어내지 않는다.
 */
import { useMemo, useState } from "react";

import {
  buildDoodleStylePlan,
  type DoodleStylePlan,
  type RegionMask,
} from "./studio-region-tools";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioRegionToolsPanelProps {
  readonly hasSelection: boolean;
  readonly busy?: boolean;
  /** 선택 영역 마스크. 낙서 화풍 견적 계산에만 쓴다. */
  readonly mask?: RegionMask | null;
  /** 낙서 화풍 1건당 크레딧. 없으면 견적 총액을 보여주지 않는다. */
  readonly doodleUnitCredit?: number | null;
  readonly onCopyToNewLayer?: () => void;
  readonly onCutToNewLayer?: () => void;
  /** 개체 분리: 선택을 잘라 새 레이어로, 원본에는 배경이 남는다. */
  readonly onSeparateObject?: () => void;
  /** 배경만 남기기: 선택 밖만 복사해 배경 레이어로 만든다. */
  readonly onKeepBackgroundOnly?: () => void;
  /** 배경 제거 진입(기기 분리). */
  readonly onRemoveBackground?: () => void;
  /** 리퀴파이 도구 무장. */
  readonly onArmLiquify?: () => void;
  readonly liquifyActive?: boolean;
  /** 승인된 낙서 화풍 계획을 호출자에게 넘긴다. 실행·과금은 호출자 몫. */
  readonly onApproveDoodleStyle?: (plan: DoodleStylePlan) => void;
}

const buttonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-45";

export function StudioRegionToolsPanel(props: StudioRegionToolsPanelProps) {
  const bt = useBilingual("studio.regionTools");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [strength, setStrength] = useState(0.6);
  const [approved, setApproved] = useState(false);
  const plan = useMemo(
    () => props.mask
      ? buildDoodleStylePlan({
          mask: props.mask,
          strength,
          unitCredit: props.doodleUnitCredit ?? null,
        })
      : null,
    [props.mask, props.doodleUnitCredit, strength],
  );
  const disabled = props.busy || !props.hasSelection;
  const actions: readonly {
    readonly label: string;
    readonly hint: string;
    readonly onClick?: () => void;
  }[] = [
    { label: bt("새 레이어로 복사", "Copy to new layer"), hint: bt("원본 유지", "Keeps the original"), onClick: props.onCopyToNewLayer },
    { label: bt("새 레이어로 잘라내기", "Cut to new layer"), hint: bt("원본에서 지움", "Removed from the original"), onClick: props.onCutToNewLayer },
    { label: bt("개체 분리", "Separate object"), hint: bt("원본에 배경 남음", "Background stays"), onClick: props.onSeparateObject },
    { label: bt("배경만 남기기", "Background only"), hint: bt("배경만 복사", "Copies the background"), onClick: props.onKeepBackgroundOnly },
    { label: bt("배경 제거", "Remove background"), hint: bt("기기에서 분리", "On this device"), onClick: props.onRemoveBackground },
  ];
  const visibleActions = actions.filter((action) => action.onClick);

  return (
    <section aria-label={bt("영역 도구", "Area tools")} className="space-y-3">
      <h3 className="text-sm font-semibold">{bt("영역 분리", "Separate an area")}</h3>
      {!props.hasSelection ? (
        <p className="text-xs text-fg-2">
          {bt("사각·올가미·브러시로 영역을 먼저 선택해 주세요.", "First select an area with the rectangle, lasso, or brush.")}
        </p>
      ) : null}
      {visibleActions.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {visibleActions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={buttonClass}
              disabled={disabled}
              onClick={action.onClick}
            >
              {action.label}
              <span className="block text-xs text-fg-2">{action.hint}</span>
            </button>
          ))}
          {props.onArmLiquify ? (
            <button
              type="button"
              className={buttonClass}
              aria-pressed={props.liquifyActive ?? false}
              disabled={props.busy}
              onClick={props.onArmLiquify}
            >
              {bt("리퀴파이", "Liquify")}
              <span className="block text-xs text-fg-2">{bt("픽셀 밀기", "Push pixels")}</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {props.onApproveDoodleStyle ? (
        <div className="space-y-2 rounded-lg border border-line p-3">
          <h4 className="text-sm font-semibold">{bt("낙서에 화풍 입히기", "Give a doodle a style")}</h4>
          <p className="text-xs text-fg-2">
            {plan && plan.regionPixels > 0
              ? bt(plan.summaryKo, "Styling a doodle runs on our server. Nothing starts until you approve it.")
              : bt("적용할 영역을 먼저 선택해 주세요.", "First select the area to style.")}
          </p>
          <label className="block space-y-1 text-sm">
            <span>{bt("화풍 강도", "Style strength")} {Math.round(strength * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(strength * 100)}
              disabled={props.busy}
              className="min-h-11 w-full"
              onChange={(event) => {
                setStrength(Number(event.target.value) / 100);
                setApproved(false);
              }}
            />
          </label>
          {plan ? (
            <p className="text-xs text-fg-2" role="status">
              {plan.estimatedCredits === null
                ? bt("단가가 정해지지 않아 견적 총액은 아직 보여주지 않아요.", "There's no price yet, so no total is shown.")
                : say("견적 {credits}크레딧 · 실패하면 자동 환불돼요.", "Estimate: {credits} credits · refunded automatically if it fails.", { credits: plan.estimatedCredits })}
            </p>
          ) : null}
          {approved ? (
            <p className="text-xs text-fg-2" role="status">
              {bt("승인했어요. 서버 처리는 호출자가 이어서 진행해요.", "Approved. Our server takes it from here.")}
            </p>
          ) : (
            <button
              type="button"
              className={buttonClass}
              disabled={disabled || !plan || plan.regionPixels === 0}
              onClick={() => {
                if (!plan) return;
                setApproved(true);
                props.onApproveDoodleStyle?.(plan);
              }}
            >
              {bt("견적 확인하고 승인", "Review and approve")}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
