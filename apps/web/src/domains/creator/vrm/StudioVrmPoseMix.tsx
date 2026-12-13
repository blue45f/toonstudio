import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Props = {
  source: "clipboard" | "saved";
  percent: number;
  disabled: boolean;
  onChange: (percent: number) => void;
};

/** 비율은 다음 적용에만 사용한다. 슬라이더 조작 중에는 현재 포즈와 이력을 그대로 둔다. */
export function StudioVrmPoseMix({ source, percent, disabled, onChange }: Props) {
  const bt = useBilingual("StudioVrmPoseMix");
  const clipboard = source === "clipboard";
  const label = clipboard ? bt("복사한 포즈 비율", "Copied pose mix") : bt("저장한 포즈 비율", "Saved pose mix");
  const current = bt("현재", "Current");
  const next = clipboard ? bt("복사본", "Copied") : bt("저장본", "Saved");
  return (
    <label className="grid min-w-0 grid-cols-[auto_minmax(44px,1fr)_auto] items-center gap-2 text-center text-xs font-semibold leading-tight text-fg-2 tabular-nums">
      <span>{current}<span className="block text-fg">{100 - percent}%</span></span>
      <input type="range" min={0} max={100} step={1} disabled={disabled} value={percent}
        aria-label={label} aria-valuetext={current + " " + (100 - percent) + "% · " + next + " " + percent + "%"}
        onChange={event => onChange(event.currentTarget.valueAsNumber)}
        className="h-11 w-full min-w-0 cursor-pointer rounded-lg accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed" />
      <span>{next}<span className="block text-accent">{percent}%</span></span>
    </label>
  );
}
