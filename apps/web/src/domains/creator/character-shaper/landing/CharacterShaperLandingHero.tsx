import { AlertTriangle, ArrowRight, Check, X } from "lucide-react";
import { Link as RouterLink } from "react-router-dom";

import { StudioPageIntro } from "../../page-intro/StudioPageIntro";
import { Studio3dIllustration } from "../../studio-3d-ui/Studio3dIllustration";
import { HERO_FACTS } from "./character-shaper-landing-copy";

import type { CharacterShaperEditorEntry } from "./use-character-shaper-editor-entry";

import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

// 미리보기 스테이지 아래에 붙는 작업 단계 칩 — 전부 아래 가이드(#how-to)로 이어지는 실제 동선이다.
const STAGE_STEPS: readonly { readonly ko: string; readonly en: string }[] = [
  { ko: "프리셋 고르기", en: "Pick a preset" },
  { ko: "표정·포즈 잡기", en: "Pose & expression" },
  { ko: "모델에 직접 그리기", en: "Draw on the model" },
  { ko: "PNG·PSD로 내보내기", en: "Export PNG·PSD" },
];

function WebGlBlockedNotice({ onDismiss }: { readonly onDismiss: () => void }) {
  const bt = useBilingual("CharacterShaperLandingPage");
  return (
    <div
      role="alert"
      data-character-shaper-webgl="unsupported"
      className="mt-5 flex items-start gap-3 rounded-2xl border border-warn/45 bg-warn/10 p-4 text-sm leading-relaxed text-fg-2"
    >
      <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0 text-warn" />
      <div className="min-w-0 flex-1 [word-break:keep-all]">
        <p className="font-semibold text-fg">{bt("이 브라우저에서는 3D 편집기를 열 수 없어요", "The 3D editor can't open in this browser")}</p>
        <p className="mt-1">
          {bt(
            "그래픽 가속(WebGL)을 사용할 수 없어요. 브라우저 설정에서 하드웨어 가속을 켜거나 최신 Chrome, Edge, Safari에서 다시 열어 주세요. 아래 사용 가이드와 FAQ는 계속 볼 수 있어요.",
            "Graphics acceleration (WebGL) isn't available. Turn on hardware acceleration in your browser settings or reopen in a recent Chrome, Edge, or Safari. The guide and FAQ below remain available.",
          )}
        </p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={bt("안내 닫기", "Dismiss notice")}
        className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}

/**
 * 첫 화면: 한 문장 가치 + 편집기 진입 버튼 1개(+ 가이드 이동 1개).
 * 모바일에서도 제목·요약·시작 버튼이 첫 화면 안에 들어오도록 설명 문단을 줄이고, 삽화는 버튼 아래에 둔다.
 */
export function CharacterShaperLandingHero({ editor }: { readonly editor: CharacterShaperEditorEntry }) {
  const bt = useBilingual("CharacterShaperLandingPage");
  const localize = useBilingualLocalizer("CharacterShaperLandingPage");
  const heroFacts = localize(HERO_FACTS.ko, HERO_FACTS.en);

  return (
    <section className="studio-character-guide__hero relative overflow-hidden border-b border-line bg-ledger">
      <Container
        size="wide"
        className="studio-character-guide__intro relative grid gap-6 py-6 sm:py-10 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center lg:gap-10 lg:py-12"
      >
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5">
            <img
              src="/brand/luminous-atelier-20261114/icon-studio-3d-pose.webp"
              alt=""
              aria-hidden="true"
              width={20}
              height={20}
              className="size-5 rounded border border-line object-cover"
              loading="lazy"
              decoding="async"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
            <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">
              {bt("3D 캐릭터 작업실", "3D Character Studio")}
            </span>
          </div>
          <h1 className="mt-3 text-balance [word-break:keep-all] text-[clamp(1.9rem,4.5vw,2.85rem)] font-bold leading-[1.12] tracking-tight text-fg">
            {bt("프리셋으로 시작하는 3D 웹툰 캐릭터", "3D webtoon characters that start from presets")}
          </h1>
          <StudioPageIntro motif="cube" className="mt-2" />
          {/* 공용 .lede는 휴대폰에서 두 줄까지만 보여 준다. 잘린 문장 대신 두 줄에 담긴 짧은 문장을 따로 둔다. */}
          <p className="lede mt-3 max-w-xl text-pretty text-base leading-relaxed text-fg-2 [word-break:keep-all] sm:mt-4 sm:text-lg">
            <span className="sm:hidden">
              {bt(
                "프리셋으로 만들고, 포즈를 잡고, 투명 PNG로 컷에 넣으세요.",
                "Build from presets, pose it, and drop a transparent PNG into your panel.",
              )}
            </span>
            <span className="hidden sm:inline">
              {bt(
                "프리셋으로 캐릭터를 고르고, 사진이나 웹캠으로 포즈를 잡고, 모델 위에 직접 그려서 투명 PNG나 레이어 PSD로 내보내요. 설치 없이 브라우저 안에서 다 할 수 있어요.",
                "Pick a character from presets, strike a pose with a photo or webcam, draw right on the model, and export transparent PNGs and layered PSDs — all in the browser, no install.",
              )}
            </span>
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3 sm:mt-6">
            <RouterLink
              {...editor.openLink}
              data-character-shaper-start="hero"
              className={buttonClass({ variant: "solid", size: "lg", className: "min-h-11 [word-break:keep-all]" })}
            >
              {bt("샘플 캐릭터로 바로 시작", "Start with a sample character")}
              <ArrowRight size={18} aria-hidden="true" />
            </RouterLink>
            <a href="#how-to" className={buttonClass({ variant: "outline", size: "lg", className: "min-h-11 [word-break:keep-all]" })}>
              {bt("사용 가이드", "User guide")}
            </a>
          </div>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt(
              "파일 준비 없이 내장 샘플 캐릭터로 시작하고, 내 VRM은 편집기 안에서 가져올 수 있어요.",
              "Start with a built-in sample character — no files needed — and import your own VRM inside the editor.",
            )}
          </p>
          {editor.webglBlocked ? <WebGlBlockedNotice onDismiss={editor.close} /> : null}
          <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-fg-2 [word-break:keep-all] sm:mt-5">
            {heroFacts.map((fact) => (
              <li key={fact} className="inline-flex items-center gap-1.5">
                <Check size={14} aria-hidden className="shrink-0 text-accent" />
                {fact}
              </li>
            ))}
          </ul>
          <div
            aria-label={bt("3D 캐릭터 도구 역할 구분", "3D character tool roles")}
            className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            <a
              href="#how-to"
              className="flex min-h-11 flex-col justify-center rounded-xl border border-line bg-card px-3 py-2.5 transition-colors hover:border-accent/55 hover:bg-raised"
            >
              <span className="text-xs font-bold text-fg">{bt("2D 설정표 · 가이드", "2D Sheet & Guide")}</span>
              <span className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
                {bt("시트 비율과 내보내기 순서 정리", "Sheet ratios & export guide")}
              </span>
            </a>
            <RouterLink
              to="/studio/character"
              className="flex min-h-11 flex-col justify-center rounded-xl border border-accent/45 bg-accent-soft/45 px-3 py-2.5 transition-colors hover:border-accent"
            >
              <span className="text-xs font-bold text-accent">{bt("3D 외형 셰이퍼", "3D Character Shaper")}</span>
              <span className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
                {bt("두상·체형·헤어·의상 직접 조형", "Shape head, body, hair & outfit")}
              </span>
            </RouterLink>
            <RouterLink
              to="/studio/poser"
              className="flex min-h-11 flex-col justify-center rounded-xl border border-line bg-card px-3 py-2.5 transition-colors hover:border-accent/55 hover:bg-raised"
            >
              <span className="text-xs font-bold text-fg">{bt("관절 포저", "Joint Poser")}</span>
              <span className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
                {bt("등신 비율·관절·손 포즈 빠르게 잡기", "Pose joints & hands cleanly")}
              </span>
            </RouterLink>
          </div>
        </div>
        <div className="studio-character-guide__stage min-w-0">
          <div className="studio-character-guide__stage-bar" aria-hidden="true">
            <span className="studio-character-guide__stage-label [word-break:keep-all]">
              {bt("캐릭터 작업실 미리보기", "Character workshop preview")}
            </span>
          </div>
          <Studio3dIllustration responsiveCompact />
          <nav
            aria-label={bt("작업실에서 하는 일", "What you do in the character studio")}
            className="studio-character-guide__stage-strip"
          >
            {STAGE_STEPS.map((step) => (
              <a
                key={step.ko}
                href="#how-to"
                className="studio-character-guide__stage-step inline-flex min-h-11 items-center justify-center [word-break:keep-all]"
              >
                {bt(step.ko, step.en)}
              </a>
            ))}
          </nav>
        </div>
      </Container>
    </section>
  );
}
