import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { sceneForHeroPicture } from "./atelier-hero-scenes";
import { usePageExtraPlace } from "./scene/page-extras-host";
import { PageExtrasDock } from "./scene/PageExtras";
import { ScenePanel } from "./scene/ScenePanel";
import "./scene/scene.css";

export interface AtelierHeroStatChip {
  readonly label: string;
  readonly value: string;
}

export interface AtelierPageVisualHeroProps {
  readonly imageSrc: string;
  readonly imageAlt: string;
  /** 3D 주얼 아이콘(투명 RGBA WebP). 제목 옆 40px 배지로 표시한다. */
  readonly jewelIconSrc?: string;
  readonly eyebrow?: string;
  readonly title: string;
  readonly subtitle: string;
  readonly chips?: readonly AtelierHeroStatChip[];
  /** 로그인처럼 이 화면에서 바로 해야 할 일. 접지 않고 늘 보인다. */
  readonly primaryAction?: ReactNode;
  /** 듣기·링크 복사처럼 소개에 딸린 일. 귀퉁이 단추 안에 있다. */
  readonly actions?: ReactNode;
  readonly disclosureLabel?: string;
  readonly disclosureCount?: number;
  readonly children?: ReactNode;
  readonly testId?: string;
}

function HeroNotes({
  jewelIconSrc, eyebrow, title, subtitle, chips, actions, disclosureLabel, disclosureCount, children,
}: Omit<AtelierPageVisualHeroProps, "imageSrc" | "imageAlt" | "primaryAction" | "testId">) {
  return (
    <div className="grid min-w-0 gap-3 [word-break:keep-all]">
      <div className="flex items-start gap-2.5">
        {jewelIconSrc ? (
          <img
            src={jewelIconSrc}
            alt=""
            aria-hidden="true"
            width={40}
            height={40}
            loading="lazy"
            decoding="async"
            className="size-10 shrink-0 object-contain"
          />
        ) : null}
        <div className="grid min-w-0 gap-1">
          {eyebrow ? <span className="text-xs font-semibold text-accent">{eyebrow}</span> : null}
          <h2 className="m-0 text-lg font-bold tracking-tight text-fg [text-wrap:balance]">{title}</h2>
          <p className="m-0 max-w-[60ch] text-sm leading-relaxed text-fg-2">{subtitle}</p>
        </div>
      </div>

      {chips && chips.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0 text-sm tabular-nums" aria-label={title}>
          {chips.slice(0, 3).map((chip) => (
            <li key={`${chip.label}-${chip.value}`} className="inline-flex items-baseline gap-1.5">
              <span className="text-xs text-fg-2">{chip.label}</span>
              <strong className="font-semibold text-fg">{chip.value}</strong>
            </li>
          ))}
        </ul>
      ) : null}

      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}

      {children && disclosureLabel ? (
        <details
          className="group border-t border-line"
          onToggle={(event) => {
            if (event.currentTarget.open) return;
            for (const media of event.currentTarget.querySelectorAll("audio, video")) {
              if (media instanceof HTMLMediaElement) media.pause();
            }
          }}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span className="inline-flex items-baseline gap-2">
              <span>{disclosureLabel}</span>
              {typeof disclosureCount === "number" ? (
                <span className="text-xs text-accent tabular-nums">{disclosureCount}</span>
              ) : null}
            </span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="grid gap-2 pb-2 text-sm leading-relaxed text-fg-2">{children}</div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * 화면 소개. 쪽 머리가 있는 화면에서는 그림을 되풀이하지 않고 그 귀퉁이 단추 안으로 들어간다.
 * 쪽 머리가 없으면 스스로 장면 한 장이 되고, 글은 제 귀퉁이 단추 안에 둔다.
 */
export function AtelierPageVisualHero({
  imageSrc, imageAlt, primaryAction, testId = "atelier-page-visual-hero", ...notes
}: AtelierPageVisualHeroProps) {
  const { anchor, place } = usePageExtraPlace(true);
  const scene = sceneForHeroPicture(imageSrc);
  const action = primaryAction ? <div className="scene-head__bar">{primaryAction}</div> : null;

  return (
    <>
      <span ref={anchor} hidden data-page-extra-anchor="" />
      {place?.kind === "docked" ? (
        <>
          {action}
          {createPortal(<div data-testid={testId}><HeroNotes {...notes} /></div>, place.panel)}
        </>
      ) : null}
      {place?.kind === "nested" ? (
        <div data-testid={testId}>
          <HeroNotes {...notes} />
          {action}
        </div>
      ) : null}
      {place?.kind === "inline" ? (
        <section data-testid={testId} className="scene-head" data-size="strip">
          {scene ? (
            <ScenePanel scene={scene} ratio="fill" priority className="scene-head__scene" />
          ) : (
            <div className="scene-panel scene-head__scene" data-ratio="fill">
              <div className="scene-panel__frame">
                <img src={imageSrc} alt={imageAlt} width={960} height={540} decoding="async" className="scene-panel__still" />
              </div>
            </div>
          )}
          {action}
          <PageExtrasDock rank="card"><HeroNotes {...notes} /></PageExtrasDock>
        </section>
      ) : null}
    </>
  );
}
