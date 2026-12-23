import type { LucideIcon } from "lucide-react";

import type { SceneId } from "@/shared/components/scene/scene-media";

import "./learn-filter-row.css";

export interface LearnFilterOption<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: LucideIcon;
  /** 분야처럼 그림이 이름보다 먼저 읽힐 때만 준다. */
  readonly scene?: SceneId;
  readonly testId?: string;
}

/** 하나만 고르는 거르기 한 줄. 폰에서는 줄을 바꾸지 않고 옆으로 민다. */
export function LearnFilterRow<T extends string>({ label, value, options, onChange }: {
  readonly label: string;
  readonly value: T | null;
  readonly options: readonly LearnFilterOption<T>[];
  readonly onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="learn-filter-row">
      {options.map(({ id, label: name, icon: Icon, testId }) => (
        <button key={id} type="button" className="min-h-11 focus-visible:outline-2" aria-pressed={value === id} data-testid={testId} onClick={() => onChange(id)}>
          {Icon ? <Icon size={17} aria-hidden="true" /> : null}
          {name}
        </button>
      ))}
    </div>
  );
}
