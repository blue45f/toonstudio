import { ArrowRight } from "lucide-react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { FIELD, LINE_BUTTON } from "./music-form-styles";
import { MUSIC_STARTER_PICTURES, MUSIC_THEME_PICTURES } from "./music-starter-pictures";
import type { StarterPicture } from "./music-starter-pictures";
import { ANIME_OST_STARTERS } from "./studio-anime-ost-presets";
import { StudioMusicTempoArcPreview } from "./StudioMusicAudiovisualDeck";

import {
  MUSIC_ARCS,
  MUSIC_DURATIONS,
  MUSIC_INSTRUMENTS,
  MUSIC_INTENSITIES,
  MUSIC_MOODS,
  MUSIC_PURPOSES,
  MUSIC_THEME_PACKS,
  type MusicBrief,
} from "@toonstudio/contracts/studio-music";

const st = (text: string) => translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", text);

function StyleTiles({ entries, pictures, onPick, label }: {
  readonly entries: readonly { readonly id: string; readonly label: string; readonly description: string }[];
  readonly pictures: Readonly<Record<string, StarterPicture>>;
  readonly onPick: (id: string) => void;
  readonly label: string;
}) {
  const bt = useBilingual("MusicBriefStep.tiles");
  return (
    <PictureGrid flow="row" min="7.5rem" label={label}>
      {entries.map((entry) => {
        const picture = pictures[entry.id];
        return (
          <PictureTile
            key={entry.id}
            label={picture ? bt(picture.ko, picture.en) : entry.label}
            description={`${entry.label}. ${entry.description}`}
            {...(picture?.image
              ? { art: <img src={`/brand/ink-tide/genres/${picture.image}.webp`} alt="" width={240} height={160} loading="lazy" decoding="async" /> }
              : { scene: picture?.scene ?? "record" })}
            onSelect={() => onPick(entry.id)}
          />
        );
      })}
    </PictureGrid>
  );
}

export interface MusicBriefStepProps {
  readonly brief: MusicBrief;
  readonly busy: boolean;
  readonly lyricsBusy?: boolean;
  readonly routeScope: string;
  readonly patch: (next: Partial<MusicBrief>) => void;
  readonly onChooseCreationMode: (vocals: boolean) => void;
  readonly onApplyAnimeOstStarter: (starterId: string) => void;
  readonly onApplyTheme: (themeId: string) => void;
  readonly onNext: () => void;
}

