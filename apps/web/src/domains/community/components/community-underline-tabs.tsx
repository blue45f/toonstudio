import type { LucideIcon } from "lucide-react";

import { UnderlineTabs } from "@/shared/components/ui/segmented";

export interface UnderlineTabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: LucideIcon;
  readonly count?: number;
}

/**
 * 커뮤니티 밑줄 탭 — 모양·키보드·잘림 흐림은 공용 정본 `UnderlineTabs`를 그대로 쓴다.
 * `mode="tabs"`는 단일 탭패널과 짝을 이루는 `tablist`/`tab` 패턴에 쓰고,
 * `mode="group"`은 `전체 보기`처럼 복수 구역을 여는 토글 버튼 묶음(`group` + `aria-pressed`)에 쓴다.
 */
export function CommunityUnderlineTabs<T extends string>({
  items,
  value,
  onChange,
  layoutId,
  ariaLabel,
  mode = "tabs",
  className,
}: {
  items: readonly UnderlineTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  layoutId: string;
  ariaLabel: string;
  mode?: "tabs" | "group";
  className?: string;
}) {
  return (
    <UnderlineTabs
      items={items.map(({ id, icon: Icon, label, count }) => ({
        value: id,
        label: Icon ? <><Icon size={16} aria-hidden="true" />{label}</> : label,
        count,
      }))}
      value={value}
      onChange={onChange}
      layoutId={layoutId}
      ariaLabel={ariaLabel}
      mode={mode}
      className={className}
    />
  );
}
