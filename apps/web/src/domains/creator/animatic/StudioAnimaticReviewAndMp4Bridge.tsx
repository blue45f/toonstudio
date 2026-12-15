import { CheckCircle2, Film, MapPin, Subtitles, Trash2, Volume2 } from "lucide-react";
import { useState, type MouseEvent, type ReactElement } from "react";
import { downloadBlob } from "../export/studio-export";
import type { StudioAnimaticPageLike } from "../timeline/animatic-timeline";
import {
  addAnimaticReviewPin,
  exportAnimaticWebCodecsBundle,
  formatTimecodeMs,
  removeAnimaticReviewPin,
  toggleAnimaticReviewPinResolved,
  type AnimaticReviewPinNote,
  type AnimaticWebCodecsBundleResult,
} from "./studio-animatic-mp4-pin-bridge";

export interface StudioAnimaticPreviewPinOverlayProps {
  readonly timeMs: number;
  readonly pins: readonly AnimaticReviewPinNote[];
  readonly onAddPin: (xPct: number, yPct: number, timeMs: number) => void;
  readonly onSelectPin: (pin: AnimaticReviewPinNote) => void;
}

export function StudioAnimaticPreviewPinOverlay({
  timeMs,
  pins,
  onAddPin,
  onSelectPin,
}: StudioAnimaticPreviewPinOverlayProps): ReactElement {
  const handleOverlayClick = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const xPct = Math.max(2, Math.min(98, ((event.clientX - rect.left) / width) * 100));
    const yPct = Math.max(2, Math.min(98, ((event.clientY - rect.top) / height) * 100));
    onAddPin(xPct, yPct, timeMs);
  };

  return (
    <div className="absolute inset-0 z-10">
      <button
        type="button"
        data-testid="animatic-preview-pin-overlay"
        aria-label="프리뷰 화면을 클릭해 타임코드 검수 핀 찍기"
        onClick={handleOverlayClick}
        className="absolute inset-0 h-full w-full cursor-crosshair bg-transparent"
      />
      <div className="pointer-events-none absolute inset-0 z-20">
        {pins.map((pin, index) => {
          const isNearNow = Math.abs(pin.timeMs - timeMs) <= 1200;
          return (
            <button
              key={pin.id}
              type="button"
              data-animatic-pin-item="true"
              data-testid={`animatic-preview-pin-${index}`}
              onClick={() => onSelectPin(pin)}
              style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
              title={`[${formatTimecodeMs(pin.timeMs)}] ${pin.commentKo}`}
              className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex h-7 min-w-7 items-center justify-center rounded-full border-2 border-card px-1.5 text-[11px] font-bold shadow transition-transform ${
                pin.resolved
                  ? "bg-panel text-fg-2 opacity-75"
                  : isNearNow
                    ? "scale-110 bg-accent text-on-accent"
                    : "bg-card text-accent"
              }`}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface StudioAnimaticMp4AndPinControlsProps {
  readonly workScope: string;
  readonly pages: readonly StudioAnimaticPageLike[];
  readonly currentTimeMs: number;
  readonly pins: readonly AnimaticReviewPinNote[];
  readonly onPinsChange: (next: readonly AnimaticReviewPinNote[]) => void;
  readonly onSeekToTime: (timeMs: number) => void;
}

export function StudioAnimaticMp4AndPinControls({
  workScope,
  pages,
  currentTimeMs,
  pins,
  onPinsChange,
  onSeekToTime,
}: StudioAnimaticMp4AndPinControlsProps): ReactElement {
  const [pinDraft, setPinDraft] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportBundle, setExportBundle] = useState<AnimaticWebCodecsBundleResult | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const handleExportMp4Bundle = async () => {
    setExportBusy(true);
    setExportNotice(null);
    try {
      const result = await exportAnimaticWebCodecsBundle(pages, workScope || "toonstudio-animatic", pins);
      setExportBundle(result);
      downloadBlob(result.mp4Blob, result.mp4FileName);
      setExportNotice(
        `WebCodecs MP4(${result.frameCount}프레임 · ${result.mp4FileName}) 및 WAV/SRT 패키지를 생성했어요.`,
      );
    } catch (error) {
      setExportNotice(
        error instanceof Error ? `MP4 패키지 내보내기 실패: ${error.message}` : "MP4 패키지를 생성하지 못했어요.",
      );
    } finally {
      setExportBusy(false);
    }
  };

  const handleAddTypedPin = () => {
    const next = addAnimaticReviewPin(pins, {
      timeMs: currentTimeMs,
      xPct: 50,
      yPct: 45,
      commentKo: pinDraft,
    });
    onPinsChange(next);
    setPinDraft("");
  };

  return (
    <section
      data-testid="animatic-mp4-pin-bridge"
      className="space-y-2.5 rounded-xl border border-line bg-card/70 p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-bold text-fg">WebCodecs MP4 / WAV / SRT 내보내기 & 타임코드 검수 핀</h4>
          <p className="text-[11px] text-fg-2 tabular-nums">
            현재 시점 {formatTimecodeMs(currentTimeMs)} · 프리뷰 위를 클릭하거나 아래 입력창에 핀 메모를 남기세요.
          </p>
        </div>
        <button
          type="button"
          data-testid="animatic-export-mp4-btn"
          disabled={exportBusy}
          onClick={() => void handleExportMp4Bundle()}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition-transform enabled:active:scale-[0.98] disabled:opacity-50"
        >
          <Film className="size-3.5" aria-hidden="true" />
          {exportBusy ? "MP4 · WAV · SRT 인코딩 중..." : "WebCodecs MP4 / WAV / SRT 내보내기"}
        </button>
      </div>

      {exportBundle ? (
        <div data-testid="animatic-export-bundle-links" className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-panel p-2">
          <button
            type="button"
            data-testid="animatic-download-mp4-btn"
            onClick={() => downloadBlob(exportBundle.mp4Blob, exportBundle.mp4FileName)}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 font-medium text-fg hover:bg-raised"
          >
            <Film className="size-3.5" aria-hidden="true" /> MP4 저장
          </button>
          {exportBundle.wavBlob ? (
            <button
              type="button"
              data-testid="animatic-download-wav-btn"
              onClick={() => downloadBlob(exportBundle.wavBlob!, exportBundle.wavFileName)}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 font-medium text-fg hover:bg-raised"
            >
              <Volume2 className="size-3.5" aria-hidden="true" /> WAV 오디오
            </button>
          ) : null}
          <button
            type="button"
            data-testid="animatic-download-srt-btn"
            onClick={() => downloadBlob(exportBundle.srtBlob, exportBundle.srtFileName)}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 font-medium text-fg hover:bg-raised"
          >
            <Subtitles className="size-3.5" aria-hidden="true" /> SRT 자막
          </button>
        </div>
      ) : null}

      {exportNotice ? (
        <p role="status" data-testid="animatic-export-status" className="font-medium text-good">
          {exportNotice}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          data-testid="animatic-pin-comment-input"
          value={pinDraft}
          onChange={(e) => setPinDraft(e.target.value)}
          placeholder="예: 대사 호흡 0.3초 늘리기"
          className="min-h-11 min-w-44 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg placeholder:text-fg-3"
        />
        <button
          type="button"
          data-testid="animatic-add-pin-btn"
          onClick={handleAddTypedPin}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 font-semibold text-fg hover:bg-raised"
        >
          <MapPin className="size-3.5" aria-hidden="true" />
          타임코드 핀 추가
        </button>
      </div>

      {pins.length > 0 ? (
        <ul data-testid="animatic-pin-list" className="space-y-1">
          {pins.map((pin, idx) => (
            <li
              key={pin.id}
              data-testid={`animatic-pin-row-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5"
            >
              <button
                type="button"
                onClick={() => onSeekToTime(pin.timeMs)}
                className="min-h-9 flex-1 text-left text-xs text-fg hover:underline"
              >
                <span className="font-semibold text-accent tabular-nums">
                  #{idx + 1} [{formatTimecodeMs(pin.timeMs)} · {pin.xPct}%,{pin.yPct}%]
                </span>{" "}
                <span className={pin.resolved ? "line-through opacity-60" : ""}>{pin.commentKo}</span>
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onPinsChange(toggleAnimaticReviewPinResolved(pins, pin.id))}
                  aria-label="핀 해결 토글"
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-line bg-card px-2 text-fg-2 hover:bg-raised"
                >
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onPinsChange(removeAnimaticReviewPin(pins, pin.id))}
                  aria-label="핀 삭제"
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-line bg-card px-2 text-fg-2 hover:bg-raised"
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
