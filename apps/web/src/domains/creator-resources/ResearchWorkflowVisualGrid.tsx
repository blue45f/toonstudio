import { ArrowRight } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type StageDomainId = "draw" | "3d" | "character" | "market" | "collab";
type BiTuple = readonly [ko: string, en: string];

interface StageLinkSpec {
  readonly title: BiTuple;
  readonly badge: BiTuple;
  readonly href: string;
  readonly thumbSrc: string;
}

interface StageWorkflowSpec {
  readonly id: string;
  readonly step: string;
  readonly domain: StageDomainId;
  readonly hue: number;
  readonly chroma: number;
  readonly lightness: number;
  readonly label: BiTuple;
  readonly summary: BiTuple;
  readonly links: readonly [StageLinkSpec, StageLinkSpec, StageLinkSpec];
}

const CARD_BASE = "/assets/site-experience/site-art-v1/cards/";
const cardArt = (slug: string) => `${CARD_BASE}nb-${slug}-640.webp`;
const link = (title: BiTuple, badge: BiTuple, href: string, slug: string): StageLinkSpec => ({
  title,
  badge,
  href,
  thumbSrc: cardArt(slug),
});

const STAGE_WORKFLOWS: readonly StageWorkflowSpec[] = [
  {
    id: "planning",
    step: "01",
    domain: "draw",
    lightness: 0.65,
    chroma: 0.16,
    hue: 28,
    label: ["기획·취재", "Planning & Research"],
    summary: ["시대 고증·문헌 판본을 모아 세계관과 기획서를 설계해요.", "Gather historical sources and editions to shape your story plan."],
    links: [
      link(["시대·복식·건축 고증 자료실", "Historical & Costume Archive"], ["고증 DB", "Reference DB"], "/research/assets", "planning-storylab"),
      link(["도서·글로벌 판본 아카이브", "Books & Editions"], ["문헌 DB", "Books DB"], "/research/books", "library-archive"),
      link(["작품 기획·회차 구조", "Story Planner"], ["기획 도구", "Planner"], "/story-lab", "learn-academy"),
    ],
  },
  {
    id: "storyboard",
    step: "02",
    domain: "character",
    lightness: 0.68,
    chroma: 0.14,
    hue: 72,
    label: ["콘티·구도", "Storyboard & Framing"],
    summary: ["세로 스크롤 시선 흐름과 컷 분할·포즈 구도를 잡아요.", "Set vertical scroll pacing, panel rhythm, and character framing."],
    links: [
      link(["새 에피소드·콘티 시작", "New Episode & Storyboard"], ["Studio 도구", "Studio Tool"], "/studio/new", "workflow-bridge"),
      link(["포즈·손·표정 마스터 랩", "Pose & Hand Lab"], ["드로잉 보조", "Drawing Aid"], "/studio/poser", "spatial-stage"),
      link(["세로 스크롤 원고 템플릿", "Vertical Scroll Templates"], ["마켓 소재", "Market Asset"], "/market/browse?kind=template", "market-atelier"),
    ],
  },
  {
    id: "lineart",
    step: "03",
    domain: "draw",
    lightness: 0.62,
    chroma: 0.16,
    hue: 14,
    label: ["선화·브러시", "Line Art & Brushes"],
    summary: ["필압 G펜·먹선 브러시와 벡터 선화로 펜선을 완성해요.", "Pick G-pen brushes and finish crisp vector line art."],
    links: [
      link(["웹툰 원고 작화 캔버스", "Manuscript Canvas"], ["Studio 캔버스", "Studio Canvas"], "/studio", "create-canvas"),
      link(["선화·펜 브러시 카탈로그", "Line-Art Brushes"], ["마켓 브러시", "Market Brushes"], "/market/browse?kind=brush", "market-atelier"),
      link(["원고 위 브러시 시험 (Fit Lab)", "Fit Lab Preview"], ["호환 시험", "Fit Lab"], "/market/fit-lab", "discover-spotlight"),
    ],
  },
  {
    id: "bg3d",
    step: "04",
    domain: "3d",
    lightness: 0.66,
    chroma: 0.14,
    hue: 245,
    label: ["3D·배경", "3D & Backgrounds"],
    summary: ["CC0 3D 모델·HDRI 조명을 배치하고 은선 배경을 추출해요.", "Stage CC0 3D models and HDRI light, then extract background line art."],
    links: [
      link(["CC0 3D 모델·HDRI 탐색", "CC0 3D & HDRI"], ["무료 3D DB", "Free 3D DB"], "/research/3d-assets", "explore-spectrum"),
      link(["3D 배경 스테이지 조립", "3D Background Stage"], ["Studio 3D", "Studio 3D"], "/studio/bg3d", "spatial-stage"),
      link(["3D 배경·소품 마켓", "3D Market Assets"], ["마켓 3D", "Market 3D"], "/market/browse?kind=3d-asset", "market-atelier"),
    ],
  },
  {
    id: "coloring",
    step: "05",
    domain: "market",
    lightness: 0.65,
    chroma: 0.14,
    hue: 158,
    label: ["채색·후보정", "Coloring & Retouch"],
    summary: ["밑색·클리핑 음영과 시간대별 조명 팔레트로 밀도를 높여요.", "Layer flat fills, clipping shadows, and time-of-day color palettes."],
    links: [
      link(["배색·조명 팔레트 소재", "Color & Lighting Palettes"], ["마켓 팔레트", "Palettes"], "/market/browse?kind=palette", "explore-spectrum"),
      link(["분위기 보정 필터·텍스처", "Mood Filters & Textures"], ["마켓 보정", "Filters"], "/market/browse?kind=filter", "showcase-premiere"),
      link(["캐릭터 지정색·설정 만들기", "Character Sheet Builder"], ["Studio 도구", "Studio Tool"], "/studio/assets/characters/new", "create-canvas"),
    ],
  },
  {
    id: "lettering",
    step: "06",
    domain: "collab",
    lightness: 0.66,
    chroma: 0.12,
    hue: 198,
    label: ["식자·편집", "Lettering & Editing"],
    summary: ["상업용 무료 폰트·말풍선을 얹고 출고 규격을 검수해요.", "Place commercial-free fonts and balloons, then run export checks."],
    links: [
      link(["상업 이용 가능 폰트·레터링", "Commercial-Free Fonts"], ["폰트 DB", "Font DB"], "/research/fonts", "learn-academy"),
      link(["출하 전 권리·규격 체크리스트", "Preflight Checklist"], ["검수 도구", "Preflight"], "/research/checklist", "trust-sanctuary"),
      link(["연재 원고 검수·발행", "Manuscript Publish"], ["Studio 출고", "Studio Publish"], "/studio/publish", "production-control"),
    ],
  },
] as const;

