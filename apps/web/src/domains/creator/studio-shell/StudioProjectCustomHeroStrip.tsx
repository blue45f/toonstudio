import { Pause, Volume2 } from "lucide-react";
import { useState } from "react";

import { FLOW_MUSIC_16_CUES } from "@/shared/audio/flow-music-cue-catalog";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface GenreMoodCard {
  readonly id: string;
  readonly previewSrc: string;
  readonly cueId: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly specKo: string;
  readonly specEn: string;
}

const GENRE_MOOD_CARDS: readonly GenreMoodCard[] = Object.freeze([
  {
    id: "action",
    previewSrc: "/brand/studio-canvas-previews/action.webp",
    cueId: "murim-duel",
    labelKo: "액션 · 격투",
    labelEn: "Action & Duel",
    specKo: "세로 속도선 · 138 BPM",
    specEn: "Speedlines · 138 BPM",
  },
  {
    id: "romance",
    previewSrc: "/brand/studio-canvas-previews/romance.webp",
    cueId: "rofan-waltz",
    labelKo: "로맨스 · 감성",
    labelEn: "Romance",
    specKo: "부드러운 빛 · 102 BPM",
    specEn: "Soft glow · 102 BPM",
  },
  {
    id: "fantasy",
    previewSrc: "/brand/studio-canvas-previews/fantasy.webp",
    cueId: "fantasy-library",
    labelKo: "판타지 · 세계관",
    labelEn: "Fantasy World",
    specKo: "광원 깊이 · 96 BPM",
    specEn: "Deep atmosphere · 96 BPM",
  },
  {
    id: "daily",
    previewSrc: "/brand/studio-canvas-previews/daily.webp",
    cueId: "atelier-focus",
    labelKo: "일상 · 학원",
    labelEn: "Slice of Life",
    specKo: "경쾌한 4컷 · 82 BPM",
    specEn: "Light panels · 82 BPM",
  },
  {
    id: "sf",
    previewSrc: "/brand/studio-canvas-previews/sf.webp",
    cueId: "cyber-chase",
    labelKo: "SF · 추격",
    labelEn: "Sci-Fi Chase",
    specKo: "강한 명암 · 132 BPM",
    specEn: "High contrast · 132 BPM",
  },
]);

function buildCaptionDataUrl(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:12.000\n${title} — ${note}\n`)}`;
}

