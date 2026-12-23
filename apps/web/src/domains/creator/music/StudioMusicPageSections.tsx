import { BookOpenText, ChevronDown, RotateCcw } from "lucide-react";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { LoadingState } from "@/shared/components/LoadingState";
import {
  translateCurrentStaticSourceText,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";

import { frozenStatus4Text } from "../studio-media-poser-status-i18n";
import { MusicTrackCard } from "./MusicTrackCard";

import type { LocalMusicTrack } from "./studio-music-client";

import { MUSIC_TERMS_URL } from "@toonstudio/contracts/studio-music";

const inputClass =
  "w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm transition-colors hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

const st = (text: string) => translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", text);

export interface StudioMusicLibrarySectionProps {
  readonly ownerId: string;
  readonly workId?: string;
  readonly episodeId?: string;
  readonly tracks: readonly LocalMusicTrack[];
  readonly visibleTracks: readonly LocalMusicTrack[];
  readonly savedIds: readonly string[];
  readonly pendingIds: readonly string[];
  readonly unsavedCount: number;
  readonly busy: boolean;
  readonly libraryLoading: boolean;
  readonly loadError: string;
  readonly query: string;
  readonly onlyWork: boolean;
  readonly onlyEpisode: boolean;
  readonly onQueryChange: (value: string) => void;
  readonly onOnlyWorkChange: (value: boolean) => void;
  readonly onOnlyEpisodeChange: (value: boolean) => void;
  readonly onRefresh: () => Promise<void>;
  readonly onSaveAgain: (track: LocalMusicTrack) => Promise<void>;
  readonly onRemove: (track: LocalMusicTrack) => Promise<void>;
  readonly onReuseTrack: (track: LocalMusicTrack) => void;
}

export function StudioMusicLibrarySection({
  ownerId,
  workId,
  episodeId,
  tracks,
  visibleTracks,
  savedIds,
  pendingIds,
  unsavedCount,
  busy,
  libraryLoading,
  loadError,
  query,
  onlyWork,
  onlyEpisode,
  onQueryChange,
  onOnlyWorkChange,
  onOnlyEpisodeChange,
  onRefresh,
  onSaveAgain,
  onRemove,
  onReuseTrack,
}: StudioMusicLibrarySectionProps) {
  const bt = useBilingual("StudioMusicPage");
  return (
    <section
      id="music-library"
      tabIndex={-1}
      className="min-w-0 space-y-4 focus:outline-none "
      aria-labelledby="music-library-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="music-library-heading" className="text-xl font-semibold">
          {st("나의 사운드트랙")}
        </h2>
        <span className="text-sm text-fg-3">
          {tracks.length}
          {st("/20곡")}
        </span>
        {ownerId ? (
          <button
            type="button"
            className={buttonClass}
            disabled={busy || libraryLoading || pendingIds.length > 0}
            onClick={() => void onRefresh()}
          >
            <RotateCcw size={16} aria-hidden />
            {st("보관함 다시 확인")}
          </button>
        ) : null}
      </div>

      {loadError ? (
        <div role="alert" className="rounded-xl border border-bad/30 p-4 text-sm text-bad">
          <p>
            {st("보관함을 확인하지 못해 새 유료 생성을 잠시 막았어요. 위의 ‘보관함 다시 확인’을 눌러 주세요.")}
          </p>
          <p className="mt-2">{loadError}</p>
        </div>
      ) : null}
      {unsavedCount > 0 ? (
        <p role="status" className="rounded-xl border border-accent/30 bg-accent/5 p-4 text-sm">
          {st("저장 확인이 필요한 음원이 ")}
          {unsavedCount}
          {st("곡 있어요. ‘기기에 다시 저장’은 새 생성 요청을 보내지 않아요. 화면을 떠나기 전에 MP3도 보관해 주세요.")}
        </p>
      ) : null}

      {tracks.length > 0 ? (
        <input
          type="search"
          aria-label={st("보관함 검색")}
          className={inputClass}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={st("제목 또는 장면 검색")}
        />
      ) : null}
      {workId ? (
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={onlyWork}
            onChange={(event) => onOnlyWorkChange(event.target.checked)}
          />
          {st("현재 작품에 연결해 만든 음악만 보기")}
        </label>
      ) : null}
      {episodeId ? (
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={onlyEpisode}
            onChange={(event) => onOnlyEpisodeChange(event.target.checked)}
          />
          {st("현재 회차에 연결해 만든 음악만 보기")}
        </label>
      ) : null}

      {libraryLoading ? (
        <LoadingState
          label={frozenStatus4Text(
            "studio.frozenStatus4.music.libraryOpening",
            "기기 보관함을 여는 중",
          )}
          className="p-2"
        />
      ) : null}

      {visibleTracks.map((track) => (
        <MusicTrackCard
          key={track.metadata.id}
          track={track}
          saved={savedIds.includes(track.metadata.id)}
          busy={busy || libraryLoading}
          pending={pendingIds.includes(track.metadata.id)}
          onSave={() => onSaveAgain(track)}
          onDelete={() => onRemove(track)}
          onReuse={() => onReuseTrack(track)}
        />
      ))}

      {!libraryLoading && !loadError && visibleTracks.length === 0 ? (
        <SceneEmpty
          scene={tracks.length ? "seek" : "record"}
          text={tracks.length ? st("검색 조건에 맞는 음악이 없어요") : st("아직 만들어진 음악이 없어요")}
        />
      ) : null}

      <details className="group rounded-2xl border border-line bg-card px-4 py-1 text-sm leading-relaxed">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-2">
            <BookOpenText size={16} aria-hidden="true" />
            {bt("기기 보관함 · 작품 음원 이용 안내", "Local library & licensing notes")}
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-2 border-t border-line/70 py-3 text-xs leading-5 text-fg-2">
          <p className="m-0">{bt("이 기기 전용 보관함이에요 · 중요한 곡은 MP3로 내려받아 보관해 주세요.", "Stored on this device only — export important tracks as MP3 backups.")}</p>
          <p className="m-0">{bt("MP3를 별도 보관하고, HTTPS MP3 주소를 연결하면 독자용 BGM으로 재생돼요.", "Keep your MP3 copy safe and link an HTTPS MP3 URL to play as reader BGM.")}</p>
          <a href={MUSIC_TERMS_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-accent underline underline-offset-4">
            {bt("음원 이용 조건 확인", "Check audio usage terms")}
          </a>
          <p className="m-0 text-fg-3">{bt("상업적으로 쓸 수 있는 범위는 공급자 요금제와 용도에 따라 달라요. 모든 배포나 재판매 권리를 보장하지는 않아요.", "Commercial scope depends on the provider plan and use case; redistribution rights are not guaranteed.")}</p>
        </div>
      </details>
    </section>
  );
}

export interface StudioMusicStatusLinesProps {
  readonly busy: boolean;
  readonly savingTrack: boolean;
  readonly lyricsBusy: boolean;
  readonly notice: string;
  readonly error: string;
}

/** 지금 벌어지는 일과 방금 끝난 일. 만들기 판이 열려 있으면 판 안에, 아니면 쪽에 보인다. */
export function StudioMusicStatusLines({ busy, savingTrack, lyricsBusy, notice, error }: StudioMusicStatusLinesProps) {
  return (
    <>
      <div aria-live="polite" aria-atomic="true">
        {busy ? (
          <p role="status" className="rounded-xl border border-accent/30 bg-accent/10 p-4 text-sm">
            {savingTrack
              ? st("음원 생성이 완료되어 기기 저장 결과를 확인하고 있어요. MP3 다운로드는 지금도 가능해요.")
              : st("장면에 맞는 음악을 생성하고 있어요. 이 화면에서 결과를 받은 뒤 기기 보관함에 저장해요.")}
          </p>
        ) : null}
        {lyricsBusy ? (
          <p role="status" className="rounded-xl border border-accent/30 bg-accent/10 p-4 text-sm">
            {st("장면의 감정과 길이에 맞는 독창적인 가사 초안을 작성하고 있어요.")}
          </p>
        ) : null}
        {notice ? (
          <p className="mt-3 rounded-xl border border-line bg-panel/40 p-4 text-sm leading-relaxed">
            {notice}
          </p>
        ) : null}
      </div>
      {error ? <AiRecoveryNotice message={error} /> : null}
    </>
  );
}
