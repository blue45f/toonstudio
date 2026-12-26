/**
 * 쉬운 웹툰 제작실 컷 가독성 사전 점검 접이식 서랍.
 *
 * 기본 제어 예산을 해치지 않도록 `<details>`로 접어 두고,
 * ₩0 로컬 결정론 점검(얼굴·효과음 가림, 시선 흐름, 오탈자, 9:16 안전선)·
 * 클릭 가능한 리뷰 핀·원클릭 말풍선 자동 다듬기·선택적 Gemini 비전 점검(활성 컷 및 외부 이미지 업로드)을 제공한다.
 */

import { ArrowRight, CheckCircle2, ChevronDown, Crop, ImagePlus, MapPin, ShieldCheck, Wand2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useInRouterContext } from "react-router-dom";

import { useUserAi } from "@/shared/ai/user-ai-store";
import Link from "@/shared/navigation/router-link";

import type { EasyComicCharacter, EasyComicFormatId, EasyComicPanel } from "./easy-comic-catalog";
import {
  analyzeUploadedCutImageWithGemini, auditComicPanelReadability,
  computeCrop9x16Bounds,
  resolveGeminiFreeVisionAvailability, runGeminiFreeVisionReadabilityAudit,
  type EasyComicQaCanvasOverlay, type EasyComicQaPin, type EasyComicQaPinCategory,
  type EasyComicQaPinSeverity, type GeminiVisionReadabilityResult,
} from "./easy-comic-readability-qa";

export interface EasyComicReadabilityDrawerProps {
  readonly panel: EasyComicPanel;
  readonly panelIndex: number;
  readonly characters: readonly EasyComicCharacter[];
  readonly formatId: EasyComicFormatId;
  readonly onUpdateBubble: (patch: Partial<EasyComicPanel["bubble"]>) => void;
  readonly onAutoFixApplied?: (reasonKo: string) => void;
  readonly activePinId?: string | null;
  readonly onQaOverlayChange?: (overlay: EasyComicQaCanvasOverlay) => void;
}

interface KeyedVisionState { readonly panelKey: string; readonly result: GeminiVisionReadabilityResult }
interface NumberedPinItem { readonly pin: EasyComicQaPin; readonly index: number; readonly source: "local" | "gemini" }

const PIN_CATEGORY_LABEL: Readonly<Record<EasyComicQaPinCategory, string>> = {
  occlusion: "가림", "eye-flow": "시선 흐름", typo: "오탈자", "crop-9x16": "9:16 크롭", contrast: "대비",
};
const PIN_SEVERITY_LABEL: Readonly<Record<EasyComicQaPinSeverity, string>> = { error: "오류", warn: "주의", info: "참고" };

const ALLOWED_UPLOAD_IMAGE_TYPES = new Set(["image/png", "image/webp", "image/jpeg"]);
const UPLOAD_PREVIEW_MAX_SIDE = 1200;

function pinMarkerStyle(severity: EasyComicQaPinSeverity, active: boolean): string {
  if (active) return "border-fg bg-accent text-on-accent ring-2 ring-accent/50";
  if (severity === "error") return "border-bad bg-bad text-on-accent";
  if (severity === "warn") return "border-warn bg-canvas text-fg";
  return "border-line-strong bg-card text-fg";
}

