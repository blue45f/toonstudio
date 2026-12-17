import { MoreMenu } from "./MoreMenu";
import type { MoreItem } from "./MoreMenu";

export interface SceneSwitchProps {
  /** 이 묶음의 이름. 화면 읽기에는 "카페, 커뮤니티"처럼 읽힌다. */
  readonly label: string;
  /** 이웃 화면들. 지금 화면에는 active를 준다. */
  readonly items: readonly MoreItem[];
  readonly className?: string;
}

/** 이웃 화면으로 건너가는 이름표 하나. 지금 있는 곳을 보여 주고, 누르면 나머지가 열린다. */
export function SceneSwitch({ label, items, className }: SceneSwitchProps) {
  if (items.length < 2) return null;
  const text = items.find((item) => item.active)?.label ?? label;
  return (
    <nav aria-label={label} className={className}>
      <MoreMenu label={text === label ? label : `${text}, ${label}`} text={text} items={items} className="scene-switch" />
    </nav>
  );
}
