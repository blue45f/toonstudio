import { Box, Check, Copy, FileText, Image as ImageIcon, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type UniversalDropKind = "image" | "model-3d" | "script";

interface DropOverlaySummary {
  readonly kinds: readonly UniversalDropKind[];
  readonly unsupported: boolean;
  readonly sampleName: string | null;
}

interface ScriptReceiptState {
  readonly fileName: string;
  readonly lineCount: number;
  readonly text: string;
  readonly copied: "idle" | "done" | "failed";
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);
const MODEL_3D_EXTENSIONS = new Set(["glb", "gltf", "obj", "vrm"]);
const SCRIPT_EXTENSIONS = new Set(["txt", "md"]);
const MAX_SCRIPT_READ_BYTES = 512 * 1024;
const FORWARDED_DROP_EVENTS = new WeakSet<Event>();

function extensionOf(name: string): string | null {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf(".");
  if (dot <= 0 || dot === trimmed.length - 1) return null;
  return trimmed.slice(dot + 1).toLowerCase();
}

function classifyByExtension(name: string): UniversalDropKind | null {
  const ext = extensionOf(name);
  if (!ext) return null;
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (MODEL_3D_EXTENSIONS.has(ext)) return "model-3d";
  if (SCRIPT_EXTENSIONS.has(ext)) return "script";
  return null;
}

function classifyByMime(
  mime: string,
  options: { readonly allowPlainTextScript?: boolean } = {},
): UniversalDropKind | null {
  const normalized = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!normalized) return null;
  if (normalized === "image/png" || normalized === "image/jpeg" || normalized === "image/webp") {
    return "image";
  }
  if (normalized === "model/gltf-binary" || normalized === "model/gltf+json" || normalized === "model/obj" || normalized === "model/vrm") {
    return "model-3d";
  }
  if (normalized === "text/markdown") {
    return "script";
  }
  if (normalized === "text/plain") {
    return options.allowPlainTextScript === false ? null : "script";
  }
  return null;
}

function classifyDroppedFile(file: Pick<File, "name" | "type">): UniversalDropKind | null {
  const byExt = classifyByExtension(file.name);
  if (byExt) return byExt;
  const ext = extensionOf(file.name);
  // .obj·.gpl·.csv처럼 명시적 확장자가 있으면 text/plain MIME이어도 대본 파일로 가로채지 않는다.
  return classifyByMime(file.type, {
    allowPlainTextScript: ext === null || SCRIPT_EXTENSIONS.has(ext),
  });
}

function transferHasFiles(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  if (dataTransfer.files && dataTransfer.files.length > 0) return true;
  if (dataTransfer.types && Array.from(dataTransfer.types).includes("Files")) return true;
  if (dataTransfer.items) {
    for (let index = 0; index < dataTransfer.items.length; index += 1) {
      if (dataTransfer.items[index]?.kind === "file") return true;
    }
  }
  return false;
}

function inspectDataTransfer(dataTransfer: DataTransfer | null): DropOverlaySummary | null {
  if (!transferHasFiles(dataTransfer) || !dataTransfer) return null;
  const detected = new Set<UniversalDropKind>();
  let sampleName: string | null = null;

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    for (const file of Array.from(dataTransfer.files)) {
      if (!sampleName && file.name.trim()) sampleName = file.name.trim();
      const kind = classifyDroppedFile(file);
      if (kind) detected.add(kind);
    }
    return {
      kinds: Array.from(detected),
      unsupported: detected.size === 0,
      sampleName,
    };
  }

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let index = 0; index < dataTransfer.items.length; index += 1) {
      const item = dataTransfer.items[index];
      if (!item || item.kind !== "file") continue;
      // dragover 단계에서는 파일명이 없어 text/plain(.obj·.gpl·.txt)을 대본으로 단정하지 않는다.
      const kind = classifyByMime(item.type, { allowPlainTextScript: false });
      if (kind) detected.add(kind);
    }
  }

  return {
    kinds: Array.from(detected),
    unsupported: false,
    sampleName: null,
  };
}

function forwardDropToCanvasViewport(files: readonly File[]): boolean {
  if (typeof document === "undefined" || files.length === 0) return false;
  const viewport = document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
  if (!viewport) return false;
  if (typeof DataTransfer !== "function" || typeof DragEvent !== "function") return false;
  try {
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    const forwarded = new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
    });
    FORWARDED_DROP_EVENTS.add(forwarded);
    viewport.dispatchEvent(forwarded);
    return true;
  } catch {
    return false;
  }
}

