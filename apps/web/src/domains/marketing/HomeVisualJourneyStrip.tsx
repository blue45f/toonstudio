import { ArrowRight, Box, Check, Compass, MessageSquareText, Palette, PenTool } from "lucide-react";
import { useState } from "react";

import { useTactileRipple } from "@/shared/hooks/use-tactile-ripple";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { startSafeViewTransition } from "@/shared/lib/safe-view-transition";
import Link from "@/shared/navigation/router-link";

import { ATELIER_EDITORIAL_IMAGES } from "./reference-home-content";
import "./home-atelier-stage.css";

interface VisualJourneyStep {
  readonly id: "set-3d" | "ink-gpen" | "color-light" | "balloon-publish";
  readonly number: string;
  readonly domain: "3d" | "draw" | "character" | "collab";
  readonly icon: typeof Box;
  readonly href: string;
  readonly image: string;
  readonly imagePosition: string;
  readonly ko: {
    readonly title: string;
    readonly shortSummary: string;
    readonly transformBadge: string;
    readonly detailHeadline: string;
    readonly detailBody: string;
    readonly points: readonly [string, string, string];
    readonly cta: string;
    readonly imageAlt: string;
  };
  readonly en: {
    readonly title: string;
    readonly shortSummary: string;
    readonly transformBadge: string;
    readonly detailHeadline: string;
    readonly detailBody: string;
    readonly points: readonly [string, string, string];
    readonly cta: string;
    readonly imageAlt: string;
  };
}