export function StudioProjectCustomHeroStrip({
  templateName,
}: {
  readonly templateName: string | null;
}) {
  const bt = useBilingual("StudioProjectCustomHeroStrip");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [selectedGenreId, setSelectedGenreId] = useState<string>(GENRE_MOOD_CARDS[0]!.id);
  const [audioOpen, setAudioOpen] = useState(false);

  const activeGenre = GENRE_MOOD_CARDS.find((item) => item.id === selectedGenreId) ?? GENRE_MOOD_CARDS[0]!;
  const matchedCue = FLOW_MUSIC_16_CUES.find((cue) => cue.id === activeGenre.cueId) ?? FLOW_MUSIC_16_CUES[0]!;
  const cueTitle = bt(matchedCue.labelKo, matchedCue.labelEn);
  const cueInstruments = bt(matchedCue.instrumentsKo, matchedCue.instrumentsEn);

  return (
    <Container size="wide" className="py-3">
      <div className="mx-auto grid max-w-6xl gap-3 [word-break:keep-all]" data-testid="studio-custom-hero-strip">
        <AtelierPageVisualHero
          testId="hero-studio-new"
          imageSrc="/brand/atelier-page-heroes/hero-studio-new.webp"
          imageAlt={bt(
            "웹툰 판형과 스케치북, 펜 도구가 정돈된 새 작품 시작 책상 일러스트",
            "Illustration of a sunlit drafting desk prepared for starting a new webtoon or illustration",
          )}
          eyebrow={bt("맞춤 원고 설정", "Custom Manuscript Setup")}
          title={bt("모양 고르고 바로 그려요", "Pick a canvas and start drawing")}
          subtitle={bt(
            "원하는 판형과 장르 분위기를 정하면 바로 캔버스가 열려요.",
            "Choose a canvas ratio and mood to open your desk right away.",
          )}
          chips={[
            { label: bt("판형", "Formats"), value: bt("5종", "5") },
            { label: bt("로컬 저장", "Autosave"), value: bt("자동", "On-device") },
            ...(templateName
              ? [{ label: bt("템플릿", "Template"), value: templateName }]
              : [{ label: bt("장르 무드", "Moods"), value: bt("5종", "5") }]),
          ]}
          disclosureLabel={bt("맞춤 설정 · 기기 자동 저장 안내", "Custom setup and local autosave notes")}
          disclosureCount={2}
        >
          <p className="m-0">
            {bt(
              "크기·장르·시작점을 여기서 미리 정해 두면 새 문서가 열릴 때 기본 레이어와 판형이 함께 적용돼요.",
              "Dimensions, genre, and start point apply automatically as soon as your new document opens.",
            )}
          </p>
          <p className="m-0">
            {bt(
              "작품은 먼저 이 기기에 안전하게 저장돼요. 팀 공유나 클라우드 백업은 작업 중 원할 때 연결하면 돼요.",
              "Drafts save safely to this device first. Connect team sharing or cloud backup anytime later.",
            )}
          </p>
        </AtelierPageVisualHero>

        <PageExtra>
          <section
            aria-label={bt("장르 캔버스 분위기와 작업 BGM 미리보기", "Canvas mood previews and BGM audition")}
            className="grid gap-3 rounded-2xl border border-line bg-card p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-fg">
                {bt("장르별 캔버스 분위기 미리보기", "Genre canvas mood strip")}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="studio-custom-bgm-toggle"
                  aria-pressed={audioOpen}
                  onClick={() => setAudioOpen((prev) => !prev)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {audioOpen ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                  <span>
                    {audioOpen
                      ? bt("무드 BGM 닫기", "Hide mood BGM")
                      : bt(`${cueTitle} 미리 듣기`, `Audition ${cueTitle}`)}
                  </span>
                </button>
                <AudioSpectrumMeter active={audioOpen} bpm={108} bars={7} mode="ost" size="compact" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {GENRE_MOOD_CARDS.map((card) => {
                const active = card.id === activeGenre.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    data-testid={`studio-custom-mood-${card.id}`}
                    aria-pressed={active}
                    onClick={() => setSelectedGenreId(card.id)}
                    className={`flex min-h-11 flex-col overflow-hidden rounded-xl border text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      active
                        ? "border-accent bg-accent-soft/40 text-fg"
                        : "border-line bg-panel text-fg-2 hover:border-accent/45 hover:text-fg"
                    }`}
                  >
                    <span className="block aspect-video w-full overflow-hidden border-b border-line/70 bg-canvas">
                      <img
                        src={card.previewSrc}
                        alt=""
                        aria-hidden="true"
                        width={320}
                        height={180}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    </span>
                    <span className="flex flex-col gap-0.5 px-2.5 py-1.5">
                      <strong className="truncate text-xs font-bold text-fg">{bt(card.labelKo, card.labelEn)}</strong>
                      <span className="truncate font-mono text-xs text-fg-3 tabular-nums">{bt(card.specKo, card.specEn)}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {audioOpen ? (
              <div className="rounded-xl border border-accent/40 bg-panel p-2.5">
                <audio
                  key={matchedCue.id}
                  data-testid="studio-custom-bgm-audio"
                  controls
                  preload="none"
                  src={matchedCue.src}
                  aria-label={`${cueTitle} ${bt("미리 듣기", "audio audition")}`}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={buildCaptionDataUrl(cueTitle, cueInstruments)}
                    srcLang={isKo ? "ko" : "en"}
                    label={bt("트랙 구성 자막", "Track description captions")}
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
