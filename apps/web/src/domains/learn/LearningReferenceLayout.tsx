import { Home, PenLine } from "lucide-react";
import type { ReactNode } from "react";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 소개 그림. 쪽 머리의 장면과 겹치지 않게 그림 귀퉁이 단추 안에 둔다. */
export interface LearningReferenceArt {
  readonly src: string;
  readonly srcSet: string;
  readonly sizes: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly caption: string;
}

/** 제작 과정·직무 안내의 공통 틀. 쪽 머리, 본문, 다음 할 일 두 개만 보인다. */
export function LearningReferenceLayout({ title, head, intro, art, children }: {
  readonly title: string;
  readonly head: ReactNode;
  readonly intro: string;
  readonly art?: LearningReferenceArt;
  readonly children: ReactNode;
}) {
  const bt = useBilingual("LearningReferenceLayout");
  return (
    <section className="learn-page space-y-8 pb-10 text-fg" lang="ko" aria-label={title}>
      {head}
      <PageExtra headOnly>
        <p className="m-0 break-keep leading-7 text-fg-2">{intro}</p>
        {art ? (
          <figure className="m-0 mt-3 grid gap-1.5">
            <img
              className="aspect-video w-full rounded-xl border border-line object-cover"
              src={art.src}
              srcSet={art.srcSet}
              sizes={art.sizes}
              alt={art.alt}
              width={art.width}
              height={art.height}
              loading="lazy"
              decoding="async"
            />
            <figcaption className="text-xs text-fg-2">{art.caption}</figcaption>
          </figure>
        ) : null}
      </PageExtra>

      {children}

      <footer className="flex flex-wrap justify-center gap-2 pt-2">
        <SceneAction tone="line" label={bt("새 프로젝트", "New project")} icon={PenLine} to="/studio/new" />
        <SceneAction tone="line" label={bt("학습 홈", "Learn home")} icon={Home} to="/learn" />
      </footer>
    </section>
  );
}