const VISUAL_JOURNEY_STEPS: readonly VisualJourneyStep[] = [
  {
    id: "set-3d",
    number: "01",
    domain: "3d",
    icon: Box,
    href: "/studio/bg3d",
    image: ATELIER_EDITORIAL_IMAGES.pipelineThreeStage,
    imagePosition: "12% 50%",
    ko: {
      title: "3D 배경 깔기",
      shortSummary: "교실·카페 공간을 돌려 원하는 카메라 각도를 바로 잡아요.",
      transformBadge: "3D 공간 → 장면 구도 고정",
      detailHeadline: "복잡한 투시선을 직접 긋지 않아도 배경 구도가 먼저 잡혀요",
      detailBody:
        "3D 배경 스튜디오에서 방·거리·실내 소품을 불러와 카메라만 움직이면, 지금 컷에 딱 맞는 시선 높이와 원근이 그대로 준비됩니다.",
      points: [
        "마우스나 손가락으로 카메라 각도와 높낮이를 바로 조절해요",
        "캐릭터 키에 맞춰 눈높이선과 소실점을 한 번에 맞춰요",
        "마음에 든 구도를 저장해 다음 컷에서도 같은 각도로 꺼내 써요",
      ],
      cta: "3D 배경 열어보기",
      imageAlt: "3D 와이어프레임 공간에서 구도를 잡는 첫 번째 웹툰 제작 단계",
    },
    en: {
      title: "Place 3D sets",
      shortSummary: "Orbit a classroom or cafe set to lock your camera angle fast.",
      transformBadge: "3D space → Locked panel framing",
      detailHeadline: "Lock perspective framing before drawing a single ruler line",
      detailBody:
        "Open the 3D background studio, pick a room or street set, and move the camera until the shot matches your scene.",
      points: [
        "Orbit yaw, pitch, and eye level with mouse or touch",
        "Match character scale to horizon and vanishing guides",
        "Reuse saved camera angles across recurring scenes",
      ],
      cta: "Open 3D backgrounds",
      imageAlt: "First webtoon step showing a 3D wireframe architectural scene",
    },
  },
  {
    id: "ink-gpen",
    number: "02",
    domain: "draw",
    icon: PenTool,
    href: "/studio/canvas",
    image: ATELIER_EDITORIAL_IMAGES.pipelineThreeStage,
    imagePosition: "50% 50%",
    ko: {
      title: "G펜 선화 뽑기",
      shortSummary: "잡아 둔 구도를 깔끔한 웹툰 선화와 스크린톤으로 바꿔 그려요.",
      transformBadge: "3D 구도 → G펜 선화·스크린톤",
      detailHeadline: "배경 선을 뽑아 둔 레이어 위에 인물만 집중해서 그리세요",
      detailBody:
        "방금 맞춘 3D 구도를 클릭 한 번으로 선화와 명암 톤으로 옮긴 뒤, 그 위 레이어에 G펜으로 인물 표정과 동작을 덧그립니다.",
      points: [
        "외곽선과 디테일 선 굵기를 웹툰 그림체에 맞게 조절해요",
        "손떨림 보정 G펜으로 부드럽고 또렷한 펜선을 그어요",
        "작업한 선은 로그인 없이도 이 브라우저에 먼저 보관돼요",
      ],
      cta: "선화 캔버스 열기",
      imageAlt: "깔끔한 흑백 펜선과 스크린톤으로 변환된 두 번째 웹툰 제작 단계",
    },
    en: {
      title: "Extract G-pen ink",
      shortSummary: "Turn your locked angle into clean ink lines and screentones.",
      transformBadge: "3D angle → G-pen ink & tone",
      detailHeadline: "Extract clean background linework and focus on your characters",
      detailBody:
        "Convert the framed 3D angle into crisp ink lines and tones, then sketch characters on top with stabilized G-pen strokes.",
      points: [
        "Adjust outline thickness to match your drawing style",
        "Draw steady strokes with pen stabilization on web canvas",
        "Keep progress stored locally in your browser as you work",
      ],
      cta: "Open ink canvas",
      imageAlt: "Second webtoon step showing crisp ink lines and screentone",
    },
  },
  {
    id: "color-light",
    number: "03",
    domain: "character",
    icon: Palette,
    href: "/studio/new?lane=blank",
    image: ATELIER_EDITORIAL_IMAGES.heroSunlitAtelier,
    imagePosition: "74% 48%",
    ko: {
      title: "색·빛 입히기",
      shortSummary: "선화 아래에 색을 채우고 햇살·노을 빛을 얹어 분위기를 살려요.",
      transformBadge: "흑백 선화 → 채색·시간대 조명",
      detailHeadline: "밑색 채우기와 시간대 조명을 한 화면에서 자연스럽게 맞춰요",
      detailBody:
        "선화 레이어를 지킨 채 아래 레이어에 밑색을 채우고, 아침 햇살이나 저녁 노을빛을 얹으면 컷 전체의 감정선이 살아납니다.",
      points: [
        "선화 틈새가 있어도 영역 밖으로 새지 않게 밑색을 채워요",
        "아침·오후·야간 분위기에 맞춰 그림자 톤을 통일해요",
        "익숙한 외부 툴과 이어 작업할 수 있게 PSD로도 내보내요",
      ],
      cta: "새 원고에서 채색해 보기",
      imageAlt: "따뜻한 채광과 색채가 입혀진 세 번째 웹툰 채색 단계",
    },
    en: {
      title: "Add color & light",
      shortSummary: "Fill base colors under ink and layer warm daylight or dusk light.",
      transformBadge: "Ink lines → Base color & lighting",
      detailHeadline: "Lay down clean flats and time-of-day lighting in one workspace",
      detailBody:
        "Fill flat colors cleanly beneath your ink layer, then add directional sunlight or evening shadows to set the mood.",
      points: [
        "Fill closed regions without bleeding past lineart",
        "Keep morning, sunset, or night lighting consistent across panels",
        "Export layered PSD files whenever you want to pair with desktop tools",
      ],
      cta: "Try coloring on a new page",
      imageAlt: "Third webtoon step showing finished color and warm lighting",
    },
  },
  {
    id: "balloon-publish",
    number: "04",
    domain: "collab",
    icon: MessageSquareText,
    href: "/studio/comic",
    image: ATELIER_EDITORIAL_IMAGES.studioLiveCollabDesk,
    imagePosition: "52% 48%",
    ko: {
      title: "말풍선·발행",
      shortSummary: "대사와 말풍선을 얹고 팀 수정 메모 확인 뒤 연재본으로 내보내요.",
      transformBadge: "완성 컷 → 식자·팀 검수·출고",
      detailHeadline: "대사 배치부터 담당자 피드백, 세로 스크롤 확인까지 한 번에 끝내요",
      detailBody:
        "컷 위에 대사를 치면 말풍선과 꼬리가 바로 따라오고, 담당 PD나 팀원이 남긴 위치별 수정 메모를 보며 세로 웹툰 규격으로 내보냅니다.",
      points: [
        "모바일 화면에서 읽기 좋은 줄바꿈과 말풍선 여백을 바로 확인해요",
        "캡처를 메신저로 보내지 않고 원고 위에 바로 핀 메모를 주고받아요",
        "출고 전 등록 소재의 라이선스를 한 번 더 점검하고 저장해요",
      ],
      cta: "말풍선·원고 편집 열기",
      imageAlt: "펜 디스플레이 위에서 말풍선과 실시간 협업 피드백을 확인하는 네 번째 단계",
    },
    en: {
      title: "Balloons & publish",
      shortSummary: "Add speech balloons, review team pins, and export vertical episodes.",
      transformBadge: "Finished panels → Lettering & export",
      detailHeadline: "Finish dialogue, team redlines, and vertical scroll checks together",
      detailBody:
        "Type dialogue directly into resizable speech balloons, review pinned editor notes on the canvas, and export ready-to-read vertical strips.",
      points: [
        "Preview mobile line breaks and reading pace right on the panel",
        "Collect pinned feedback directly on the page instead of chat screenshots",
        "Check asset licenses cleanly before exporting your episode",
      ],
      cta: "Open episode & lettering editor",
      imageAlt: "Fourth webtoon step showing balloons and live team feedback on a pen display",
    },
  },
];

