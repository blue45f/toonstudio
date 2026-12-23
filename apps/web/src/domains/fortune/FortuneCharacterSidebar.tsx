import { Flame, UsersRound } from "lucide-react";

import { resolveAssetUrl } from "@/shared/catalog/catalog-static";

import type { Character } from "./fortune-page-data";

/**
 * 운세를 읽어 준 캐릭터 — 둥근 얼굴, 말풍선 한마디, 이름, 연속 출석, 캐릭터 바꾸기.
 * 웹툰 재생은 만화 위 FortunePlaybackBar 한 곳에만 둔다.
 */
export interface FortuneCharacterSidebarProps {
  selectedChar: Character;
  streak: number;
  onResetCharacter: () => void;
  tx: (source: string) => string;
}

export function FortuneCharacterSidebar({ selectedChar, streak, onResetCharacter, tx }: FortuneCharacterSidebarProps) {
  const streakLabel = `${streak}${tx("일 연속 출석")}`;
  return (
    <aside aria-label={tx("캐릭터의 한마디")} className="flex items-start gap-3 border-t border-line/60 pt-6 sm:gap-5">
      <div
        className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border-2 bg-raised sm:h-24 sm:w-24"
        style={{ borderColor: "var(--char-accent)" }}
      >
        {selectedChar.avatarUrl ? (
          <img src={resolveAssetUrl(selectedChar.avatarUrl)} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span aria-hidden="true" className="font-display text-3xl font-extrabold text-accent">{selectedChar.name[0]}</span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        {selectedChar.greeting ? (
          <div className="relative w-fit max-w-full rounded-2xl bg-raised px-3.5 py-2.5">
            <span aria-hidden="true" className="absolute -left-1.5 top-6 h-3.5 w-3.5 rotate-45 bg-raised" />
            <p className="relative whitespace-pre-wrap text-sm leading-relaxed text-fg [word-break:keep-all]">{selectedChar.greeting}</p>
          </div>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-x-3">
          <p className="text-base font-bold text-fg" title={`《${selectedChar.origin}》`}>{selectedChar.name}</p>
          {streak > 0 && (
            <span role="img" aria-label={streakLabel} title={streakLabel} className="inline-flex items-center gap-1 text-sm font-bold text-warn">
              <Flame aria-hidden="true" className="h-4 w-4" />
              {streak}
            </span>
          )}
          <button
            type="button"
            onClick={onResetCharacter}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-fg-2 transition-colors hover:bg-card hover:text-fg"
          >
            <UsersRound aria-hidden="true" className="h-4 w-4" /> {tx("다른 캐릭터")}
          </button>
        </div>
      </div>
    </aside>
  );
}
