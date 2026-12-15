import {
  CheckSquare,
  Clock,
  Hand,
  Lock,
  Mic,
  MicOff,
  MonitorPlay,
  Pin,
  Plus,
  Square,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import { Office2dCrewPortrait } from "./Office2dCrewPortrait";
import {
  OFFICE2D_SPOTLIGHT_CUT_OPTIONS,
  type Office2dMeetingSessionState,
} from "./office2d-meeting-session";
import { formatOffice2dTimerClock, type Office2dTeammateDesk } from "./office2d-work-zones-and-hud";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent";
const TACTILE_BTN =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface Office2dMeetingSessionCardProps {
  readonly session: Office2dMeetingSessionState;
  readonly teammates: readonly Office2dTeammateDesk[];
  readonly inPrivateRoom: boolean;
  readonly timerRunning: boolean;
  readonly timerRemainingSec: number;
  readonly reducedMotion: boolean;
  readonly onTogglePrivateRoomAndSyncTimer: () => void;
  readonly onToggleAgenda: (agendaId: string) => void;
  readonly onAddAgenda: (textKo: string) => void;
  readonly onToggleSelfHandRaise: () => void;
  readonly onToggleSelfSpeaking: () => void;
  readonly onSelectSpotlightCut: (cutLabel: string) => void;
  readonly onToggleSpotlightShare: () => void;
  readonly onPinDecisionRecap: () => void;
}

export function Office2dMeetingSessionCard({
  session,
  teammates,
  inPrivateRoom,
  timerRunning,
  timerRemainingSec,
  reducedMotion,
  onTogglePrivateRoomAndSyncTimer,
  onToggleAgenda,
  onAddAgenda,
  onToggleSelfHandRaise,
  onToggleSelfSpeaking,
  onSelectSpotlightCut,
  onToggleSpotlightShare,
  onPinDecisionRecap,
}: Office2dMeetingSessionCardProps) {
  const [newAgenda, setNewAgenda] = useState("");
  const timerClock = formatOffice2dTimerClock(timerRemainingSec);

  const handleAgendaSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!newAgenda.trim()) return;
    onAddAgenda(newAgenda);
    setNewAgenda("");
  };

  return (
    <section
      data-testid="office2d-pro-meeting-card"
      aria-label="방음 회의실 팀 미팅 도구"
      className="space-y-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-on-accent">
            <Lock className="h-3 w-3" aria-hidden="true" />
            <span>방음 회의실 라이브</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg tabular-nums">
            <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>회의 타이머 {timerClock}</span>
            <span className="text-xs font-normal text-fg-2">
              · {timerRunning ? "동기화 진행 중" : "대기"}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="office2d-meeting-sync-room-btn"
            aria-pressed={inPrivateRoom && timerRunning}
            onClick={onTogglePrivateRoomAndSyncTimer}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${
              inPrivateRoom
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg hover:border-accent"
            }`}
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{inPrivateRoom ? "방음 회의실 동기화 중" : "방음 회의실 입장·타이머 시작"}</span>
          </button>

          <button
            type="button"
            data-testid="office2d-meeting-hand-raise-btn"
            aria-pressed={session.selfHandRaised}
            onClick={onToggleSelfHandRaise}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${
              session.selfHandRaised
                ? "border-warn bg-raised text-warn"
                : "border-line bg-card text-fg hover:border-accent"
            }`}
          >
            <Hand className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{session.selfHandRaised ? "손들기 해제" : "손들기"}</span>
          </button>

          <button
            type="button"
            data-testid="office2d-meeting-speaking-btn"
            aria-pressed={session.selfSpeaking}
            onClick={onToggleSelfSpeaking}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${
              session.selfSpeaking
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg hover:border-accent"
            }`}
          >
            {session.selfSpeaking ? <Mic className="h-3.5 w-3.5" aria-hidden="true" /> : <MicOff className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{session.selfSpeaking ? "발언 중" : "발언 시작"}</span>
          </button>
        </div>
      </div>

      {/* 참여 크루 발언·손들기 표시줄 */}
      <div className="flex flex-wrap items-center gap-2" aria-label="회의 참여 팀원 상태">
        <div
          data-testid="office2d-meeting-self-badge"
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
            session.selfSpeaking
              ? "border-accent bg-accent-soft text-accent"
              : session.selfHandRaised
                ? "border-warn bg-raised text-warn"
                : "border-line bg-card text-fg-2"
          }`}
        >
          <span>나</span>
          {session.selfSpeaking ? <span className="font-bold">· 발언 중</span> : null}
          {session.selfHandRaised ? <span className="font-bold">· 손듦</span> : null}
        </div>
        {session.participants.map((p) => {
          const mate = teammates.find((m) => m.memberId === p.memberId);
          if (!mate) return null;
          return (
            <div
              key={mate.memberId}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card py-0.5 pl-1 pr-2.5 text-xs text-fg"
            >
              <Office2dCrewPortrait
                memberId={mate.memberId}
                look={mate.look}
                pose={mate.pose}
                expression={mate.expression}
                reducedMotion={reducedMotion}
                sizePx={22}
              />
              <span className="font-semibold">{mate.displayNameKo}</span>
              {p.speaking ? (
                <span className="rounded bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">발언 중</span>
              ) : null}
              {p.handRaised ? (
                <span className="rounded bg-raised px-1.5 py-0.5 text-xs font-bold text-warn">손듦</span>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {/* 좌측: 안건 체크리스트 */}
        <div className="space-y-2 rounded-xl border border-line bg-card p-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-fg">회의 안건 체크리스트</h4>
            <span className="text-xs font-medium text-fg-2 tabular-nums">
              완료 {session.agenda.filter((a) => a.done).length}/{session.agenda.length}
            </span>
          </div>
          <ul className="space-y-1">
            {session.agenda.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  data-testid={`office2d-meeting-agenda-${item.id}`}
                  aria-pressed={item.done}
                  onClick={() => onToggleAgenda(item.id)}
                  className={`flex min-h-11 w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs ${TACTILE_BTN} ${FOCUS_RING} ${
                    item.done
                      ? "border-accent/30 bg-panel text-fg-2"
                      : "border-line bg-canvas text-fg hover:border-accent"
                  }`}
                >
                  {item.done ? (
                    <CheckSquare className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  ) : (
                    <Square className="h-4 w-4 shrink-0 text-fg-3" aria-hidden="true" />
                  )}
                  <span className={`min-w-0 flex-1 ${item.done ? "line-through" : "font-medium"}`}>
                    {item.textKo}
                  </span>
                  <span className="shrink-0 text-xs text-fg-2">{item.ownerNameKo}</span>
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={handleAgendaSubmit} className="flex gap-1.5 pt-1">
            <input
              type="text"
              value={newAgenda}
              onChange={(event) => setNewAgenda(event.target.value)}
              placeholder="새 회의 안건 추가"
              aria-label="새 회의 안건 입력"
              className={`min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg ${FOCUS_RING}`}
            />
            <button
              type="submit"
              data-testid="office2d-meeting-add-agenda-btn"
              className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent ${TACTILE_BTN} ${FOCUS_RING}`}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>안건 추가</span>
            </button>
          </form>
        </div>

        {/* 우측: 화면·컷 스포트라이트 + 1클릭 결정 메모 고정 */}
        <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-line bg-card p-2.5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                <MonitorPlay className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>화면·컷 스포트라이트 공유</span>
              </h4>
              {session.spotlightSharing ? (
                <span
                  data-testid="office2d-meeting-spotlight-live"
                  className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-on-accent"
                >
                  공유 중 · {session.spotlightCutLabel}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <select
                aria-label="스포트라이트 컷 선택"
                value={session.spotlightCutLabel}
                onChange={(event) => onSelectSpotlightCut(event.target.value)}
                className={`min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg ${FOCUS_RING}`}
              >
                {OFFICE2D_SPOTLIGHT_CUT_OPTIONS.map((cut) => (
                  <option key={cut} value={cut}>{cut}</option>
                ))}
              </select>
              <button
                type="button"
                data-testid="office2d-meeting-spotlight-btn"
                aria-pressed={session.spotlightSharing}
                onClick={onToggleSpotlightShare}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${
                  session.spotlightSharing
                    ? "border-accent bg-accent text-on-accent"
                    : "border-accent bg-accent-soft text-accent"
                }`}
              >
                <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{session.spotlightSharing ? "스포트라이트 끄기" : "컷 화면 공유"}</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5 border-t border-line pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-fg">회의 안건·결정 메모</span>
              <button
                type="button"
                data-testid="office2d-meeting-pin-recap-btn"
                onClick={onPinDecisionRecap}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-semibold text-accent ${TACTILE_BTN} ${FOCUS_RING}`}
              >
                <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>결정 메모 고정</span>
              </button>
            </div>
            {session.pinnedDecisions.length > 0 ? (
              <ul data-testid="office2d-meeting-pinned-list" className="max-h-24 space-y-1 overflow-y-auto overscroll-contain">
                {session.pinnedDecisions.map((note) => (
                  <li
                    key={note.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg"
                  >
                    <span className="min-w-0 flex-1 font-medium">{note.summaryKo}</span>
                    <span className="shrink-0 tabular-nums text-fg-2">{note.pinnedAtLabel}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-fg-2">
                원클릭으로 현재 체크된 안건과 공유 컷 요약을 회의록 상단에 고정할 수 있어요.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
