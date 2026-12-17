/**
 * Studio Crop Panel
 * 이미지 크롭 도구 인스펙터 — 크롭 모드 토글 + 비율 프리셋(자유/1:1/4:3/16:9) +
 * 초기화/적용/취소.
 *
 * 크롭 rect 상태·드래그는 상위(StudioPage)가 소유하는 fully-controlled 프레젠테이션
 * 컴포넌트다(로컬 상태 없음). 적용은 원본 픽셀을 자연 해상도로 잘라 교체하는 파괴적
 * 작업이지만 patchEl 히스토리 1건이라 ⌘Z 로 되돌릴 수 있다.
 */
import { Check, Crop, RotateCcw, X } from "lucide-react";

import { CROP_ASPECTS, type CropAspectId } from "./crop";
import { StudioToggleChip } from "../studio-panel-ui";

import type { ReactElement } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

export type StudioCropPanelProps = {
  /** 크롭 모드 on/off — on 이면 캔버스 위 크롭 rect 오버레이가 조작 가능하다. */
  active: boolean;
  /** 현재 비율 잠금 프리셋. */
  aspect: CropAspectId;
  /** 원본 로드·자르기 진행 중 — 컨트롤 잠금. */
  busy?: boolean;
  /** 적용 가능 여부 — 전체 영역(자를 것 없음)이면 false. */
  canApply?: boolean;
  /** 크롭 모드 토글(진입/종료). */
  onToggle: () => void;
  onAspectChange: (id: CropAspectId) => void;
  /** 크롭 영역을 전체로 초기화. */
  onReset: () => void;
  /** 크롭 적용 — 원본 해상도로 잘라 이미지 교체(히스토리 1건). */
  onApply: () => void;
  /** 크롭 취소 — 영역을 버리고 모드 종료. */
  onCancel: () => void;
};

export function StudioCropPanel({
  active,
  aspect,
  busy = false,
  canApply = false,
  onToggle,
  onAspectChange,
  onReset,
  onApply,
  onCancel,
}: StudioCropPanelProps): ReactElement {
  return (
    <div className="mt-2.5 space-y-2 rounded-xl border border-line bg-card/45 p-2.5">
      {/* 헤더 + 모드 토글 */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">크롭</p>
        <StudioToggleChip
          active={active}
          disabled={busy}
          onClick={onToggle}
          title={
            busy
              ? "지금 크롭을 적용하고 있어요."
              : active
              ? "크롭 모드를 꺼요. 조절하던 영역은 버려요."
              : "크롭 모드를 켜고 이미지에서 남길 영역을 조절해요."
          }
        >
          <span className="inline-flex items-center gap-1">
            <Crop className="size-3" aria-hidden />
            {active ? "크롭 중" : "크롭 시작"}
          </span>
        </StudioToggleChip>
      </div>

      {active ? (
        <>
          {/* 비율 잠금 — 다음 핸들 드래그부터 화면 표시 비율이 고정된다. */}
          <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
            비율
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              {CROP_ASPECTS.map((a) => (
                <StudioToggleChip
                  key={a.id}
                  active={aspect === a.id}
                  disabled={busy}
                  onClick={() => onAspectChange(a.id)}
                  title={busy ? "지금 크롭을 적용하고 있어요." : a.tip}
                >
                  {a.label}
                </StudioToggleChip>
              ))}
            </span>
          </div>

          {/* 사용법 힌트 */}
          <p className="text-xs leading-relaxed text-fg-3" role="status">
            모서리나 변의 핸들을 드래그해 남길 영역을 조절하고, 안쪽을 끌면 영역이 움직여요. 적용하면
            원본 해상도 그대로 잘리고, ⌘Z로 되돌릴 수 있어요. 레이어 마스크가 있으면 적용할 때 함께 지워져요.
          </p>
          {!canApply && !busy ? (
            <p className="text-xs leading-relaxed text-fg-3">아직 자를 영역이 없어요. 핸들을 끌어 남길 영역을 줄여 주세요.</p>
          ) : null}

          {/* 실행 — 적용(파괴적)·초기화·취소 */}
          <div className="flex items-center gap-1.5 border-t border-line/40 pt-2">
            <button
              type="button"
              onClick={onApply}
              disabled={busy || !canApply}
              className={cn(buttonClass({ size: "sm", variant: "solid" }), "flex-1 gap-1")}
              title="크롭을 적용해 고른 영역만 원본 해상도 그대로 남겨요."
            >
              <Check className="size-3.5" aria-hidden />
              {busy ? "적용 중..." : "적용"}
            </button>
            <button
              type="button"
              onClick={onReset}
              disabled={busy}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              title="크롭 영역을 이미지 전체로 되돌려요."
            >
              <RotateCcw className="size-3.5" aria-hidden />
              초기화
            </button>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className={buttonClass({ size: "sm", variant: "quiet" })}
              title="크롭을 취소하고 모드를 끝내요 (Esc)."
            >
              <X className="size-3.5" aria-hidden />
              취소
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs leading-relaxed text-fg-3">
          크롭을 시작하면 이미지 위에 조절 핸들이 나타나요. 비율을 잠그고 원하는 부분만 남겨
          보세요.
        </p>
      )}
    </div>
  );
}
