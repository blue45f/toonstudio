import type { WorkflowVisual } from "./site-experience/workflow-illustration";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useState, type ReactNode, type Ref } from "react";

import { SiteArtwork } from "./site-experience/SiteArtwork";
import { ART_VIEW_LABELS, type ArtworkView } from "./site-experience/site-art-direction";

import "./public-story-hero.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("public-story-hero", ko, en);

interface PublicStoryHeroProps {
  /** 선택 머리말 — 분류처럼 제목에 없는 사실일 때만 넘긴다. 제목과 같은 말이면 넘기지 않는다. */
  eyebrow?: string;
  title: string;
  description: string;
  image: "world" | "process" | "materials";
  imageAlt: string;
  purpose?: WorkflowVisual;
  caption: string;
  children?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}

/** The same artwork can be studied in color, values and an illustrative composition grid. */
export function PublicStoryHero({ eyebrow, title, description, image, imageAlt, purpose, caption, children, headingRef }: PublicStoryHeroProps) {
  useBilingualI18nRevision();


  const [view, setView] = useState<ArtworkView>("art");
  return (
    <header className="public-story-hero" data-atelier-study={image}>
      <div className="public-story-hero__copy">
        {eyebrow ? <p className="eyebrow text-fg-2">{eyebrow}</p> : null}
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
        <p className="public-story-hero__description">{description}</p>
        {children && <div className="public-story-hero__actions">{children}</div>}
      </div>
      <figure className="public-story-hero__figure">
        <SiteArtwork purpose={purpose} image={image} alt={imageAlt} view={view} priority />
        <span className="public-story-hero__edition" aria-hidden="true">TOONSTUDIO / ART STUDY</span>
        <div className="public-story-hero__views" role="group" aria-label={bi("작품 관찰 방식", "Artwork study view")}>
          {(["art", "values", "composition"] as const).map((mode) => <button type="button" key={mode} aria-pressed={view === mode} onClick={() => setView(mode)}>{bi((ART_VIEW_LABELS).ko, (ART_VIEW_LABELS).en)[mode]}</button>)}
        </div>
        <figcaption><span aria-hidden="true" /><div>{caption}<small>{bi(view === "composition" ? "삼분할 구도 가이드 예시" : "창작 작업실 장면 일러스트", view === "composition" ? "Rule-of-thirds composition guide" : "Atelier workflow scene illustration")}</small></div></figcaption>
      </figure>
    </header>
  );
}
