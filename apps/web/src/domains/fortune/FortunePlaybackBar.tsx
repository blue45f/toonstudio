import { Captions, PanelsTopLeft, Pause, Play, SkipBack, SkipForward, Square, Volume2 } from "lucide-react";

import { cn } from "@/shared/lib/utils";

import type { Character } from "./fortune-page-data";
import type { useFortunePlayback } from "./useFortunePlayback";

const SPEEDS = [0.8, 1, 1.3] as const;
const ROUND_BUTTON =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-fg-2 transition-colors hover:bg-card disabled:opacity-40";

/** 음성이 있는 캐릭터 — 나머지는 소리 없이 자막으로 재생한다. */
function hasVoice(characterId: string): boolean {
  return characterId === "ara" || characterId === "leona";
}

/** 운세 웹툰 머리 줄 — 이름, 속도, 이전 컷·재생·다음 컷. 재생 단추는 화면에 이 하나만 둔다. */
export function FortunePlaybackBar({ playback, selectedChar, onTogglePlay, tx }: {
  readonly playback: Pick<
    ReturnType<typeof useFortunePlayback>,
    "supported" | "status" | "activeStep" | "steps" | "speed" | "setSpeed" | "prev" | "next" | "stop"
  >;
  readonly selectedChar: Character;
  readonly onTogglePlay: () => void;
  readonly tx: (source: string) => string;
}) {
  const idle = playback.status === "idle";
  const playing = playback.status === "playing";
  const voiced = hasVoice(selectedChar.id);
  const ModeIcon = voiced ? Volume2 : Captions;
  const PlayIcon = playing ? Pause : Play;
  const playLabel = playing ? tx("일시정지") : playback.status === "paused" ? tx("이어 보기") : tx("웹툰 재생");
  const playHint = voiced
    ? tx("유나 보이스로 낭독돼요.")
    : tx("이 캐릭터는 아직 음성이 없어 자막으로 재생돼요. (아라·레오나는 음성 지원)");

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-3">
      <h4 className="mr-auto flex items-center gap-2 text-base font-bold text-fg">
        <PanelsTopLeft aria-hidden="true" className="h-4 w-4 text-fg-3" />
        {tx("운세 웹툰")}
      </h4>

      {playback.supported ? (
        <>
          <div role="group" aria-label={tx("재생 속도")} className="flex items-center overflow-hidden rounded-full border border-line">
            {SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                aria-pressed={playback.speed === speed}
                onClick={() => playback.setSpeed(speed)}
                className={cn(
                  "min-h-11 min-w-11 px-2 text-xs font-bold transition-colors",
                  playback.speed === speed ? "bg-raised text-fg" : "text-fg-3 hover:text-fg"
                )}
              >
                {speed}×
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button type="button" onClick={playback.prev} aria-label={tx("이전 컷")} disabled={idle} className={ROUND_BUTTON}>
              <SkipBack aria-hidden="true" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              title={playHint}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent transition-colors hover:bg-accent-2 sm:min-w-40 sm:flex-none"
            >
              <PlayIcon aria-hidden="true" className="h-4 w-4" />
              {playLabel}
              {idle ? (
                <ModeIcon aria-hidden="true" className="h-4 w-4 opacity-80" />
              ) : (
                <span aria-live="off" aria-label={`${playback.activeStep + 1} / ${playback.steps.length}`} role="img" className="font-display text-xs tabular-nums">
                  {playback.activeStep + 1}/{playback.steps.length}
                </span>
              )}
            </button>
            <button type="button" onClick={playback.next} aria-label={tx("다음 컷")} disabled={idle} className={ROUND_BUTTON}>
              <SkipForward aria-hidden="true" className="h-4 w-4" />
            </button>
            {!idle && (
              <button type="button" onClick={playback.stop} aria-label={tx("정지")} className={ROUND_BUTTON}>
                <Square aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="text-xs text-fg-3">{tx("이 브라우저는 음성을 지원하지 않아요. (Chrome·Safari 권장)")}</p>
      )}
    </div>
  );
}
