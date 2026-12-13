import { Contrast, Grid3X3, Palette } from "lucide-react";
import type { WorkflowVisual } from "./site-experience/workflow-illustration";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useState, type KeyboardEvent, type ReactNode, type Ref } from "react";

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

const STUDIES = ["art", "values", "composition"] as const;
const STUDY_ICONS = { art: Palette, values: Contrast, composition: Grid3X3 };

/** 같은 장면의 색과 명암, 구도를 한 자리에서 비교한다. */
export function PublicStoryHero({ eyebrow, title, description, image, imageAlt, purpose, caption, children, headingRef }: PublicStoryHeroProps) {
  useBilingualI18nRevision();
  const [view, setView] = useState<ArtworkView>("art");
  const selectWithKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const group = event.currentTarget.parentElement;
    if (!group) return;
    const buttons = Array.from(group.querySelectorAll("button"));
    const from = buttons.indexOf(event.currentTarget);
    if (from < 0) return;
    const delta = getComputedStyle(group).direction === "rtl" ? -1 : 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? STUDIES.length - 1
      : event.key === "ArrowRight" ? (from + delta + STUDIES.length) % STUDIES.length
        : event.key === "ArrowLeft" ? (from - delta + STUDIES.length) % STUDIES.length : -1;
    const mode = STUDIES[next];
    if (!mode) return;
    event.preventDefault();
    setView(mode);
    buttons[next]?.focus();
  };
  const labels = bi(ART_VIEW_LABELS.ko, ART_VIEW_LABELS.en);
  return (
    <header className="public-story-hero" data-atelier-study={image}>
      <div className="public-story-hero__copy">
        {eyebrow ? <p className="eyebrow text-fg-2">{eyebrow}</p> : null}
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
        <p className="public-story-hero__description">{description}</p>
        {children && <div className="public-story-hero__actions">{children}</div>}
      </div>
      <figure className="public-story-hero__figure">
        <div className="public-story-hero__print">
          <SiteArtwork purpose={purpose} image={image} alt={imageAlt} view={view} priority />
        </div>
        <div className="public-story-hero__views" role="group" aria-label={bi("작품 관찰 방식", "Artwork study view")}>
          {STUDIES.map((mode) => {
            const Icon = STUDY_ICONS[mode];
            return (
              <button key={mode} type="button" aria-pressed={view === mode} onKeyDown={selectWithKey} onClick={() => setView(mode)}>
                <Icon aria-hidden="true" size={17} />
                {labels[mode]}
              </button>
            );
          })}
        </div>
        <figcaption>
          <span>{caption}</span>
          <small aria-live="polite" aria-atomic="true">
            {view === "composition"
              ? bi("삼분할 구도 가이드 예시 · 교차점과 인물의 위치를 비교해 보세요.", "Rule of thirds · Compare the subject with the grid intersections.")
              : view === "values"
                ? bi("색을 빼고 밝고 어두운 덩어리를 살펴보세요.", "Look for the main shapes of light and shadow.")
                : bi("배경과 주인공의 색을 비교해 보세요.", "Compare the colors of the subject and background.")}
          </small>
        </figcaption>
      </figure>
    </header>
  );
}
