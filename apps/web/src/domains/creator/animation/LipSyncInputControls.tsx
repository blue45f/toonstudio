import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { LipSyncMouthImages, LipSyncMouthPlacement, LipSyncMouthShape } from "./lip-sync-model";

const INPUT = "min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel p-2 text-sm text-fg file:min-h-11 file:rounded file:border-0 file:bg-raised file:text-fg";
const MOUTH_SHAPES: readonly LipSyncMouthShape[] = ["closed", "open", "wide", "round"];
export function LipSyncInputControls({ disabled, mouths, placement, onFile, onPlacement }: {
  readonly disabled: boolean; readonly mouths: LipSyncMouthImages; readonly placement: LipSyncMouthPlacement;
  readonly onFile: (kind: "base" | "audio" | LipSyncMouthShape, file: File) => void;
  readonly onPlacement: (placement: LipSyncMouthPlacement) => void;
}) {
  const bt = useBilingual("studio.lipSync.inputs");
  const labels = { closed: bt("닫힌 입 PNG (필수)", "Closed mouth PNG (required)"), open: bt("열린 입 PNG (필수)", "Open mouth PNG (required)"), wide: bt("넓게 벌린 입 PNG (선택)", "Wide mouth PNG (optional)"), round: bt("둥근 입 PNG (선택)", "Round mouth PNG (optional)") };
  const fileInput = (kind: "base" | "audio" | LipSyncMouthShape, accept: string, label: string) => <label className="grid min-w-0 gap-1 text-sm font-semibold text-fg">{label}<input type="file" accept={accept} disabled={disabled} className={INPUT} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) onFile(kind, file); }} /></label>;
  const fields: readonly { key: keyof LipSyncMouthPlacement; label: string; min: number; max: number }[] = [
    { key: "x", label: bt("입 가로 위치 (%)", "Mouth horizontal position (%)"), min: 0, max: 100 },
    { key: "y", label: bt("입 세로 위치 (%)", "Mouth vertical position (%)"), min: 0, max: 100 },
    { key: "widthPercent", label: bt("입 너비 (%)", "Mouth width (%)"), min: 1, max: 100 },
    { key: "rotationDeg", label: bt("입 회전 (도)", "Mouth rotation (degrees)"), min: -180, max: 180 },
  ];
  return <fieldset disabled={disabled} className="grid min-w-0 gap-3 rounded-xl border border-line bg-panel p-3 [word-break:keep-all]">
    <legend className="px-1 text-sm font-bold text-fg">{bt("기준 이미지·음성·입모양", "Artwork, audio and mouth shapes")}</legend>
    {fileInput("base", "image/png,image/jpeg,image/webp", bt("기준 이미지 교체", "Replace base image"))}
    {fileInput("audio", "audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac", bt("음성 파일 (최대 180초·24MiB)", "Audio file (up to 180 seconds / 24 MiB)"))}
    <p className="text-xs leading-relaxed text-fg-2">{bt("모노 또는 스테레오 음성을 지원해요. 원본 채널 수를 유지해 영상에 넣어요.", "Mono and stereo audio are supported. The original channel count is preserved in the video.")}</p>
    <p className="text-xs leading-relaxed text-fg-2">{bt("기준 이미지의 입 부분을 비워 두거나 기존 입을 완전히 덮는 PNG를 사용해 주세요. 입모양 PNG는 장당 4MiB·2048px 이하예요. 넓은 입·둥근 입을 생략하면 열린 입 이미지를 사용해요.", "Use base artwork with a blank mouth area, or PNG patches that fully cover the original mouth. Each mouth PNG must be at most 4 MiB and 2048 px per side. Missing wide/round mouths use the open-mouth image.")}</p>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">{MOUTH_SHAPES.map((shape) => <div key={shape} className="grid min-w-0 gap-1">{mouths[shape] && <img src={mouths[shape].dataUrl} alt={labels[shape]} className="h-16 max-w-full rounded object-contain" />}{fileInput(shape, "image/png", labels[shape])}</div>)}</div>
    <div className="grid min-w-0 grid-cols-2 gap-2">{fields.map(({ key, label, min, max }) => <label key={key} className="grid min-w-0 gap-1 text-xs font-semibold text-fg">{label}<input type="number" min={min} max={max} step="0.5" value={placement[key]} className={INPUT} onChange={(event) => { const value = event.currentTarget.valueAsNumber; if (Number.isFinite(value) && value >= min && value <= max) onPlacement({ ...placement, [key]: value }); }} /></label>)}</div>
  </fieldset>;
}
