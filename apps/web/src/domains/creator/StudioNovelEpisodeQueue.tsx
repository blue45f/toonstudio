/**
 * 긴 소설 원고(6,000자 초과 또는 2화 이상 감지)를 회차별로 나눠 보여주는 대기열 패널.
 *
 * 각 회차의 글자 수·누적 도감(인물/장소)·이월 요약을 미리 확인한 뒤
 * 현재 작가실 변환기로 불러오거나 새 AI 코믹 디렉터 연출 초안을 바로 열 수 있다.
 */

import { BookOpen, ChevronRight, Layers, Loader2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useApp } from "@/shared/lib/store";

import {
  buildNovelEpisodeCarryover,
  buildNovelEpisodeDirectorSession,
  splitNovelIntoEpisodes,
  type NovelEpisodeSplitReason,
} from "./workspace/novel-episode-splitter";

export interface StudioNovelEpisodeQueueProps {
  readonly sourceText: string;
  readonly characters: readonly { readonly id: string; readonly name: string }[];
  readonly workId?: string | null;
  readonly remixSourceWorkId?: string | null;
  readonly onSelectEpisode: (episodeText: string, episodeTitle: string) => void;
  readonly onOpenDirectorHref?: (href: string) => void;
}

const REASON_LABELS: Readonly<Record<NovelEpisodeSplitReason, string>> = {
  heading: "화·장 구분",
  "scene-boundary": "장면 경계",
  single: "단일 회차",
};

const BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

const PRIMARY_BUTTON_CLASS =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

export function StudioNovelEpisodeQueue({
  sourceText,
  characters,
  workId = null,
  remixSourceWorkId = null,
  onSelectEpisode,
  onOpenDirectorHref,
}: StudioNovelEpisodeQueueProps) {
  const actorId = useApp((state) => state.userId);
  const navigate = useNavigate();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openingRef = useRef(false);

  const split = useMemo(() => splitNovelIntoEpisodes(sourceText), [sourceText]);
  const safeIndex =
    split.episodes.length > 0 ? Math.min(selectedIndex, split.episodes.length - 1) : 0;
  const selectedEpisode = split.episodes[safeIndex] ?? null;
  const carryover = useMemo(
    () =>
      split.episodes.length > 0 ? buildNovelEpisodeCarryover(split.episodes, safeIndex) : null,
    [split.episodes, safeIndex],
  );

  if (split.status !== "ok" || !split.shouldUseQueue || !selectedEpisode || !carryover) {
    return null;
  }

  const openDirectorDraft = async () => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    setError(null);
    try {
      const characterNotes = characters.map((character) => character.name.trim()).filter(Boolean).join(", ");
      const { href } = await buildNovelEpisodeDirectorSession({
        episode: selectedEpisode,
        carryover,
        workId,
        remixSourceWorkId,
        actorId,
        characterNotes: characterNotes ? `작가실 등록 인물: ${characterNotes}` : "",
      });
      if (onOpenDirectorHref) onOpenDirectorHref(href);
      else navigate(href);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "연출 초안을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      );
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  };

  return (
    <section
      aria-label="회차 분할 대기열"
      className="mt-4 space-y-3 rounded-xl border border-line bg-card p-3.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Layers size={15} className="shrink-0 text-accent" aria-hidden />
        <h4 className="text-xs font-bold text-fg">회차별 분할 대기열</h4>
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-accent">
          {split.episodes.length}화 감지 · {split.totalChars.toLocaleString("ko-KR")}자
        </span>
      </div>

      <p className="text-xs leading-relaxed text-fg-2">
        원고가 길거나 여러 화가 이어져 있어요. 회차를 고르면 직전 화 요약과 누적 인물·장소를 함께
        챙겨 작가실 변환기나 새 연출 초안으로 이어갈 수 있어요.
      </p>

      {split.warnings.map((warning) => (
        <p
          key={warning}
          className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg"
        >
          {warning}
        </p>
      ))}

      <ul className="grid max-h-56 gap-2 overflow-y-auto pr-1 sm:grid-cols-2" role="listbox" aria-label="분할된 회차 목록">
        {split.episodes.map((episode, index) => {
          const active = index === safeIndex;
          return (
            <li key={episode.id}>
              <button
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setSelectedIndex(index);
                  setError(null);
                }}
                className={`flex min-h-11 w-full flex-col items-start gap-1 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  active
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
                }`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <strong className="truncate text-xs font-bold">{episode.title}</strong>
                  <span className="shrink-0 rounded-full border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-fg-3">
                    {REASON_LABELS[episode.splitReason]}
                  </span>
                </span>
                <span className="text-[11px] tabular-nums text-fg-3">
                  {episode.charCount.toLocaleString("ko-KR")}자 · 화자 {episode.speakers.length}명
                  {episode.locations.length > 0 ? ` · 장소 ${episode.locations.length}곳` : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="space-y-2 rounded-lg border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <BookOpen size={14} className="shrink-0 text-accent" aria-hidden />
            <strong className="text-xs font-bold text-fg">{selectedEpisode.title}</strong>
          </div>
          <span className="text-[11px] tabular-nums text-fg-3">
            {selectedEpisode.charCount.toLocaleString("ko-KR")} / 11,500자 이내
          </span>
        </div>

        <div className="grid gap-2 text-xs sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-card p-2.5">
            <p className="font-semibold text-fg">누적 인물·장소 도감</p>
            <p className="mt-1 leading-relaxed text-fg-2">
              인물:{" "}
              {carryover.glossary.characters.length > 0
                ? carryover.glossary.characters.join(", ")
                : "아직 감지된 화자가 없어요"}
            </p>
            <p className="mt-0.5 leading-relaxed text-fg-2">
              장소:{" "}
              {carryover.glossary.locations.length > 0
                ? carryover.glossary.locations.join(", ")
                : "표시된 장소가 없어요"}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-card p-2.5">
            <p className="font-semibold text-fg">이월 요약 프리뷰</p>
            {carryover.recap ? (
              <>
                <p className="mt-1 line-clamp-2 whitespace-pre-wrap leading-relaxed text-fg-2">
                  이전 요약: {carryover.recap}
                </p>
                {carryover.endingState ? (
                  <p className="mt-0.5 line-clamp-2 leading-relaxed text-fg-3">
                    직전 엔딩: {carryover.endingState}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="mt-1 leading-relaxed text-fg-3">
                첫 회차예요. 시작 장면 요약만 함께 담아둘게요.
              </p>
            )}
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-bad/35 bg-bad/10 px-3 py-2 text-xs leading-relaxed text-bad"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className={BUTTON_CLASS}
            disabled={opening}
            onClick={() => onSelectEpisode(selectedEpisode.sourceText, selectedEpisode.title)}
          >
            선택 회차 작가실 변환에 불러오기
          </button>
          <button
            type="button"
            className={PRIMARY_BUTTON_CLASS}
            disabled={opening}
            onClick={() => void openDirectorDraft()}
          >
            {opening ? (
              <>
                <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />
                연출 초안 여는 중…
              </>
            ) : (
              <>
                콘티 초안 열기
                <ChevronRight size={14} aria-hidden />
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
