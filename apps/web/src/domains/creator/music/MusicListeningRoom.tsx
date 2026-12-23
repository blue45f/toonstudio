import { Clapperboard, Info, Pause, Play, Plus, Search, Volume1, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { FlowImportableItem } from "./flow-sound-brief";
import { FlowMusicStemMixerDeck } from "./FlowMusicStemMixerDeck";
import { findSoundShelf, searchSounds, SOUND_SHELVES } from "./music-sound-shelf";
import type { SoundItem, SoundShelfId } from "./music-sound-shelf";
import { useSoundPlayer } from "./use-sound-player";

const CAPTION_TRACK_SRC = "data:text/vtt;charset=utf-8,WEBVTT";
const FIRST_TILES = 8;
const ICON_BUTTON = "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent";

function pictureProps(item: SoundItem) {
  return "scene" in item.picture
    ? { scene: item.picture.scene }
    : { art: <img src={item.picture.image} alt="" width={480} height={320} loading="lazy" decoding="async" /> };
}

export interface MusicListeningRoomProps {
  readonly more: readonly MoreItem[];
  readonly onMake: () => void;
  /** 고른 소리를 개인 보관함에 담는다. */
  readonly onKeep: (item: FlowImportableItem) => void;
  readonly keepingId: string | null;
  /** 담을 수 없는 까닭. 비어 있으면 담을 수 있다. */
  readonly keepBlocked: string;
  readonly keepDisabled: boolean;
  readonly children?: ReactNode;
}

/** 듣고 고르기: 큰 재생 그림 하나와 분위기 그림 칸. 고른 소리는 아래 줄에 남는다. */
export function MusicListeningRoom({
  more, onMake, onKeep, keepingId, keepBlocked, keepDisabled, children,
}: MusicListeningRoomProps) {
  const bt = useBilingual("MusicListeningRoom");
  const captionLang = useI18n((state) => state.lang).toLowerCase().startsWith("ko") ? "ko" : "en";
  const [shelfId, setShelfId] = useState<SoundShelfId>("music");
  const [expanded, setExpanded] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<SoundItem>(() => findSoundShelf("music").items[0]!);
  const [infoOpen, setInfoOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const player = useSoundPlayer(current.key);
  const searchField = useRef<HTMLInputElement>(null);

  const shelf = findSoundShelf(shelfId);
  const looking = searching && query.trim() !== "";
  const found = useMemo(() => searchSounds(query), [query]);
  const items = looking ? found : shelf.items;
  const shown = expanded ? items : items.slice(0, FIRST_TILES);
  const mixing = shelfId === "stems" && !looking;
  const source = current.source;
  const video = source.kind === "preset" ? source.data : null;

  useEffect(() => {
    if (searching) searchField.current?.focus();
  }, [searching]);

  const chooseShelf = (id: SoundShelfId) => {
    setShelfId(id);
    setExpanded(false);
    setSearching(false);
    setQuery("");
    if (id === "stems") player.close();
    const first = findSoundShelf(id).items[0];
    if (first && !player.opened) setCurrent(first);
  };

  const listen = (item: SoundItem) => {
    if (item.key === current.key && player.playing) {
      player.pause();
      return;
    }
    if (item.key !== current.key) {
      setCurrent(item);
      setVideoOpen(false);
      setFailed(false);
    }
    player.play();
  };

  const playerMenu: readonly MoreItem[] = [
    { id: "duck", label: bt("대사와 함께 듣기", "Hear under dialogue"), icon: Volume1, active: player.ducked, onSelect: () => player.setDucked((on) => !on) },
    ...(video?.videoSrc ? [{ id: "video", label: videoOpen ? bt("영상 닫기", "Hide video") : bt("영상 보기", "Watch video"), icon: Clapperboard, active: videoOpen, onSelect: () => setVideoOpen((open) => !open) }] : []),
    { id: "info", label: bt("소리 정보", "Sound details"), icon: Info, active: infoOpen, onSelect: () => setInfoOpen((open) => !open) },
  ];

  return (
    <>
      <SceneHead
        scene="soundmix"
        size="strip"
        title={bt("소리 자료실", "Sound library")}
        titleId="sound-library-title"
        {...(mixing ? {} : {
          action: player.playing
            ? { label: bt("멈추기", "Pause"), icon: Pause, onSelect: player.pause }
            : { label: bt("들어 보기", "Listen"), icon: Play, onSelect: () => listen(current) },
        })}
        more={[
          { id: "search", label: bt("소리 찾기", "Find a sound"), icon: Search, opensPanel: true, onSelect: () => setSearching(true) },
          ...more,
        ]}
      />
      {children}

      <section aria-label={bt("소리 고르기", "Choose a sound")} data-testid="sound-shelf" className="mt-6 grid gap-5">
        <div className="flex items-center justify-between gap-3">
          {searching ? (
            <div className="flex min-w-0 flex-1 items-center gap-1 rounded-xl border border-line-strong bg-canvas pl-3">
              <Search size={18} aria-hidden="true" className="shrink-0 text-fg-3" />
              <input
                ref={searchField}
                type="search"
                value={query}
                onChange={(event) => { setQuery(event.target.value); setExpanded(false); }}
                aria-label={bt("소리 찾기", "Find a sound")}
                placeholder={bt("분위기·장르·악기", "Mood, genre, instrument")}
                className="min-h-11 min-w-0 flex-1 border-0 bg-transparent text-base text-fg outline-none"
              />
              <button type="button" className={ICON_BUTTON} aria-label={bt("찾기 닫기", "Close search")} onClick={() => { setSearching(false); setQuery(""); }}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <MoreMenu
              label={bt("소리 갈래 고르기", "Choose a kind of sound")}
              text={bt(shelf.ko, shelf.en)}
              items={SOUND_SHELVES.map((entry) => ({
                id: entry.id,
                label: `${bt(entry.ko, entry.en)} ${entry.count}`,
                active: entry.id === shelfId,
                onSelect: () => chooseShelf(entry.id),
              }))}
            />
          )}
          {searching ? null : <SceneAction label={bt("만들기", "Make one")} icon={Plus} tone="line" onSelect={onMake} className="min-h-11! px-4! py-1! text-base!" />}
        </div>

        {mixing ? <FlowMusicStemMixerDeck /> : null}
        {!mixing && items.length > 0 ? (
          <>
            <PictureGrid min="clamp(8rem, 12vw, 12rem)" label={looking ? bt("찾은 소리", "Found sounds") : bt(shelf.ko, shelf.en)}>
              {shown.map((item) => (
                <PictureTile
                  key={item.key}
                  {...pictureProps(item)}
                  label={bt(item.short.ko, item.short.en)}
                  description={bt(item.title.ko, item.title.en)}
                  selected={player.opened && item.key === current.key}
                  onSelect={() => listen(item)}
                />
              ))}
            </PictureGrid>
            {items.length > shown.length ? (
              <button type="button" onClick={() => setExpanded(true)}
                className="fx-press mx-auto min-h-11 cursor-pointer rounded-lg border border-line-strong bg-transparent px-5 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent">
                {bt(`${items.length - shown.length}개 더`, `${items.length - shown.length} more`)}
              </button>
            ) : null}
          </>
        ) : null}
        {!mixing && items.length === 0 ? <SceneEmpty scene="seek" text={bt("맞는 소리가 없어요", "No matching sounds")} /> : null}
      </section>

      {player.opened ? (
        <aside
          data-testid="sound-player"
          aria-label={bt("고른 소리", "Selected sound")}
          className="sticky bottom-[calc(var(--site-bottom-tabs-height,0px)+0.5rem)] z-10 mt-6 grid gap-2 rounded-xl border border-line-strong bg-panel p-2.5 text-fg shadow-xl sm:bottom-4"
        >
          <div className="flex items-center gap-2.5">
            <span className="block aspect-square w-12 shrink-0 overflow-hidden rounded-lg [&_img]:size-full [&_img]:object-cover">
              {"scene" in current.picture
                ? <ScenePanel scene={current.picture.scene} ratio="square" playback="hover" decorative />
                : <img src={current.picture.image} alt="" width={96} height={96} decoding="async" />}
            </span>
            <strong className="min-w-0 flex-1 truncate text-sm">{bt(current.title.ko, current.title.en)}</strong>
            {source.kind === "preset" ? null : (
              <button
                type="button"
                disabled={keepDisabled || keepBlocked !== ""}
                onClick={() => onKeep(source)}
                className="fx-press inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-line-strong bg-transparent px-3 text-sm font-bold text-fg disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Plus size={16} aria-hidden="true" />
                {keepingId === source.data.id ? bt("담는 중", "Saving") : bt("담기", "Keep")}
              </button>
            )}
            <MoreMenu label={bt("소리 조절", "Sound options")} items={playerMenu} />
            <button type="button" className={ICON_BUTTON} aria-label={bt("재생기 닫기", "Close player")} onClick={player.close}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <audio
            key={current.key}
            ref={player.audio}
            data-testid="sound-audio"
            data-toon-music=""
            data-volume={player.volume.toFixed(2)}
            controls
            preload="none"
            src={current.src}
            aria-label={bt(`${current.title.ko} 재생`, `Play ${current.title.en}`)}
            onPlay={(event) => {
              const mine = event.currentTarget;
              document.querySelectorAll<HTMLAudioElement>("audio[data-toon-music]").forEach((other) => { if (other !== mine) other.pause(); });
              player.setPlaying(true);
              setFailed(false);
            }}
            onPause={() => player.setPlaying(false)}
            onEnded={() => player.setPlaying(false)}
            onError={() => { player.setPlaying(false); setFailed(true); }}
            className="h-10 w-full"
          >
            <track kind="captions" src={CAPTION_TRACK_SRC} srcLang={captionLang} label={bt("자막", "Captions")} />
          </audio>
          {keepBlocked && source.kind !== "preset" ? <p className="m-0 text-xs text-fg-2">{keepBlocked}</p> : null}
          {failed ? <p role="alert" className="m-0 text-sm text-bad">{bt("재생하지 못했어요. 다시 눌러 주세요.", "Couldn't play this. Try again.")}</p> : null}
          {player.ducked ? (
            <p data-testid="sound-duck-readout" className="m-0 flex items-center gap-2 text-xs font-semibold text-accent tabular-nums">
              <Volume1 size={14} aria-hidden="true" />{bt("대사 크기에 맞춤 · -9 dB", "Under dialogue · -9 dB")}
            </p>
          ) : null}
          {infoOpen ? (
            <ul data-testid="sound-details" className="m-0 grid list-none gap-1 border-t border-line p-0 pt-2 text-xs text-fg-2 [word-break:keep-all]">
              {current.details.map((line) => <li key={line.en}>{bt(line.ko, line.en)}</li>)}
            </ul>
          ) : null}
          {videoOpen && video?.videoSrc ? (
            <video
              key={video.videoSrc}
              data-testid="sound-video"
              controls
              preload="none"
              playsInline
              poster={video.videoPoster}
              src={video.videoSrc}
              aria-label={bt(video.titleKo, video.titleEn)}
              className="aspect-video max-h-60 w-full rounded-lg bg-canvas object-contain"
            >
              <track kind="captions" src={CAPTION_TRACK_SRC} srcLang={captionLang} label={bt("자막", "Captions")} />
            </video>
          ) : null}
        </aside>
      ) : null}
    </>
  );
}
