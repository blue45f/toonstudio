import { Link } from "react-router-dom";
import { useState } from "react";

import type { ReactNode } from "react";

/**
 * 첫 화면 주인공 아트. 지정하면 헤더가 좌우 분할 대신 전폭 아트 무대
 * (아트 배경 + 스크림 + 오버레이 카피)가 된다. 아트 로딩에 실패해도
 * 어두운 무대 바탕이 남아 흰 카피가 그대로 읽힌다.
 */
export interface LearningReferenceHeroArt {
  readonly src: string;
  readonly srcSet: string;
  readonly sizes: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly caption: string;
}

export function LearningReferenceLayout({
  eyebrow,
  title,
  intro,
  children,
  actions,
  heroArt,
}: {
  readonly eyebrow: string;
  readonly title: string;
  readonly intro: string;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
  readonly heroArt?: LearningReferenceHeroArt;
}) {
  const [heroFailed, setHeroFailed] = useState(false);
  const [defaultArtFailed, setDefaultArtFailed] = useState(false);
  return (
    <section className="mx-auto max-w-7xl space-y-10 px-4 py-8 text-fg sm:px-6 sm:py-12" lang="ko" aria-label={title}>
      {heroArt ? (
        <header className="overflow-hidden rounded-3xl border border-line bg-panel">
          <figure className="relative flex min-h-[20rem] flex-col justify-end overflow-hidden bg-scrim sm:min-h-[24rem]">
            {!heroFailed && (
              <img
                className="absolute inset-0 size-full object-cover"
                src={heroArt.src}
                srcSet={heroArt.srcSet}
                sizes={heroArt.sizes}
                alt={heroArt.alt}
                width={heroArt.width}
                height={heroArt.height}
                fetchPriority="high"
                decoding="async"
                onError={() => setHeroFailed(true)}
              />
            )}
            <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-scrim/90 via-scrim/45 to-scrim/15" />
            <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-scrim/45 via-transparent to-transparent" />
            <div className="relative max-w-3xl p-6 text-on-scrim sm:p-10">
              <p className="text-xs font-bold tracking-[0.08em] text-on-scrim/85">{eyebrow}</p>
              <h1 className="mt-3 break-keep text-3xl font-bold leading-tight sm:text-4xl">{title}</h1>
              <p className="mt-4 break-keep text-base leading-7 text-on-scrim/90 sm:text-lg sm:leading-8">{intro}</p>
              {actions && <div className="mt-6 flex flex-wrap gap-3">{actions}</div>}
            </div>
            <figcaption className="absolute right-4 top-4 hidden max-w-60 rounded-2xl border border-on-scrim/20 bg-scrim/80 px-4 py-2.5 text-xs leading-5 text-on-scrim sm:right-6 sm:top-6 sm:block">
              {heroArt.caption}
            </figcaption>
          </figure>
        </header>
      ) : (
      <header className="grid overflow-hidden rounded-3xl border border-line bg-panel lg:grid-cols-[minmax(0,1.15fr)_minmax(18rem,.85fr)]">
        <div className="flex flex-col justify-center p-6 sm:p-10">
          <p className="text-xs font-bold tracking-[0.08em] text-accent">{eyebrow}</p>
          <h1 className="mt-3 max-w-3xl break-keep text-3xl font-bold leading-tight sm:text-4xl">{title}</h1>
          <p className="mt-4 max-w-3xl break-keep text-base leading-7 text-fg-2 sm:text-lg sm:leading-8">{intro}</p>
          {actions && <div className="mt-6 flex flex-wrap gap-3">{actions}</div>}
        </div>
        {!defaultArtFailed && (
          <figure className="relative min-h-56 overflow-hidden border-t border-line bg-raised lg:min-h-full lg:border-l lg:border-t-0">
            <img
              className="absolute inset-0 size-full object-cover"
              src="/brand/atelier-process.webp"
              alt="스케치, 선화와 채색으로 이어지는 웹툰 제작 과정 콘셉트 아트"
              width={640}
              height={480}
              onError={() => setDefaultArtFailed(true)}
            />
            <figcaption className="absolute inset-x-4 bottom-4 rounded-2xl border border-on-scrim/20 bg-scrim/80 px-4 py-2.5 text-xs leading-5 text-on-scrim">
              읽고 끝나는 정보가 아니라, 다음 제작 행동으로 이어지는 안내예요.
            </figcaption>
          </figure>
        )}
      </header>
      )}

      {children}

      <footer className="grid gap-6 rounded-3xl border border-line bg-panel p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div>
          <p className="text-xs font-bold tracking-[0.08em] text-accent">LEARN → MAKE</p>
          <h2 className="mt-2 break-keep text-2xl font-bold">배운 내용을 실제 프로젝트로 옮겨 보세요.</h2>
          <p className="mt-3 max-w-3xl break-keep leading-7 text-fg-2">
            제작 순서를 정리하고 필요한 교육을 찾았다면, ToonStudio에서 기획·콘티·작화·검수를 한 흐름으로 이어갈 수 있어요.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 lg:justify-end">
          <Link className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:bg-accent-2" to="/studio/new">
            새 프로젝트 시작
          </Link>
          <Link className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 py-2 text-sm font-bold hover:bg-raised" to="/learn">
            학습 홈으로
          </Link>
        </div>
      </footer>
    </section>
  );
}