/**
 * 캔버스 전역에 파일 드래그 오버 시 확장자(png/jpg/webp 이미지 · glb/gltf/vrm 3D · txt/md 대본)를
 * 자동 판별해 1줄 배치 안내를 띄우고, 드롭 시 기존 캔버스 가져오기 경로로 전달한다.
 */
export function StudioUniversalDropZone() {
  const bt = useBilingual("studio.universalDrop");
  const dragDepthRef = useRef(0);
  const [overlay, setOverlay] = useState<DropOverlaySummary | null>(null);
  const [scriptReceipt, setScriptReceipt] = useState<ScriptReceiptState | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const clearOverlay = useCallback(() => {
    dragDepthRef.current = 0;
    setOverlay(null);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return undefined;

    const hasStudioSurface = () =>
      Boolean(document.querySelector('[data-studio-canvas-viewport], [data-studio-editor="true"]'));

    const isCanvasViewportTarget = (target: EventTarget | null): boolean =>
      target instanceof Element && Boolean(target.closest("[data-studio-canvas-viewport]"));

    const isScriptOnlySummary = (summary: DropOverlaySummary): boolean =>
      summary.kinds.length === 1 && summary.kinds[0] === "script";

    const deliverScriptFile = (scriptFile: File) => {
      if (scriptFile.size > MAX_SCRIPT_READ_BYTES) {
        setStatusNotice(
          bt(
            "대본 파일은 512KB 이하만 바로 열 수 있어요.",
            "Script files up to 512 KB can be opened directly.",
          ),
        );
        return;
      }
      const readText = typeof scriptFile.text === "function"
        ? scriptFile.text()
        : Promise.resolve("");
      void readText
        .then((text) => {
          const lineCount = text.length === 0 ? 0 : text.split(/\r\n|\r|\n/u).length;
          setScriptReceipt({
            fileName: scriptFile.name,
            lineCount,
            text,
            copied: "idle",
          });
        })
        .catch(() => {
          setStatusNotice(
            bt(
              "대본 파일을 읽지 못했어요. UTF-8 형식인지 확인해 주세요.",
              "Could not read the script file. Check that it is UTF-8.",
            ),
          );
        });
    };

    const onCaptureScriptDragOver = (event: DragEvent) => {
      if (FORWARDED_DROP_EVENTS.has(event) || !isCanvasViewportTarget(event.target)) return;
      if (!event.dataTransfer?.files || event.dataTransfer.files.length === 0) return;
      const summary = inspectDataTransfer(event.dataTransfer);
      if (!summary || !isScriptOnlySummary(summary)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setOverlay(summary);
    };

    const onCaptureScriptDrop = (event: DragEvent) => {
      if (FORWARDED_DROP_EVENTS.has(event) || !isCanvasViewportTarget(event.target)) return;
      const summary = inspectDataTransfer(event.dataTransfer);
      if (!summary || !isScriptOnlySummary(summary)) return;
      const scriptFile = event.dataTransfer?.files?.[0];
      if (!scriptFile) return;
      event.preventDefault();
      event.stopPropagation();
      clearOverlay();
      setStatusNotice(null);
      deliverScriptFile(scriptFile);
    };

    const onDragEnter = (event: DragEvent) => {
      if (FORWARDED_DROP_EVENTS.has(event) || !hasStudioSurface()) return;
      const summary = inspectDataTransfer(event.dataTransfer);
      if (!summary) return;
      dragDepthRef.current += 1;
      setOverlay(summary);
    };

    const onDragOver = (event: DragEvent) => {
      if (FORWARDED_DROP_EVENTS.has(event) || !hasStudioSurface()) return;
      const summary = inspectDataTransfer(event.dataTransfer);
      if (!summary) return;
      setOverlay(summary);
      if (!event.defaultPrevented && !summary.unsupported) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      }
    };

    const onDragLeave = (event: DragEvent) => {
      if (FORWARDED_DROP_EVENTS.has(event)) return;
      if (!transferHasFiles(event.dataTransfer) && dragDepthRef.current === 0) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0 || event.relatedTarget === null) {
        clearOverlay();
      }
    };

    const onDrop = (event: DragEvent) => {
      if (FORWARDED_DROP_EVENTS.has(event)) return;
      const wasActive = hasStudioSurface();
      const summary = inspectDataTransfer(event.dataTransfer);
      clearOverlay();
      if (!wasActive || !summary) return;
      // 기존 캔버스(onWrapDrop)나 패널 드롭존이 이미 처리한 드롭은 중복 실행하지 않는다.
      if (event.defaultPrevented) return;

      const droppedFiles = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
      if (droppedFiles.length === 0) return;

      const canvasFiles = droppedFiles.filter((file) => {
        const kind = classifyDroppedFile(file);
        return kind === "image" || kind === "model-3d";
      });
      const scriptFile = droppedFiles.find((file) => {
        const kind = classifyDroppedFile(file);
        return kind === "script";
      });

      if (canvasFiles.length === 0 && !scriptFile) {
        setStatusNotice(
          bt(
            "지원 형식: PNG · JPG · WEBP · GLB · GLTF · OBJ · VRM · TXT · MD",
            "Supported formats: PNG · JPG · WEBP · GLB · GLTF · OBJ · VRM · TXT · MD",
          ),
        );
        return;
      }

      event.preventDefault();
      setStatusNotice(null);

      if (canvasFiles.length > 0) {
        const delivered = forwardDropToCanvasViewport(canvasFiles);
        if (!delivered) {
          const names = canvasFiles.map((file) => file.name).join(", ");
          setStatusNotice(
            bt(
              `캔버스에 놓을 준비를 마쳤어요: ${names}`,
              `Ready for canvas import: ${names}`,
            ),
          );
        }
      }

      if (scriptFile) {
        deliverScriptFile(scriptFile);
      }
    };

    window.addEventListener("dragover", onCaptureScriptDragOver, true);
    window.addEventListener("drop", onCaptureScriptDrop, true);
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragend", clearOverlay);
    window.addEventListener("blur", clearOverlay);

    return () => {
      window.removeEventListener("dragover", onCaptureScriptDragOver, true);
      window.removeEventListener("drop", onCaptureScriptDrop, true);
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragend", clearOverlay);
      window.removeEventListener("blur", clearOverlay);
    };
  }, [bt, clearOverlay]);

  const handleCopyScript = useCallback(() => {
    if (!scriptReceipt) return;
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setScriptReceipt((prev) => (prev ? { ...prev, copied: "failed" } : null));
      return;
    }
    void navigator.clipboard
      .writeText(scriptReceipt.text)
      .then(() => {
        setScriptReceipt((prev) => (prev ? { ...prev, copied: "done" } : null));
      })
      .catch(() => {
        setScriptReceipt((prev) => (prev ? { ...prev, copied: "failed" } : null));
      });
  }, [scriptReceipt]);

  const handleInsertTextSlot = useCallback(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent("studio-companion-add-text"));
    setScriptReceipt(null);
  }, []);

  if (!overlay && !scriptReceipt && !statusNotice) return null;

  const renderOverlayIcon = () => {
    if (!overlay || overlay.unsupported) return <Upload size={16} aria-hidden="true" />;
    if (overlay.kinds.length === 1) {
      if (overlay.kinds[0] === "image") return <ImageIcon size={16} aria-hidden="true" />;
      if (overlay.kinds[0] === "model-3d") return <Box size={16} aria-hidden="true" />;
      return <FileText size={16} aria-hidden="true" />;
    }
    return <Upload size={16} aria-hidden="true" />;
  };

  const describeOverlay = (): string => {
    if (!overlay) return "";
    if (overlay.unsupported) {
      return bt(
        "지원 형식: PNG · JPG · WEBP · GLB · GLTF · OBJ · VRM · TXT · MD",
        "Supported formats: PNG · JPG · WEBP · GLB · GLTF · OBJ · VRM · TXT · MD",
      );
    }
    if (overlay.kinds.length === 1) {
      const only = overlay.kinds[0];
      if (only === "image") {
        return overlay.sampleName
          ? bt(`이미지 놓기 · ${overlay.sampleName} 캔버스에 배치`, `Drop image · Place ${overlay.sampleName} on canvas`)
          : bt("이미지 놓기 · 캔버스에 바로 배치 (PNG · JPG · WEBP)", "Drop image · Place on canvas (PNG · JPG · WEBP)");
      }
      if (only === "model-3d") {
        return overlay.sampleName
          ? bt(`3D 모델 놓기 · ${overlay.sampleName} 불러오기`, `Drop 3D model · Import ${overlay.sampleName}`)
          : bt("3D 모델 놓기 · 무대에 바로 불러오기 (GLB · GLTF · OBJ · VRM)", "Drop 3D model · Import into stage (GLB · GLTF · OBJ · VRM)");
      }
      return overlay.sampleName
        ? bt(`대본 놓기 · ${overlay.sampleName} 내용 확인`, `Drop script · Open ${overlay.sampleName}`)
        : bt("대본 놓기 · 내용 확인 및 복사 (TXT · MD)", "Drop script · Preview and copy (TXT · MD)");
    }
    if (overlay.kinds.length > 1) {
      const labels = overlay.kinds.map((kind) => {
        if (kind === "image") return bt("이미지", "Image");
        if (kind === "model-3d") return bt("3D 모델", "3D model");
        return bt("대본", "Script");
      });
      return bt(
        `${labels.join(" · ")} 놓기 · 형식에 맞춰 자동 배치`,
        `Drop ${labels.join(" · ")} · Route automatically by type`,
      );
    }
    return bt(
      "이미지(PNG·JPG·WEBP) · 3D(GLB·GLTF·OBJ·VRM) · 대본(TXT·MD) 파일을 놓아 배치",
      "Drop image (PNG·JPG·WEBP), 3D (GLB·GLTF·OBJ·VRM), or script (TXT·MD) files",
    );
  };

  return (
    <>
      {overlay ? (
        <div
          role="status"
          aria-live="polite"
          data-studio-universal-drop-overlay="true"
          data-studio-universal-drop-kind={
            overlay.unsupported ? "unsupported" : overlay.kinds.join(",") || "unknown"
          }
          className="pointer-events-none fixed inset-x-4 bottom-20 z-[80] flex justify-center lg:bottom-24 print:hidden"
        >
          <p
            className={cn(
              "inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border px-4",
              "bg-panel text-xs font-semibold text-fg shadow-[var(--elevation-2)]",
              "truncate [word-break:keep-all]",
              overlay.unsupported ? "border-warn text-warn" : "border-accent text-fg",
            )}
          >
            {renderOverlayIcon()}
            <span className="truncate">{describeOverlay()}</span>
          </p>
        </div>
      ) : null}

      {scriptReceipt ? (
        <div
          role="status"
          aria-live="polite"
          data-studio-universal-drop-script-receipt="true"
          className="fixed inset-x-4 bottom-20 z-[82] flex justify-center lg:bottom-24 print:hidden"
        >
          <div className="flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs text-fg shadow-[var(--elevation-2)]">
            <FileText size={15} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate font-semibold [word-break:keep-all] tabular-nums">
              {bt(
                `${scriptReceipt.fileName} (${scriptReceipt.lineCount}줄)`,
                `${scriptReceipt.fileName} (${scriptReceipt.lineCount} lines)`,
              )}
            </span>
            <button
              type="button"
              onClick={handleCopyScript}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold",
                "text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              )}
            >
              {scriptReceipt.copied === "done" ? (
                <Check size={14} className="text-good" aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              <span>
                {scriptReceipt.copied === "done"
                  ? bt("복사됨", "Copied")
                  : scriptReceipt.copied === "failed"
                    ? bt("복사 실패", "Copy failed")
                    : bt("대본 복사", "Copy script")}
              </span>
            </button>
            <button
              type="button"
              onClick={handleInsertTextSlot}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent",
                "hover:bg-accent/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              )}
            >
              {bt("글자 칸 추가", "Add text box")}
            </button>
            <button
              type="button"
              aria-label={bt("닫기", "Close")}
              onClick={() => setScriptReceipt(null)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {statusNotice ? (
        <div
          role="status"
          aria-live="polite"
          data-studio-universal-drop-notice="true"
          className="fixed inset-x-4 bottom-20 z-[81] flex justify-center lg:bottom-24 print:hidden"
        >
          <div className="flex max-w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 py-1 text-xs font-medium text-fg shadow-[var(--elevation-2)] [word-break:keep-all]">
            <span className="truncate">{statusNotice}</span>
            <button
              type="button"
              aria-label={bt("닫기", "Close")}
              onClick={() => setStatusNotice(null)}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
