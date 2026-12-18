import { ArrowRight, Check } from "lucide-react";
import { Link as RouterLink } from "react-router-dom";

import { StudioPageIntro } from "../../../page-intro/StudioPageIntro";
import { HERO_FACTS } from "./character-sculpt-landing-copy";
import { WebGlBlockedNotice } from "../CharacterWebGlNotice";

import type { CharacterShaperEditorEntry } from "./use-character-sculpt-editor-entry";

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
            className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3"
          >
            <a
              href="#how-to"
              data-spectrum-domain="draw"
              className="atelier-chromatic-card flex min-h-14 items-center gap-2.5 px-3 py-2.5"
            >
              <span className="atelier-emblem-stage size-10 shrink-0 rounded-xl p-1" aria-hidden="true">
                <img src="/brand/toonstudio-premium-icons/story.webp" alt="" width={28} height={28} loading="lazy" decoding="async" className="size-7 object-contain" />
              </span>
              <span className="min-w-0 flex-1 [word-break:keep-all]">
                <span className="block text-xs font-bold text-fg">{bt("2D 설정표 · 가이드", "2D Sheet & Guide")}</span>
                {" "}
                <span className="mt-0.5 block text-xs text-fg-2">
                  {bt("시트 비율과 내보내기 순서 정리", "Sheet ratios & export guide")}
                </span>
              </span>
            </a>
            <RouterLink
              {...editor.openLink}
              data-spectrum-domain="character"
              className="atelier-chromatic-card flex min-h-14 items-center gap-2.5 px-3 py-2.5"
              style={{ borderColor: "var(--spectrum-domain-pigment-border)", backgroundColor: "var(--spectrum-domain-pigment-soft)" }}
            >
              <span className="atelier-emblem-stage size-10 shrink-0 rounded-xl p-1" aria-hidden="true">
                <img src="/brand/toonstudio-premium-icons/character.webp" alt="" width={28} height={28} loading="lazy" decoding="async" className="size-7 object-contain" />
              </span>
              <span className="min-w-0 flex-1 [word-break:keep-all]">
                <span className="block text-xs font-bold text-fg">{bt("3D 캐릭터", "3D Character")}</span>
                {" "}
                <span className="mt-0.5 block text-xs text-fg-2">
                  {bt("얼굴·헤어·의상을 꾸미고 배경에 배치", "Style a character and place them in a scene")}
                </span>
              </span>
            </RouterLink>
            <RouterLink
              to={{ ...editor.canvas, pathname: "/studio/poser" }}
              data-spectrum-domain="3d"
              className="atelier-chromatic-card flex min-h-14 items-center gap-2.5 px-3 py-2.5"
            >
              <span className="atelier-emblem-stage size-10 shrink-0 rounded-xl p-1" aria-hidden="true">
                <img src="/brand/luminous-atelier-20261114/icon-studio-3d-pose.webp" alt="" width={28} height={28} loading="lazy" decoding="async" className="size-7 object-contain" />
              </span>
              <span className="min-w-0 flex-1 [word-break:keep-all]">
                <span className="block text-xs font-bold text-fg">{bt("관절 포저", "Joint Poser")}</span>
                {" "}
                <span className="mt-0.5 block text-xs text-fg-2">
                  {bt("등신 비율·관절·손 포즈 빠르게 잡기", "Pose joints & hands cleanly")}
                </span>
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
          <figure className="m-0">
            <img
              src="/brand/feature-captures/character-workbench.webp"
              srcSet="/brand/feature-captures/character-workbench-720.webp 720w, /brand/feature-captures/character-workbench.webp 1440w"
              sizes="(max-width: 767px) 100vw, 50vw"
              alt={bt("샘플 캐릭터 루미와 얼굴·헤어·의상·포즈 편집 도구", "Sample character Lumi and the face, hair, outfit, and pose editing controls")}
              width={1440}
              height={900}
              decoding="async"
              className="block h-auto w-full"
            />
            <figcaption className="px-3 py-2 text-xs text-fg-2">{bt("실제 작업 화면 · 기본 샘플", "Actual workspace · built-in sample")}</figcaption>
          </figure>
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
