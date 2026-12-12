import "../localization/creator-media-i18n";
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";
import { useT } from "@/shared/lib/i18n";
import { CreatorMediaLocaleBoundary } from "../localization/CreatorMediaLocaleBoundary";
import { canUndoGeneratedVideoGap, captureGeneratedVideoGapChange, insertGeneratedVideoGap, setGeneratedVideoGap,
  undoGeneratedVideoGap, GeneratedVideoGapError, type GeneratedVideoGapChange } from "./generated-video-gap";
import { generatedVideoProjectFingerprint, type GeneratedVideoProject } from "./generated-video-project";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg";
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const subscribe = (listener: () => void) => { authListeners.add(listener); return () => { authListeners.delete(listener); }; };

interface GeneratedVideoGapControlsProps {
  readonly project: GeneratedVideoProject;
  readonly disabled: boolean;
  /** 기존 편집기의 동기 restoreProject를 사용한다. false는 반영 거부다. */
  readonly onApply: (project: GeneratedVideoProject) => boolean | void;
}

export function GeneratedVideoGapControls(props: GeneratedVideoGapControlsProps) {
  const revision = useSyncExternalStore(subscribe, getAuthSessionRevision, () => 0);
  return <CreatorMediaLocaleBoundary><GapControls key={revision} {...props} /></CreatorMediaLocaleBoundary>;
}

function GapControls({ project, disabled, onApply }: GeneratedVideoGapControlsProps) {
  const t = useT(); const id = useId();
  const [selected, setSelected] = useState(""); const [seconds, setSeconds] = useState("1");
  const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const [undo, setUndo] = useState<GeneratedVideoGapChange | null>(null);
  const previousProject = useRef(project);
  const [pending, setPending] = useState<{ readonly expected: string; readonly change: GeneratedVideoGapChange | null; readonly message: string } | null>(null);

  // 부모가 실제로 반영한 원고를 확인한 뒤에만 undo를 연다. 다른 편집·복원은 기록을 소멸시킨다.
  useLayoutEffect(() => {
    if (previousProject.current === project && !pending) return;
    previousProject.current = project;
    const waiting = pending; setPending(null);
    const accepted = waiting && generatedVideoProjectFingerprint(project) === waiting.expected
      && (!waiting.change || canUndoGeneratedVideoGap(project, waiting.change));
    setUndo(accepted && waiting ? waiting.change : null);
    if (!waiting) setStatus("");
    else if (!accepted) { setStatus(""); setError(t("creatorMedia.videoGap.changed")); }
    else setStatus(waiting.message);
  }, [pending, project, t]);

  const clipId = project.clips.some((clip) => clip.id === selected) ? selected : project.clips[0]?.id ?? "";
  const gap = project.clips.find((clip) => clip.id === clipId)?.edit.gapBeforeSec ?? 0;
  const locked = disabled || pending !== null;
  const canUndo = !locked && undo !== null && canUndoGeneratedVideoGap(project, undo);
  function run(kind: "insert" | "resize" | "remove" | "undo") {
    if (locked) return;
    try {
      const value = Number(seconds);
      if ((kind === "insert" || kind === "resize") && (!seconds.trim() || value <= 0)) throw new GeneratedVideoGapError("invalidDuration");
      const next = kind === "undo" ? (undo ? undoGeneratedVideoGap(project, undo) : null)
        : kind === "insert" ? insertGeneratedVideoGap(project, clipId, value)
          : setGeneratedVideoGap(project, clipId, kind === "remove" ? 0 : value);
      if (!next) return;
      const change = kind === "undo" ? null : captureGeneratedVideoGapChange(project, next);
      const message = kind === "undo" ? "creatorMedia.videoGap.undone" : kind === "remove" ? "creatorMedia.videoGap.removed"
        : kind === "resize" ? "creatorMedia.videoGap.resized" : "creatorMedia.videoGap.applied";
      setPending({ expected: generatedVideoProjectFingerprint(next), change, message }); setUndo(null); setStatus(""); setError("");
      if (onApply(next) === false) throw new GeneratedVideoGapError("changed");
    } catch (cause) {
      setPending(null); setStatus("");
      setError(cause instanceof GeneratedVideoGapError ? t(cause.message) : cause instanceof Error ? cause.message : t("creatorMedia.videoGap.failed"));
    }
  }

  if (!project.clips.length) return null;
  return <section data-testid="generated-video-gap-controls" aria-labelledby={`${id}-heading`}
    className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all] sm:p-4">
    <h3 id={`${id}-heading`} className="text-lg font-bold">{t("creatorMedia.videoGap.title")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("creatorMedia.videoGap.description")}</p>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="min-w-0 space-y-1 text-sm"><span>{t("creatorMedia.videoGap.beforeClip")}</span>
        <select className={FIELD} value={clipId} disabled={locked} onChange={(event) => {
          const target = project.clips.find((clip) => clip.id === event.target.value);
          setSelected(event.target.value); setSeconds(String(target?.edit.gapBeforeSec || 1)); setStatus("");
        }}>
          {project.clips.map((clip, index) => <option key={clip.id} value={clip.id}>{index + 1}. {clip.name}</option>)}
        </select>
      </label>
      <label className="min-w-0 space-y-1 text-sm"><span>{t("creatorMedia.videoGap.seconds")}</span>
        <input className={FIELD} type="number" min={1 / 24} max={240} step="any" value={seconds} disabled={locked}
          onChange={(event) => { setSeconds(event.target.value); setStatus(""); }} />
      </label>
    </div>
    <p className="text-sm text-fg-2">{t("creatorMedia.videoGap.currentDuration", { seconds: Number(gap.toFixed(4)) })}</p>
    <p className="text-sm leading-6 text-fg-2">{t("creatorMedia.videoGap.resizeDescription")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={locked || !clipId} onClick={() => run("insert")}>{t("creatorMedia.videoGap.insert")}</button>
      <button type="button" className={BUTTON} disabled={locked || gap <= 0 || Number(seconds) === gap} onClick={() => run("resize")}>{t("creatorMedia.videoGap.resize")}</button>
      <button type="button" className={BUTTON} disabled={locked || gap <= 0} onClick={() => run("remove")}>{t("creatorMedia.videoGap.remove")}</button>
      <button type="button" className={BUTTON} disabled={!canUndo} onClick={() => run("undo")}>{t("creatorMedia.videoGap.undo")}</button>
    </div>
    <p className="text-sm leading-6 text-fg-2">{t("creatorMedia.videoGap.undoDescription")}</p>
    {error ? <p role="alert" className="text-sm leading-6 text-fg">{error}</p> : null}
    {status ? <p role="status" className="text-sm leading-6 text-fg-2">{t(status)}</p> : null}
  </section>;
}
