import { ArrowRight, Box, Brush, Check, Compass, Layers, Palette } from "lucide-react";

import { useAtelierMotion } from "@/shared/components/site-experience/use-atelier-motion";
import { useTactileRipple } from "@/shared/hooks/use-tactile-ripple";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { HomeAtelierKeyVisualStage } from "./HomeAtelierKeyVisualStage";
import "./home-interactive-canvas.css";

const HERO_WORKFLOW_CUES = [
  { id: "no-install", domain: "market", ko: "설치 없이 바로 열기", en: "Open right in your browser" },
  { id: "local-first", domain: "3d", ko: "끊겨도 원고는 이 브라우저에 우선 보관", en: "Pages stay in this browser offline" },
  { id: "round-trip", domain: "character", ko: "PSD 가져오기·내보내기 호환", en: "PSD import & export" },
] as const;

const HERO_CAPABILITY_KPIS = [
  { id: "spectral", domain: "draw", icon: Palette, ko: "G펜 · 분광 수채", en: "G-Pen · Spectral Paint" },
  { id: "perspective", domain: "3d", icon: Box, ko: "3D 구도 → 선화 추출", en: "3D Set → Lineart" },
  { id: "local", domain: "market", icon: Layers, ko: "설치 제로 · 브라우저 보관", en: "Zero Install · Local-First" },
] as const;

/** 소개 아트와 실제 시작 동선을 분리해 작은 화면에서도 첫 행동을 먼저 제공한다. */
export function HomeVividHero() {
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  const { hostRef, running, motionAllowed, paused, setPaused } = useAtelierMotion();
  const { triggerRipple } = useTactileRipple();

  return (
    <div ref={hostRef} data-hero-motion="true" data-motion={running ? "playing" : "paused"}>
      <section className="rd-clarity-hero vivid-hero" aria-labelledby="creator-hero-title">
        <div className="vivid-hero-copy">
          <span className="vivid-eyebrow">
            <span className="vivid-eyebrow-dot" aria-hidden="true" />
            <Brush size={14} aria-hidden="true" />
            {bi("웹툰 작가를 위한 브라우저 작업실", "A browser studio built for webtoon artists")}
          </span>
          <h1 id="creator-hero-title">
            {bi("상상한 장면을,", "Imagine a scene.")}
            <br />
            <span>{bi("나의 작품으로.", "Make it your story.")}</span>
          </h1>
          <p>
            {bi(
              "콘티부터 3D 배경 구도, 작화, 식자, 팀 피드백까지. 여러 프로그램을 오가며 끊기던 한 화의 작업을 브라우저 탭 하나에 차분히 모았습니다.",
              "Storyboard, 3D sets, drawing, lettering, and team feedback — finish a full webtoon episode inside one calm browser tab.",
            )}
          </p>
          <ul className="vivid-hero-kpis" aria-label={bi("작업실 주요 제작 역량", "Core studio capabilities")}>
            {HERO_CAPABILITY_KPIS.map((badge) => {
              const BadgeIcon = badge.icon;
              return (
                <li key={badge.id} className="vivid-hero-kpi" data-spectrum-domain={badge.domain}>
                  <BadgeIcon size={13} aria-hidden="true" />
                  <span>{bi(badge.ko, badge.en)}</span>
                </li>
              );
            })}
          </ul>
          <ul className="vivid-hero-cues" aria-label={bi("작업실 핵심 약속", "Core studio promises")}>
            {HERO_WORKFLOW_CUES.map((cue) => (
              <li key={cue.id} data-spectrum-domain={cue.domain}>
                <Check size={14} aria-hidden="true" />
                <span>{bi(cue.ko, cue.en)}</span>
              </li>
            ))}
          </ul>
          <div className="vivid-hero-actions">
            <Link
              className="vivid-primary fx-press fx-sheen fx-ripple ink-arrow min-h-11"
              href="/create"
              onPointerDown={triggerRipple}
            >
              {bi("작품 시작하기", "Start a work")}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link
              className="vivid-secondary fx-press fx-ripple min-h-11"
              href="/discover"
              onPointerDown={triggerRipple}
            >
              <Compass size={17} aria-hidden="true" />
              {bi("작품 둘러보기", "Browse webtoons")}
            </Link>
          </div>
        </div>

        <HomeAtelierKeyVisualStage
          running={running}
          motionAllowed={motionAllowed}
          paused={paused}
          onToggleMotion={() => setPaused((value) => !value)}
        />
      </section>
    </div>
  );
}
