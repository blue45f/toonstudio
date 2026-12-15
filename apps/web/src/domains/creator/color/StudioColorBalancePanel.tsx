/**
 * Studio Color Balance Panel
 * 선택된 이미지의 색상 균형(Color Balance) 보정 인스펙터 — 원클릭 톤 프리셋 +
 * 그림자/중간톤/하이라이트별 청록↔빨강·자홍↔초록·노랑↔파랑 슬라이더 + 밝기 유지.
 * studio-color-balance 엔진의 ColorBalance를 props로 읽고 onPatch/onApplyPreset/onReset으로만 쓴다.
 * StudioPage에서 분리한 순수 프레젠테이션 컴포넌트(상태 없음).
 */
import { RotateCcw } from "lucide-react";
import { useId } from "react";

import { StudioImageFilterSection, type ImageFilterSectionProps } from "../filter/StudioImageFilterSection";
import {
  COLOR_BALANCE_PRESETS,
  COLOR_BALANCE_RANGE,
  isIdentityColorBalance,
  type ColorBalance,
  type RgbShift,
  normalizeColorBalance,
} from "../studio-color-balance";
import { STUDIO_COLOR_BALANCE_I18N_KO } from "../filter/studio-color-balance-i18n";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";


// 공용 라벨 + 슬라이더 한 줄. 우측 readout은 항상 같은 폭으로 정렬한다(-100..100 수용).
const LABEL_ROW = "flex items-center justify-between gap-2 text-xs text-fg-2";
const RANGE_CLASS = "w-24 accent-accent cursor-pointer";
const READOUT_CLASS = "w-8 text-right text-xs tabular-nums text-fg-3";
const CHIP_CLASS =
  "rounded-md border border-line bg-card px-2 py-0.5 text-xs text-fg-2 transition-colors hover:bg-raised hover:text-fg";

// 톤 영역(그림자/중간톤/하이라이트) 정의 — 표시 순서·한글 라벨.
const TONE_SECTIONS: { tone: "shadows" | "midtones" | "highlights"; label: string }[] = [
  { tone: "shadows", label: "그림자" },
  { tone: "midtones", label: "중간톤" },
  { tone: "highlights", label: "하이라이트" },
];

// 각 톤 영역의 R·G·B 채널 정의 — 음수(왼쪽)↔양수(오른쪽) 방향과 트랙 그라데이션.
const CHANNEL_ROWS: { channel: number; label: string; gradient: string }[] = [
  { channel: 0, label: "청록 ↔ 빨강", gradient: "linear-gradient(to right, #06b6d4, #a1a1aa, #ef4444)" },
  { channel: 1, label: "자홍 ↔ 초록", gradient: "linear-gradient(to right, #d946ef, #a1a1aa, #22c55e)" },
  { channel: 2, label: "노랑 ↔ 파랑", gradient: "linear-gradient(to right, #eab308, #a1a1aa, #3b82f6)" },
];

export function StudioColorBalancePanel({
  value,
  onPatch,
  onApplyPreset,
  onReset,
}: {
  value: ColorBalance;
  onPatch: (patch: Partial<ColorBalance>) => void;
  onApplyPreset: (balance: ColorBalance) => void;
  onReset: () => void;
}): React.ReactElement {
  const t = useT();
  const keepBrightnessHintId = useId();
  // 세 영역 전부 0(보정 없음)이면 리셋 비활성 + "기본" 프리셋 칩을 활성으로 표시.
  const isIdentity = isIdentityColorBalance(value);
  const keepBrightness = value.preserveLuminosity === true;
  const keepBrightnessHint = t(
    "studio.colorBalance.keepBrightnessHint",
    STUDIO_COLOR_BALANCE_I18N_KO["studio.colorBalance.keepBrightnessHint"],
  );

  return (
    <div className="space-y-2">
      {/* 헤더 + 항등 복귀 */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">컬러 밸런스 (Color Balance)</p>
        <button
          type="button"
          onClick={onReset}
          disabled={isIdentity}
          className={buttonClass({ size: "sm", variant: "quiet" })}
          title="컬러 밸런스를 제거하고 원본 색감으로 되돌립니다."
        >
          <RotateCcw className="size-3.5" />
          원본으로
        </button>
      </div>

      {/* 원클릭 색감 프리셋 칩 — 쉬프트는 절대값으로 덮어쓰고(누적 아님) 밝기 유지 선택은 그대로 둔다. */}
      <div className="flex flex-wrap gap-1.5">
        {COLOR_BALANCE_PRESETS.map((preset) => {
          const active = preset.id === "neutral" && isIdentity;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() =>
                onApplyPreset(keepBrightness ? { ...preset.balance, preserveLuminosity: true } : preset.balance)
              }
              title={preset.tip}
              className={cn(CHIP_CLASS, active && "border-accent bg-raised text-fg")}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* 밝기 유지 — 쉬프트 뒤 픽셀마다 휘도를 원래 값으로 되돌린다. */}
      <div className="space-y-0.5">
        <label className={cn(LABEL_ROW, "cursor-pointer")}>
          {t("studio.colorBalance.keepBrightness", STUDIO_COLOR_BALANCE_I18N_KO["studio.colorBalance.keepBrightness"])}
          <input
            type="checkbox"
            checked={keepBrightness}
            onChange={(e) => onPatch({ preserveLuminosity: e.target.checked })}
            aria-describedby={keepBrightnessHintId}
            className="size-4 cursor-pointer accent-accent"
          />
        </label>
        <p id={keepBrightnessHintId} className="text-xs text-fg-3">
          {keepBrightnessHint}
        </p>
      </div>

      {/* 그림자/중간톤/하이라이트 톤 영역별 R·G·B 슬라이더 — 범위는 COLOR_BALANCE_RANGE에서. */}
      {TONE_SECTIONS.map(({ tone, label }) => (
        <div key={tone} className="space-y-1.5">
          <p className="text-xs font-semibold text-fg-2">{label}</p>
          {CHANNEL_ROWS.map(({ channel, label: channelLabel, gradient }) => {
            const current = value[tone][channel] ?? 0;
            return (
              <label key={channel} className={LABEL_ROW}>
                <span>{channelLabel}</span>
                <span className="flex items-center gap-1.5">
                  <input
                    type="range"
                    min={COLOR_BALANCE_RANGE.min}
                    max={COLOR_BALANCE_RANGE.max}
                    step={COLOR_BALANCE_RANGE.step}
                    value={current}
                    onChange={(e) => {
                      // 해당 채널만 바꾼 새 R·G·B 트리플을 불변으로 만들어 패치한다.
                      const n = Number(e.target.value);
                      const next = [...value[tone]] as RgbShift;
                      next[channel] = n;
                      onPatch({ [tone]: next } as Partial<ColorBalance>);
                    }}
                    style={{
                      backgroundImage: gradient,
                      backgroundSize: "100% 8px",
                      backgroundPosition: "center",
                      backgroundRepeat: "no-repeat",
                    }}
                    className={cn(RANGE_CLASS, "h-5 appearance-none rounded-full bg-transparent")}
                  />
                  <span className={cn(READOUT_CLASS, "tabular-nums")}>{current}</span>
                </span>
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function StudioColorBalanceSection(props: ImageFilterSectionProps) {
  return (
    <StudioImageFilterSection
      {...props}
      field="colorBalance"
      panel={StudioColorBalancePanel}
      normalize={normalizeColorBalance}
    />
  );
}
