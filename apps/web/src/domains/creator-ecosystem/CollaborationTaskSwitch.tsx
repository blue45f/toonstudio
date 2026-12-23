import { useLocation } from "react-router-dom";

import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 협업 허브 안의 일곱 작업을 바꾼다. 첫 작업은 주소에 `view`를 남기지 않고, 검색 조건은 그대로 둔다. */
export function CollaborationTaskSwitch({ screens, activeScreen }: {
  readonly screens: readonly { readonly id: string; readonly label: string }[];
  readonly activeScreen: string;
}) {
  const bt = useBilingual("CollaborationHubPage");
  const { pathname, search } = useLocation();
  const target = (id: string) => {
    const params = new URLSearchParams(search);
    if (id === screens[0]?.id) params.delete("view");
    else params.set("view", id);
    const query = params.toString();
    return `${pathname}${query ? `?${query}` : ""}`;
  };
  return (
    <SceneSwitch
      label={bt("협업 작업", "Collaboration tasks")}
      items={screens.map(({ id, label }) => ({ id, label, to: target(id), active: id === activeScreen }))}
    />
  );
}
