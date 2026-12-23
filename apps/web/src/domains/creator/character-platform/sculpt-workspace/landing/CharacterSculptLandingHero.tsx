import { ArrowRight, Check, BookOpen } from "lucide-react";
import type { ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";

import { HERO_FACTS } from "./character-sculpt-landing-copy";
import { WebGlBlockedNotice } from "../CharacterWebGlNotice";

import type { CharacterShaperEditorEntry } from "./use-character-sculpt-editor-entry";

import { Container } from "@/shared/components/section";
import { useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 첫 화면: 장면 그림, 편집기를 여는 단추 하나, 작업대 그림. 소개와 역할 카드는 그림 귀퉁이 단추에, 가이드는 더보기에 있다.
 */
export function CharacterShaperLandingHero({ editor, corner, more = [] }: {
  readonly editor: CharacterShaperEditorEntry;
  /** 쪽 머리 그림에 얹는 이웃 화면 이름표. */
  readonly corner?: ReactNode;
  readonly more?: readonly MoreItem[];
}) {
  const bt = useBilingual("CharacterShaperLandingPage");
  const localize = useBilingualLocalizer("CharacterShaperLandingPage");
  const heroFacts = localize(HERO_FACTS.ko, HERO_FACTS.en);

  return (
    <section className="studio-character-guide__hero relative">
      <Container size="wide" className="studio-character-guide__intro relative grid gap-5 py-4 sm:py-6">
        <SceneHead
          scene="turntable"
          size="strip"
          title={bt("3D 캐릭터", "3D character")}
          corner={corner}
          moreLabel={bt("더보기", "More")}
          more={[{ label: bt("사용 가이드", "User guide"), icon: BookOpen, href: "#how-to" }, ...more]}
        >
          <RouterLink {...editor.openLink} data-character-shaper-start="hero" className="scene-action" data-tone="fill">
            <ArrowRight size={18} aria-hidden="true" />
            <span>{bt("샘플로 시작", "Start with a sample")}</span>
          </RouterLink>
        </SceneHead>
        {editor.webglBlocked ? <WebGlBlockedNotice onDismiss={editor.close} /> : null}
        <PageExtra>
          <p className="m-0 text-sm font-bold text-fg">{bt("프리셋으로 시작하는 3D 웹툰 캐릭터", "3D webtoon characters that start from presets")}</p>
          <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5">
            <img
              src="/brand/atelier-scenes/icon-studio-3d-pose.webp"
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
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt(
              "파일 준비 없이 내장 샘플 캐릭터로 시작하고, 내 VRM은 편집기 안에서 가져올 수 있어요.",
              "Start with a built-in sample character — no files needed — and import your own VRM inside the editor.",
            )}
          </p>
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
                <img src="/brand/atelier-scenes/icon-studio-3d-pose.webp" alt="" width={28} height={28} loading="lazy" decoding="async" className="size-7 object-contain" />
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
        </PageExtra>
      </Container>
    </section>
  );
}
