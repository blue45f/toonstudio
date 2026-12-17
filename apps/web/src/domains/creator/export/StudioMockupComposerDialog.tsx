import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactElement } from "react";
import { canvasToBlob, downloadBlob, safeExportBaseName } from "./studio-export";
import {
  MOCKUP_PRESETS,
  createDemoCutRaster,
  renderPerspectiveMockupBuffer,
  type MockupPresetId,
  type MockupRasterBuffer,
} from "./studio-mockup-presets";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = (ko: string, en: string): string => translateBilingualValueForActiveLocale("StudioMockupComposerDialog", ko, en);

type MockupSource = { readonly kind: "demo" | "export" | "capture" } | { readonly kind: "file"; readonly name: string };

function mockupSourceLabel(source: MockupSource): string {
  if (source.kind === "file") return source.name;
  if (source.kind === "export") return bi("내보낸 컷 이미지", "Exported panel image");
  if (source.kind === "capture") return bi("현재 컷 캡처 이미지", "Current panel capture");
  return bi("기본 데모 컷", "Sample panel");
}

function drawDecoratedMockupCanvas(
  canvas: HTMLCanvasElement,
  source: MockupRasterBuffer,
  presetId: MockupPresetId,
): void {
  const width = 420;
  const height = 420;
  canvas.width = width;
  canvas.height = height;
  const rendered = renderPerspectiveMockupBuffer(source, width, height, presetId);
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx || typeof ImageData === "undefined") return;
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(rendered.raster.data), width, height),
      0,
      0,
    );
    const [p0, p1, p2, p3] = rendered.dstQuad;
    ctx.save();
    if (presetId === "acrylic") {
      ctx.fillStyle = "rgba(31, 68, 53, 0.14)";
      ctx.beginPath();
      ctx.ellipse(width * 0.5, p2.y + 24, width * 0.27, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      ctx.lineWidth = 6;
    } else if (presetId === "smartphone") {
      ctx.strokeStyle = "#1f242b";
      ctx.lineWidth = 10;
    } else if (presetId === "tankobon") {
      ctx.fillStyle = "rgba(28, 30, 36, 0.18)";
      ctx.fillRect(p0.x - 12, p0.y + 4, 12, Math.max(10, p3.y - p0.y));
      ctx.strokeStyle = "#333942";
      ctx.lineWidth = 2;
    } else {
      ctx.strokeStyle = "#2b3036";
      ctx.lineWidth = 12;
    }
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  } catch {
    // jsdom 등 2D 컨텍스트 미지원 시 크기 속성만 유지한다.
  }
}

export interface StudioMockupComposerDialogProps {
  readonly open: boolean;
  readonly exportTitle?: string;
  readonly initialSource?: MockupRasterBuffer | null;
  readonly initialSourceDataUrl?: string | null;
  readonly onClose: () => void;
}