const pigmentOf = (s: StageWorkflowSpec, alpha?: number) =>
  alpha === undefined
    ? `oklch(${s.lightness} ${s.chroma} ${s.hue})`
    : `oklch(${s.lightness} ${s.chroma} ${s.hue} / ${alpha})`;

/**
 * 웹툰 제작 6단계 공정별 6색 도메인 안료 스텝 도식과
 * 16:9 리마스터 아트워크 썸네일 추천 카드 그리드.
 */
export function ResearchWorkflowVisualGrid() {
  const bt = useBilingual("ResearchWorkflowVisualGrid");
  const [selectedStageId, setSelectedStageId] = useState<string>("planning");
  const activeIndex = Math.max(0, STAGE_WORKFLOWS.findIndex((stage) => stage.id === selectedStageId));
  const activeStage = STAGE_WORKFLOWS[activeIndex] ?? STAGE_WORKFLOWS[0]!;

  return (
    <section
      data-research-stage-recommender="true"
      data-testid="research-workflow-visual-grid"
      data-own-control-size=""
      data-spectrum-domain={activeStage.domain}
      aria-labelledby="research-stage-recommender-heading"
      className="space-y-4 border-b border-line pb-6"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-accent [word-break:keep-all]">
            {bt("작업 공정별 자료", "By production stage")}
          </p>
          <h2 id="research-stage-recommender-heading" className="mt-1 text-base font-semibold text-fg [word-break:keep-all] sm:text-lg">
            {bt("지금 어느 작업 단계이신가요? 공정별 맞춤 리소스 추천", "Which stage are you on? Stage-tailored resource recommendations")}
          </h2>
        </div>

        <div role="group" data-own-control-size="" aria-label={bt("작업 공정 선택", "Select production stage")} className="flex flex-wrap gap-1.5">
          {STAGE_WORKFLOWS.map((stage) => {
            const active = stage.id === activeStage.id;
            const pillStyle = {
              "--spectrum-domain-pigment": pigmentOf(stage),
              "--spectrum-domain-pigment-soft": pigmentOf(stage, 0.16),
              "--spectrum-domain-pigment-border": pigmentOf(stage, 0.45),
            } as CSSProperties;
            return (
              <button
                key={stage.id}
                type="button"
                aria-pressed={active}
                data-stage-selector={stage.id}
                onClick={() => setSelectedStageId(stage.id)}
                style={pillStyle}
                className={`atelier-kinetic-pill inline-flex min-h-11 items-center gap-1.5 px-3 py-1.5 text-xs [word-break:keep-all] motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  active ? "font-bold text-fg" : "font-medium text-fg-2"
                }`}
              >
                <span aria-hidden="true" className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums text-fg" style={{ backgroundColor: pigmentOf(stage, 0.18) }}>
                  {stage.step}
                </span>
                {bt(...stage.label)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div aria-hidden="true" data-testid="research-workflow-spectrum-track" className="grid grid-cols-6 gap-1.5">
          {STAGE_WORKFLOWS.map((stage, index) => (
            <span
              key={stage.id}
              className="h-1.5 rounded-full transition-opacity duration-150 motion-reduce:transition-none"
              style={{ backgroundColor: pigmentOf(stage), opacity: index === activeIndex ? 1 : index < activeIndex ? 0.55 : 0.22 }}
            />
          ))}
        </div>
        <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt(...activeStage.summary)}</p>
      </div>

      <div className="ink-cascade grid gap-3.5 sm:grid-cols-3" key={activeStage.id} data-testid="research-workflow-cards">
        {activeStage.links.map((item) => (
          <Link
            key={item.href}
            to={item.href}
            data-spectrum-domain={activeStage.domain}
            className="atelier-chromatic-card group flex min-h-11 flex-col overflow-hidden text-left no-underline [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <div className="relative aspect-video w-full overflow-hidden border-b border-line/60 bg-panel">
              <img
                src={item.thumbSrc}
                alt=""
                aria-hidden="true"
                width={640}
                height={360}
                loading="lazy"
                decoding="async"
                onError={(event) => { event.currentTarget.hidden = true; }}
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
              />
            </div>
            <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold leading-snug text-fg">{bt(...item.title)}</span>
                <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold text-fg" style={{ backgroundColor: pigmentOf(activeStage, 0.16) }}>
                  {bt(...item.badge)}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                <span>{bt("바로 열기", "Open tool")}</span>
                <ArrowRight size={13} aria-hidden="true" className="transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
