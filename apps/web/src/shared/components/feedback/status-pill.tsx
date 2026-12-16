import { Check, CloudOff, TriangleAlert } from "lucide-react";

import { LAYOUT_UI_TYPE } from "@/shared/components/layout/layout-tokens";
import { cn } from "@/shared/lib/utils";

/**
 * 저장·동기화 상태 한 줄 표시의 공통 꼴.
 * 상태는 색만이 아니라 아이콘 모양과 문구로 함께 전한다. 저장 중은 스피너 대신
 * 맥동 점으로 표시하고, 움직임 줄이기 설정에서는 점이 멈춘다.
 * 전이 알림은 호출부가 소유한다. 이 컴포넌트는 기본으로 라이브 영역을 만들지 않고,
 * announce를 켠 표면에서만 role="status"로 읽힌다.
 */
export type SaveStatusKind = "saving" | "saved" | "error" | "offline" | "idle";

const KIND_TONE: Readonly<Record<SaveStatusKind, string>> = {
  saving: "text-fg-2",
  saved: "text-good",
  error: "text-bad",
  offline: "text-warn",
  idle: "text-fg-2",
};

export function SaveStatusPill({
  kind,
  label,
  announce = false,
  className,
  testId,
  stateValue,
}: {
  readonly kind: SaveStatusKind;
  readonly label: string;
  readonly announce?: boolean;
  readonly className?: string;
  readonly testId?: string;
  /** 표면 고유 상태값이 있으면 data-state에 그대로 남긴다. */
  readonly stateValue?: string;
}) {
  return (
    <span
      data-slot="save-status"
      data-state={stateValue ?? kind}
      data-testid={testId}
      role={announce ? "status" : undefined}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-card px-3",
        LAYOUT_UI_TYPE.meta,
        className,
      )}
    >
      {kind === "saving" ? (
        <span aria-hidden="true" className="size-2 shrink-0 animate-pulse rounded-full bg-accent motion-reduce:animate-none" />
      ) : kind === "saved" ? (
        <Check size={14} aria-hidden="true" className={cn("shrink-0", KIND_TONE[kind])} />
      ) : kind === "error" ? (
        <TriangleAlert size={14} aria-hidden="true" className={cn("shrink-0", KIND_TONE[kind])} />
      ) : kind === "offline" ? (
        <CloudOff size={14} aria-hidden="true" className={cn("shrink-0", KIND_TONE[kind])} />
      ) : (
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-line-strong" />
      )}
      <span className="text-fg">{label}</span>
    </span>
  );
}

export default SaveStatusPill;
