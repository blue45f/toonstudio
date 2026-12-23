import { useLocation } from "react-router-dom";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_IMMERSIVE_TASKS } from "./studio-immersive-tasks";

const TASK_SCENES: Readonly<Partial<Record<(typeof STUDIO_IMMERSIVE_TASKS)[number]["id"], SceneId>>> = {
  workflow: "popup", kits: "crate", xr: "leap", device: "devices",
};

/** 그림 머리 귀퉁이의 이름표. 고른 작업에서 다른 작업으로 건너간다. */
export function StudioImmersiveTaskSwitch({ active }: { readonly active: string }) {
  const bt = useBilingual("StudioImmersiveTaskNavigation"), location = useLocation();
  const base = `${location.pathname}${location.search}`;
  return (
    <SceneSwitch label={bt("공간 작업", "Spatial tasks")} items={[
      { id: "overview", label: bt("모두 보기", "All tasks"), to: base, active: active === "overview" },
      ...STUDIO_IMMERSIVE_TASKS.map((task) => ({ id: task.id, label: bt(task.ko, task.en), to: `${base}${task.hash}`, active: active === task.id })),
    ]} />
  );
}

/** 첫 화면의 그림 칸. 내 원고 보기는 머리의 단추가 맡는다. */
export function StudioImmersiveTaskGrid() {
  const bt = useBilingual("StudioImmersiveTaskNavigation"), location = useLocation();
  return (
    <PictureGrid label={bt("공간 작업 고르기", "Choose a spatial task")} className="mt-5">
      {STUDIO_IMMERSIVE_TASKS.filter((task) => TASK_SCENES[task.id]).map((task) => (
        <PictureTile key={task.id} label={bt(task.ko, task.en)} scene={TASK_SCENES[task.id]!} to={`${location.pathname}${location.search}${task.hash}`} />
      ))}
    </PictureGrid>
  );
}
