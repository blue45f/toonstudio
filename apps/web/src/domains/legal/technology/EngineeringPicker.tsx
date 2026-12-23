import type { LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { cx } from "@/shared/lib/cx";

export interface EngineeringPickerOption<Id extends string> {
  readonly id: Id;
  readonly label: string;
  /** 목록 안에서만 이름 뒤에 붙는 개수. */
  readonly count?: number;
  /** 고르기 전에 알아야 할 짧은 말. 목록 안에서만 이름 뒤에 붙는다. */
  readonly hint?: string;
  readonly icon?: LucideIcon;
  /** 분야처럼 그림이 이름보다 먼저 읽힐 때만 준다. */
  readonly scene?: SceneId;
  readonly disabled?: boolean;
}

function optionText({ label, hint, count }: EngineeringPickerOption<string>): string {
  return [hint ? `${label} · ${hint}` : label, count].filter((part) => part !== undefined).join(" ");
}

/** 지금 값이 적힌 단추 하나. 누르면 고를 것과 개수가 열린다. */
export function EngineeringPicker<Id extends string>({ label, options, value, onSelect, movesFocus = false, className }: {
  readonly label: string;
  readonly options: readonly EngineeringPickerOption<Id>[];
  readonly value: Id;
  readonly onSelect: (id: Id) => void;
  /** 고른 뒤 초점이 결과로 옮겨 가면 켠다. 닫히는 목록이 초점을 되가져가지 않는다. */
  readonly movesFocus?: boolean;
  readonly className?: string;
}) {
  // 목록이 닫힌 뒤에 부르는 경우, 그 사이 바뀐 주소·검색어를 옛 값으로 덮지 않게 늘 최신 것을 부른다.
  const select = useRef(onSelect);
  useEffect(() => { select.current = onSelect; });
  return (
    <div role="group" aria-label={label} className={cx("shrink-0 print:hidden", className)}>
      <MoreMenu
        label={label}
        text={options.find((option) => option.id === value)?.label ?? label}
        items={options.map((option) => ({
          id: option.id,
          label: optionText(option),
          icon: option.icon,
          scene: option.scene,
          active: option.id === value,
          disabled: option.disabled,
          opensPanel: movesFocus,
          onSelect: () => select.current(option.id),
        }))}
      />
    </div>
  );
}
