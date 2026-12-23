import { Gauge, Library, Palette, SlidersHorizontal } from "lucide-react";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";

const TASKS = [
  { id: "presets", ko: "브러시 고르기", en: "Choose a brush", icon: Library },
  { id: "edit", ko: "브러시 조절", en: "Adjust brush", icon: SlidersHorizontal },
  { id: "engine", ko: "입력·엔진", en: "Input and engine", icon: Gauge },
  { id: "texture", ko: "질감·톤", en: "Texture and tone", icon: Palette },
] as const;

export type BrushLabTaskId = (typeof TASKS)[number]["id"];

/** 브러시 작업 화면들. 이름표와 더보기가 같은 이름·순서를 쓴다. */
export function brushLabTaskItems(
  taskHref: (next: string) => string,
  isKo: boolean,
  only?: readonly BrushLabTaskId[],
): MoreItem[] {
  return TASKS.filter((item) => !only || only.includes(item.id)).map((item) => ({
    id: item.id,
    label: isKo ? item.ko : item.en,
    icon: item.icon,
    to: taskHref(item.id),
  }));
}
