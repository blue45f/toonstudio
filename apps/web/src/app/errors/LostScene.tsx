import type { ReactNode } from "react";

import { SceneAction, type SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";

import "./lost-scene.css";

/**
 * 길을 잃었을 때(없는 주소·오류·오래 걸리는 불러오기)의 한 장면: 원고를 물고 날아가는 갈매기 + 제목 + 단추 하나.
 * 원인과 고칠 길은 짧은 한 줄(detail)로만 남긴다.
 */
export function LostScene({ title, detail, action, titleId, headingLevel = 1, children }: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly action: SceneActionSpec;
  readonly titleId?: string;
  readonly headingLevel?: 1 | 2;
  readonly children?: ReactNode;
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section className="lost-scene" aria-labelledby={titleId}>
      <ScenePanel scene="lost" ratio="tall" priority className="lost-scene__art" />
      <div className="lost-scene__bar">
        <Heading id={titleId} className="lost-scene__title">{title}</Heading>
        {detail ? <p className="lost-scene__detail">{detail}</p> : null}
        <SceneAction {...action} />
        {children}
      </div>
    </section>
  );
}
