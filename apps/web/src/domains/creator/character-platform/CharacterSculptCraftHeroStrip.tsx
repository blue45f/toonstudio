import { Film, Pause, Volume2 } from "lucide-react";
import { useState } from "react";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface CharacterArchetypePreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly ratioKo: string;
  readonly ratioEn: string;
  readonly inkNoteKo: string;
  readonly inkNoteEn: string;
  readonly audioKoSrc: string;
  readonly audioEnSrc: string;
}

const ARCHETYPE_PRESETS: readonly CharacterArchetypePreset[] = Object.freeze([
  {
    id: "rofan-noble",
    labelKo: "로판 귀족",
    labelEn: "Royal Fantasy",
    ratioKo: "7.5등신 · 드레스 실루엣",
    ratioEn: "7.5 heads · Dress silhouette",
    inkNoteKo: "머리카락 가닥 외곽선 · 부드러운 림라이트",
    inkNoteEn: "Layered hair outline · Soft rim light",
    audioKoSrc: "/assets/ai-starter-pack/audiotoon/dub-ko-ropan-empress.mp3",
    audioEnSrc: "/assets/ai-starter-pack/audiotoon/dub-en-ropan-empress.mp3",
  },
  {
    id: "modern-hunter",
    labelKo: "현대 헌터",
    labelEn: "Modern Hunter",
    ratioKo: "8등신 · 코트·액션 비율",
    ratioEn: "8 heads · Action coat ratio",
    inkNoteKo: "강한 명암 음영 · 각진 턱선 칼선",
    inkNoteEn: "Deep cel shadow · Sharp jawline ink",
    audioKoSrc: "/assets/ai-starter-pack/audiotoon/dub-ko-hunter-awakening.mp3",
    audioEnSrc: "/assets/ai-starter-pack/audiotoon/dub-en-hunter-awakening.mp3",
  },
  {
    id: "seoul-academy",
    labelKo: "학원 일상",
    labelEn: "Campus Daily",
    ratioKo: "6.5등신 · 교복 기본형",
    ratioEn: "6.5 heads · Uniform base",
    inkNoteKo: "깔끔한 균일 펜선 · 자연스러운 손 제스처",
    inkNoteEn: "Clean even linework · Natural hand pose",
    audioKoSrc: "/assets/ai-starter-pack/audiotoon/dub-ko-slice-morning.mp3",
    audioEnSrc: "/assets/ai-starter-pack/audiotoon/dub-en-ropan-empress.mp3",
  },
  {
    id: "noir-detective",
    labelKo: "누아르 탐정",
    labelEn: "Noir Detective",
    ratioKo: "7.8등신 · 트렌치 실루엣",
    ratioEn: "7.8 heads · Trench silhouette",
    inkNoteKo: "고대비 베타 음영 · 역광 선화 추출",
    inkNoteEn: "High-contrast shadow ink · Backlit outline",
    audioKoSrc: "/assets/ai-starter-pack/audiotoon/dub-ko-noir-detective.mp3",
    audioEnSrc: "/assets/ai-starter-pack/audiotoon/dub-en-noir-detective.mp3",
  },
  {
    id: "chibi-sd",
    labelKo: "SD 치비",
    labelEn: "Chibi SD",
    ratioKo: "3등신 · 개그·리액션 컷",
    ratioEn: "3 heads · Reaction cut",
    inkNoteKo: "굵은 외곽 펜선 · 과장된 표정 슬롯",
    inkNoteEn: "Bold outer contour · Expressive morphs",
    audioKoSrc: "/assets/ai-starter-pack/audiotoon/dub-ko-slice-morning.mp3",
    audioEnSrc: "/assets/ai-starter-pack/audiotoon/dub-en-hunter-awakening.mp3",
  },
  {
    id: "athletic-hero",
    labelKo: "무림 · 액션",
    labelEn: "Martial Hero",
    ratioKo: "8.2등신 · 역동 관절",
    ratioEn: "8.2 heads · Dynamic joints",
    inkNoteKo: "동세 중심 와이어 · 속도선 호환 레이어",
    inkNoteEn: "Action-line wire · Speedline-ready layer",
    audioKoSrc: "/assets/ai-starter-pack/audiotoon/dub-ko-hunter-awakening.mp3",
    audioEnSrc: "/assets/ai-starter-pack/audiotoon/dub-en-hunter-awakening.mp3",
  },
]);

