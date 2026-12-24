import { useEffect, useId, useRef, useState } from "react";
import { translateNow, useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "../studio-brush-canvas-status-i18n";
import { createPortal } from "react-dom";
import { countVisibleStudioDrafts } from "../export/studio-draft-export";
import { downloadBlob } from "../export/studio-export";
import { useStudioDraftExportChoice } from "../export/use-studio-draft-export";
import { studioPageToCrdtPage } from "../live/studio-crdt-page-payload";
import { useStudioModalSheet } from "../workspace/useStudioModalSheet";
import { importStudioColorProofProfile, loadStudioColorProofProfile, transformStudioColorProofPixels, type StudioRgbIccTransform } from "./studio-rgb-icc-transform";
import {
  COLOR_VISION_SOFTPROOF_MODES,
  softProofRgbaForColorVision,
  type ColorVisionDeficiencyType,
} from "./oklch-colorblind-softproof";
import { encodeStudioColorProofPng } from "./studio-color-proof-png";
import type { StudioColorProofHost } from "./StudioColorProofContext";
import type { PageState } from "../project/page-state";

const CONTROL = "min-h-11 rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
type Preview = Awaited<ReturnType<typeof transformStudioColorProofPixels>> & { width: number; height: number; source: PageState; original: Uint8ClampedArray; transform: StudioRgbIccTransform };
function PixelPreview({ pixels, width, height }: { pixels: Uint8ClampedArray; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext("2d", { colorSpace: "srgb" });
    if (!context) return;
    context.putImageData(new ImageData(Uint8ClampedArray.from(pixels), width, height), 0, 0);
  }, [pixels, width, height]);
  return <canvas ref={ref} width={width} height={height} role="img" aria-label="선택한 ICC 프로필의 소프트 프루프" className="max-h-[45dvh] max-w-full object-contain" style={{ background: "repeating-conic-gradient(#ddd 0% 25%, #fff 0% 50%) 50% / 16px 16px" }} />;
}

