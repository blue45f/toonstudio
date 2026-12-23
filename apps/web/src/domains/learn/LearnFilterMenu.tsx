import { MoreMenu } from "@/shared/components/scene/MoreMenu";

import type { LearnFilterOption } from "./LearnFilterRow";

import "./learn-filter-row.css";

/** 고를 것이 많은 거르기. 지금 고른 이름만 보이고, 누르면 나머지가 열린다. */
export function LearnFilterMenu<T extends string>({ label, value, options, onChange }: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly LearnFilterOption<T>[];
  readonly onChange: (value: T) => void;
}) {
  const text = options.find((option) => option.id === value)?.label ?? label;
  return (
    <MoreMenu
      label={`${text}, ${label}`}
      text={text}
      className="learn-filter-menu"
      items={options.map((option) => ({
        id: option.id, label: option.label, icon: option.icon, scene: option.scene, active: option.id === value, onSelect: () => onChange(option.id),
      }))}
    />
  );
}
