import {
  Box,
  Check,
  ChevronDown,
  Layers3,
  Move3d,
  Paintbrush,
  Sun,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";

import { HorizontalScrollRail } from "@/shared/components/HorizontalScrollRail";
import { prefersHorizontalReducedMotion } from "@/shared/lib/horizontal-scroll-ergonomics";
import { useI18n } from "@/shared/lib/i18n";

import { RESOURCE_BUTTON } from "../navigation";
import { MaterialHomeSpotlight } from "./MaterialHomeSpotlight";
import "./material-discovery.css";

interface QuickCategoryJump {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly href: string;
  readonly tone: "3d" | "market" | "collab" | "creation" | "support";
  readonly icon: LucideIcon;
  readonly scrollToSearch?: boolean;
}

const QUICK_CATEGORY_JUMPS: readonly QuickCategoryJump[] = [
  {
    id: "bg3d",
    label: "3D 배경·소품",
    summary: "CC0 3D 모델 바로 필터",
    href: "/research/materials?kind=model#material-search",
    tone: "3d",
    icon: Box,
    scrollToSearch: true,
  },
  {
    id: "texture",
    label: "재질·텍스처",
    summary: "PBR 벽돌·목재·바닥",
    href: "/research/materials?kind=texture#material-search",
    tone: "market",
    icon: Layers3,
    scrollToSearch: true,
  },
  {
    id: "hdri",
    label: "빛·환경 HDRI",
    summary: "야경·노을·실내 조명",
    href: "/research/materials?kind=hdri#material-search",
    tone: "collab",
    icon: Sun,
    scrollToSearch: true,
  },
  {
    id: "brush",
    label: "브러시",
    summary: "스튜디오 브러시 라이브러리",
    href: "/studio/assets/brushes",
    tone: "creation",
    icon: Paintbrush,
  },
  {
    id: "pose",
    label: "포즈",
    summary: "3D 데생 인형·포저",
    href: "/studio/poser",
    tone: "collab",
    icon: Move3d,
  },
  {
    id: "sfx",
    label: "효과음·오디오",
    summary: "장면 효과음·BGM",
    href: "/studio/assets/audio",
    tone: "support",
    icon: Volume2,
  },
];

function SafeBannerLink({
  href,
  className,
  dataTone,
  onClick,
  children,
}: {
  readonly href: string;
  readonly className: string;
  readonly dataTone?: string;
  readonly onClick?: () => void;
  readonly children: ReactNode;
}) {
  const inRouter = useInRouterContext();
  if (inRouter && href.startsWith("/")) {
    return (
      <Link
        to={href}
        className={className}
        data-tone={dataTone}
        onClick={onClick}
      >
        {children}
      </Link>
    );
  }
  return (
    <a
      href={href}
      className={className}
      data-tone={dataTone}
      onClick={onClick}
    >
      {children}
    </a>
  );
}

/**
 * 소재 페이지 머리 — 무엇을 찾을 수 있는지(제공처·개수·라이선스)를 사실대로 한 문단으로,
 * 그 아래 소재 유형 바로가기와 행동 단추. 장식 띠·번호 카드·숫자 올라가는 연출은 걷었다.
 */
export function MaterialAdvantageBanner({
  assetCount,
  providerCount,
}: {
  assetCount: number;
  providerCount: number;
}) {
  const inRouter = useInRouterContext();
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const scrollSearchIntoView = () => {
    const target = document.querySelector("#material-search");
    target?.scrollIntoView?.({
      behavior: prefersHorizontalReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
  };

  return (
    <section
      className="md-advantage-banner"
      aria-labelledby="md-advantage-title"
      data-testid="material-advantage-banner"
    >
      <div className="md-advantage-head">
        <h2 id="md-advantage-title" className="text-xl font-bold sm:text-2xl">
          {isKo ? "CC0 배경·소품 찾기" : "Find CC0 backgrounds and props"}
        </h2>
        {isKo ? <p className="mt-2 max-w-3xl text-sm leading-7 text-fg-2">
          Poly Haven·ambientCG 공개 자료 <strong className="tabular-nums text-fg">{assetCount.toLocaleString("ko-KR")}개</strong>(제공처 {providerCount}곳)를
          한글로 찾을 수 있어요. 모두 CC0라 상업 작품에도 쓸 수 있고, 담은 소재의 출처는 명세서로 정리돼요.
        </p> : <p className="mt-2 max-w-3xl text-sm leading-7 text-fg-2">
          Search <strong className="tabular-nums text-fg">{assetCount.toLocaleString("en-US")}</strong> public Poly Haven and ambientCG assets ({providerCount} sources)
          in Korean or English. All are CC0, so you can use them in commercial work, and the sources of what you pick go into a credits sheet.
        </p>}
      </div>

      <div className="md-advantage-jump-section">
        <p id="md-quick-jump-label" className="md-advantage-jump-label">
          빠른 소재 유형 점프
        </p>
        <HorizontalScrollRail
          trackRole="group"
          ariaLabelledBy="md-quick-jump-label"
          prevLabel="이전 소재 유형 보기"
          nextLabel="다음 소재 유형 보기"
          hintText="마우스 휠·드래그로 소재 유형 가로 이동"
          showProgress
          showHint
          className="md-jump-rail"
          trackClassName="md-jump-track"
        >
          {QUICK_CATEGORY_JUMPS.map(({ id, label, summary, href, tone, icon: Icon, scrollToSearch }) => (
            <SafeBannerLink
              key={id}
              href={href}
              className="md-jump-chip"
              dataTone={tone}
              onClick={scrollToSearch ? scrollSearchIntoView : undefined}
            >
              <span className="md-jump-chip-icon" aria-hidden="true">
                <Icon size={16} />
              </span>
              <span className="md-jump-chip-copy">
                <strong>{label}</strong>{" "}
                <small>{summary}</small>
              </span>
            </SafeBannerLink>
          ))}
        </HorizontalScrollRail>
      </div>

      <div className="flex flex-wrap gap-2">
        <a
          className={`${RESOURCE_BUTTON} border-accent bg-accent text-on-accent hover:bg-accent-2`}
          href="#material-search"
        >
          <Check size={15} aria-hidden="true" />
          소재 찾기
        </a>
        <a className={RESOURCE_BUTTON} href="#material-board">
          장면 소재 목록 열기
        </a>
        <SafeBannerLink href="/studio/bg3d" className={RESOURCE_BUTTON}>
          3D 배경 스튜디오 열기
        </SafeBannerLink>
        {inRouter ? (
          <button
            type="button"
            className={RESOURCE_BUTTON}
            aria-expanded={spotlightOpen}
            onClick={() => setSpotlightOpen((open) => !open)}
          >
            인기 키워드 · 캔버스 적용 가이드
            <ChevronDown
              size={15}
              aria-hidden="true"
              className={spotlightOpen ? "ml-1 rotate-180" : "ml-1"}
            />
          </button>
        ) : null}
      </div>

      {inRouter && spotlightOpen ? (
        <div className="mt-1">
          <MaterialHomeSpotlight />
        </div>
      ) : null}
    </section>
  );
}
