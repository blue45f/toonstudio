import type { ReactNode } from "react";

import { SceneAction } from "@/shared/components/scene/SceneAction";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { cn } from "@/shared/lib/utils";

export interface SceneEmptyProps {
  readonly scene: SceneId;
  /** 한 줄. 왜 비었는지만 말한다. */
  readonly text: string;
  /** 쪽 머리에 같은 단추가 있으면 넘기지 않는다. */
  readonly action?: SceneActionSpec;
  /** alert: 불러오기 실패. status: 아직 내용이 없음. */
  readonly role?: "status" | "alert";
  readonly children?: ReactNode;
  readonly className?: string;
}

/** 빈 화면과 오류: 그림 하나, 한 줄, 단추 하나. */
export function SceneEmpty({ scene, text, action, role = "status", children, className }: SceneEmptyProps) {
  return (
    <div role={role} data-slot="empty-state" className={cn("mx-auto flex w-full min-w-0 max-w-md flex-col items-center gap-3 px-2 py-6 text-center", className)}>
      <ScenePanel scene={scene} ratio="photo" playback="hover" decorative className="w-full max-w-72 rounded-xl" />
      <h2 className="m-0 text-base font-semibold text-fg [word-break:keep-all] [text-wrap:balance]">{text}</h2>
      {children}
      {action ? <SceneAction {...action} tone="line" /> : null}
    </div>
  );
}