const LIVE_INK_STAGES: readonly { readonly step: string; readonly ko: string; readonly en: string }[] = Object.freeze([
  { step: "01", ko: "15슬롯 프리셋 조형", en: "15-slot sculpt" },
  { step: "02", ko: "관절·손 포즈 고정", en: "Joint & hand pose" },
  { step: "03", ko: "Live Ink 선화 추출", en: "Live Ink outline" },
  { step: "04", ko: "투명 PNG · PSD 배치", en: "PNG · PSD panel drop" },
]);

function buildCaptionDataUrl(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:12.000\n${title} — ${note}\n`)}`;
}

export function CharacterSculptCraftHeroStrip() {
  const bt = useBilingual("CharacterShaperLandingPage");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [selectedId, setSelectedId] = useState<string>(ARCHETYPE_PRESETS[0]!.id);
  const [videoOpen, setVideoOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);

  const active = ARCHETYPE_PRESETS.find((item) => item.id === selectedId) ?? ARCHETYPE_PRESETS[0]!;
  const activeLabel = bt(active.labelKo, active.labelEn);
  const activeRatio = bt(active.ratioKo, active.ratioEn);
  const activeInkNote = bt(active.inkNoteKo, active.inkNoteEn);
  const voiceSrc = isKo ? active.audioKoSrc : active.audioEnSrc;

  return (
    <Container size="wide" className="pt-4">
      <div className="grid gap-3 [word-break:keep-all]" data-testid="character-sculpt-craft-hero-strip">
        <AtelierPageVisualHero
          testId="hero-character-sculpt"
          imageSrc="/brand/atelier-page-heroes/character-sculpt-bust-atelier-hero.webp"
          jewelIconSrc="/brand/toonstudio-premium-icons/sculpt.webp"
          imageAlt={bt(
            "3D 웹툰 캐릭터 마케트와 관절 비율 가이드, 선화 추출 시트가 놓인 조형 작업실 일러스트",
            "Character sculpting studio illustration with a 3D webtoon maquette, proportion guides, and Live Ink sheets",
          )}
          eyebrow={bt("3D → Live Ink 조형 브리지", "3D to Live Ink Bridge")}
          title={bt("웹툰용 3D 캐릭터 조형", "3D webtoon character sculpting")}
          subtitle={bt(
            "프리셋 고르고 포즈 잡아 컷에 바로 넣어요.",
            "Pick an archetype, pose joints, and drop straight into panels.",
          )}
          chips={[
            { label: bt("아키타입", "Archetypes"), value: bt("6종", "6") },
            { label: bt("조형 슬롯", "Slots"), value: "15" },
            { label: bt("출력 형식", "Export"), value: "PNG · PSD" },
          ]}
          disclosureLabel={bt("3D → Live Ink 4단계 공정 안내", "4-stage 3D to Live Ink pipeline guide")}
          disclosureCount={5}
        >
          <p className="m-0">
            {bt(
              "얼굴·헤어·체형·의상 15개 슬롯을 먼저 맞춘 뒤 관절 포즈와 표정을 정해요.",
              "Tune 15 face, hair, body, and outfit slots first, then lock joints and expressions.",
            )}
          </p>
          <p className="m-0">
            {bt(
              "Live Ink 추출이 외곽선과 셀 음영을 분리해 주므로 투명 PNG나 레이어 PSD로 바로 원고에 얹을 수 있어요.",
              "Live Ink separates outer contours and cel shading so you can drop transparent PNG or layered PSD files straight onto panels.",
            )}
          </p>
          <JewelStudioMediaDock heroId="character-sculpt-bust-atelier" ko={isKo} />
        </AtelierPageVisualHero>

        <PageExtra>
          <section
            aria-label={bt("캐릭터 아키타입 프리셋과 3D 턴테이블·보이스 미리보기", "Character archetype presets, turnaround video, and voice audition")}
            className="grid gap-3 rounded-2xl border border-line bg-card p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-fg">
                {bt("6종 캐릭터 아키타입 · Live Ink 공정 미리보기", "6 Character archetypes & Live Ink craft preview")}
              </span>
              <span className="rounded-lg border border-line bg-panel px-2.5 py-1 font-mono text-xs text-accent tabular-nums">
                {activeRatio}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {ARCHETYPE_PRESETS.map((preset) => {
                const selected = preset.id === active.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`sculpt-archetype-${preset.id}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedId(preset.id)}
                    className={`flex min-h-11 flex-col justify-center rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      selected
                        ? "border-accent bg-accent-soft/45 text-fg"
                        : "border-line bg-panel text-fg-2 hover:border-accent/45 hover:text-fg"
                    }`}
                  >
                    <strong className="truncate text-xs font-bold text-fg">{bt(preset.labelKo, preset.labelEn)}</strong>
                    <span className="mt-0.5 truncate text-xs text-fg-3">{bt(preset.ratioKo, preset.ratioEn)}</span>
                  </button>
                );
              })}
            </div>

            <ol
              aria-label={bt("3D에서 Live Ink까지 4단계", "Four stages from 3D to Live Ink")}
              className="grid grid-cols-2 gap-2 lg:grid-cols-4"
            >
              {LIVE_INK_STAGES.map((stage) => (
                <li key={stage.step} className="flex items-center gap-2 rounded-xl border border-line/80 bg-panel px-3 py-2 text-xs">
                  <span className="font-mono font-bold text-accent tabular-nums">{stage.step}</span>
                  <span className="min-w-0 font-semibold text-fg">{bt(stage.ko, stage.en)}</span>
                </li>
              ))}
            </ol>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
              <span className="text-xs text-fg-2">
                <strong className="text-fg">{activeLabel}</strong>
                {" · "}
                {activeInkNote}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="sculpt-turnaround-video-toggle"
                  aria-pressed={videoOpen}
                  onClick={() => setVideoOpen((prev) => !prev)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {videoOpen ? <Pause size={14} aria-hidden="true" /> : <Film size={14} aria-hidden="true" />}
                  <span>
                    {videoOpen
                      ? bt("턴테이블 클립 닫기", "Hide turnaround clip")
                      : bt("3D 턴테이블 클립 보기", "Watch 3D turnaround")}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="sculpt-voice-audition-toggle"
                  aria-pressed={audioOpen}
                  onClick={() => setAudioOpen((prev) => !prev)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {audioOpen ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                  <span>
                    {audioOpen
                      ? bt("보이스 큐 닫기", "Hide voice cue")
                      : bt("캐릭터 보이스 듣기", "Audition character voice")}
                  </span>
                </button>
                <AudioSpectrumMeter active={audioOpen} bpm={104} bars={7} mode="speech" size="compact" />
              </div>
            </div>

            {videoOpen ? (
              <div className="overflow-hidden rounded-xl border border-accent/40 bg-panel p-2">
                <video
                  data-testid="sculpt-turnaround-video"
                  controls
                  preload="none"
                  playsInline
                  poster="/brand/feature-captures/character-workbench.webp"
                  src="/brand/brand-clips/atelier-craft-04-character-maquette.mp4"
                  aria-label={bt("3D 캐릭터 마케트 턴테이블 미리보기", "3D character maquette turnaround preview")}
                  className="aspect-video w-full max-w-2xl rounded-lg object-cover"
                >
                  <track
                    kind="captions"
                    src={buildCaptionDataUrl(activeLabel, activeInkNote)}
                    srcLang={isKo ? "ko" : "en"}
                    label={bt("턴테이블 설명 자막", "Turnaround preview captions")}
                    default
                  />
                </video>
              </div>
            ) : null}

            {audioOpen ? (
              <div className="rounded-xl border border-accent/40 bg-panel p-2.5">
                <audio
                  key={`${active.id}-${isKo ? "ko" : "en"}`}
                  data-testid="sculpt-voice-audition-audio"
                  controls
                  preload="none"
                  src={voiceSrc}
                  aria-label={`${activeLabel} ${bt("캐릭터 보이스 큐", "character voice cue")}`}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={buildCaptionDataUrl(activeLabel, activeRatio)}
                    srcLang={isKo ? "ko" : "en"}
                    label={bt("보이스 대사 자막", "Voice cue captions")}
                    default
                  />
                </audio>
              </div>
            ) : null}
          </section>
        </PageExtra>
      </div>
    </Container>
  );
}
