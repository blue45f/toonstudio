import { ChevronDown, CircleCheck, CircleDashed, Volume2, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  GEMINI_ULTRA_AUDIOVISUAL_8,
  STUDIO_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { playSfx } from "@/shared/fx";
import { useI18n } from "@/shared/lib/i18n";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { MusicStatus } from "@toonstudio/contracts/studio-music";

export interface StudioMusicVisualHeroProps {
  readonly starterCount: number;
}

/**
 * 스튜디오 음악 페이지 시각 우선 히어로.
 * <h1>은 상위 StudioMusicPage 헤더가 소유하고, AtelierPageVisualHero는 <h2>를 렌더한다.
 */
export function StudioMusicVisualHero({ starterCount }: StudioMusicVisualHeroProps) {
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const bt = useBilingual("StudioMusicPage");
  return (
    <AtelierPageVisualHero
      testId="studio-music-visual-hero"
      imageSrc="/brand/atelier-page-heroes/studio-music-room-hero.webp"
      jewelIconSrc="/brand/toonstudio-premium-icons/music.webp"
      imageAlt={bt("웹툰 오리지널 OST·폴리·더킹 믹싱 스튜디오 일러스트", "Webtoon original OST, foley, and ducking studio illustration")}
      title={bt("장면에 맞는 오리지널 OST", "Original OST for your scene")}
      subtitle={bt("보컬 OST부터 장면 BGM까지 한 화면에서 만들어요.", "Score vocal OSTs and scene BGM in one workspace.")}
      chips={[
        { label: bt("애니 OST 스타터", "OST starters"), value: String(starterCount) },
        { label: bt("시청각 프리셋", "AV presets"), value: String(STUDIO_AUDIOVISUAL_PRESETS_6.length) },
        { label: bt("대사 더킹 기준", "Dialogue duck"), value: "-9 dB" },
      ]}
      disclosureLabel={bt("제작 도구 구성 · 안내", "Toolkit overview & guide")}
      disclosureCount={4}
    >
      <ul
        className="m-0 flex list-none flex-wrap gap-2 p-0 text-xs text-fg-2"
        aria-label={bt("제작 도구 구성", "What's included")}
      >
        <li className="rounded-full border border-line bg-canvas px-3 py-1">
          {bt("7개 애니 OST 스타터", "7 anime OST starters")}
        </li>
        <li className="rounded-full border border-line bg-canvas px-3 py-1">
          {bt("OP · ED · 캐릭터 · 배틀 테마", "OP · ED · character · battle themes")}
        </li>
        <li className="rounded-full border border-line bg-canvas px-3 py-1">
          {bt("보컬 스타일 + AI 가사", "Vocal styles + AI lyrics")}
        </li>
        <li className="rounded-full border border-line bg-canvas px-3 py-1">Eleven Music v2.5</li>
      </ul>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 text-xs text-fg-3" aria-label={bt("연출 참고 그림", "Directing reference plates")}>
        {GEMINI_ULTRA_AUDIOVISUAL_8.map((plate) => <li key={plate.id}>{bt(plate.tagKo, plate.tagEn)}</li>)}
      </ul>
      <p className="m-0 text-xs leading-relaxed text-fg-3">
        {bt(
          "오프닝·엔딩 보컬부터 장면 BGM까지 작품 감정에 맞는 오리지널 OST를 설계해요.",
          "Design an original vocal OST or scene BGM matched to your webtoon's emotion.",
        )}
      </p>
      <JewelStudioMediaDock heroId="studio-music-room" ko={ko} />
    </AtelierPageVisualHero>
  );
}

export interface StudioMusicTempoArcPreviewProps {
  readonly bpm: number;
  readonly seconds: number;
  readonly arc: string;
  readonly busy: boolean;
}

export function StudioMusicTempoArcPreview({
  bpm,
  seconds,
  arc,
  busy,
}: StudioMusicTempoArcPreviewProps) {
  const bt = useBilingual("StudioMusicPage");
  const [tempoPulse, setTempoPulse] = useState(0);
  const [tempoAuditioning, setTempoAuditioning] = useState(false);
  const tempoTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (tempoTimerRef.current !== null) {
        window.clearInterval(tempoTimerRef.current);
        tempoTimerRef.current = null;
      }
    },
    [],
  );

  const auditionTempoBeat = () => {
    if (tempoTimerRef.current !== null) {
      window.clearInterval(tempoTimerRef.current);
      tempoTimerRef.current = null;
    }
    if (tempoAuditioning) {
      setTempoAuditioning(false);
      return;
    }
    setTempoAuditioning(true);
    setTempoPulse((prev) => prev + 1);
    playSfx("tick", 0.36);
    const intervalMs = Math.max(300, Math.round(60_000 / Math.max(60, Math.min(180, bpm))));
    let beats = 1;
    tempoTimerRef.current = window.setInterval(() => {
      beats += 1;
      setTempoPulse((prev) => prev + 1);
      playSfx(beats % 4 === 1 ? "confirm" : "tick", 0.3);
      if (beats >= 4 && tempoTimerRef.current !== null) {
        window.clearInterval(tempoTimerRef.current);
        tempoTimerRef.current = null;
        setTempoAuditioning(false);
      }
    }, intervalMs);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-3.5 py-2.5">
      <div className="flex items-center gap-3">
        <AudioSpectrumMeter
          mode="ost"
          size="stage"
          bars={16}
          bpm={bpm}
          active={busy || tempoAuditioning}
          pulseKey={tempoPulse}
        />
        <div className="flex items-center gap-2 text-xs tabular-nums text-fg-2">
          <svg viewBox="0 0 56 20" width="56" height="20" aria-hidden="true" className="shrink-0 text-accent">
            <path
              d={
                arc === "climax" || arc === "drop"
                  ? "M2 16 C 14 15, 22 3, 30 3 C 38 3, 44 12, 54 10"
                  : arc === "calm" || arc === "steady"
                    ? "M2 12 C 16 9, 28 14, 40 10 C 46 8, 50 11, 54 10"
                    : "M2 17 C 18 16, 30 11, 42 6 L 54 3"
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-semibold text-fg">{bpm} BPM</span>
          <span className="text-fg-3">· {seconds}s</span>
        </div>
      </div>
      <button
        type="button"
        data-testid="studio-music-tempo-audition"
        aria-pressed={tempoAuditioning}
        onClick={auditionTempoBeat}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent",
          tempoAuditioning
            ? "border-accent bg-accent-soft text-accent"
            : "border-line bg-panel text-fg hover:border-accent/50",
        )}
      >
        <Volume2 size={14} aria-hidden="true" />
        <span>{tempoAuditioning ? bt("박자 정지", "Stop beat") : bt("박자 들어보기", "Hear tempo")}</span>
      </button>
    </div>
  );
}

