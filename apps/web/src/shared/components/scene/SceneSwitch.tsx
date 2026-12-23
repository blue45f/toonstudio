import { MoreMenu } from "./MoreMenu";
import type { MoreItem } from "./MoreMenu";
import { routeScene } from "./route-scenes";

export interface SceneSwitchProps {
  /** 이 묶음의 이름. 화면 읽기에는 "카페, 커뮤니티"처럼 읽힌다. */
  readonly label: string;
  /** 이웃 화면들. 지금 화면에는 active를 준다. */
  readonly items: readonly MoreItem[];
  readonly className?: string;
}

/** 그림을 따로 주지 않은 항목은 그 화면 머리의 그림을 쓴다. 한 목록에 같은 그림을 두 번 걸지 않는다. */
function withPictures(items: readonly MoreItem[]): readonly MoreItem[] {
  const hung = new Set(items.flatMap((item) => item.scene ?? []));
  return items.map((item) => {
    const scene = item.scene || !item.to ? undefined : routeScene(item.to);
    if (!scene || hung.has(scene)) return item;
    hung.add(scene);
    return { ...item, scene };
  });
}

/** 이웃 화면으로 건너가는 이름표 하나. 지금 있는 곳을 보여 주고, 누르면 나머지가 열린다. */
export function SceneSwitch({ label, items, className }: SceneSwitchProps) {
  if (items.length < 2) return null;
  const text = items.find((item) => item.active)?.label ?? label;
  return (
    <nav aria-label={label} className={className}>
      <MoreMenu label={label} text={text} items={withPictures(items)} className="scene-switch" />
    </nav>
  );
}
