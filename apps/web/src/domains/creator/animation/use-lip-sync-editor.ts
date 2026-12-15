import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { decodeStoryImage, readStoryImageFile } from "../planning/story-beats/story-image-raster";
import { storyImageFingerprint } from "../planning/story-beats/story-image-generation";
import { readLipSyncAudio } from "./lip-sync-audio";
import { exportLipSyncVideo } from "./lip-sync-export";
import { correctLipSyncRange, createLipSyncPlan, DEFAULT_LIP_SYNC_PLACEMENT, lipSyncText as t,
  type LipSyncAudio, type LipSyncMouthImages, type LipSyncMouthPlacement, type LipSyncMouthShape, type LipSyncPlan, type LipSyncRaster } from "./lip-sync-model";
import type { VisemeId } from "./studio-audio-scrub-lipsync-cycle";
import { createLipSyncDisclosure, downloadLipSyncDisclosure, type LipSyncDisclosure } from "./lip-sync-disclosure";

const subscribeAccount = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const accountSnapshot = () => JSON.stringify([getAuthUserId() ?? null, getAuthSessionRevision()]);
export interface LipSyncEditorDeps {
  readAudio: typeof readLipSyncAudio; readImage: typeof readStoryImageFile; decodeImage: typeof decodeStoryImage;
  exportVideo: typeof exportLipSyncVideo;
}
const defaults: LipSyncEditorDeps = { readAudio: readLipSyncAudio, readImage: readStoryImageFile, decodeImage: decodeStoryImage, exportVideo: exportLipSyncVideo };
export function useLipSyncBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const next = URL.createObjectURL(blob); setUrl({ blob, url: next }); return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url?.blob === blob ? url.url : null;
}

