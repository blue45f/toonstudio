import { Pause, Volume2 } from "lucide-react";
import { useState } from "react";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_VIRTUAL_ART_STYLES,
  type StudioVirtualArtStyleKey,
} from "../virtual-space/studio-virtual-space-art-style";

interface OnboardingSoundOption {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly srcKo: string;
  readonly srcEn: string;
  readonly bpm: number;
  readonly mode: "speech" | "ost";
}

const ONBOARDING_SOUND_OPTIONS: readonly OnboardingSoundOption[] = Object.freeze([
  {
    id: "welcome-voice",
    labelKo: "입장 안내 보이스",
    labelEn: "Welcome voice guide",
    srcKo: "/assets/ai-starter-pack/audiotoon/guide-onboarding-welcome.mp3",
    srcEn: "/assets/ai-starter-pack/audiotoon/guide-en-studio-welcome.mp3",
    bpm: 100,
    mode: "speech",
  },
  {
    id: "atelier-ambience",
    labelKo: "작업실 포커스 BGM",
    labelEn: "Atelier focus BGM",
    srcKo: "/audio/flow-cues/atelier-focus.mp3",
    srcEn: "/audio/flow-cues/atelier-focus.mp3",
    bpm: 82,
    mode: "ost",
  },
]);

function buildCaptionDataUrl(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:12.000\n${title} — ${note}\n`)}`;
}

export function CharacterOnboardingHeroStrip({
  artStyle,
  onSelectStyle,
}: {
  readonly artStyle: StudioVirtualArtStyleKey;
  readonly onSelectStyle: (style: StudioVirtualArtStyleKey) => void;
}) {
  const bt = useBilingual("StudioCharacterOnboardingPage");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [activeSoundId, setActiveSoundId] = useState<string | null>(null);

  const selectedStyleMeta =
    STUDIO_VIRTUAL_ART_STYLES.find((style) => style.key === artStyle) ?? STUDIO_VIRTUAL_ART_STYLES[0]!;
  const activeSound = ONBOARDING_SOUND_OPTIONS.find((item) => item.id === activeSoundId) ?? null;

  return (
    <section
      aria-label={bt("공간 분위기와 입장 안내", "Space atmosphere and entry guide")}
      className="mx-auto grid max-w-4xl gap-3 px-4 pt-2 pb-4 [word-break:keep-all]"
      data-testid="character-onboarding-hero-strip"
    >
      <AtelierPageVisualHero
        testId="hero-character-onboarding"
        imageSrc="/brand/atelier-page-heroes/hero-character-onboarding.webp"
        imageAlt={bt(
          "아바타 옷장과 공간 아트 스타일 견본 카드가 놓인 스튜디오 입장 라운지 일러스트",
          "Studio entry lounge illustration with avatar wardrobe cards and space art-style swatches",
        )}
        eyebrow={bt("공간 아바타 · 아트 스타일", "Space Avatar & Art Style")}
        title={bt("내 공간 아바타 고르기", "Choose your space avatar")}
        subtitle={bt(
          "닉네임과 모습만 고르면 바로 스튜디오로 들어가요.",
          "Pick a nickname and look to step straight into your studio.",
        )}
        chips={[
          { label: bt("아트 스타일", "Art styles"), value: `${STUDIO_VIRTUAL_ART_STYLES.length}` },
          { label: bt("현재 테마", "Selected"), value: bt(selectedStyleMeta.labelKo, selectedStyleMeta.labelEn) },
          { label: bt("변경", "Editable"), value: bt("언제든 가능", "Anytime") },
        ]}
        disclosureLabel={bt("아바타 저장과 아트 스타일 안내", "Avatar storage and art-style notes")}
        disclosureCount={2}
      >
        <p className="m-0">
          {bt(
            "고른 공간 아바타와 닉네임은 이 브라우저에 저장되며 홈과 프로필, 가상 스튜디오에서 이어서 쓰여요.",
            "Your avatar and nickname save locally in this browser and follow you across home, profile, and the virtual studio.",
          )}
        </p>
        <p className="m-0">
          {bt(
            "아트 스타일을 바꾸면 건물과 바닥 작화만 달라지고, 직접 고른 아바타와 공개 이름표는 그대로 유지돼요.",
            "Switching art styles changes room architecture and textures while keeping your chosen avatar and nameplate.",
          )}
        </p>
      </AtelierPageVisualHero>

      <PageExtra>
        <div className="grid gap-3 rounded-2xl border border-line bg-card p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-fg">
              {bt("공간 아트 스타일 6종 빠른 전환", "Quick switch across 6 space art styles")}
            </span>
            <span className="text-xs text-fg-3">
              {bt(selectedStyleMeta.architectureKo, selectedStyleMeta.architectureEn)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {STUDIO_VIRTUAL_ART_STYLES.map((style) => {
              const active = style.key === artStyle;
              return (
                <button
                  key={style.key}
                  type="button"
                  data-testid={`onboarding-art-style-${style.key}`}
                  aria-pressed={active}
                  onClick={() => onSelectStyle(style.key)}
                  className={`flex min-h-11 flex-col justify-center rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    active
                      ? "border-accent bg-accent-soft/45 text-fg"
                      : "border-line bg-panel text-fg-2 hover:border-accent/45 hover:text-fg"
                  }`}
                >
                  <strong className="truncate text-xs font-bold text-fg">
                    {bt(style.labelKo, style.labelEn)}
                  </strong>
                  <span className="mt-0.5 truncate text-xs text-fg-3">
                    {bt(style.architectureKo, style.architectureEn)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {ONBOARDING_SOUND_OPTIONS.map((option) => {
                const playing = activeSoundId === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`onboarding-audio-toggle-${option.id}`}
                    aria-pressed={playing}
                    onClick={() => setActiveSoundId(playing ? null : option.id)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {playing ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                    <span>
                      {playing
                        ? bt(`${option.labelKo} 닫기`, `Hide ${option.labelEn}`)
                        : bt(`${option.labelKo} 듣기`, `Listen: ${option.labelEn}`)}
                    </span>
                  </button>
                );
              })}
            </div>
            <AudioSpectrumMeter
              active={activeSound !== null}
              bpm={activeSound?.bpm ?? 82}
              bars={7}
              mode={activeSound?.mode ?? "ost"}
              size="compact"
            />
          </div>

          {activeSound ? (
            <div className="rounded-xl border border-accent/40 bg-panel p-2.5">
              <audio
                key={`${activeSound.id}-${isKo ? "ko" : "en"}`}
                data-testid="onboarding-audition-audio"
                controls
                preload="none"
                src={isKo ? activeSound.srcKo : activeSound.srcEn}
                aria-label={bt(`${activeSound.labelKo} 오디오`, `${activeSound.labelEn} audio`)}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={buildCaptionDataUrl(
                    bt(activeSound.labelKo, activeSound.labelEn),
                    bt(selectedStyleMeta.labelKo, selectedStyleMeta.labelEn),
                  )}
                  srcLang={isKo ? "ko" : "en"}
                  label={bt("입장 오디오 자막", "Entry audio captions")}
                  default
                />
              </audio>
            </div>
          ) : null}
        </div>
      </PageExtra>
    </section>
  );
}
