import {
  Activity,
  Box,
  CheckCircle2,
  Coffee,
  Disc3,
  ExternalLink,
  Flower2,
  MessageSquarePlus,
  PenTool,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import type { Office2dAvatarPoseId } from "./office2d-avatar-sprite-system";
import {
  STUDIO_INTERACTIVE_PROPS,
  type Office2dAsyncCutFeedbackNote,
  type StudioInteractivePropId,
  type StudioInteractivePropSpec,
} from "./office2d-pro-props-and-notes";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent";
const TACTILE_BTN =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface Office2dProLoungePropsCardProps {
  readonly activePose: Office2dAvatarPoseId;
  readonly activePropId: StudioInteractivePropId | null;
  readonly cutNotes: readonly Office2dAsyncCutFeedbackNote[];
  readonly activeCutLabel: string;
  readonly onActivateProp: (prop: StudioInteractivePropSpec) => void;
  readonly onAddCutNote: (input: { readonly messageKo: string; readonly targetRoute: "/studio" | "/studio/bg3d" }) => void;
  readonly onToggleCutNote: (noteId: string) => void;
  readonly onOpenRoute?: (route: "/studio" | "/studio/bg3d", cutLabel: string) => void;
}

function renderPropIcon(id: StudioInteractivePropId) {
  switch (id) {
    case "yoga-mat":
      return <Flower2 className="h-3.5 w-3.5 shrink-0 text-good" aria-hidden="true" />;
    case "gymnastics-pad":
      return <Activity className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />;
    case "espresso-bar":
      return <Coffee className="h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />;
    case "dj-turntable":
      return <Disc3 className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />;
    case "tablet-desk":
      return <PenTool className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />;
    case "pd-review-board":
      return <Box className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />;
  }
}

/**
 * 요가/체조/에스프레소/턴테이블/타블렛/3D 리뷰 보드 인터랙션 및 비동기 컷 메모 큐 카드.
 */
export function Office2dProLoungePropsCard({
  activePose,
  activePropId,
  cutNotes,
  activeCutLabel,
  onActivateProp,
  onAddCutNote,
  onToggleCutNote,
  onOpenRoute,
}: Office2dProLoungePropsCardProps) {
  const [draftNote, setDraftNote] = useState("");
  const [targetRoute, setTargetRoute] = useState<"/studio" | "/studio/bg3d">("/studio/bg3d");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!draftNote.trim()) return;
    onAddCutNote({ messageKo: draftNote, targetRoute });
    setDraftNote("");
  };

  return (
    <div
      data-testid="office2d-pro-props-and-notes"
      className="grid gap-3 rounded-xl border border-line bg-panel p-3 lg:grid-cols-2 [word-break:keep-all]"
    >
      <section className="space-y-2" aria-label="인터랙티브 스튜디오 소품 존">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-fg">인터랙티브 소품 · 실무 동선 (6종)</h4>
          <span className="text-[11px] text-fg-2 tabular-nums">현재 포즈: {activePose}</span>
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {STUDIO_INTERACTIVE_PROPS.map((prop) => {
            const active = activePropId === prop.id;
            return (
              <div
                key={prop.id}
                className={`flex flex-col justify-between gap-1.5 rounded-lg border p-2 ${
                  active ? "border-accent bg-accent-soft/50" : "border-line bg-card"
                }`}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  data-testid={`office2d-pro-prop-trigger-${prop.id}`}
                  onClick={() => onActivateProp(prop)}
                  className={`flex min-h-11 w-full items-start gap-2 rounded-md px-1.5 py-1 text-left ${TACTILE_BTN} ${FOCUS_RING}`}
                >
                  <span className="mt-0.5">{renderPropIcon(prop.id)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-fg">{prop.labelKo}</span>
                    <span className="block text-[11px] text-fg-2">{prop.summaryKo}</span>
                  </span>
                </button>
                {prop.studioRoute ? (
                  <button
                    type="button"
                    data-testid={`office2d-pro-prop-route-${prop.id}`}
                    onClick={() => onOpenRoute?.(prop.studioRoute!, activeCutLabel)}
                    className={`inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-accent bg-card px-2 text-[11px] font-semibold text-accent hover:bg-accent-soft ${TACTILE_BTN} ${FOCUS_RING}`}
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{prop.studioRouteLabelKo}</span>
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col justify-between gap-2" aria-label="비동기 컷 메모 및 3D 검수 큐">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
            <MessageSquarePlus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>비동기 컷 메모 · 리뷰 전달 큐</span>
          </h4>
          <span className="text-[11px] text-fg-2 tabular-nums">
            미해결 {cutNotes.filter((item) => !item.resolved).length}건 · {activeCutLabel}
          </span>
        </div>

        <ul className="max-h-40 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
          {cutNotes.map((note) => (
            <li
              key={note.id}
              data-testid={`office2d-pro-cut-note-${note.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5"
            >
              <button
                type="button"
                aria-pressed={note.resolved}
                onClick={() => onToggleCutNote(note.id)}
                className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-xs ${FOCUS_RING}`}
              >
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${note.resolved ? "text-good" : "text-fg-3"}`}
                  aria-hidden="true"
                />
                <span className={note.resolved ? "text-fg-2 line-through" : "text-fg"}>
                  <strong className="mr-1 font-semibold">{note.cutLabel}</strong>
                  {note.messageKo}
                </span>
              </button>
              <button
                type="button"
                data-testid={`office2d-pro-cut-note-route-${note.id}`}
                onClick={() => onOpenRoute?.(note.targetRoute, note.cutLabel)}
                className={`inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-line bg-panel px-2 text-[11px] font-semibold text-accent hover:border-accent ${TACTILE_BTN} ${FOCUS_RING}`}
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span>{note.targetRoute === "/studio/bg3d" ? "3D 컷" : "2D 작화"}</span>
              </button>
            </li>
          ))}
        </ul>

        <form onSubmit={handleSubmit} className="flex flex-wrap gap-1.5">
          <select
            aria-label="컷 메모 연결 대상"
            value={targetRoute}
            onChange={(e) => setTargetRoute(e.target.value as "/studio" | "/studio/bg3d")}
            className={`min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg ${FOCUS_RING}`}
          >
            <option value="/studio/bg3d">3D 리뷰 (/studio/bg3d)</option>
            <option value="/studio">2D 작화 (/studio)</option>
          </select>
          <input
            type="text"
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            placeholder="수정 지시·컷 핀 메모 남기기"
            aria-label="컷 메모 입력"
            className={`min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg ${FOCUS_RING}`}
          />
          <button
            type="submit"
            data-testid="office2d-pro-add-cut-note-btn"
            className={`min-h-11 shrink-0 rounded-lg border border-accent bg-accent px-3 text-xs font-semibold text-on-accent ${TACTILE_BTN} ${FOCUS_RING}`}
          >
            큐 등록
          </button>
        </form>
      </section>
    </div>
  );
}
