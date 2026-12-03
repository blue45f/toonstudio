import type { StudioVirtualStageKind } from "./office2d/studio-virtual-space-stage-mode";

const READY_CANVAS = {
  office2d: '[data-office2d-stage="ready"] > canvas.studio-office2d__canvas',
  legacy: '.studio-vspace-phaser-canvas[data-studio-engine-status="ready"] canvas',
} satisfies Record<StudioVirtualStageKind, string>;

export interface StudioVirtualPhotoCapture {
  readonly filename: string;
  readonly bytes: number;
}

function photoFilename(now: number): string {
  const stamp = new Date(now).toISOString().replace(/[:.]/gu, "-");
  return `toonstudio-virtual-studio-${stamp}.png`;
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("photo-encoding-failed"));
      }, "image/png");
    } catch (error) {
      reject(error instanceof Error ? error : new Error("photo-encoding-failed"));
    }
  });
}

export async function captureStudioVirtualPhoto(
  stage: HTMLElement,
  kind: StudioVirtualStageKind,
  isCurrent: () => boolean,
  now = Date.now(),
): Promise<StudioVirtualPhotoCapture> {
  const selector = READY_CANVAS[kind];
  const canvas = stage.querySelector<HTMLCanvasElement>(selector);
  if (!stage.isConnected || !isCurrent() || !canvas || canvas.width < 1 || canvas.height < 1) {
    throw new Error("photo-canvas-unavailable");
  }
  const blob = await canvasBlob(canvas);
  if (!stage.isConnected || !isCurrent() || stage.querySelector(selector) !== canvas) {
    throw new Error("photo-stage-changed");
  }
  const filename = photoFilename(now);
  const url = URL.createObjectURL(blob);
  try {
    const anchor = stage.ownerDocument.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    anchor.style.display = "none";
    stage.ownerDocument.body.append(anchor);
    try { anchor.click(); }
    finally { anchor.remove(); }
  } finally {
    URL.revokeObjectURL(url);
  }
  return Object.freeze({ filename, bytes: blob.size });
}