export default function StudioColorProofDialog({ host, onClose }: { host: StudioColorProofHost; onClose: () => void }) {
  const t = useT();
  const bt = useBilingual("studio.draftExport");
  const drafts = countVisibleStudioDrafts([host.page]);
  const leavesDraftsOut = useStudioDraftExportChoice() === "exclude";
  const [authorized, setAuthorized] = useState(false);
  const [transform, setTransform] = useState<StudioRgbIccTransform | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [view, setView] = useState<"original" | "proof" | "gamut" | ColorVisionDeficiencyType>("proof");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hostRef = useRef(host); hostRef.current = host;
  const formRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.body);
  const titleId = useId();
  const dismiss = () => { abortRef.current?.abort(); onClose(); };
  useStudioModalSheet({ activeKey: `color-proof:${host.page.id}`, dialogRef: formRef, rootRef: bodyRef, onDismiss: dismiss });
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    let current = true; setTransform(null); setPreview(null);
    if (host.page.colorProof) void loadStudioColorProofProfile(host.page.colorProof).then(value => {
      if (current) { setTransform(value); setError(null); }
    }, cause => { if (current) setError(cause instanceof Error ? cause.message : translateNow("studio.brushCanvasStatus.color.proofProfileReadFailed", "ICC 프로필을 읽지 못했어요.")); });
    return () => { current = false; abortRef.current?.abort(); };
  }, [host.page.colorProof]);

  async function operation(action: (signal: AbortSignal) => Promise<void>) {
    if (abortRef.current) return;
    const controller = new AbortController(); abortRef.current = controller; setBusy(true); setError(null);
    try { await action(controller.signal); }
    catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("studio.brushCanvasStatus.color.proofOperationFailed", "ICC 작업에 실패했어요.")); }
    finally { if (abortRef.current === controller) { abortRef.current = null; setBusy(false); } }
  }
  async function importFile(file: File) {
    await operation(async signal => {
      if (file.size > 4096) throw new Error("현재 페이지 설정은 원본 4KiB 이하 RGB ICC 파일을 지원해요. 파일을 축소하지 않았어요.");
      const source = hostRef.current.getCurrentPage();
      if (!source || hostRef.current.disabled) throw new Error(t("studio.brushCanvasStatus.color.proofSettingsChangeUnavailableIcc", "현재 문서에서 ICC 설정을 변경할 수 없어요."));
      const admitted = await importStudioColorProofProfile(new Uint8Array(await file.arrayBuffer()), file.name, authorized);
      signal.throwIfAborted();
      studioPageToCrdtPage({ ...source, colorProof: admitted.document });
      if (!hostRef.current.commitProfile(source, admitted.document)) throw new Error("문서가 바뀌어 ICC 설정을 적용하지 않았어요. 다시 선택해 주세요.");
      setTransform(admitted.transform); setPreview(null);
    });
  }
  async function preparePreview() {
    await operation(async signal => {
      const source = hostRef.current.getCurrentPage();
      if (!source?.colorProof) throw new Error("먼저 ICC 프로필을 선택해 주세요.");
      const currentTransform = await loadStudioColorProofProfile(source.colorProof); signal.throwIfAborted();
      const canvases = await hostRef.current.capture(); signal.throwIfAborted();
      if (hostRef.current.getCurrentPage() !== source) throw new Error("캡처 중 원고가 바뀌었어요. 최신 페이지를 다시 확인해 주세요.");
      const canvas = canvases[0]; if (!canvas || canvases.length !== 1) throw new Error(t("studio.brushCanvasStatus.color.proofCaptureFailed", "현재 페이지의 캡처를 만들지 못했어요."));
      if (canvas.width * canvas.height > 16_777_216) throw new Error("ICC 미리보기·출력은 최대 16메가픽셀이에요. 내보내기 배율을 줄여 주세요.");
      const context = canvas.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
      if (!context) throw new Error(t("studio.brushCanvasStatus.color.proofCaptureReadFailed", "sRGB 캡처를 읽을 수 없어요."));
      const original = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const converted = await transformStudioColorProofPixels(original, currentTransform, signal);
      if (hostRef.current.getCurrentPage() !== source) throw new Error("계산 중 원고가 바뀌었어요. 최신 페이지를 다시 확인해 주세요.");
      signal.throwIfAborted(); setPreview({ ...converted, original, width: canvas.width, height: canvas.height, source, transform: currentTransform });
    });
  }
  const stale = preview !== null && preview.source !== host.page;
  const selected = /^#[a-f\d]{6}$/iu.test(host.color) && transform
    ? transform.convertRgb([1, 3, 5].map(index => Number.parseInt(host.color.slice(index, index + 2), 16))) : null;
  if (typeof document === "undefined") return null;
  return createPortal(<div className="fixed inset-0 z-[180] flex items-center justify-center bg-scrim/45 p-2 sm:p-4" data-studio-color-proof="true">
    <div ref={formRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-studio-shortcut-boundary="true" className="max-h-[calc(100dvh-1rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-line bg-card p-4 text-fg shadow-2xl">
      <h2 id={titleId} className="text-lg font-semibold">ICC 색상 확인·출력</h2>
      <p className="mt-2 text-sm text-fg-2 [word-break:keep-all]">원고는 sRGB로 유지하고, 고른 색상 프로필에서 색이 어떻게 보이는지 미리 본 뒤 프로필 정보가 담긴 RGB PNG로 내보내요.</p>
      <details className="mt-2 rounded-lg border border-line/70 bg-panel/60 px-3 py-2 text-xs text-fg-3">
        <summary className="cursor-pointer font-medium text-fg-2 select-none">지원 파일 크기와 출력 제한 자세히</summary>
        <p className="mt-1.5 leading-relaxed [word-break:keep-all]">4KiB 이하 표준 RGB 프로필(.icc/.icm)과 최대 16메가픽셀 원고를 지원해요. CMYK 인쇄용 LUT·잉크량 제어·HDR 출력은 지원하지 않으며, 일반 이미지 다운로드는 기존처럼 sRGB로 저장돼요.</p>
      </details>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} />이 ICC 파일을 변환과 출력 파일에 포함할 권한이 있어요.</label>
      <label className="block text-sm">ICC 프로필 선택<input type="file" accept=".icc,.icm,application/vnd.iccprofile" className={`${CONTROL} mt-1 w-full`} disabled={busy || host.disabled || !authorized} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} /></label>
      {host.page.colorProof ? <div className="mt-2 flex flex-wrap items-center gap-2 text-sm"><span>{host.page.colorProof.profile.name} · {transform?.profile.description || t("studio.brushCanvasStatus.color.proofProfileChecking", "프로필 확인 중")}</span><button className={CONTROL} type="button" disabled={busy || host.disabled} onClick={() => { if (!host.commitProfile(host.page, undefined)) setError(t("studio.brushCanvasStatus.color.proofSettingsChangeUnavailable", "현재 문서의 설정을 변경할 수 없어요.")); }}>프로필 해제</button></div> : null}
      {selected ? (
        <p className="mt-2 flex items-center gap-2 rounded-lg border border-line/70 bg-panel/60 px-2.5 py-1.5 text-sm [word-break:keep-all]" role="status">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
            {selected.outOfGamut ? (
              <>
                <path d="M8 2 L14.5 13.5 H1.5 Z" className="fill-warn/20 stroke-warn" strokeWidth="1.4" strokeLinejoin="round" />
                <path d="M8 6.2 V9.4 M8 11.4 V11.7" className="stroke-warn" strokeWidth="1.5" strokeLinecap="round" />
              </>
            ) : (
              <circle cx="8" cy="8" r="5.5" className="fill-good/20 stroke-good" strokeWidth="1.4" />
            )}
          </svg>
          <span>
            현재 선택 색 {host.color}: {selected.outOfGamut ? "프로필 표현 범위(색역) 밖이라 가장 가까운 색으로 자동 조정돼요." : "프로필 표현 범위 안에서 그대로 재현돼요."}
          </span>
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={CONTROL} disabled={busy || !transform} onClick={() => void preparePreview()}>현재 페이지로 소프트 프루프</button>
        {preview ? <label className="text-sm">비교<select className={`${CONTROL} ml-2`} value={view} onChange={event => setView(event.target.value as typeof view)}><option value="original">sRGB 원본</option><option value="proof">ICC 소프트 프루프</option><option value="gamut">표현 범위 벗어난 색 강조 (자홍)</option>{COLOR_VISION_SOFTPROOF_MODES.filter(mode => mode.id !== "none").map(mode => <option key={mode.id} value={mode.id}>{mode.labelKo}</option>)}</select></label> : null}</div>
      {preview ? (
        <div className="mt-3">
          <PixelPreview pixels={view === "original" ? preview.original : view === "proof" || view === "gamut" ? preview[view] : softProofRgbaForColorVision(preview.original, view)} width={preview.width} height={preview.height} />
          <p className="mt-2 flex items-center gap-1.5 text-sm tabular-nums">
            {preview.outOfGamutPixels > 0 ? (
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
                <path d="M8 2 L14.5 13.5 H1.5 Z" className="fill-warn/20 stroke-warn" strokeWidth="1.4" strokeLinejoin="round" />
                <path d="M8 6.2 V9.4 M8 11.4 V11.7" className="stroke-warn" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
            ) : null}
            <span>표현 범위 밖 {preview.outOfGamutPixels} / 전체 픽셀 {preview.visiblePixels} · 투명 영역 유지</span>
          </p>
        </div>
      ) : null}
      {stale ? <p role="status" className="mt-2 text-sm">원고가 변경됐어요. 소프트 프루프를 새로 만들어 주세요.</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-bad">{error}</p> : null}
      {busy ? <p role="status" className="mt-2 text-sm">색상 계산 중…</p> : null}
      {drafts > 0 ? (
        <p className="mt-2 text-sm text-fg-2 [word-break:keep-all]">
          {formatI18nTemplate(leavesDraftsOut
            ? bt("보이는 밑그림 {count}개는 고른 대로 빼고 보여 주고, 파일에도 담지 않아요.", "Visible drafts ({count}) are left out here and in the file, as you chose.")
            : bt("보이는 밑그림 {count}개도 파일에 담겨요. 내보내기 창에서 «밑그림 빼기»를 고르면 빠져요.", "Visible drafts ({count}) go into the file too. Choose “Leave out” in the export window to drop them."), { count: drafts })}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" className={CONTROL} disabled={busy || !preview || stale} onClick={() => void operation(async signal => {
        if (!preview || hostRef.current.getCurrentPage() !== preview.source) throw new Error("최신 페이지를 다시 확인해 주세요.");
        const blob = await encodeStudioColorProofPng({ rgba: preview.target, width: preview.width, height: preview.height, profileBytes: preview.transform.bytes, signal });
        signal.throwIfAborted(); if (hostRef.current.getCurrentPage() !== preview.source) throw new Error("출력 중 원고가 바뀌어 파일을 생성하지 않았어요.");
        downloadBlob(blob, "studio-icc-rgb.png");
      })}>ICC 포함 PNG 다운로드</button><button type="button" className={CONTROL} onClick={dismiss}>{busy ? "취소하고 닫기" : "닫기"}</button></div>
    </div>
  </div>, document.body);
}