/**
 * 첫 방문자가 3초 안에 "무슨 기능이고 어떤 순서로 쓰는지" 이해하고 바로 진입하는 4단계 시각 가이드.
 */
export function HomeVisualJourneyStrip() {
  const bi = useBilingualLocalizer("domains.marketing.HomeVisualJourneyStrip");
  const [activeIndex, setActiveIndex] = useState(0);
  const { triggerRipple } = useTactileRipple();

  const activeStep = VISUAL_JOURNEY_STEPS[activeIndex] ?? VISUAL_JOURNEY_STEPS[0];
  const nextIndex = (activeIndex + 1) % VISUAL_JOURNEY_STEPS.length;
  const nextStep = VISUAL_JOURNEY_STEPS[nextIndex] ?? VISUAL_JOURNEY_STEPS[0];

  const selectStep = (index: number) => {
    if (index === activeIndex) return;
    startSafeViewTransition(() => {
      setActiveIndex(index);
    });
  };

  return (
    <section
      className="atelier-journey-band"
      data-home-band="journey"
      data-home-journey-strip="true"
      aria-labelledby="home-visual-journey-title"
    >
      <div className="atelier-journey-head">
        <span className="atelier-journey-kicker">
          <Compass size={14} aria-hidden="true" />
          {bi("처음 와도 바로 따라가는 4단계 순서", "Four simple steps from start to publish")}
        </span>
        <h2 id="home-visual-journey-title">
          {bi(
            "어디서부터 눌러야 할지 헷갈리지 않게, 웹툰 한 화 순서를 그대로 담았어요",
            "Follow the exact four steps of making a webtoon episode",
          )}
        </h2>
        <p>
          {bi(
            "아래 네 단계 중 지금 필요한 작업을 눌러 보세요. 화면이 어떻게 바뀌는지 미리 보고 버튼 한 번으로 바로 들어갈 수 있습니다.",
            "Select any step below to see what happens next and jump straight into that tool.",
          )}
        </p>
      </div>

      <ol
        className="atelier-journey-steps"
        aria-label={bi("웹툰 한 화 제작 4단계 선택", "Select one of four webtoon creation steps")}
      >
        {VISUAL_JOURNEY_STEPS.map((step, index) => {
          const Icon = step.icon;
          const active = index === activeIndex;
          return (
            <li key={step.id} data-spectrum-domain={step.domain}>
              <button
                type="button"
                className="atelier-journey-step-btn fx-lift fx-press min-h-11"
                aria-pressed={active}
                data-journey-step={step.id}
                onClick={() => selectStep(index)}
              >
                <span className="atelier-journey-step-top">
                  <span className="atelier-journey-step-num">
                    <Icon size={15} aria-hidden="true" />
                    <span>{step.number}</span>
                  </span>
                </span>
                <strong>{bi(step.ko.title, step.en.title)}</strong>
                <small>{bi(step.ko.shortSummary, step.en.shortSummary)}</small>
              </button>
            </li>
          );
        })}
      </ol>

      <div
        className="atelier-journey-preview"
        data-spectrum-domain={activeStep.domain}
        data-active-journey-step={activeStep.id}
      >
        <div className="atelier-journey-art-frame ink-cover ink-sheen">
          <img
            src={activeStep.image}
            alt={bi(activeStep.ko.imageAlt, activeStep.en.imageAlt)}
            width={960}
            height={536}
            loading="lazy"
            decoding="async"
            style={{ objectPosition: activeStep.imagePosition }}
          />
          <span className="atelier-journey-art-badge" aria-hidden="true">
            {bi(activeStep.ko.transformBadge, activeStep.en.transformBadge)}
          </span>
        </div>

        <div className="atelier-journey-detail">
          <span className="atelier-journey-detail-step">
            {activeStep.number} / 04 · {bi(activeStep.ko.title, activeStep.en.title)}
          </span>
          <h3>{bi(activeStep.ko.detailHeadline, activeStep.en.detailHeadline)}</h3>
          <p>{bi(activeStep.ko.detailBody, activeStep.en.detailBody)}</p>
          <ul className="atelier-journey-points">
            {activeStep.ko.points.map((koPoint, idx) => (
              <li key={koPoint}>
                <Check size={15} aria-hidden="true" />
                <span>{bi(koPoint, activeStep.en.points[idx] ?? koPoint)}</span>
              </li>
            ))}
          </ul>
          <div className="atelier-journey-actions">
            <Link
              href={activeStep.href}
              className="atelier-journey-cta fx-press fx-sheen fx-ripple ink-arrow min-h-11"
              onPointerDown={triggerRipple}
            >
              {bi(activeStep.ko.cta, activeStep.en.cta)}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <button
              type="button"
              className="atelier-journey-next-btn fx-press min-h-11"
              onClick={() => selectStep(nextIndex)}
            >
              {bi(`다음 단계: ${nextStep.ko.title}`, `Next: ${nextStep.en.title}`)}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
