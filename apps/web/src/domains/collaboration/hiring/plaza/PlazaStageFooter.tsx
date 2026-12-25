/**
 * 무대 아래 가장자리 띠(무대 틀 안). 왼쪽은 예시 표지 + 전광판(서버 사건이 있을 때) 또는 걷기 안내 한 줄,
 * 오른쪽은 [내 상태 알리기]와 무대 조작([무대 설정]·[반응] — 맨 오른쪽, 팝오버는 오른쪽 끝에 맞춰 위로 열린다).
 * 바닥 그림 위에 겹치지 않으므로 간판·쪽지·명소·출발점과 부딪히지 않는다. 폰에서는 안내가 한 줄을 다 쓰고 조작이 그 아래 줄.
 * 전광판은 서버 스트림 사건(새 모집·다른 사람의 광장 대화)만 보인다.
 */

import { Megaphone, X } from "lucide-react";
import type { ReactNode } from "react";

import type { PlazaStageTickerItem } from "./avatar/use-plaza-live-stage";
import { PlazaFloorExampleMarker } from "./floor/PlazaFloorEmpty";
import { usePlazaCopy } from "./plaza-copy";

export interface PlazaStageFooterProps {
  readonly hint: string;
  readonly exampleMode: boolean;
  readonly ticker: PlazaStageTickerItem | null;
  readonly onTickerJump: () => void;
  readonly onTickerDismiss: () => void;
  readonly selfLabel: string;
  readonly onOpenPresence: () => void;
  /** 무대 조작(무대 설정·반응). */
  readonly controls?: ReactNode;
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const RADIUS = "rounded-[var(--site-control-radius,0.625rem)]";

export function PlazaStageFooter({ hint, exampleMode, ticker, onTickerJump, onTickerDismiss, selfLabel, onOpenPresence, controls }: PlazaStageFooterProps) {
  const { pc } = usePlazaCopy();
  return (
    <div data-plaza-stage-footer className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-t border-line bg-panel px-2 py-1.5 text-sm [word-break:keep-all]">
      <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
        {exampleMode ? <PlazaFloorExampleMarker /> : null}
        {ticker ? (
          <div data-testid="plaza-live-ticker" role="status" className="flex min-w-0 flex-1 items-center gap-1.5 text-fg">
            <Megaphone className="size-4 shrink-0 text-fg-2" strokeWidth={1.5} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-medium" data-user-content="true">
              {ticker.kind === "post" ? pc("ticker.postOpened", { title: ticker.text }) : pc("ticker.shout", { name: ticker.senderName || pc("talk.noName"), text: ticker.text })}
            </span>
            <button type="button" onClick={onTickerJump} className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center ${RADIUS} border border-line-strong bg-canvas px-2.5 text-sm text-fg hover:bg-card ${FOCUS}`}>
              {pc("ticker.go")}
            </button>
            <button type="button" aria-label={pc("ticker.dismiss")} onClick={onTickerDismiss} className={`inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center ${RADIUS} text-fg-2 hover:text-fg ${FOCUS}`}>
              <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <p className="line-clamp-2 min-w-0 flex-1 text-xs leading-4 text-fg-2" data-plaza-stage-hint>
            {hint}
          </p>
        )}
      </div>
      <button type="button" onClick={onOpenPresence} className={`inline-flex min-h-11 min-w-11 shrink-0 items-center ${RADIUS} border border-line-strong bg-canvas px-3 text-sm text-fg hover:bg-card ${FOCUS}`}>
        {selfLabel}
      </button>
      {/* 무대 조작은 오른쪽 끝(팝오버가 오른쪽 끝에 맞춰 위로 열린다). */}
      {controls ? <div className="ml-auto flex shrink-0 items-center">{controls}</div> : null}
    </div>
  );
}