export interface StudioMusicServiceStatusBannerProps {
  readonly status: MusicStatus | null;
  readonly statusError: string;
  readonly ownerId: string;
  readonly buttonClass: string;
  readonly onRetryStatus: () => void;
  readonly onJumpImport: () => void;
}

export function StudioMusicServiceStatusBanner({
  status,
  statusError,
  ownerId,
  buttonClass,
  onRetryStatus,
  onJumpImport,
}: StudioMusicServiceStatusBannerProps) {
  const bt = useBilingual("StudioMusicPage");
  return (
    <section
      aria-label={translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "음악 서비스 상태")}
      className="grid gap-1 text-sm leading-relaxed"
    >
      {statusError ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 flex min-w-0 flex-1 items-center gap-2"><WifiOff size={18} aria-hidden="true" className="shrink-0" />{statusError}</p>
          <button type="button" className={buttonClass} onClick={onRetryStatus}>
            {translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "연결 다시 확인")}
          </button>
        </div>
      ) : !status ? (
        <p role="status" className="m-0">
          {translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "음악 서비스 연결을 확인하고 있어요.")}
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="flex items-center gap-2">
            {status.enabled ? <CircleCheck size={18} aria-hidden="true" className="text-good" /> : <CircleDashed size={18} aria-hidden="true" className="text-fg-3" />}
            {status.enabled
              ? translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "Eleven Music 연결 설정됨")
              : translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "음악 생성 연결 준비 중")}
          </strong>
          {!status.enabled ? (
            <button type="button" className={buttonClass} onClick={onJumpImport}>
              {bt("가진 파일 쓰기", "Use my file")}
            </button>
          ) : null}
        </div>
      )}
      <details className="group text-xs text-fg-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
          <span>{bt("서비스 연결 · 크레딧 · 계정 안내", "Service status, credits & sign-in notes")}</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-1.5 border-t border-line/70 py-2 leading-relaxed">
          {status?.enabled ? (
            <p className="m-0">
              {bt(
                "고품질 v2.5 모델로 만들어요. 실제 요청은 공급자 계정의 크레딧을 쓰고, 연결됐다고 해서 잔액이 남아 있다는 뜻은 아니에요.",
                "Uses the v2.5 model. Requests spend credits on the provider account; being connected does not guarantee remaining balance.",
              )}
            </p>
          ) : (
            <p className="m-0">
              {bt(
                "운영자가 음악 생성 연결과 이용 조건, 사용량 제한을 설정해야 해요. 아래에서 장면과 음악 설정을 미리 구성할 수 있어요. 데모 음원을 AI 결과로 표시하지 않아요.",
                "An administrator needs to configure the music provider, terms, and quotas. You can still prepare your brief below; demo audio is never shown as AI output.",
              )}
            </p>
          )}
          {statusError || (status && !status.enabled) ? (
            <p className="m-0">
              {bt(
                "생성이 준비되기 전에도 설정을 미리 구성하거나, 다른 서비스에서 만든 음원을 가져와 보관함·작품 연결까지 진행할 수 있어요.",
                "Before generation is ready you can still prepare the brief, or import audio made elsewhere and continue to your library and work.",
              )}
            </p>
          ) : null}
          {!ownerId ? (
            <p className="m-0">
              {bt(
                "음악 생성과 개인 보관함은 로그인 후 이용할 수 있어요. 사이트의 로그인 메뉴를 이용해 주세요.",
                "Sign in from the site menu to generate music and save tracks to your personal library.",
              )}
            </p>
          ) : null}
        </div>
      </details>
    </section>
  );
}
