import { ChevronDown, Coins, Layers, Music4, Square, X } from "lucide-react";
import type { ReactNode } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { withLineBreaks } from "@/shared/lib/text";
import { cn } from "@/shared/lib/utils";

import { FIELD, LINE_BUTTON } from "./music-form-styles";

import {
  MUSIC_LYRIC_LANGUAGES,
  MUSIC_SONG_STRUCTURES,
  MUSIC_VOCAL_STYLES,
  type MusicBrief,
} from "@toonstudio/contracts/studio-music";

const st = (text: string) => translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", text);

export interface MusicCreateStepProps {
  readonly brief: MusicBrief;
  readonly busy: boolean;
  readonly savingTrack: boolean;
  readonly lyricsBusy: boolean;
  /** 로그인·연결·보관함·권리 확인까지 끝나야 true. */
  readonly ready: boolean;
  readonly prompt: string;
  readonly serviceStatus: ReactNode;
  readonly patch: (next: Partial<MusicBrief>) => void;
  readonly onLyricsTyped: (lyrics: string) => void;
  readonly onChooseCreationMode: (vocals: boolean) => void;
  readonly onGenerateLyrics: () => void;
  readonly onCancelLyrics: () => void;
  readonly onCancel: () => void;
}

/** 2단계: 노래면 가사, 그다음 동의와 만들기. */
export function MusicCreateStep({
  brief, busy, savingTrack, lyricsBusy, ready, prompt, serviceStatus,
  patch, onLyricsTyped, onChooseCreationMode, onGenerateLyrics, onCancelLyrics, onCancel,
}: MusicCreateStepProps) {
  const bt = useBilingual("StudioMusicPage");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {serviceStatus}
      <fieldset disabled={busy || lyricsBusy} className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 border-0 p-0 disabled:opacity-70">
              {brief.vocals ? (
                <label className="block space-y-2 text-sm font-medium">
                  {st("직접 작성한 가사 또는 AI 초안")}<textarea
                    className={`${FIELD} min-h-32 resize-y leading-relaxed`}
                    required
                    maxLength={1200}
                    value={brief.lyrics}
                    onChange={(event) => {
                      onLyricsTyped(event.target.value);
                    }}
                    placeholder={withLineBreaks(st("[Verse]\\n우리의 이야기가 시작되는 밤...\\n\\n[Chorus]\\n"))}
                  />
                  <span className="block text-right text-xs font-normal text-fg-3 tabular-nums">{brief.lyrics.length}/1200</span>
                </label>
              ) : null}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={cn(LINE_BUTTON, "border-accent/50 text-accent")}
          disabled={lyricsBusy || busy || !brief.scene.trim()}
          onClick={() => onGenerateLyrics()}
        >
          <Layers size={17} aria-hidden />
          {lyricsBusy ? st("AI 가사 작성 중…") : st("장면으로 AI 가사 초안")}
        </button>
        {lyricsBusy ? (
          <button type="button" className={LINE_BUTTON} disabled={busy} onClick={onCancelLyrics}>
            <X size={16} aria-hidden />{st("가사 생성 취소")}</button>
        ) : null}
      </div>
      <fieldset disabled={busy || lyricsBusy} className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 border-0 p-0 disabled:opacity-70">
        <SiteDisclosure title={brief.vocals ? bt("목소리·가사 맞추기", "Voice and lyrics") : bt("노래로 바꾸기", "Turn into a song")}>
          <div className="grid gap-4">
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={brief.vocals}
                    onChange={(event) => onChooseCreationMode(event.target.checked)}
                  />
                  {st("보컬이 있는 주제가 만들기")}</label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-2 text-sm font-medium">
                  {st("보컬 캐릭터")}<select className={FIELD} value={brief.vocalStyle} onChange={(event) => patch({ vocalStyle: event.target.value, rightsConfirmed: false })} disabled={!brief.vocals}>
                    {MUSIC_VOCAL_STYLES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  </select>
                </label>
                <label className="space-y-2 text-sm font-medium">
                  {st("가사 언어")}<select className={FIELD} value={brief.lyricsLanguage} onChange={(event) => patch({ lyricsLanguage: event.target.value, rightsConfirmed: false })}>
                    {MUSIC_LYRIC_LANGUAGES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-2 text-sm font-medium">
                  {st("곡 구조")}<select className={FIELD} value={brief.songStructure} onChange={(event) => patch({ songStructure: event.target.value, rightsConfirmed: false })} disabled={!brief.vocals}>
                    {MUSIC_SONG_STRUCTURES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  </select>
                </label>
                <label className="space-y-2 text-sm font-medium">
                  {st("가사 핵심 주제 · 후렴 아이디어")}<input className={FIELD} maxLength={180} value={brief.lyricTheme} onChange={(event) => patch({ lyricTheme: event.target.value, rightsConfirmed: false })} disabled={!brief.vocals} placeholder={st("예: 넘어져도 함께라면 다음 페이지를 열 수 있다")} />
                  <span className="block text-right text-xs font-normal text-fg-3">{brief.lyricTheme.length}/180</span>
                </label>
              </div>
              <details className="group rounded-xl border border-line bg-canvas/70 px-3 py-0.5 text-xs text-fg-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
                  <span>{bt("가사 · 보컬 작성 안내", "Lyrics & vocal guide")}</span>
                  <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="space-y-1 border-t border-line/70 py-2 leading-5">
                  <p className="m-0">{bt("장면을 바탕으로 독창적인 가사 초안을 만들거나 직접 적을 수 있어요.", "Generate an original lyric draft from your scene or write your own.")}</p>
                  {MUSIC_SONG_STRUCTURES.find((entry) => entry.id === brief.songStructure)?.hint ? (
                    <p className="m-0">{MUSIC_SONG_STRUCTURES.find((entry) => entry.id === brief.songStructure)?.hint}</p>
                  ) : null}
                  <p className="m-0">{bt("AI 초안도 직접 검토·수정해 주세요. 기존 노래 가사나 특정 가수 모사 요청은 금지돼요.", "Review and edit AI drafts directly; copying existing lyrics or imitating specific artists is prohibited.")}</p>
                  {!brief.vocals ? (
                    <p className="m-0">{bt("현재는 순수 연주곡으로 생성해요. AI 가사 초안을 만들면 보컬 옵션이 자동으로 켜져요.", "Currently generating an instrumental track; generating AI lyrics turns vocals on automatically.")}</p>
                  ) : null}
                </div>
              </details>
          </div>
        </SiteDisclosure>
        <SiteDisclosure title={bt("보낼 내용 보기", "Review the request")}>
          <div className="grid gap-3">
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" checked={brief.loop} onChange={(event) => patch({ loop: event.target.checked })} />
                {st("반복 감상에 어울리는 루프 구성 요청")}</label>
              <details className="rounded-xl border border-line p-3">
                <summary className="cursor-pointer text-sm font-medium">{st("생성 프롬프트 확인")}</summary>
                <p className="mt-2 text-xs leading-relaxed text-fg-3">{st("끊김 없는 루프, 정확한 BPM과 길이, 가사 그대로의 재현은 보장하지 않아요. 생성 후 미리듣기로 확인해 주세요.")}</p>
                <p className="mt-1 text-xs leading-relaxed text-fg-3">{st("중복 클릭은 1회만 접수되며 자동 재시도하지 않아요.")}</p>
                <pre className="mt-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-fg-2">{prompt}</pre>
              </details>
          </div>
        </SiteDisclosure>
              <label className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3 text-xs leading-relaxed">
                <input type="checkbox" className="mt-1" required checked={brief.rightsConfirmed} onChange={(event) => patch({ rightsConfirmed: event.target.checked })} />
                <span>{st("입력한 장면과 가사를 쓸 권한이 있고, 음악을 만들기 위해 외부 공급자 ElevenLabs로 보내는 데 동의해요. 유료 생성과 이용 조건을 확인했어요.")}</span>
              </label>
      </fieldset>
          <p className="m-0 flex items-center gap-1.5 text-sm font-semibold text-fg-2"><Coins size={16} aria-hidden="true" />{bt("유료 · 크레딧 사용", "Paid · uses credits")}</p>
          <div id="music-generate" tabIndex={-1} className="flex gap-2 focus:outline-none">
            <button
              type="submit"
              className={`${LINE_BUTTON} min-h-14 flex-1 border-accent bg-accent text-base text-on-accent hover:bg-accent/90`}
              disabled={busy || lyricsBusy || !ready}
            >
              <Music4 size={18} aria-hidden />
              {savingTrack ? st("OST 저장 중…") : busy ? st("OST 생성 중…") : brief.vocals ? st("AI 오리지널 OST 생성") : st("AI 장면 BGM 생성")}
            </button>
            {busy && !savingTrack ? (
              <button type="button" className={LINE_BUTTON} onClick={onCancel}>
                <Square size={14} aria-hidden />{st("취소")}</button>
            ) : null}
          </div>
    </div>
  );
}