/** 1단계: 노래인지 배경 음악인지, 어떤 분위기인지, 어떤 장면인지. 나머지는 접어 둔다. */
export function MusicBriefStep({
  brief, busy, lyricsBusy = false, routeScope, patch, onChooseCreationMode, onApplyAnimeOstStarter, onApplyTheme, onNext,
}: MusicBriefStepProps) {
  const bt = useBilingual("MusicBriefStep");
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <fieldset disabled={busy || lyricsBusy} className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 border-0 p-0 disabled:opacity-70">
      <PictureGrid min="8rem" label={bt("만들 음악", "What to make")} className="grid-cols-2!">
        <PictureTile label={bt("노래", "Song")} scene="fest" selected={brief.vocals} onSelect={() => onChooseCreationMode(true)}
          description={bt("오프닝 · 엔딩 · 캐릭터 송", "Opening, ending, character song")} />
        <PictureTile label={bt("배경 음악", "Background")} scene="harbor" selected={!brief.vocals} onSelect={() => onChooseCreationMode(false)}
          description={bt("대사를 방해하지 않는 장면 음악", "Scene music that stays under the dialogue")} />
      </PictureGrid>

      {brief.vocals ? (
        <>
          <StyleTiles entries={ANIME_OST_STARTERS} pictures={MUSIC_STARTER_PICTURES} onPick={onApplyAnimeOstStarter} label={bt("노래 분위기", "Song styles")} />
          <SiteDisclosure title={bt("장르로 고르기", "Pick by genre")} badge={MUSIC_THEME_PACKS.length}>
            <StyleTiles entries={MUSIC_THEME_PACKS} pictures={MUSIC_THEME_PICTURES} onPick={onApplyTheme} label={bt("장르 분위기", "Genre moods")} />
          </SiteDisclosure>
        </>
      ) : (
        <StyleTiles entries={MUSIC_THEME_PACKS} pictures={MUSIC_THEME_PICTURES} onPick={onApplyTheme} label={bt("장르 분위기", "Genre moods")} />
      )}

              <label className="block space-y-2 text-sm font-medium">
                {st("장면 설명")}<textarea
                  className={`${FIELD} min-h-24 resize-y leading-relaxed`}
                  required
                  maxLength={600}
                  value={brief.scene}
                  onChange={(event) => patch({ scene: event.target.value })}
                  placeholder={st("어디에서, 누가, 어떤 감정을 느끼나요? 장면 후반에 감정이 어떻게 바뀌는지도 알려 주세요.")}
                />
              </label>
              <div className="-mt-4 flex items-center justify-between gap-2 text-xs text-fg-3">
                <button
                  type="button"
                  className="min-h-11 rounded-md px-1 text-accent underline underline-offset-4"
                  onClick={() => patch({ scene: MUSIC_MOODS.find((mood) => mood.id === brief.mood)!.scene })}
                >
                  {st("선택한 분위기의 예시 넣기")}</button>
                <span>{brief.scene.length}/600</span>
              </div>
              <label className="block space-y-2 text-sm font-medium">
                {st("음악 제목")}<input className={FIELD} required maxLength={80} value={brief.title} onChange={(event) => patch({ title: event.target.value })} />
              </label>

      <SiteDisclosure title={bt("더 맞추기", "Fine-tune")} summary={`${brief.seconds}${st("초")} · ${brief.bpm} BPM`}>
        <div className="grid gap-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-2 text-sm font-medium">
                  {st("장면 분위기")}<select
                    aria-label={st("장면 분위기")}
                    className={FIELD}
                    value={brief.mood}
                    onChange={(event) => {
                      const mood = MUSIC_MOODS.find((entry) => entry.id === event.target.value)!;
                      patch({ mood: mood.id, bpm: mood.bpm });
                    }}
                  >
                    {MUSIC_MOODS.map((mood) => <option key={mood.id} value={mood.id}>{mood.label} · {mood.hint}</option>)}
                  </select>
                </label>
                <label className="space-y-2 text-sm font-medium">
                  {st("음악 용도")}<select className={FIELD} value={brief.purpose} onChange={(event) => patch({ purpose: event.target.value })}>
                    {MUSIC_PURPOSES.map((purpose) => <option key={purpose.id} value={purpose.id}>{purpose.label}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid gap-3 grid-cols-2">
                <label className="space-y-2 text-sm font-medium">
                  {st("길이")}<select className={FIELD} value={brief.seconds} onChange={(event) => patch({ seconds: Number(event.target.value) })}>
                    {MUSIC_DURATIONS.map((seconds) => <option key={seconds} value={seconds}>{seconds}{st("초")}</option>)}
                  </select>
                </label>
                <label className="space-y-2 text-sm font-medium">
                  {st("음악 강도")}<select className={FIELD} value={brief.intensity} onChange={(event) => patch({ intensity: event.target.value })}>
                    {MUSIC_INTENSITIES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  </select>
                </label>
                <label className="space-y-2 text-sm font-medium">
                  {st("감정 곡선")}<select className={FIELD} value={brief.arc} onChange={(event) => patch({ arc: event.target.value })}>
                    {MUSIC_ARCS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  </select>
                </label>
                <label className="space-y-2 text-sm font-medium">
                  {st("템포 · ")}{brief.bpm} {"BPM"}<input type="range" min={60} max={180} step={1} className="mt-3 w-full accent-[var(--color-accent)]" value={brief.bpm} onChange={(event) => patch({ bpm: Number(event.target.value) })} />
                </label>
              </div>
              <StudioMusicTempoArcPreview bpm={brief.bpm} seconds={brief.seconds} arc={brief.arc} busy={busy} />
              <fieldset>
                <legend className="mb-2 text-sm font-medium">{st("주요 악기 ")}<span className="text-xs font-normal text-fg-3">{st("1–4개")}</span></legend>
                <div className="flex flex-wrap gap-2">
                  {MUSIC_INSTRUMENTS.map((instrument) => {
                    const selected = brief.instruments.includes(instrument.id);
                    return (
                      <button
                        key={instrument.id}
                        type="button"
                        aria-pressed={selected}
                        disabled={!selected && brief.instruments.length >= 4}
                        className={cn(LINE_BUTTON, selected && "border-accent bg-accent/10")}
                        onClick={() => patch({
                          instruments: selected
                            ? brief.instruments.filter((id) => id !== instrument.id)
                            : [...brief.instruments, instrument.id],
                        })}
                      >
                        {instrument.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
        </div>
      </SiteDisclosure>

      </fieldset>
      <SceneAction label={bt("다음: 만들기", "Next: create")} icon={ArrowRight} onSelect={onNext} disabled={busy} className="w-full" />
      <div className="break-all text-xs text-fg-3" aria-live="polite">{routeScope}</div>
    </div>
  );
}
