import { ChevronDown } from "lucide-react";
import type { CSSProperties } from "react";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import { runSameDocumentViewTransition } from "@/shared/navigation/webtoon-platform-router-ux-model";
import {
  getSiteArtCard,
  type SiteArtCardId,
  type SiteArtInteractiveLens,
  resolveSiteArtCardForPath,
} from "./site-art-ui-pack";
import "./site-art-ui.css";

export interface SiteArtSurfaceSpotlightProps {
  readonly cardId?: SiteArtCardId;
  readonly pathname?: string;
  readonly compact?: boolean;
  readonly collapsible?: boolean;
  readonly defaultOpen?: boolean;
  readonly defaultLensId?: SiteArtInteractiveLens["id"];
  readonly className?: string;
}

export function SiteArtSurfaceSpotlight({
  cardId,
  pathname,
  compact = false,
  collapsible = true,
  defaultOpen = false,
  defaultLensId = "curation",
  className = "",
}: SiteArtSurfaceSpotlightProps) {
  const location = useLocation();
  const lang = useI18n((state) => state.lang) ?? "ko";
  const isEn = !lang.toLowerCase().startsWith("ko");
  const pick = (copy: { readonly ko: string; readonly en: string }) =>
    isEn ? copy.en : copy.ko;

  const card = cardId
    ? getSiteArtCard(cardId)
    : resolveSiteArtCardForPath(pathname ?? location.pathname);

  const [activeLensId, setActiveLensId] =
    useState<SiteArtInteractiveLens["id"]>(defaultLensId);

  const activeLens =
    card.lenses.find((lens) => lens.id === activeLensId) ?? card.lenses[0];
  const activeLensIndex = Math.max(
    0,
    card.lenses.findIndex((lens) => lens.id === activeLens.id),
  );
  const activePreviewCard = activeLens.previewCardId
    ? getSiteArtCard(activeLens.previewCardId)
    : card;

  const customVars = {
    "--nb-accent": activePreviewCard.accentHex,
    "--nb-secondary": activePreviewCard.secondaryHex,
  } as CSSProperties;

  const spotlightContent = (
    <div
      className={`nb-site-spotlight ${compact ? "nb-site-spotlight--compact" : ""}`.trim()}
      style={customVars}
    >
        <div className="nb-site-spotlight__visual" aria-hidden="true">
          <img
            src={activePreviewCard.src640}
            srcSet={activePreviewCard.srcSet}
            sizes="(max-width: 679px) calc(100vw - 48px), 280px"
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            width={640}
            height={360}
            className="nb-site-spotlight__img"
          />
          <div
            className="nb-site-kinetic-overlay"
            data-testid="nb-site-kinetic-motion-overlay"
            data-kinetic-domain={card.domain}
            data-active-step={String(activeLensIndex + 1)}
            aria-hidden="true"
          >
            <svg
              className="nb-site-kinetic-svg"
              viewBox="0 0 320 180"
              fill="none"
              aria-hidden="true"
              focusable="false"
            >
              <ellipse
                className="nb-site-kinetic-svg__orbit"
                cx="160"
                cy="90"
                rx="114"
                ry="44"
              />
              <path
                className="nb-site-kinetic-svg__spline"
                d="M 24 138 C 96 42, 204 148, 296 38"
              />
              <circle
                className="nb-site-kinetic-svg__node nb-site-kinetic-svg__node--1"
                cx="48"
                cy="118"
                r={activeLensIndex === 0 ? 6.5 : 4.5}
              />
              <circle
                className="nb-site-kinetic-svg__node nb-site-kinetic-svg__node--2"
                cx="160"
                cy="88"
                r={activeLensIndex === 1 ? 6.5 : 4.5}
              />
              <circle
                className="nb-site-kinetic-svg__node nb-site-kinetic-svg__node--3"
                cx="276"
                cy="48"
                r={activeLensIndex === 2 ? 6.5 : 4.5}
              />
            </svg>
          </div>
          <span className="nb-site-spotlight__visual-step">
            <span className="nb-site-spotlight__visual-dot" />
            <span>
              {`0${activeLensIndex + 1} · ${pick(activeLens.label)}`}
            </span>
          </span>
        </div>

        <div className="nb-site-spotlight__body">
          <div>
            <div className="nb-site-spotlight__top">
              <span className="nb-site-spotlight__stage">
                {pick(card.stageBadge)}
              </span>
              <div
                className="nb-site-spotlight__lenses"
                role="group"
                aria-label={isEn ? "Spotlight focus lens" : "스포트라이트 초점 렌즈"}
              >
                {card.lenses.map((lens) => {
                  const isSelected = lens.id === activeLens.id;
                  return (
                    <button
                      key={lens.id}
                      type="button"
                      className="nb-site-spotlight__lens-btn"
                      aria-pressed={isSelected}
                      data-nb-lens={lens.id}
                      onClick={() => {
                        if (lens.id === activeLens.id) return;
                        runSameDocumentViewTransition(() => {
                          setActiveLensId(lens.id);
                        });
                      }}
                    >
                      {pick(lens.label)}
                    </button>
                  );
                })}
              </div>
            </div>

            <h2 className="nb-site-spotlight__title">{pick(card.title)}</h2>
            <p className="nb-site-spotlight__headline">
              {pick(activeLens.headline)}
            </p>
            <p className="nb-site-spotlight__detail">{pick(activeLens.detail)}</p>

            <div
              className="nb-site-glance-flow"
              data-testid="nb-site-glance-flow-bar"
              aria-label={
                isEn
                  ? "At-a-glance 3-step workflow summary"
                  : "한눈에 이해하는 3단계 사용 흐름"
              }
            >
              <span className="nb-site-glance-flow__pill">
                <strong className="nb-site-glance-flow__step">
                  {isEn ? "1. PURPOSE" : "1. 페이지 역할"}
                </strong>
                <span>{pick(card.subtitle)}</span>
              </span>
              <span className="nb-site-glance-flow__arrow" aria-hidden="true">
                →
              </span>
              <span className="nb-site-glance-flow__pill">
                <strong className="nb-site-glance-flow__step">
                  {isEn ? "2. FOCUS" : "2. 핵심 작업"}
                </strong>
                <span>{pick(activeLens.label)}</span>
              </span>
              <span className="nb-site-glance-flow__arrow" aria-hidden="true">
                →
              </span>
              <span className="nb-site-glance-flow__pill">
                <strong className="nb-site-glance-flow__step">
                  {isEn ? "3. NEXT" : "3. 바로 시작"}
                </strong>
                <span>{pick(activeLens.ctaLabel)}</span>
              </span>
            </div>

            <div className="nb-site-spotlight__step-grid" aria-hidden="true">
              {card.lenses.map((lens, idx) => {
                const stepArt = lens.previewCardId
                  ? getSiteArtCard(lens.previewCardId)
                  : card;
                const isSelected = lens.id === activeLens.id;
                return (
                  <div
                    key={lens.id}
                    role="presentation"
                    className={`nb-site-spotlight__step-card ${isSelected ? "nb-site-spotlight__step-card--active" : ""}`.trim()}
                    data-nb-step-card={lens.id}
                    onClick={() => {
                      if (lens.id === activeLens.id) return;
                      runSameDocumentViewTransition(() => {
                        setActiveLensId(lens.id);
                      });
                    }}
                  >
                    <span
                      className="nb-site-spotlight__step-art"
                      style={{ backgroundImage: `url(${stepArt.src320})` }}
                    />
                    <span className="nb-site-spotlight__step-meta">
                      <span className="nb-site-spotlight__step-num">
                        {`0${idx + 1}`}
                      </span>
                      <span className="nb-site-spotlight__step-label">
                        {pick(lens.label)}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>

            <div
              className="nb-site-spotlight__ai-assist"
              data-nb-ai-assist={activeLens.id}
            >
              <span className="nb-site-spotlight__ai-assist-badge">
                {isEn ? "✦ SMART AI ASSIST" : "✦ 스마트 AI 보조"}
              </span>
              <span className="nb-site-spotlight__ai-assist-copy">
                {pick(activeLens.promptSeed)}
              </span>
            </div>
          </div>

          <div className="nb-site-spotlight__footer">
            <div className="nb-site-spotlight__chips">
              {card.quickChips.map((chip) => (
                <span key={chip.en} className="nb-site-spotlight__chip">
                  {pick(chip)}
                </span>
              ))}
            </div>

            <Link
              href={activeLens.ctaHref}
              className="nb-site-spotlight__cta"
              data-nb-spotlight-cta={activeLens.id}
            >
              <span>{pick(activeLens.ctaLabel)}</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </div>
  );

  return (
    <section
      className={`nb-site-spotlight-shell ${className}`.trim()}
      data-smart-ai-spotlight={card.cardId}
      data-smart-ai-domain={card.domain}
      data-own-control-size="true"
      aria-label={
        isEn
          ? `${card.title.en} Atelier Guide`
          : `${card.title.ko} 아틀리에 가이드`
      }
    >
      {collapsible ? (
        <details
          className="nb-site-spotlight-disclosure"
          open={defaultOpen || undefined}
          style={customVars}
        >
          <summary className="nb-site-spotlight-summary">
            <span className="nb-site-spotlight-summary__meta">
              <img
                src={activePreviewCard.src320}
                alt=""
                aria-hidden="true"
                width={96}
                height={60}
                loading="lazy"
                decoding="async"
                className="nb-site-spotlight-summary__thumb"
              />
              <span className="nb-site-spotlight-summary__stage">{pick(card.stageBadge)}</span>
              <span className="nb-site-spotlight-summary__title">{pick(card.title)}</span>
            </span>
            <span className="nb-site-spotlight-summary__action">
              <span>{isEn ? "Atelier guide" : "아틀리에 가이드"}</span>
              <ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" className="nb-site-spotlight-summary__chevron" />
            </span>
          </summary>
          {spotlightContent}
        </details>
      ) : (
        spotlightContent
      )}
    </section>
  );
}
