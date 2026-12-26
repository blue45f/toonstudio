/** 참고 도구 서랍의 켜고 끄는 행(웹캠 추적 옵션). 서랍 파일 크기 래칫 안에 얼굴 파츠 추천을 넣으려고 분리했다. */
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import { SwitchIndicator } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";

export function ToggleRow({
  label,
  checked,
  disabled,
  onToggle,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onToggle: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onToggle(!checked)}
      className={cn(
        "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 text-left text-xs font-semibold [word-break:keep-all]",
        "transition-colors disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
        STUDIO_FOCUS_RING,
        checked ? "border-accent/55 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised",
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      <SwitchIndicator checked={checked} />
    </button>
  );
}