async function rasterizeUploadedCutPreview(file: File): Promise<HTMLCanvasElement | null> {
  if (typeof document === "undefined") return null;
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    try {
      const naturalWidth = Math.max(1, bitmap.width);
      const naturalHeight = Math.max(1, bitmap.height);
      const scale = Math.min(1, UPLOAD_PREVIEW_MAX_SIDE / Math.max(naturalWidth, naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      bitmap.close();
    }
  }
  if (
    typeof navigator !== "undefined"
    && /\bjsdom\b/iu.test(navigator.userAgent)
    && typeof Image === "function"
    && typeof HTMLImageElement === "function"
    && (Image === HTMLImageElement || Image.prototype === HTMLImageElement.prototype)
  ) {
    return null;
  }
  if (typeof URL.createObjectURL !== "function" || typeof Image !== "function") return null;
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = objectUrl;
    if (typeof image.decode === "function") {
      await image.decode();
    } else {
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("image-load-failed"));
      });
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  const naturalWidth = Math.max(1, image.naturalWidth);
  const naturalHeight = Math.max(1, image.naturalHeight);
  const scale = Math.min(1, UPLOAD_PREVIEW_MAX_SIDE / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function EasyComicReadabilityDrawer({
  panel, panelIndex, characters, formatId, onUpdateBubble, onAutoFixApplied, activePinId, onQaOverlayChange,
}: EasyComicReadabilityDrawerProps) {
  const userAi = useUserAi();
  const inRouter = useInRouterContext();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastOverlaySignatureRef = useRef<string>("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [checkCrop9x16, setCheckCrop9x16] = useState(false);
  const [localSelectedPinId, setLocalSelectedPinId] = useState<string | null>(null);
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionState, setVisionState] = useState<KeyedVisionState | null>(null);

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadPreviewCanvas, setUploadPreviewCanvas] = useState<HTMLCanvasElement | null>(null);
  const uploadCrop = uploadPreviewCanvas
    ? computeCrop9x16Bounds(uploadPreviewCanvas.width, uploadPreviewCanvas.height)
    : null;
  const [uploadErrorKo, setUploadErrorKo] = useState<string | null>(null);
  const [uploadVisionLoading, setUploadVisionLoading] = useState(false);
  const [uploadVisionResult, setUploadVisionResult] = useState<GeminiVisionReadabilityResult | null>(null);
  const [selectedUploadPinId, setSelectedUploadPinId] = useState<string | null>(null);
  const uploadFileSeqRef = useRef(0);
  const uploadVisionSeqRef = useRef(0);

  const audit = useMemo(
    () => auditComicPanelReadability(panel, formatId, panelIndex + 1, { checkCrop9x16 }),
    [panel, formatId, panelIndex, checkCrop9x16],
  );
  const geminiAvailability = useMemo(
    () => resolveGeminiFreeVisionAvailability(userAi.configuration),
    [userAi.configuration],
  );

  const panelKey = [
    panel.id, formatId, panel.shotAngle, panel.sfxText, panel.bubble.text, panel.bubble.style,
    panel.bubble.speakerSlot, panel.bubble.offsetX, panel.bubble.offsetY, checkCrop9x16 ? "9x16" : "std",
    panel.cast.map((slot) => `${slot.characterId}:${slot.slot}:${slot.pose}`).join(","),
  ].join("|");

  const activeVisionResult = visionState?.panelKey === panelKey ? visionState.result : null;
  const combinedPins = useMemo<readonly NumberedPinItem[]>(() => {
    const localItems = audit.pins.map((pin, idx) => ({ pin, index: idx + 1, source: "local" as const }));
    const visionItems = (activeVisionResult?.pins ?? []).map((pin, idx) => ({
      pin, index: localItems.length + idx + 1, source: "gemini" as const,
    }));
    return [...localItems, ...visionItems];
  }, [audit.pins, activeVisionResult]);
  const rawCanvasPins = useMemo(() => combinedPins.map((item) => item.pin), [combinedPins]);

  useEffect(() => {
    if (activePinId !== undefined) setLocalSelectedPinId(activePinId);
  }, [activePinId]);

  const resolvedSelectedPinId = useMemo(
    () => (localSelectedPinId && rawCanvasPins.some((pin) => pin.id === localSelectedPinId) ? localSelectedPinId : rawCanvasPins[0]?.id ?? null),
    [localSelectedPinId, rawCanvasPins],
  );
  const selectedPinItem = useMemo(
    () => combinedPins.find((item) => item.pin.id === resolvedSelectedPinId) ?? null,
    [combinedPins, resolvedSelectedPinId],
  );

  useEffect(() => {
    if (!onQaOverlayChange) return;
    const projectedPins = drawerOpen ? rawCanvasPins : [];
    const projectedActiveId = drawerOpen ? resolvedSelectedPinId : null;
    const signature = `${drawerOpen ? 1 : 0}|${checkCrop9x16 ? 1 : 0}|${projectedActiveId ?? ""}|${projectedPins.map((p) => `${p.id}:${p.xPct}:${p.yPct}`).join(",")}`;
    if (lastOverlaySignatureRef.current === signature) return;
    lastOverlaySignatureRef.current = signature;
    onQaOverlayChange({ pins: projectedPins, activePinId: projectedActiveId, showCrop9x16Guide: checkCrop9x16 });
  }, [drawerOpen, rawCanvasPins, resolvedSelectedPinId, checkCrop9x16, onQaOverlayChange]);

  useEffect(() => {
    const target = uploadPreviewCanvasRef.current;
    if (!uploadPreviewCanvas || !target) return;
    target.width = uploadPreviewCanvas.width;
    target.height = uploadPreviewCanvas.height;
    const context = target.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(uploadPreviewCanvas, 0, 0);
  }, [uploadPreviewCanvas]);

  useEffect(() => () => {
    uploadFileSeqRef.current += 1;
    uploadVisionSeqRef.current += 1;
  }, []);

  const uploadPins = useMemo(() => uploadVisionResult?.pins ?? [], [uploadVisionResult]);
  const resolvedUploadPin = useMemo(
    () => uploadPins.find((pin) => pin.id === selectedUploadPinId) ?? uploadPins[0] ?? null,
    [uploadPins, selectedUploadPinId],
  );

  const handleApplyAutoFix = () => {
    onUpdateBubble({ offsetX: audit.autoFixPatch.offsetX, offsetY: audit.autoFixPatch.offsetY });
    onAutoFixApplied?.(audit.autoFixPatch.reasonKo);
  };

  const handleRunGeminiVision = async () => {
    setVisionLoading(true);
    try {
      const result = await runGeminiFreeVisionReadabilityAudit({
        panel, characters, formatId, panelNumber: panelIndex + 1, checkCrop9x16, configuration: userAi.configuration,
      });
      setVisionState({ panelKey, result });
      if (result.pins[0]) setLocalSelectedPinId(result.pins[0].id);
    } finally {
      setVisionLoading(false);
    }
  };

  const handleUploadFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    const fileSeq = ++uploadFileSeqRef.current;
    uploadVisionSeqRef.current += 1;
    if (!ALLOWED_UPLOAD_IMAGE_TYPES.has(file.type)) {
      setUploadedFile(null);
      setUploadPreviewCanvas(null);
      setUploadErrorKo("PNG, WebP, JPEG 래스터 이미지만 올릴 수 있어요.");
      setUploadVisionLoading(false);
      setUploadVisionResult(null);
      setSelectedUploadPinId(null);
      return;
    }
    setUploadErrorKo(null);
    setUploadedFile(file);
    setUploadPreviewCanvas(null);
    setUploadVisionLoading(false);
    setUploadVisionResult(null);
    setSelectedUploadPinId(null);
    void rasterizeUploadedCutPreview(file)
      .then((canvas) => {
        if (uploadFileSeqRef.current === fileSeq) setUploadPreviewCanvas(canvas);
      })
      .catch(() => {
        if (uploadFileSeqRef.current === fileSeq) setUploadPreviewCanvas(null);
      });
  };

  const handleRunUploadVision = async () => {
    if (!uploadedFile) return;
    const seq = ++uploadVisionSeqRef.current;
    setUploadVisionLoading(true);
    try {
      const result = await analyzeUploadedCutImageWithGemini({ file: uploadedFile, checkCrop9x16, configuration: userAi.configuration });
      if (uploadVisionSeqRef.current !== seq) return;
      setUploadVisionResult(result);
      setSelectedUploadPinId(result.pins[0]?.id ?? null);
    } finally {
      if (uploadVisionSeqRef.current === seq) setUploadVisionLoading(false);
    }
  };

  const handleClearUpload = () => {
    uploadFileSeqRef.current += 1;
    uploadVisionSeqRef.current += 1;
    setUploadedFile(null);
    setUploadPreviewCanvas(null);
    setUploadErrorKo(null);
    setUploadVisionLoading(false);
    setUploadVisionResult(null);
    setSelectedUploadPinId(null);
  };

  const aiSettingsLinkClass =
    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-accent transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]";

  return (
    <details
      data-testid="easy-comic-readability-drawer"
      onToggle={(event) => setDrawerOpen(event.currentTarget.open)}
      className="group/readability rounded-xl border border-line bg-card [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2 [word-break:keep-all]">
          <ShieldCheck size={15} aria-hidden="true" className="shrink-0 text-accent" />
          컷 가독성 사전 점검
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5">
          <span
            data-testid="easy-comic-readability-badge"
            className={`inline-flex min-h-7 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums [word-break:keep-all] ${
              audit.passed ? "border border-line bg-raised text-fg" : "bg-accent text-on-accent"
            }`}
          >
            {audit.passed ? "이슈 0건 · 통과" : `이슈 ${audit.issueCount}건`}
          </span>
          <ChevronDown size={15} aria-hidden="true" className="text-fg-2 transition-transform duration-150 group-open/readability:rotate-180 motion-reduce:transition-none" />
        </span>
      </summary>

      <div className="space-y-3 overflow-y-auto overscroll-contain border-t border-line p-3">
        <div className="flex flex-col gap-2">
          <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
            기본 가림·시선 흐름·오탈자·9:16 안전선은 <strong className="font-semibold text-fg">₩0 로컬 규칙</strong>으로 즉시 점검하며, Gemini 비전 심화는 본인 키를 연결했을 때만 실행돼요.
          </p>
          <button
            type="button"
            data-testid="easy-comic-readability-crop9x16-toggle"
            aria-pressed={checkCrop9x16}
            onClick={() => setCheckCrop9x16((prev) => !prev)}
            className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
              checkCrop9x16 ? "border-accent bg-accent/15 text-accent" : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Crop size={14} aria-hidden="true" className="shrink-0" />
              9:16 세로 크롭 안전선 점검 (실제 컷 비율)
            </span>
            <span className="shrink-0 rounded-full bg-card px-2 py-0.5 text-xs tabular-nums text-fg">
              {checkCrop9x16 ? (audit.crop9x16Safe ? "켜짐 · 안전" : "켜짐 · 이탈") : "꺼짐"}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-canvas p-2">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">얼굴 겹침</p>
            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
              {audit.hasFaceCollision ? `${audit.totalFaceOverlapAreaPx.toLocaleString("en-US")}px²` : "없음"}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">모바일 크기</p>
            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
              {audit.effectiveMobileFontPx.toFixed(1)}px · {audit.lineCount}줄
            </p>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">효과음 충돌</p>
            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
              {audit.hasSfxCollision ? `${audit.sfxOverlapAreaPx.toLocaleString("en-US")}px²` : "안전"}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">시선 점수</p>
            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-fg">
              {activeVisionResult?.eyeFlowScore ?? audit.eyeFlowScore}점
            </p>
          </div>
        </div>

        {combinedPins.length > 0 ? (
          <div className="space-y-1.5">
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-fg [word-break:keep-all]">
              <MapPin size={13} aria-hidden="true" className="text-accent" />
              리뷰 핀 ({combinedPins.length}개 · 클릭 시 캔버스 강조)
            </p>
            <div data-testid="easy-comic-readability-pin-list" className="space-y-1.5">
              {combinedPins.map(({ pin, index, source }) => {
                const isActive = pin.id === resolvedSelectedPinId;
                return (
                  <button
                    key={pin.id}
                    type="button"
                    data-testid={`easy-comic-readability-pin-${pin.id}`}
                    aria-pressed={isActive}
                    onClick={() => setLocalSelectedPinId(pin.id)}
                    className={`flex min-h-11 w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none ${
                      isActive ? "border-accent bg-accent/10 text-fg" : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:text-fg"
                    }`}
                  >
                    <span className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums ${pinMarkerStyle(pin.severity, isActive)}`}>
                      {index}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1">
                        <strong className="font-semibold text-fg [word-break:keep-all]">{pin.titleKo}</strong>
                        <span className="rounded bg-raised px-1.5 py-0.5 text-xs text-fg-2">{PIN_CATEGORY_LABEL[pin.category]}</span>
                        <span className="rounded bg-panel px-1.5 py-0.5 text-xs text-fg-3">{PIN_SEVERITY_LABEL[pin.severity]}</span>
                        <span className="rounded bg-panel px-1.5 py-0.5 text-xs text-fg-3">{source === "gemini" ? "Gemini 비전" : "로컬 ₩0"}</span>
                      </span>
                      <span className="mt-0.5 block leading-5 text-fg-2 [word-break:keep-all]">{pin.fixKo}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {selectedPinItem ? (
              <div data-testid="easy-comic-readability-active-pin-fix" className="rounded-lg border border-accent/40 bg-panel px-2.5 py-2 text-xs leading-5 text-fg [word-break:keep-all]">
                <strong className="font-semibold tabular-nums text-accent">
                  선택 핀 #{selectedPinItem.index} ({Math.round(selectedPinItem.pin.xPct)}%, {Math.round(selectedPinItem.pin.yPct)}%)
                </strong>
                {" · "}{selectedPinItem.pin.fixKo}
              </div>
            ) : null}
          </div>
        ) : null}

        {audit.issues.length > 0 ? (
          <ul data-testid="easy-comic-readability-issues" className="space-y-1.5">
            {audit.issues.map((issue) => (
              <li key={issue.code} className="rounded-lg border border-line bg-canvas px-2.5 py-2 text-xs">
                <strong className="block font-semibold text-fg [word-break:keep-all]">{issue.titleKo}</strong>
                <span className="mt-0.5 block leading-5 text-fg-2 [word-break:keep-all]">{issue.detailKo}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p data-testid="easy-comic-readability-passed" className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            <CheckCircle2 size={15} aria-hidden="true" className="shrink-0 text-accent" />
            얼굴·효과음 겹침과 모바일 세로 스크롤 가독성 기준을 모두 통과했어요.
          </p>
        )}

        <div className="space-y-1.5">
          <button
            type="button"
            data-testid="easy-comic-readability-autofix-btn"
            onClick={handleApplyAutoFix}
            disabled={!audit.autoFixPatch.changed}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-accent bg-accent px-3 py-2 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 disabled:cursor-not-allowed disabled:border-line disabled:bg-raised disabled:text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <Wand2 size={15} aria-hidden="true" />
            원클릭 말풍선 위치 자동 다듬기
          </button>
          <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">{audit.autoFixPatch.reasonKo}</p>
        </div>

        <div className="space-y-2 rounded-lg border border-line bg-panel p-2.5">
          <p data-testid="easy-comic-readability-ai-notice" className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {geminiAvailability.noticeKo}
          </p>
          {geminiAvailability.available ? (
            <button
              type="button"
              data-testid="easy-comic-readability-vision-btn"
              disabled={visionLoading}
              onClick={() => void handleRunGeminiVision()}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised disabled:cursor-wait disabled:bg-raised disabled:text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
            >
              {visionLoading ? "Gemini 무료 비전 점검 중…" : "Gemini 무료 비전 심화 점검 (gemini-2.5-flash)"}
            </button>
          ) : inRouter ? (
            <Link href="/studio/ai-lab" className={aiSettingsLinkClass}>
              AI 설정(/studio/ai-lab) 열기<ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : (
            <a href="/studio/ai-lab" className={aiSettingsLinkClass}>
              AI 설정(/studio/ai-lab) 열기<ArrowRight size={14} aria-hidden="true" />
            </a>
          )}

          {activeVisionResult ? (
            <div data-testid="easy-comic-readability-vision-result" className="space-y-1.5 rounded-lg border border-line bg-canvas p-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="font-semibold text-fg [word-break:keep-all]">{activeVisionResult.summaryKo}</p>
                {activeVisionResult.eyeFlowScore !== null || activeVisionResult.crop9x16Safe !== null ? (
                  <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-medium tabular-nums text-fg-2">
                    {[
                      activeVisionResult.eyeFlowScore !== null ? `시선 ${activeVisionResult.eyeFlowScore}점` : null,
                      activeVisionResult.crop9x16Safe !== null ? (activeVisionResult.crop9x16Safe ? "9:16 안전" : "9:16 주의") : null,
                    ].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </div>
              {activeVisionResult.suggestionsKo.length > 0 ? (
                <ul className="list-disc space-y-1 pl-4 text-fg-2">
                  {activeVisionResult.suggestionsKo.map((item, idx) => (
                    <li key={`${idx}-${item}`} className="[word-break:keep-all]">{item}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-2 border-t border-line pt-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/webp,image/jpeg"
              data-testid="easy-comic-readability-upload-input"
              aria-label="외부 컷 이미지 파일 선택"
              onChange={handleUploadFileChange}
              className="sr-only"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="easy-comic-readability-upload-btn"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
              >
                <ImagePlus size={14} aria-hidden="true" className="shrink-0" />
                외부 컷 이미지 올려서 점검 (PNG/WebP)
              </button>
              {uploadedFile ? (
                <button
                  type="button"
                  aria-label="업로드한 컷 이미지 지우기"
                  onClick={handleClearUpload}
                  className="inline-flex size-11 items-center justify-center rounded-lg border border-line bg-card text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {uploadErrorKo ? (
              <p
                role="alert"
                data-testid="easy-comic-readability-upload-error"
                className="text-xs font-medium text-bad [word-break:keep-all]"
              >
                {uploadErrorKo}
              </p>
            ) : null}

            {uploadedFile ? (
              <div data-testid="easy-comic-readability-upload-preview" className="space-y-2 rounded-lg border border-line bg-canvas p-2">
                <p className="truncate text-xs font-medium text-fg-2 [word-break:keep-all]">
                  업로드 파일: <strong className="text-fg">{uploadedFile.name}</strong>
                </p>
                <div
                  data-testid="easy-comic-upload-image-bounds"
                  style={uploadPreviewCanvas ? { width: `min(100%, ${240 * uploadPreviewCanvas.width / uploadPreviewCanvas.height}px)` } : undefined}
                  className={`relative mx-auto overflow-hidden rounded-lg bg-panel outline-1 -outline-offset-1 outline-line/50 ${uploadPreviewCanvas ? "" : "min-h-36 flex flex-wrap items-center justify-center"}`}
                >
                  {uploadPreviewCanvas ? (
                    <canvas
                      ref={uploadPreviewCanvasRef}
                      width={uploadPreviewCanvas.width}
                      height={uploadPreviewCanvas.height}
                      role="img"
                      aria-label={`업로드한 컷 미리보기 — ${uploadedFile.name}`}
                      className="block h-auto w-full"
                    />
                  ) : (
                    <div className="flex min-h-36 items-center justify-center px-3 text-center text-xs text-fg-3 [word-break:keep-all]">
                      {uploadedFile.name} (이미지 미리보기 없음)
                    </div>
                  )}
                  {checkCrop9x16 && uploadCrop && uploadPreviewCanvas ? (
                    <div
                      aria-hidden="true"
                      data-testid="easy-comic-upload-crop-guide"
                      style={{ left: `${uploadCrop.x / uploadPreviewCanvas.width * 100}%`, top: `${uploadCrop.y / uploadPreviewCanvas.height * 100}%`, width: `${uploadCrop.width / uploadPreviewCanvas.width * 100}%`, height: `${uploadCrop.height / uploadPreviewCanvas.height * 100}%` }}
                      className="pointer-events-none absolute border-2 border-dashed border-accent bg-accent/5"
                    />
                  ) : null}
                  {uploadPins.map((pin, idx) => {
                    const active = resolvedUploadPin?.id === pin.id;
                    return (
                      <button
                        key={pin.id}
                        type="button"
                        data-testid={`easy-comic-upload-pin-${pin.id}`}
                        aria-label={`업로드 컷 핀 ${idx + 1}: ${pin.titleKo}`}
                        aria-pressed={active}
                        onClick={() => setSelectedUploadPinId(pin.id)}
                        style={uploadPreviewCanvas ? { left: `${pin.xPct}%`, top: `${pin.yPct}%` } : undefined}
                        className={`flex size-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${uploadPreviewCanvas ? "absolute -translate-x-1/2 -translate-y-1/2" : ""}`}
                      >
                        <span className={`inline-flex size-6 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums shadow-sm ${pinMarkerStyle(pin.severity, active)}`}>
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  data-testid="easy-comic-readability-upload-vision-btn"
                  disabled={!geminiAvailability.available || uploadVisionLoading}
                  onClick={() => void handleRunUploadVision()}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-accent bg-accent px-3 py-2 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 disabled:cursor-not-allowed disabled:border-line disabled:bg-raised disabled:text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
                >
                  {uploadVisionLoading
                    ? "업로드 컷 비전 분석 중…"
                    : geminiAvailability.available
                      ? "업로드한 컷 Gemini 비전 점검"
                      : "Gemini 무료 키 연결 후 업로드 컷 점검 가능"}
                </button>
                {uploadVisionResult ? (
                  <div data-testid="easy-comic-readability-upload-result" className="space-y-1.5 rounded-lg border border-line bg-panel p-2 text-xs">
                    <p className="font-semibold text-fg [word-break:keep-all]">{uploadVisionResult.summaryKo}</p>
                    {resolvedUploadPin ? (
                      <p data-testid="easy-comic-upload-active-pin-fix" className="leading-5 text-fg-2 [word-break:keep-all]">
                        <strong className="font-semibold text-accent">{resolvedUploadPin.titleKo}</strong>{" · "}{resolvedUploadPin.fixKo}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </details>
  );
}
