import { useEffect, useRef, useState } from "react";

import { storyImageFingerprint } from "./story-image-generation";
import { readStoryImageFileDetails } from "./story-image-raster";

import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import type { PlotrCutStripAndAssetsPaneProps } from "./StoryBeatCutStripAndAssetsPane";

export function StoryCutSketchImport({ projectId, cut, disabled, onUpdateDocument }: {
  readonly projectId: string;
  readonly cut: PlotrCutCard;
  readonly disabled: boolean;
  readonly onUpdateDocument: PlotrCutStripAndAssetsPaneProps["onUpdateDocument"];
}) {
  const request = useRef<AbortController | null>(null);
  const latest = useRef({ cut, projectId, disabled, onUpdateDocument });
  latest.current = { cut, projectId, disabled, onUpdateDocument };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);

  const attach = async (file: File): Promise<void> => {
    if (disabled || request.current || cut.generatedImage) return;
    const controller = new AbortController();
    const startingCut = storyImageFingerprint(cut);
    request.current = controller;
    setBusy(true);
    setError(null);
    const isCurrent = () => request.current === controller && !controller.signal.aborted
      && !latest.current.disabled && latest.current.projectId === projectId
      && storyImageFingerprint(latest.current.cut) === startingCut;
    try {
      const { dataUrl, width, height } = await readStoryImageFileDetails(file, controller.signal);
      if (!isCurrent()) throw new Error("컷이 바뀌어 스케치 원본을 붙이지 않았어요.");
      const attachOriginal = (document: PlotrDocumentState): PlotrDocumentState => {
        const current = document.cuts.find((entry) => entry.id === cut.id);
        if (document.projectId !== projectId || !current || storyImageFingerprint(current) !== startingCut) {
          throw new Error("컷이 바뀌어 스케치 원본을 붙이지 않았어요.");
        }
        return { ...document, cuts: document.cuts.map((entry) => entry.id !== cut.id ? entry : {
          ...entry, renderReady: true, generatedImage: {
            origin: "imported", dataUrl, width, height, model: "local-sketch-original", prompt: "",
            createdAtIso: new Date().toISOString(), inputFingerprint: storyImageFingerprint(dataUrl),
          },
        }) };
      };
      const applied = await latest.current.onUpdateDocument(attachOriginal, "스케치 원본을 이 컷에 붙였어요.", isCurrent);
      if (applied === false && !controller.signal.aborted) setError("스케치가 저장되지 않았어요. 원본 파일은 변경하지 않았어요.");
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "스케치를 읽지 못했어요.");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  };

  if (cut.generatedImage) return null;
  return (
    <div className="grid min-w-0 gap-1.5 rounded-xl border border-line bg-panel p-3 text-xs text-fg-2">
      <label className="grid gap-1.5 font-semibold text-fg">
        빈 컷에 스케치 원본 첨부
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled || busy}
          className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-card p-2 text-xs file:min-h-11 file:rounded file:border-0 file:bg-raised file:text-fg"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void attach(file);
          }} />
      </label>
      <p>파일을 붙이는 것만으로 외부 AI에 전송하지 않아요. 붙인 뒤 필요할 때만 컷 분석을 실행할 수 있어요.</p>
      {busy ? <p role="status">스케치 원본을 확인하고 있어요…</p> : null}
      {error ? <p role="alert" className="break-words text-fg">{error}</p> : null}
    </div>
  );
}
