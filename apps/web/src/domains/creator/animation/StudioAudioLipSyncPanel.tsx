import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { IncomingGeneratedVideo } from "../generative/GeneratedClipEditor";
import { LipSyncInputControls } from "./LipSyncInputControls";
import { LipSyncPreview } from "./LipSyncPreview";
import { useLipSyncBlobUrl, useLipSyncEditor, type LipSyncEditorDeps } from "./use-lip-sync-editor";
import { PRESTON_BLAIR_VISEMES, type VisemeId } from "./studio-audio-scrub-lipsync-cycle";
import type { LipSyncRaster } from "./lip-sync-model";
import { lipSyncPreviewCaptions } from "./lip-sync-captions";

export interface StudioAudioLipSyncPanelProps {
  readonly projectId: string; readonly initialImage?: LipSyncRaster | null; readonly readOnly?: boolean;
  readonly deps?: LipSyncEditorDeps;
  readonly onGenerated?: (value: IncomingGeneratedVideo) => void;
}
const FIELD = "min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-sm text-fg";
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-fg disabled:opacity-50";
const NeuralLipSyncPanel = lazyRetry(async () => ({ default: (await import("./NeuralLipSyncPanel")).NeuralLipSyncPanel }), "NeuralLipSyncPanel");

export function StudioAudioLipSyncPanel(props: StudioAudioLipSyncPanelProps) {
  const bt = useBilingual("studio.lipSync.editor"); const editor = useLipSyncEditor(props); const audioElement = useRef<HTMLAudioElement>(null); const videoElement = useRef<HTMLVideoElement>(null);
  const [rangeEnd, setRangeEnd] = useState(0.5); const [viseme, setViseme] = useState<VisemeId>("A");
  const [captions, setCaptions] = useState<{ audio: Blob; text: string } | null>(null);
  const [neuralOpen, setNeuralOpen] = useState(false);
  const captionText = captions?.audio === editor.audio?.blob ? captions?.text ?? "" : "";
  const captionBlob = useMemo(() => lipSyncPreviewCaptions(captionText, editor.audio?.durationSec ?? 0), [captionText, editor.audio?.durationSec]);
  const captionUrl = useLipSyncBlobUrl(captionBlob);
  const audioUrl = useLipSyncBlobUrl(editor.audio?.blob ?? null); const outputUrl = useLipSyncBlobUrl(editor.currentOutput);
  useEffect(() => { const element = audioElement.current; return () => element?.pause(); }, [audioUrl]);
  useEffect(() => { const element = videoElement.current; return () => element?.pause(); }, [outputUrl]);
  const disabled = Boolean(props.readOnly || editor.busy);
  const seek = (value: number) => { if (!editor.audio || !Number.isFinite(value)) return; const time = Math.min(editor.audio.durationSec, Math.max(0, value)); editor.setPosition(time); if (audioElement.current) audioElement.current.currentTime = time; };
  const ready = Boolean(editor.base && editor.audio && editor.plan && editor.mouths.closed && editor.mouths.open);
  return <section aria-label={bt("2D 오디오 립싱크", "2D audio lip sync")} data-testid="audio-lip-sync-panel" className="grid min-w-0 gap-3 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h3 className="text-base font-bold">{bt("2D 오디오 립싱크", "2D audio lip sync")}</h3>
    <p className="text-sm leading-relaxed text-fg-2">{bt("음성 파일의 실제 파형과 주파수를 기기에서 분석해 입모양 초안을 만들어요. GPU 생성이나 정밀 음소 인식이 아니며, 구간을 직접 고칠 수 있어요. 업로드한 그림과 PNG 입모양을 실제 오디오와 함께 WebM으로 내보내요.", "Analyzes the actual audio waveform and frequencies on your device to draft mouth movement. This is not GPU generation or precise phoneme recognition; you can correct ranges. Your artwork and mouth PNGs are composited with the actual audio into WebM.")}</p>
    <p className="text-xs leading-relaxed text-fg-2">{bt("2D 합성 입력과 구간 편집은 이 화면에서만 유지돼요. 닫기 전에 영상을 다운로드해 주세요. 2D 출력은 원본 비율로 긴 변 최대 1280px·24fps이며 내보내기는 영상 길이만큼 걸려요. 별도의 AI 립싱크 작업은 아래 생성 창에서 원본과 접수 기록을 이 기기에 보관합니다.", "2D compositing inputs and range edits remain in this screen only. Download before closing. 2D output preserves the source aspect ratio at up to 1280 px on the longest edge and 24 fps, and exporting takes the video's duration. The separate AI lip sync panel below retains its originals and submission records on this device.")}</p>
    <LipSyncInputControls disabled={disabled} mouths={editor.mouths} placement={editor.placement} onFile={(kind, file) => { audioElement.current?.pause(); void editor.importFile(kind, file); }} onPlacement={editor.changePlacement} />
    <details onToggle={(event) => setNeuralOpen(event.currentTarget.open)} className="min-w-0 rounded-xl border border-line p-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{bt("음성으로 AI 립싱크 영상 생성", "Generate AI lip sync from audio")}</summary>{neuralOpen && <Suspense fallback={<p role="status">{bt("AI 립싱크를 불러오고 있어요…", "Loading AI lip sync…")}</p>}><NeuralLipSyncPanel projectId={props.projectId} image={editor.base} audio={editor.audio} readOnly={disabled} onGenerated={props.onGenerated} /></Suspense>}</details>
    <LipSyncPreview base={editor.base} mouths={editor.mouths} plan={editor.plan} placement={editor.placement} time={editor.position} />
    {audioUrl && editor.audio && <div className="grid min-w-0 gap-2 rounded-xl border border-line p-3">
      <p className="break-words text-sm font-semibold">{editor.audio.name} · {editor.audio.durationSec.toFixed(2)}{bt("초", " s")}</p>
      <label className="grid min-w-0 gap-1 text-xs font-semibold">{bt("미리보기 대사 자막 (선택)", "Preview dialogue captions (optional)")}<textarea value={captionText} maxLength={4000} disabled={disabled} rows={3} className={`${FIELD} py-2`} onChange={(event) => { if (editor.audio) setCaptions({ audio: editor.audio.blob, text: event.currentTarget.value }); }} /></label>
      <p className="text-xs leading-relaxed text-fg-2">{bt("직접 입력한 대사를 미리보기 전체 구간에 표시해요. 자동 전사·단어별 타이밍은 아니며 다운로드 WebM에는 자막이 포함되지 않아요.", "Your text appears throughout the preview. This is not automatic transcription or word timing. Captions are not included in the downloaded WebM.")}</p>
      <audio ref={audioElement} controls src={audioUrl} aria-label={bt("원본 음성 재생", "Play original audio")} className="min-h-11 w-full" onTimeUpdate={(event) => editor.setPosition(event.currentTarget.currentTime)} onPlay={(event) => { if (editor.busy === "exporting") event.currentTarget.pause(); }}><track kind="captions" label={bt("입력한 대사", "Entered dialogue")} src={captionUrl ?? undefined} default /></audio>
      <label className="grid gap-1 text-xs font-semibold">{bt("타임라인 위치 (초)", "Timeline position (seconds)")}<input type="number" min={0} max={editor.audio.durationSec} step={1 / (editor.plan?.fps ?? 24)} value={Number(editor.position.toFixed(3))} disabled={disabled} className={FIELD} onChange={(event) => seek(event.currentTarget.valueAsNumber)} /></label>
      <input type="range" aria-label={bt("음성 타임라인 탐색", "Scrub the audio timeline")} min={0} max={editor.audio.durationSec} step={1 / (editor.plan?.fps ?? 24)} value={editor.position} disabled={disabled} className="min-h-11 w-full accent-accent" onChange={(event) => seek(event.currentTarget.valueAsNumber)} />
    </div>}
    {editor.plan && <fieldset disabled={disabled} className="grid min-w-0 gap-2 rounded-xl border border-line p-3">
      <legend className="px-1 text-sm font-semibold">{bt("입모양 구간 수정", "Correct mouth ranges")}</legend>
      <p className="text-xs text-fg-2">{bt(`현재 ${editor.position.toFixed(2)}초부터 끝 시간까지 적용해요. 수정 구간 ${editor.plan.corrections.length}개.`, `Applies from the current ${editor.position.toFixed(2)} s position to the end time. ${editor.plan.corrections.length} correction ranges.`)}</p>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <label className="grid min-w-0 gap-1 text-xs">{bt("수정 끝 시간 (초)", "Correction end (seconds)")}<input type="number" min={0} max={editor.plan.durationSec} step={1 / editor.plan.fps} value={rangeEnd} onChange={(event) => { if (Number.isFinite(event.currentTarget.valueAsNumber)) setRangeEnd(event.currentTarget.valueAsNumber); }} className={FIELD} /></label>
        <label className="grid min-w-0 gap-1 text-xs">{bt("수정할 입모양", "Corrected viseme")}<select aria-label={bt("수정할 입모양", "Corrected viseme")} value={viseme} className={FIELD} onChange={(event) => { const value = event.currentTarget.value; if (PRESTON_BLAIR_VISEMES.includes(value as VisemeId)) setViseme(value as VisemeId); }}>{PRESTON_BLAIR_VISEMES.map((shape) => <option key={shape} value={shape}>{shape === "rest" ? bt("무음·닫힘", "Silence / closed") : shape}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} onClick={() => editor.correctRange(editor.position, rangeEnd, viseme)}>{bt("선택 구간에 입모양 적용", "Apply viseme to range")}</button><button type="button" className={BUTTON} disabled={disabled || !editor.plan.corrections.length} onClick={editor.resetCorrections}>{bt("수정 지우고 자동 분석으로", "Reset to automatic analysis")}</button></div>
    </fieldset>}
    {editor.busy && <div role="status" className="grid gap-2"><p>{editor.busy === "loading" ? bt("원본을 읽고 분석하고 있어요…", "Reading and analyzing the source…") : bt(`영상 생성 ${Math.round(editor.progress * 100)}%`, `Exporting video ${Math.round(editor.progress * 100)}%`)}</p><progress aria-label={bt("영상 생성 진행률", "Video export progress")} max={1} value={editor.progress} className="h-3 w-full" /></div>}
    <div className="flex flex-wrap gap-2"><button type="button" disabled={!ready || disabled} className={BUTTON} onClick={() => { audioElement.current?.pause(); void editor.exportVideo(); }}>{bt("오디오 포함 WebM 만들기", "Create WebM with audio")}</button>{editor.busy && <button type="button" className={BUTTON} onClick={editor.cancel}>{bt("중지 (Esc)", "Stop (Esc)")}</button>}</div>
    {outputUrl && <div className="grid min-w-0 gap-2"><video ref={videoElement} controls src={outputUrl} aria-label={bt("완성된 립싱크 영상", "Completed lip sync video")} className="max-h-96 w-full rounded-lg"><track kind="captions" label={bt("입력한 대사", "Entered dialogue")} src={captionUrl ?? undefined} default /></video><button type="button" className={BUTTON} onClick={editor.download}>{bt("립싱크 WebM 다운로드", "Download lip sync WebM")}</button>{editor.currentDisclosure && <><button type="button" className={BUTTON} onClick={editor.downloadDisclosure}>{bt("립싱크 원본·결과 출처 JSON 다운로드", "Download lip sync source and output disclosure JSON")}</button><p className="text-xs leading-relaxed text-fg-2">{bt("JSON에 원본·결과 해시와 2D 입모양 편집을 기록합니다. C2PA 서명·SynthID·제작자 신원은 검증하지 않습니다.", "The JSON records source and output hashes and 2D mouth edits. C2PA signatures, SynthID and creator identity have not been verified.")}</p></>}</div>}
    {editor.notice && <p role="status" className="text-sm leading-relaxed text-fg-2">{editor.notice}</p>}{editor.error && <p role="alert" className="break-words text-sm text-fg">{editor.error}</p>}
  </section>;
}
