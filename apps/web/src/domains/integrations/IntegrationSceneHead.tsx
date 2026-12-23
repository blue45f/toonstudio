import { Bot, Code2, KeyRound, Plug, Send } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const NEIGHBORS = [
  ["/settings/integrations", "서비스 연결", "Service connections", Plug, "plug"],
  ["/automation", "자동화", "Automation", Bot, "relay"],
  ["/publish", "게시 정보 파일", "Publication details", Send, "paste"],
  ["/developers", "개발자", "Developers", Code2, "build"],
  ["/settings/api-keys", "API 키", "API keys", KeyRound, "lock"],
] as const satisfies readonly (readonly [string, string, string, LucideIcon, SceneId])[];

export interface IntegrationScreen {
  readonly id: string;
  readonly label: string;
  /** 이름표의 그림판에 걸 그림. */
  readonly scene?: SceneId;
}

export interface IntegrationSceneHeadProps {
  readonly scene: SceneId;
  readonly title: string;
  readonly action?: SceneActionSpec;
  readonly more?: readonly MoreItem[];
  /** 이 주소 안에서 바꿔 보는 화면들. 첫 항목이 기본이며 주소의 view로 남는다. */
  readonly screens?: readonly IntegrationScreen[];
  readonly activeScreen?: string;
  readonly children?: ReactNode;
  /** 고를 것이 바로 아래에 오는 화면은 그림을 낮게 깐다. */
  readonly size?: "hero" | "strip";
}

/** 외부 연동 화면의 쪽 머리. 이웃 화면은 그림 귀퉁이의 이름표 하나에서 고른다. */
export function IntegrationSceneHead({ scene, title, action, more, screens = [], activeScreen, children, size }: IntegrationSceneHeadProps) {
  const bt = useBilingual("IntegrationSceneHead");
  const { pathname, search, hash } = useLocation();

  const views: MoreItem[] = screens.map((screen, index) => {
    const params = new URLSearchParams(search);
    if (index === 0) params.delete("view");
    else params.set("view", screen.id);
    const query = params.toString();
    return { id: screen.id, label: screen.label, scene: screen.scene, to: `${pathname}${query ? `?${query}` : ""}${hash}`, active: screen.id === activeScreen };
  });
  const neighbors: MoreItem[] = NEIGHBORS
    .filter(([href]) => views.length === 0 || href !== pathname)
    .map(([href, ko, en, icon, picture]) => ({ id: href, label: bt(ko, en), icon, scene: picture, to: href, active: href === pathname }));

  return (
    <SceneHead
      scene={scene}
      size={size}
      title={title}
      action={action}
      more={more}
      moreLabel={bt("더보기", "More")}
      corner={<SceneSwitch label={bt("외부 연동", "External integrations")} items={[...views, ...neighbors]} />}
    >
      {children}
    </SceneHead>
  );
}
