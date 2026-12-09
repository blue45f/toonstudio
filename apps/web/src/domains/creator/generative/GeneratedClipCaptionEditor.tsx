import { useId, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { GENERATED_VIDEO_CAPTION_LIMITS, type GeneratedVideoCaption } from "./generated-video-captions";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function GeneratedClipCaptionEditor({ cues, durationSec, busy, onChange }: { readonly cues: readonly GeneratedVideoCaption[]; readonly durationSec: number; readonly busy: boolean; readonly onChange: (cues: readonly GeneratedVideoCaption[]) => void }) {
  const t = useT();
  return <section data-testid="generated-video-captions" aria-label={t("studio.videoEdit.timedCaptions", "전체 시간 자막")} className="min-w-0 space-y-3 rounded-2xl border border-line p-3">
    <h3 className="font-bold">{t("studio.videoEdit.timedCaptions", "전체 시간 자막")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("studio.videoEdit.timedCaptionNotice", "전체 영상의 시작·끝 시각을 지정하면 위쪽에 자막을 새깁니다. 구간 자막은 아래쪽에 유지합니다. 최대 32개·각 100자이며 전체 자막끼리 시간이 겹칠 수 없어요.")}</p>
    <button type="button" className={BUTTON} disabled={busy || durationSec <= 0 || cues.length >= GENERATED_VIDEO_CAPTION_LIMITS.maxCues} onClick={() => { const start = Math.max(0, ...cues.map((cue) => cue.endSec)); onChange([...cues, { id: crypto.randomUUID(), startSec: start, endSec: Math.min(durationSec, start + 1), text: t("studio.videoEdit.newTimedCaption", "새 자막") }]); }}>{t("studio.videoEdit.addTimedCaption", "전체 자막 추가")}</button>
    <ol className="min-w-0 space-y-3">{cues.map((cue, index) => <CaptionRow key={`${cue.id}:${cue.startSec}:${cue.endSec}:${cue.text}`} cue={cue} index={index} busy={busy} onApply={(next) => onChange(cues.map((entry) => entry.id === cue.id ? next : entry))} onRemove={() => onChange(cues.filter((entry) => entry.id !== cue.id))} />)}</ol>
  </section>;
}

function CaptionRow({ cue, index, busy, onApply, onRemove }: { readonly cue: GeneratedVideoCaption; readonly index: number; readonly busy: boolean; readonly onApply: (cue: GeneratedVideoCaption) => void; readonly onRemove: () => void }) {
  const t = useT(); const id = useId();
  const [start, setStart] = useState(String(cue.startSec)); const [end, setEnd] = useState(String(cue.endSec)); const [text, setText] = useState(cue.text);
  return <li className="min-w-0 space-y-2 rounded-xl border border-line p-3">
    <h4 className="text-sm font-semibold">{index + 1}. {t("studio.videoEdit.timedCaption", "전체 자막")}</h4>
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <label htmlFor={`${id}-start`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.captionStart", "자막 시작 (초)")}</span><input id={`${id}-start`} className={FIELD} type="number" step="0.01" min="0" disabled={busy} value={start} onChange={(event) => setStart(event.target.value)} /></label>
      <label htmlFor={`${id}-end`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.captionEnd", "자막 끝 (초)")}</span><input id={`${id}-end`} className={FIELD} type="number" step="0.01" min="0" disabled={busy} value={end} onChange={(event) => setEnd(event.target.value)} /></label>
    </div>
    <div className="space-y-1"><label htmlFor={`${id}-text`} className="block text-sm text-fg-2">{t("studio.videoEdit.timedCaptionText", "전체 자막 내용")}</label><textarea id={`${id}-text`} className={FIELD} rows={2} maxLength={100} disabled={busy} value={text} onChange={(event) => setText(event.target.value)} /></div>
    <p className="text-xs text-fg-2">{t("studio.videoEdit.captionApplied", "적용된 자막")}: {cue.startSec.toFixed(2)}–{cue.endSec.toFixed(2)}s · {cue.text}</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={busy} onClick={() => onApply({ ...cue, startSec: Number(start), endSec: Number(end), text })}>{t("studio.videoEdit.applyTimedCaption", "전체 자막 적용")}</button><button type="button" className={BUTTON} disabled={busy} onClick={onRemove}>{t("studio.videoEdit.removeTimedCaption", "전체 자막 제거")}</button></div>
  </li>;
}