export function useLipSyncEditor({ projectId, initialImage = null, readOnly = false, deps = defaults }: {
  readonly projectId: string; readonly initialImage?: LipSyncRaster | null; readonly readOnly?: boolean; readonly deps?: LipSyncEditorDeps;
}) {
  const account = useSyncExternalStore(subscribeAccount, accountSnapshot, () => "");
  const provenanceKey = JSON.stringify(initialImage?.provenance);
  const scope = useMemo(() => storyImageFingerprint([projectId, account, initialImage?.dataUrl, initialImage?.width, initialImage?.height, provenanceKey]), [projectId, account, initialImage?.dataUrl, initialImage?.width, initialImage?.height, provenanceKey]);
  const [base, setBase] = useState<LipSyncRaster | null>(initialImage);
  const [audio, setAudio] = useState<LipSyncAudio | null>(null);
  const [mouths, setMouths] = useState<LipSyncMouthImages>({});
  const [placement, setPlacement] = useState(DEFAULT_LIP_SYNC_PLACEMENT);
  const [plan, setPlan] = useState<LipSyncPlan | null>(null);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState<"loading" | "exporting" | null>(null);
  const [progress, setProgress] = useState(0); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null);
  const [output, setOutput] = useState<{ blob: Blob; version: number; scope: string; disclosure: LipSyncDisclosure } | null>(null);
  const version = useRef(0); const operation = useRef<AbortController | null>(null); const mounted = useRef(true);
  const observedAccount = useRef(account);
  const latest = useRef({ scope, readOnly, deps, initialImage }); latest.current = { scope, readOnly, deps, initialImage };
  const invalidate = useCallback(() => { version.current++; operation.current?.abort(); operation.current = null; if (mounted.current) { setOutput(null); setBusy(null); setProgress(0); setNotice(null); setError(null); } }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; operation.current?.abort(); operation.current = null; }; }, []);
  useEffect(() => {
    // 렌더 전 A→B→A 변경도 즉시 중지한다. 계정 ID가 같아도 인증 세대가 다르면 이전 작업이다.
    const changed = () => { const next = accountSnapshot(); if (observedAccount.current !== next) { observedAccount.current = next; invalidate(); } };
    listeners.add(changed); changed(); return () => { listeners.delete(changed); };
  }, [invalidate]);
  useEffect(() => { invalidate(); setBase(latest.current.initialImage); setAudio(null); setMouths({}); setPlan(null); setPosition(0); setPlacement(DEFAULT_LIP_SYNC_PLACEMENT); setError(null); setNotice(null); }, [scope, invalidate]);
  useEffect(() => { if (readOnly) invalidate(); }, [readOnly, invalidate]);
  const cancel = useCallback(() => { invalidate(); setNotice(t("작업을 중지했어요. 취소한 작업의 파일은 만들지 않아요.", "The operation stopped. No file from the cancelled operation will be offered.")); }, [invalidate]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && operation.current) { event.preventDefault(); cancel(); } };
    window.addEventListener("keydown", escape); return () => window.removeEventListener("keydown", escape);
  }, [cancel]);
  const isCurrent = (controller: AbortController, token: number, requestScope: string) => mounted.current && !controller.signal.aborted && operation.current === controller && version.current === token && latest.current.scope === requestScope && !latest.current.readOnly && accountSnapshot() === account;
  const canEdit = () => mounted.current && latest.current.scope === scope && !latest.current.readOnly && accountSnapshot() === account;
  const importFile = async (kind: "base" | "audio" | LipSyncMouthShape, file: File) => {
    if (readOnly || busy || !canEdit()) return; invalidate(); setError(null); setNotice(null); setBusy("loading");
    const token = version.current; const controller = new AbortController(); operation.current = controller; const requestScope = scope;
    try {
      if (kind === "audio") {
        const next = await deps.readAudio(file, controller.signal); if (!isCurrent(controller, token, requestScope)) return;
        const analyzed = createLipSyncPlan(next);
        if (!isCurrent(controller, token, requestScope)) return;
        setAudio(next); setPlan(analyzed); setPosition(0);
        setNotice(t("실제 음성 파형으로 입모양 초안을 만들었어요. 재생하며 구간을 수정할 수 있어요.", "A mouth animation draft was created from the actual audio waveform. Play it and correct individual ranges."));
      } else {
        if (kind !== "base" && (file.type !== "image/png" || file.size > 4 * 1024 * 1024)) throw new Error(t("입모양은 4MiB 이하 PNG 파일을 선택해 주세요.", "Choose mouth PNG files no larger than 4 MiB."));
        const dataUrl = await deps.readImage(file, controller.signal); const dimensions = await deps.decodeImage(dataUrl, controller.signal);
        if (kind !== "base" && (dimensions.width > 2048 || dimensions.height > 2048)) throw new Error(t("입모양 PNG는 가로·세로 2048px 이하로 줄여 주세요.", "Resize mouth PNG images to no more than 2048 pixels on either side."));
        if (!isCurrent(controller, token, requestScope)) return;
        const image = { dataUrl, ...dimensions }; if (kind === "base") setBase(image); else setMouths((current) => ({ ...current, [kind]: image }));
      }
    } catch (cause) { if (isCurrent(controller, token, requestScope)) setError(cause instanceof Error ? cause.message : t("파일을 읽지 못했어요.", "Could not read the file.")); }
    finally { if (operation.current === controller) { operation.current = null; if (mounted.current) setBusy(null); } }
  };
  const changePlacement = (next: LipSyncMouthPlacement) => { if (readOnly || busy || !canEdit()) return; invalidate(); setPlacement(next); };
  const correctRange = (start: number, end: number, viseme: VisemeId) => {
    if (!plan || readOnly || busy || !canEdit()) return;
    try { const corrected = correctLipSyncRange(plan, start, end, viseme); invalidate(); setPlan(corrected); setError(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t("수정 구간을 확인해 주세요.", "Check the correction range.")); }
  };
  const resetCorrections = () => { if (!plan || readOnly || busy || !canEdit()) return; invalidate(); setPlan({ ...plan, corrections: [] }); };
  const exportVideo = async () => {
    if (readOnly || busy || !canEdit() || !base || !audio || !plan || !mouths.closed || !mouths.open) return;
    invalidate(); setError(null); setNotice(null); setBusy("exporting");
    const token = version.current; const controller = new AbortController(); operation.current = controller; const requestScope = scope;
    try {
      const blob = await deps.exportVideo({ base, mouths, audio, plan, placement, signal: controller.signal,
        onProgress: (ratio) => { if (isCurrent(controller, token, requestScope)) setProgress(ratio); } });
      if (!isCurrent(controller, token, requestScope)) return;
      if (!blob.size || !blob.type.startsWith("video/webm")) throw new Error(t("정상 WebM 파일을 만들지 못했어요.", "A valid WebM file was not produced."));
      const disclosure = await createLipSyncDisclosure({ base, mouths, audio, plan, placement, output: blob, signal: controller.signal });
      if (!isCurrent(controller, token, requestScope)) return;
      setOutput({ blob, version: token, scope: requestScope, disclosure }); setNotice(t("원본 오디오와 입모양이 들어간 WebM을 만들었어요. 미리본 뒤 다운로드해 주세요.", "The WebM contains the original audio and animated mouth shapes. Preview it, then download."));
    } catch (cause) { if (isCurrent(controller, token, requestScope)) setError(cause instanceof Error ? cause.message : t("영상 생성에 실패했어요.", "Video export failed.")); }
    finally { if (operation.current === controller) { operation.current = null; if (mounted.current) setBusy(null); } }
  };
  const outputIsCurrent = () => output !== null && mounted.current && output.version === version.current && output.scope === latest.current.scope && !latest.current.readOnly && accountSnapshot() === account;
  const currentOutput = output?.version === version.current && output.scope === scope && !readOnly ? output.blob : null;
  const currentDisclosure = currentOutput ? output?.disclosure ?? null : null;
  const download = () => {
    if (!currentOutput || !outputIsCurrent()) return;
    const url = URL.createObjectURL(currentOutput); const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `${projectId.replace(/[^A-Za-z0-9_-]/gu, "_").slice(0, 60) || "story"}-lip-sync.webm`;
    document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  const downloadDisclosure = () => { if (currentDisclosure && outputIsCurrent()) downloadLipSyncDisclosure(currentDisclosure, projectId); };
  return { base, audio, mouths, plan, placement, position, setPosition, busy, progress, error, notice, currentOutput, currentDisclosure,
    importFile, changePlacement, correctRange, resetCorrections, exportVideo, download, downloadDisclosure, cancel };
}