export function StudioMockupComposerDialog({
  open,
  exportTitle = "ToonStudio Mockup",
  initialSource = null,
  initialSourceDataUrl = null,
  onClose,
}: StudioMockupComposerDialogProps): ReactElement | null {
  const demoSource = useMemo(() => createDemoCutRaster(160, 240), []);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const firstControlRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [presetId, setPresetId] = useState<MockupPresetId>("smartphone");
  const [sourceRaster, setSourceRaster] = useState<MockupRasterBuffer>(initialSource ?? demoSource);
  const [source, setSource] = useState<MockupSource>({ kind: initialSource ? "export" : "demo" });
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open || !initialSourceDataUrl || typeof Image === "undefined") return undefined;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = Math.max(16, Math.min(480, img.naturalWidth || 240));
      const h = Math.max(16, Math.min(480, img.naturalHeight || 360));
      const tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      const ctx = tmp.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      setSourceRaster({ width: w, height: h, data: new Uint8ClampedArray(data.data) });
      setSource({ kind: "capture" });
    };
    img.src = initialSourceDataUrl;
    return () => {
      cancelled = true;
    };
  }, [initialSourceDataUrl, open]);

  // aria-modal 창이라 열리면 첫 조작(목업 종류)에 초점을 옮기고, 닫히면 연 버튼으로 돌려준다.
  useEffect(() => {
    if (!open || typeof document === "undefined") return undefined;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstControlRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  // Esc는 이 창만 닫는다. 밑의 내보내기 시트까지 함께 닫히지 않게 창에서 전파를 끊는다.
  useEffect(() => {
    const node = dialogRef.current;
    if (!open || !node) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    node.addEventListener("keydown", onKeyDown);
    return () => node.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    drawDecoratedMockupCanvas(canvasRef.current, sourceRaster, presetId);
  }, [open, presetId, sourceRaster]);

  if (!open) return null;

  const activePreset = MOCKUP_PRESETS.find((item) => item.id === presetId) ?? MOCKUP_PRESETS[0]!;
  const activeLabel = bi(activePreset.labelKo, activePreset.labelEn);

  const handleUploadSource = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || typeof URL === "undefined") return;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = Math.max(16, Math.min(480, img.naturalWidth || 240));
      const h = Math.max(16, Math.min(480, img.naturalHeight || 360));
      const tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      const ctx = tmp.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h);
        setSourceRaster({ width: w, height: h, data: new Uint8ClampedArray(data.data) });
        setSource({ kind: "file", name: file.name });
      }
      URL.revokeObjectURL(objectUrl);
    };
    img.src = objectUrl;
  };

  const handleDownloadPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setDownloading(true);
    try {
      const safeName = safeExportBaseName(exportTitle);
      const fileName = `${safeName}_${presetId}_mockup.png`;
      let blob: Blob | null = null;
      let has2d = false;
      try {
        has2d = canvas.getContext("2d") !== null;
      } catch {
        has2d = false;
      }
      if (has2d) {
        try {
          blob = await canvasToBlob(canvas, "image/png");
        } catch {
          blob = null;
        }
      }
      if (!blob) {
        const rendered = renderPerspectiveMockupBuffer(sourceRaster, 420, 420, presetId);
        blob = new Blob([new Uint8Array(rendered.raster.data).buffer], { type: "image/png" });
      }
      downloadBlob(blob, fileName);
      setDownloadMessage(bi(`${activePreset.labelKo} 목업 PNG(${fileName})를 저장했어요.`, `Saved the ${activeLabel} mockup PNG (${fileName}).`));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi("원근 목업 합성기", "Perspective mockup")}
      data-testid="studio-mockup-composer-dialog"
      ref={dialogRef}
      className="fixed inset-0 z-[110] flex items-center justify-center bg-canvas/75 p-4 [word-break:keep-all]"
    >
      <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card p-4 text-fg shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div>
            <h2 className="text-base font-bold">{bi("원근 목업 합성기", "Perspective mockup")}</h2>
            <p className="text-xs text-fg-2">
              {bi("컷을 폰·책·아크릴 스탠드·포스터에 끼워 PNG로 저장해요.", "Place your panel on a phone, book, stand or poster and save a PNG.")}
            </p>
          </div>
          <button
            type="button"
            data-testid="mockup-dialog-close-btn"
            onClick={onClose}
            className="min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised"
          >
            {bi("닫기", "Close")}
          </button>
        </div>

        <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
          <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-panel p-3">
            <canvas
              ref={canvasRef}
              data-testid="mockup-preview-canvas"
              className="aspect-square w-full max-w-[320px] rounded-xl border border-line bg-card object-contain"
              aria-label={bi(`${activePreset.labelKo} 미리보기`, `${activeLabel} preview`)}
            />
            <span className="mt-2 text-[11px] text-fg-2 tabular-nums">
              {bi("원본", "Source")}: {mockupSourceLabel(source)} ({sourceRaster.width}×{sourceRaster.height})
            </span>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-fg">{bi("목업 종류", "Mockup")}</span>
              <div className="grid gap-1.5">
                {MOCKUP_PRESETS.map((preset) => {
                  const active = preset.id === presetId;
                  return (
                    <button
                      key={preset.id}
                      ref={active ? firstControlRef : undefined}
                      type="button"
                      data-testid={`mockup-preset-${preset.id}`}
                      onClick={() => setPresetId(preset.id)}
                      className={`min-h-11 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                        active ? "border-accent bg-accent/10 text-accent font-semibold" : "border-line bg-panel text-fg-2 hover:bg-raised"
                      }`}
                    >
                      <span className="block">{bi(preset.labelKo, preset.labelEn)}</span>
                      <span className="block text-[11px] opacity-80">{bi(preset.captionKo, preset.captionEn)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised">
              {bi("다른 컷 이미지 불러오기", "Use another image")}
              <input type="file" accept="image/*" onChange={handleUploadSource} className="sr-only" />
            </label>

            <button
              type="button"
              data-testid="mockup-download-png-btn"
              disabled={downloading}
              onClick={() => void handleDownloadPng()}
              className="min-h-11 w-full rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-accent disabled:opacity-50"
            >
              {downloading ? bi("목업 PNG 만드는 중...", "Making mockup PNG...") : bi(`${activePreset.labelKo} PNG 저장`, `Save ${activeLabel} PNG`)}
            </button>

            {downloadMessage ? (
              <p role="status" data-testid="mockup-download-status" className="text-xs font-medium text-good">
                {downloadMessage}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
