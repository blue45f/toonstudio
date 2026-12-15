import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PlotrConsistencyAsset } from "./story-beat-types";
import { readStoryImageFile } from "./story-image-raster";
import { storyAssetImage, storyImageFingerprint } from "./story-image-generation";

export function StoryAssetImageInput({ asset, projectId, onChange, disabled = false }: {
  readonly asset: PlotrConsistencyAsset; readonly projectId: string;
  readonly onChange: (asset: PlotrConsistencyAsset) => void; readonly disabled?: boolean;
}) {
  const bt = useBilingual("studio.story.assetImage");
  const latest = useRef({ asset, projectId, onChange, disabled }); latest.current = { asset, projectId, onChange, disabled };
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
  const source = storyAssetImage(asset);
  const upload = async (file: File) => {
    if (disabled || busy) return;
    const fingerprint = storyImageFingerprint([projectId, asset]);
    const controller = new AbortController(); request.current = controller; setBusy(true); setError(null);
    try {
      const dataUrl = await readStoryImageFile(file, controller.signal);
      if (controller.signal.aborted || latest.current.disabled || request.current !== controller) return;
      if (fingerprint !== storyImageFingerprint([latest.current.projectId, latest.current.asset])) throw new Error(bt("소재가 바뀌어 업로드를 적용하지 않았어요. 다시 첨부해 주세요.", "The asset changed. Attach the image again."));
      const { generatedImage: _generated, ...current } = latest.current.asset;
      latest.current.onChange({ ...current, referenceImageDataUrl: dataUrl,
        ...(source ? { originalVisualSnapshot: current.originalVisualSnapshot ?? { visualNote: current.visualNote, costumeOrMaterial: current.costumeOrMaterial, referenceImageDataUrl: source, savedAtIso: new Date().toISOString() } } : {}) });
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("이미지를 읽지 못했어요.", "Could not read the image.")); }
    finally { if (request.current === controller) { request.current = null; setBusy(false); } }
  };
  return <div className="min-w-0 space-y-2 [word-break:keep-all]">
    {source && <img src={source} alt={bt(`${asset.name} 원본 참조 이미지`, `Original reference for ${asset.name}`)} className="max-h-40 w-full rounded-lg object-contain" onError={() => setError(bt("참조 이미지를 표시하지 못했어요. 원본을 다시 첨부해 주세요.", "Could not display this reference. Attach its original file again."))} />}
    <label className="grid min-h-11 gap-1 text-xs font-semibold text-fg">
      {bt(source ? "소재 이미지 교체" : "소재 이미지 첨부", source ? "Replace asset image" : "Attach asset image")}
      <input type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled || busy} className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel p-2 text-xs text-fg file:min-h-11 file:rounded file:border-0 file:bg-raised file:text-fg" onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
    </label>
    {busy && <p role="status" className="text-xs text-fg-2">{bt("이미지 원본을 확인하고 있어요…", "Checking the original image…")}</p>}
    {error && <p role="alert" className="break-words text-xs text-fg">{error}</p>}
  </div>;
}
