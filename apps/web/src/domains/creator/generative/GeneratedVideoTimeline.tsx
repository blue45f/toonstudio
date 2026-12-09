import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createGeneratedVideoComposition } from "./generated-video-composition";
import {
  GENERATED_VIDEO_LIMITS, generatedVideoDuration, moveGeneratedVideoClip, trimGeneratedVideoClip,
  validateGeneratedVideoSequence, type EditableGeneratedClip,
} from "./generated-video-edit";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
type GestureMode = "start" | "end" | "move";
interface TimelineGesture {
  readonly pointerId: number;
  readonly mode: GestureMode;
  readonly clipId: string;
  readonly base: readonly EditableGeneratedClip[];
  readonly button: HTMLButtonElement;
  readonly originX: number;
  readonly scrollY: number;
  readonly centers: readonly number[];
  readonly secondsPerPixel: number;
  next: readonly EditableGeneratedClip[];
  changed: boolean;
}

export interface GeneratedVideoTimelineProps {
  readonly clips: readonly EditableGeneratedClip[];
  readonly busy?: boolean;
  readonly onChange: (clips: readonly EditableGeneratedClip[]) => void;
  readonly playheadSec?: number;
  readonly onSeek?: (timeSec: number) => void;
}

/** 세로로 분리한 실제 시간 막대라 짧은 구간에서도 이름과 조작 손잡이가 겹치지 않는다. */
export function GeneratedVideoTimeline({ clips, busy = false, onChange, playheadSec = 0, onSeek }: GeneratedVideoTimelineProps) {
  const bt = useBilingual("studio.generative.timeline"); const id = useId();
  const list = useRef<HTMLOListElement>(null); const gesture = useRef<TimelineGesture | null>(null);
  const latest = useRef({ clips, busy, onChange });
  const [draft, setDraft] = useState<readonly EditableGeneratedClip[] | null>(null);
  const [notice, setNotice] = useState(""); const [error, setError] = useState("");
  const display = draft ?? clips;
  let plan: ReturnType<typeof createGeneratedVideoComposition> | null = null; let validation = "";
  try { if (display.length) plan = createGeneratedVideoComposition(display); }
  catch (cause) { validation = cause instanceof Error ? cause.message : bt("전환 시간을 확인해 주세요.", "Check the transition times."); }
  const total = plan?.outputDurationSec ?? 0;

  const release = (active: TimelineGesture | null) => {
    if (active?.button.hasPointerCapture?.(active.pointerId)) active.button.releasePointerCapture(active.pointerId);
  };
  useLayoutEffect(() => {
    latest.current = { clips, busy, onChange };
    const active = gesture.current;
    if (active && (active.base !== clips || busy)) {
      gesture.current = null; release(active); setDraft(null);
    }
  }, [clips, busy, onChange]);
  useLayoutEffect(() => () => { const active = gesture.current; gesture.current = null; release(active); }, []);

  const apply = (next: readonly EditableGeneratedClip[]) => {
    if (latest.current.busy) return;
    try {
      validateGeneratedVideoSequence(next); latest.current.onChange(next); setError("");
      setNotice(bt("타임라인을 적용했어요. 짧아진 이웃의 교차 전환은 가능한 길이로 줄였어요.", "Timeline updated. Crossfades beside shorter clips were reduced to fit."));
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("영상 구간을 적용하지 못했어요.", "The clip edit could not be applied.")); }
  };
  const move = (clipId: string, index: number) => {
    try { apply(moveGeneratedVideoClip(latest.current.clips, clipId, index)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : bt("순서를 바꾸지 못했어요.", "The clips could not be reordered.")); }
  };
  const cancelKey = (event: KeyboardEvent<HTMLButtonElement>): boolean => {
    if (event.key !== "Escape" || !gesture.current) return false;
    event.preventDefault(); const active = gesture.current; gesture.current = null; release(active); setDraft(null); return true;
  };
  const trimKey = (event: KeyboardEvent<HTMLButtonElement>, clipId: string, edge: "start" | "end") => {
    if (cancelKey(event)) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 10 : 1) / GENERATED_VIDEO_LIMITS.framesPerSecond;
    try { apply(trimGeneratedVideoClip(latest.current.clips, clipId, edge, delta)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : bt("트림 위치를 확인해 주세요.", "Check the trim position.")); }
  };
  const begin = (event: PointerEvent<HTMLButtonElement>, clipId: string, mode: GestureMode) => {
    if (latest.current.busy || event.button !== 0 || !plan || gesture.current) return;
    const rail = list.current?.querySelector<HTMLElement>("[data-timeline-rail]");
    const width = rail?.getBoundingClientRect().width ?? 0;
    if (width <= 0) return;
    event.preventDefault(); event.currentTarget.focus();
    const centers = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-timeline-row]") ?? []).map((element) => {
      const rect = element.getBoundingClientRect(); return rect.top + rect.height / 2;
    });
    const active: TimelineGesture = { pointerId: event.pointerId, mode, clipId, base: latest.current.clips,
      button: event.currentTarget, originX: event.clientX, scrollY: window.scrollY, centers,
      secondsPerPixel: plan.outputDurationSec / width, next: latest.current.clips, changed: false };
    gesture.current = active; event.currentTarget.setPointerCapture?.(event.pointerId); setError("");
  };
  const drag = (event: PointerEvent<HTMLButtonElement>) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId || active.base !== latest.current.clips || latest.current.busy) return;
    try {
      if (active.mode === "move") {
        const adjustedY = event.clientY + window.scrollY - active.scrollY;
        let target = active.base.findIndex((clip) => clip.id === active.clipId); let distance = Infinity;
        active.centers.forEach((center, index) => { if (Math.abs(center - adjustedY) < distance) { target = index; distance = Math.abs(center - adjustedY); } });
        active.next = moveGeneratedVideoClip(active.base, active.clipId, target);
        active.changed = active.base.findIndex((clip) => clip.id === active.clipId) !== target;
        setNotice(`${bt("놓을 위치", "Drop position")}: ${target + 1}`);
      } else {
        const delta = (event.clientX - active.originX) * active.secondsPerPixel;
        active.next = trimGeneratedVideoClip(active.base, active.clipId, active.mode, delta);
        active.changed = Math.abs(event.clientX - active.originX) >= 2;
      }
      // 캡처한 버튼의 DOM 위치를 드래그 중 옮기면 일부 브라우저가 포인터를 해제한다.
      setDraft(active.mode === "move" ? null : active.next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("구간을 이동하지 못했어요.", "The clip could not be moved.")); }
  };
  const finish = (event: PointerEvent<HTMLButtonElement>, canceled: boolean) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (!canceled) drag(event);
    gesture.current = null; release(active); setDraft(null);
    if (!canceled && active.changed && active.base === latest.current.clips && !latest.current.busy) apply(active.next);
  };
  const pointerProps = (clipId: string, mode: GestureMode) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => begin(event, clipId, mode),
    onPointerMove: drag,
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => finish(event, false),
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => finish(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => finish(event, true),
  });

  return <section data-testid="generated-video-timeline" aria-labelledby={`${id}-title`} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all] sm:p-4">
    <h3 id={`${id}-title`} className="text-lg font-bold">{bt("영상 타임라인", "Video timeline")}</h3>
    <p id={`${id}-help`} className="text-sm leading-6 text-fg-2">{bt("손잡이를 좌우로 끌어 구간을 자르고, 순서 손잡이를 위아래로 끌어 이동하세요. 키보드는 트림 손잡이에서 ←·→, 순서 손잡이에서 ↑·↓를 사용합니다. Shift는 10프레임씩 이동합니다. 손을 놓을 때 적용하며 Esc·터치 취소는 원래 편집을 유지합니다.", "Drag trim handles horizontally and reorder handles vertically. Use Left/Right on trim handles and Up/Down on reorder handles; Shift moves ten frames. Release to apply. Escape or a canceled touch preserves the original edit.")}</p>
    <p className="text-sm leading-6 text-fg-2">{bt("교차 전환은 두 구간이 겹쳐 재생되므로 전체 길이가 줄어요. 첫 구간에는 들어오는 전환이 없고, 짧게 자르면 인접 전환도 가능한 길이로 줄어듭니다. 원본 파일은 바뀌지 않아요.", "Crossfades overlap clips and shorten the timeline. The first clip has no incoming transition. Trimming reduces adjacent crossfades when needed. Source files stay unchanged.")}</p>
    <p className="text-sm font-semibold">{bt("전체 출력", "Output duration")}: {total.toFixed(3)}s</p>
    {(validation || error) && <p role="alert" className="rounded-xl border border-line bg-card p-3 text-sm">{validation || error}</p>}
    <p role="status" aria-live="polite" className="min-h-6 text-sm text-fg-2">{notice}</p>
    {!clips.length && <p className="text-sm text-fg-2">{bt("영상 원본을 가져오면 타임라인이 표시돼요.", "Import a video to see its timeline.")}</p>}
    <ol ref={list} className="min-w-0 space-y-3">
      {display.map((clip, index) => {
        const segment = plan?.segments[index]; const previous = display[index - 1];
        const maximum = previous ? Math.min(generatedVideoDuration(previous.edit), generatedVideoDuration(clip.edit)) / 2 : 0;
        const changeTransition = (transitionIn: "cut" | "crossfade", transitionSec: number) => apply(latest.current.clips.map((entry) => entry.id === clip.id ? { ...entry, edit: { ...entry.edit, transitionIn, transitionSec } } : entry));
        return <li key={clip.id} data-timeline-row={clip.id} className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 break-words text-sm font-bold [overflow-wrap:anywhere]">{index + 1}. {clip.name}</span>
            <span className="text-sm text-fg-2">{segment?.startSec.toFixed(3) ?? "—"}–{segment?.endSec.toFixed(3) ?? "—"}s</span>
          </div>
          <button type="button" data-timeline-rail className="relative block min-h-11 w-full overflow-hidden rounded-lg border border-line bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default" disabled={!segment || !onSeek}
            aria-label={`${clip.name}: ${bt("타임라인 재생 위치 선택", "Choose a playback position")}`} onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (event.detail === 0 && segment) onSeek?.(segment.startSec);
              else if (rect.width > 0 && total > 0) onSeek?.(Math.max(0, Math.min(total, (event.clientX - rect.left) / rect.width * total)));
            }}>
            {segment && total > 0 && <span aria-hidden="true" className="absolute inset-y-2 rounded border-2 border-fg bg-accent" style={{ left: `${segment.startSec / total * 100}%`, width: `${segment.durationSec / total * 100}%` }}>
              {segment.transitionInSec > 0 && <span className="absolute inset-y-0 left-0 border-r-2 border-fg bg-card" style={{ width: `${segment.transitionInSec / segment.durationSec * 100}%` }} />}
              {segment.transitionOutSec > 0 && <span className="absolute inset-y-0 right-0 border-l-2 border-fg bg-card" style={{ width: `${segment.transitionOutSec / segment.durationSec * 100}%` }} />}
            </span>}
            {total > 0 && <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-fg" style={{ left: `${Math.max(0, Math.min(1, playheadSec / total)) * 100}%` }} />}
          </button>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${BUTTON} touch-none`} disabled={busy || !plan} aria-describedby={`${id}-help`} aria-label={`${clip.name}: ${bt("시작 트림 손잡이", "Start trim handle")}`} {...pointerProps(clip.id, "start")} onKeyDown={(event) => trimKey(event, clip.id, "start")}>{bt("시작 조절", "Trim start")}</button>
            <button type="button" className={`${BUTTON} touch-none`} disabled={busy || !plan} aria-describedby={`${id}-help`} aria-label={`${clip.name}: ${bt("끝 트림 손잡이", "End trim handle")}`} {...pointerProps(clip.id, "end")} onKeyDown={(event) => trimKey(event, clip.id, "end")}>{bt("끝 조절", "Trim end")}</button>
            <button type="button" className={`${BUTTON} touch-none`} disabled={busy || !plan} aria-describedby={`${id}-help`} aria-label={`${clip.name}: ${bt("순서 이동 손잡이", "Reorder handle")}`} {...pointerProps(clip.id, "move")} onKeyDown={(event) => {
              if (cancelKey(event)) return;
              const next = event.key === "ArrowUp" ? index - 1 : event.key === "ArrowDown" ? index + 1 : event.key === "Home" ? 0 : event.key === "End" ? clips.length - 1 : null;
              if (next === null) return; event.preventDefault(); if (next >= 0 && next < clips.length) move(clip.id, next);
            }}>{bt("순서 이동", "Reorder")}</button>
            <button type="button" className={BUTTON} disabled={busy || index === 0} aria-label={`${clip.name}: ${bt("위로 이동", "Move up")}`} onClick={() => move(clip.id, index - 1)}>{bt("위로", "Up")}</button>
            <button type="button" className={BUTTON} disabled={busy || index === clips.length - 1} aria-label={`${clip.name}: ${bt("아래로 이동", "Move down")}`} onClick={() => move(clip.id, index + 1)}>{bt("아래로", "Down")}</button>
          </div>
          <p className="text-sm text-fg-2">{bt("원본 구간", "Source range")} {clip.edit.startSec.toFixed(3)}–{clip.edit.endSec.toFixed(3)}s · {clip.edit.speed}× · {clip.edit.reverse ? bt("역재생", "Reverse") : bt("정방향", "Forward")}</p>
          {index === 0 ? <p className="text-sm text-fg-2">{bt("첫 구간은 전환 없이 시작해요.", "The first clip starts without a transition.")}</p> : <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="min-w-0 space-y-1 text-sm"><span>{bt("이전 구간과 전환", "Transition from previous clip")}</span><select className={FIELD} disabled={busy} value={clip.edit.transitionIn ?? "cut"} onChange={(event) => {
              const crossfade = event.target.value === "crossfade";
              changeTransition(crossfade ? "crossfade" : "cut", crossfade ? Math.min(maximum, clip.edit.transitionSec || 0.4) : 0);
            }}><option value="cut">{bt("바로 전환", "Cut")}</option><option value="crossfade">{bt("교차 페이드", "Crossfade")}</option></select></label>
            {clip.edit.transitionIn === "crossfade" && <label className="min-w-0 space-y-1 text-sm"><span>{bt("겹치는 시간", "Overlap duration")}: {(clip.edit.transitionSec ?? 0).toFixed(3)}s</span><input className="block min-h-11 w-full min-w-11 accent-accent" type="range" min={Math.min(0.001, maximum)} max={maximum} step="any" disabled={busy} value={Math.min(maximum, clip.edit.transitionSec ?? maximum)} aria-valuetext={`${(clip.edit.transitionSec ?? 0).toFixed(3)}s`} onChange={(event) => changeTransition("crossfade", Number(event.target.value))} /></label>}
          </div>}
        </li>;
      })}
    </ol>
  </section>;
}
