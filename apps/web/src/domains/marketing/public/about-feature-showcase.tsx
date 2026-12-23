import { ArrowRight, Bot, Boxes, Brush, Check, Eraser, Eye, Layers3, Map as MapIcon, MessageSquare, Type, UsersRound, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import type { SceneId } from "@/shared/components/scene/scene-media";
import Link from "@/shared/navigation/router-link";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import "./about-feature-showcase.css";

const SCOPE = "domains.marketing.public.about-feature-showcase";

export type AboutFeatureId = "drawing" | "three-d" | "collaboration" | "virtual-studio" | "ai";

export interface AboutFeatureCopy {
  readonly tab: string;
  readonly title: string;
  readonly body: string;
  readonly points: readonly [string, string, string];
  readonly cta: string;
  readonly secondaryCta: string;
}

export interface AboutFeature {
  readonly id: AboutFeatureId;
  /** 조작 예시에 들어가는 원고 삽화. 실제 제품 화면은 capture로 구분한다. */
  readonly image?: string;
  readonly capture?: {
    readonly src: string;
    readonly height: number;
    readonly ko: string;
    readonly en: string;
  };
  readonly href: string;
  readonly secondary: string;
  readonly ko: AboutFeatureCopy;
  readonly en: AboutFeatureCopy;
}

const FEATURE_ICONS: Readonly<Record<AboutFeatureId, LucideIcon>> = {
  drawing: Brush,
  "three-d": Boxes,
  collaboration: UsersRound,
  "virtual-studio": MapIcon,
  ai: Bot,
};

const FEATURE_SCENES: Readonly<Record<AboutFeatureId, SceneId>> = {
  drawing: "draw",
  "three-d": "model",
  collaboration: "crew",
  "virtual-studio": "minitown",
  ai: "assist",
};

type Localize = ReturnType<typeof useBilingualLocalizer>;

/* 각 미리보기는 실제 작업공간을 단순화한 예시 그림이다(사용자 데이터·실행 결과가 아님). 장식 요소는 aria-hidden. */

const DRAWING_TOOLS: readonly (readonly [string, LucideIcon])[] = [["brush", Brush], ["eraser", Eraser], ["type", Type], ["balloon", MessageSquare]];

function DrawingPreview({ image, bi }: { readonly image?: string; readonly bi: Localize }) {
  return (
    <div className="afs-stage afs-stage--drawing">
      {image ? <img src={image} alt="" width={800} height={500} decoding="async" className="afs-art" /> : null}
      <div className="afs-tools" aria-hidden="true">
        {DRAWING_TOOLS.map(([id, Icon]) => <span key={id} data-active={id === "brush" || undefined}><Icon size={14} /></span>)}
      </div>
      <svg className="afs-stroke" viewBox="0 0 320 200" aria-hidden="true" preserveAspectRatio="none">
        <path d="M34 160 C 82 70, 140 190, 196 92 S 276 70, 292 34" />
      </svg>
      <span className="afs-bubble" aria-hidden="true">{bi("…아직 끝나지 않았어.", "…It isn't over yet.")}</span>
      <div className="afs-layers" aria-hidden="true">
        <strong><Layers3 size={12} />{bi("레이어", "Layers")}</strong>
        {[bi("대사", "Dialogue"), bi("캐릭터", "Character"), bi("배경", "Background")].map((name, index) => (
          <span key={name} data-active={index === 0 || undefined}><i>{String(index + 1).padStart(2, "0")}</i>{name}<Eye size={11} /></span>
        ))}
      </div>
    </div>
  );
}

function CollaborationPreview({ bi }: { readonly bi: Localize }) {
  const columns = [
    { title: bi("할 일", "To do"), cards: [{ name: bi("4화 콘티", "Ep.4 storyboard"), owner: "S", due: "D-5" }] },
    { title: bi("작업 중", "In progress"), cards: [{ name: bi("3화 선화", "Ep.3 line art"), owner: "M", due: "D-2", moving: true }, { name: bi("3화 배경", "Ep.3 backgrounds"), owner: "J", due: "D-3" }] },
    { title: bi("검토", "Review"), cards: [{ name: bi("2화 채색", "Ep.2 color"), owner: "H", due: bi("수정 1", "1 note") }] },
  ];
  return (
    <div className="afs-stage afs-stage--collaboration" aria-hidden="true">
      <div className="afs-board">
        {columns.map((column) => (
          <div key={column.title} className="afs-column">
            <strong>{column.title}<i>{column.cards.length}</i></strong>
            {column.cards.map((card) => (
              <span key={card.name} className="afs-card" data-moving={card.moving || undefined}>
                <b>{card.name}</b>
                <small><em>{card.owner}</em>{card.due}</small>
              </span>
            ))}
          </div>
        ))}
      </div>
      <span className="afs-chip afs-chip--toast"><Check size={12} />{bi("검토 요청을 보냈어요", "Review requested")}</span>
    </div>
  );
}

function AiPreview({ image, bi }: { readonly image?: string; readonly bi: Localize }) {
  const suggestions = [bi("장면 구도 3안", "3 framing ideas"), bi("대사 다듬기", "Polish dialogue"), bi("배경 톤 제안", "Background mood")];
  return (
    <div className="afs-stage afs-stage--ai" aria-hidden="true">
      {image ? <img src={image} alt="" width={800} height={500} decoding="async" className="afs-art" /> : null}
      <div className="afs-chat">
        <span className="afs-chat-user">{bi("비 오는 날 첫 만남 장면", "A first meeting in the rain")}</span>
        <span className="afs-chat-typing"><i /><i /><i /></span>
        {suggestions.map((item) => <span key={item} className="afs-chat-suggestion"><Check size={11} />{item}</span>)}
        <small>{bi("적용은 내가 선택", "I choose what to apply")}</small>
      </div>
    </div>
  );
}

function FeaturePreview({ feature, bi }: { readonly feature: AboutFeature; readonly bi: Localize }) {
  if (feature.capture) {
    const { src, height, ko, en } = feature.capture;
    return (
      <div className="afs-stage afs-stage--capture">
        <img src={src} alt={bi(ko, en)} width={1440} height={height} decoding="async" />
      </div>
    );
  }
  switch (feature.id) {
    case "drawing": return <DrawingPreview image={feature.image} bi={bi} />;
    case "three-d":
    case "virtual-studio": return null;
    case "collaboration": return <CollaborationPreview bi={bi} />;
    case "ai": return <AiPreview image={feature.image} bi={bi} />;
  }
}

/**
 * 핵심 기능을 한 번에 하나씩: 지금 도구가 적힌 이름표(누르면 그림판) → 움직이는 예시 화면 → 실제 작업공간 열기.
 * 도구마다 할 수 있는 일은 쪽 머리의 안내 단추(PageExtra)에 모으고, 곁가지 작업공간은 더보기에 둔다.
 * 다섯 장의 세로 카드 대신 한 패널을 바꿔 보여 줘 모바일 길이를 줄인다. 루프 애니메이션은 감속 모드에서 멈춘다.
 */
export function AboutFeatureShowcase({ features, label }: { readonly features: readonly AboutFeature[]; readonly label: string }) {
  const bi = useBilingualLocalizer(SCOPE);
  const [value, setValue] = useState<AboutFeatureId>(features[0]?.id ?? "drawing");
  const active = features.find((feature) => feature.id === value) ?? features[0];
  if (!active) return null;
  const copy = bi(active.ko, active.en);
  return (
    <div className="afs" data-feature={active.id}>
      <MoreMenu
        label={label}
        text={copy.tab}
        items={features.map((feature) => ({
          id: feature.id, label: bi(feature.ko.tab, feature.en.tab), icon: FEATURE_ICONS[feature.id], scene: FEATURE_SCENES[feature.id],
          active: feature.id === active.id, onSelect: () => setValue(feature.id),
        }))}
      />
      <div className="mt-3">
        <article className="afs-panel" data-about-feature={active.id}>
          <figure className="afs-figure" key={active.id}>
            <h3 className="sr-only">{copy.title}</h3>
            <FeaturePreview feature={active} bi={bi} />
            <figcaption className="afs-caption">{active.capture
              ? bi("실제 작업 화면 · 기본 샘플", "Actual workspace · built-in sample")
              : bi("조작 예시 · 실제 화면과 다를 수 있어요", "Interaction illustration · actual screens may differ")}</figcaption>
            <div className="afs-actions">
              <Link href={active.href} className="afs-primary">{copy.cta}<ArrowRight size={16} aria-hidden="true" /></Link>
              <MoreMenu
                label={bi("다른 도구", "Other tools")}
                items={features.map((feature) => ({
                  label: bi(feature.ko.secondaryCta, feature.en.secondaryCta), to: feature.secondary, icon: FEATURE_ICONS[feature.id],
                }))}
              />
            </div>
          </figure>
        </article>
      </div>
      <PageExtra>
        <dl className="afs-guide">
          {features.map((feature) => {
            const guide = bi(feature.ko, feature.en);
            return (
              <div key={feature.id}>
                <dt>{guide.title}</dt>
                <dd>{guide.body}</dd>
                <dd>
                  <ul className="afs-points">
                    {guide.points.map((point) => <li key={point}><Check size={14} aria-hidden="true" />{point}</li>)}
                  </ul>
                </dd>
              </div>
            );
          })}
        </dl>
      </PageExtra>
    </div>
  );
}
