import { Film, Pause, Volume2 } from "lucide-react";
import { useState } from "react";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";


function buildCaptionDataUrl(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:12.000\n${title} — ${note}\n`)}`;
}

export function StudioTemplatesHeroShowcase({
  templateCount,
}: {
  readonly templateCount: number;
}) {
  const bt = useBilingual("StudioTemplatesHeroShowcase");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [videoOpen, setVideoOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);

  const videoCaption = buildCaptionDataUrl(
    bt("판형 시작 클립", "Canvas start clip"),
    bt("규격과 레이어가 준비된 템플릿으로 캔버스를 여는 흐름이에요.", "Shows opening a pre-configured manuscript template into the canvas."),
  );
  const audioCaption = buildCaptionDataUrl(
    bt("아틀리에 포커스 작업실 BGM", "Atelier Focus studio BGM"),
    bt("차분한 펠트 피아노와 브러시 스네어 분위기로 작업 리듬을 맞춰요.", "Calm felt piano and brushed snare mood for focused drafting."),
  );

  return (
    <div className="[word-break:keep-all]" data-testid="studio-templates-hero-showcase">
      <AtelierPageVisualHero
        testId="hero-studio-templates"
        imageSrc="/brand/atelier-page-heroes/studio-templates-desk-atelier-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/templates.webp"
        imageAlt={bt(
          "세로 웹툰 원고지와 정사각 컷 레이아웃 카드가 정돈된 아틀리에 책상 일러스트",
          "Atelier desk illustration with vertical webtoon manuscript sheets and square panel layout cards",
        )}
        eyebrow={bt("판형·레이어 프리셋", "Canvas & Layer Presets")}
        title={bt("원고·표지 템플릿 고르기", "Pick a manuscript or cover layout")}
        subtitle={bt("세로 웹툰·정사각 컷·표지 판형을 미리 보고 바로 열어요.", "Preview vertical scroll, square card, and cover layouts before opening.")}
        chips={[
          { label: bt("표시 템플릿", "Templates"), value: String(templateCount) },
          { label: bt("기본 레이어", "Layers"), value: bt("4단계 포함", "4 stages") },
          { label: bt("권리 상태", "Defaults"), value: bt("안전 기본값", "Safe ready") },
        ]}
        disclosureLabel={bt("템플릿 구성과 빈 캔버스 안내", "Template defaults and blank canvas guide")}
        disclosureCount={4}
      >
        <p className="m-0">
          {bt(
            "규격과 레이어가 준비된 템플릿을 고르면 콘티·선화·밑색·말풍선 구조로 바로 캔버스가 열려요.",
            "Choose a preset layout to open directly with storyboard, line, flat color, and speech-balloon layers.",
          )}
        </p>
        <p className="m-0">
          {bt(
            "구조가 정해진 템플릿 없이 하얀 페이지에서 자유롭게 그리고 싶으면 맨 위의 빈 캔버스로 시작을 누르면 돼요.",
            "If you prefer an open sheet without preset frames, choose Start blank at the top.",
          )}
        </p>
        <p className="m-0">
          {bt(
            "즐겨찾기와 필터 링크는 이 브라우저와 주소창 쿼리에 바로 저장돼 팀원과 같은 조건을 공유할 수 있어요.",
            "Favorites stay in this browser and filter links sync to the URL so you can share the exact view.",
          )}
        </p>
        <JewelStudioMediaDock heroId="studio-templates-desk-atelier" ko={isKo} />
      </AtelierPageVisualHero>

        <PageExtra>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="templates-clip-toggle"
                aria-pressed={videoOpen}
                onClick={() => setVideoOpen((prev) => !prev)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {videoOpen ? <Pause size={14} aria-hidden="true" /> : <Film size={14} aria-hidden="true" />}
                <span>{videoOpen ? bt("판형 클립 닫기", "Hide format clip") : bt("판형 시작 클립 보기", "Preview format clip")}</span>
              </button>
              <button
                type="button"
                data-testid="templates-ambience-toggle"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((prev) => !prev)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {audioOpen ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                <span>{audioOpen ? bt("작업실 BGM 닫기", "Hide studio BGM") : bt("작업실 집중 BGM 듣기", "Audition studio focus BGM")}</span>
              </button>
            </div>
            <div className="flex items-center gap-2 text-xs text-fg-3">
              <span className="font-mono tabular-nums">-14 LUFS</span>
              <AudioSpectrumMeter active={audioOpen} bpm={82} bars={8} mode="ost" size="compact" />
            </div>
          </div>

          {videoOpen ? (
            <div className="overflow-hidden rounded-xl border border-accent/40 bg-panel p-2">
              <video
                data-testid="templates-format-video"
                controls
                preload="none"
                playsInline
                poster="/brand/atelier-editorial/start-webtoon-vertical.webp"
                src="/brand/page-clips/page-start.mp4"
                aria-label={bt("템플릿 시작 화면 미리보기 영상", "Template start preview video")}
                className="aspect-video w-full max-w-2xl rounded-lg object-cover"
              >
                <track
                  kind="captions"
                  src={videoCaption}
                  srcLang={isKo ? "ko" : "en"}
                  label={bt("판형 시작 자막", "Format preview captions")}
                  default
                />
              </video>
            </div>
          ) : null}

          {audioOpen ? (
            <div className="rounded-xl border border-accent/40 bg-panel p-2.5">
              <audio
                data-testid="templates-ambience-audio"
                controls
                preload="none"
                src="/audio/flow-cues/atelier-focus.mp3"
                aria-label={bt("작업실 집중 BGM 오디오", "Studio focus BGM audio")}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={audioCaption}
                  srcLang={isKo ? "ko" : "en"}
                  label={bt("오디오 설명 자막", "Audio description captions")}
                  default
                />
              </audio>
            </div>
          ) : null}
        </PageExtra>
    </div>
  );
}
