import { z } from "zod";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import type { GeneratedVideoProviderJob } from "../generative/generated-video-provider";

const event = "studio-comic-take-changed";
const keeperKeyPattern = /^studio-comic-take:v1:[a-f0-9]{64}$/u;
const jobId = z.uuid();

/** 기기 표시 설정에는 원본별 작업 ID만 남긴다. 영상과 작업 원장은 기존 SQLite·OPFS에서 관리한다. */
export function keeperKey(job: GeneratedVideoProviderJob) {
  if (job.state !== "completed" || !job.artifact || !job.sourceImage) return "";
  const group = JSON.stringify([job.scope, job.sourceImage.hash]);
  return "studio-comic-take:v1:" + sha256HexPortable(new TextEncoder().encode(group));
}

export function subscribeKeeper(refresh: () => void) {
  window.addEventListener(event, refresh);
  window.addEventListener("storage", refresh);
  return () => {
    window.removeEventListener(event, refresh);
    window.removeEventListener("storage", refresh);
  };
}

export function readKeeper(key: string) {
  try { return keeperKeyPattern.test(key) ? window.localStorage.getItem(key) : null; }
  catch { return null; }
}

export function changeKeeper(key: string, previous: string | null, next: string | null) {
  try {
    if (!keeperKeyPattern.test(key) || (next !== null && !jobId.safeParse(next).success)) return false;
    if (window.localStorage.getItem(key) !== previous) return false;
    if (next !== null) window.localStorage.setItem(key, next);
    else window.localStorage.removeItem(key);
    return window.localStorage.getItem(key) === next;
  } catch { return false; }
  finally { window.dispatchEvent(new Event(event)); }
}

export function shareableVideo(blob: Blob) {
  try {
    if (blob.type !== "video/mp4" && blob.type !== "video/webm") return null;
    const file = new File([blob], blob.type === "video/mp4" ? "comic-panel.mp4" : "comic-panel.webm", { type: blob.type });
    return typeof navigator.share === "function" && navigator.canShare?.({ files: [file] }) ? file : null;
  } catch { return null; }
}
