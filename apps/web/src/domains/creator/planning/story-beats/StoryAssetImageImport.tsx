import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PlotrAssetCategory, PlotrConsistencyAsset, PlotrDocumentState } from "./story-beat-types";
import { readStoryImageFile } from "./story-image-raster";

export function StoryAssetImageImport({ document, onChange, disabled = false }: {
  readonly document: PlotrDocumentState; readonly onChange: (document: PlotrDocumentState) => void; readonly disabled?: boolean;
}) {
  const bt = useBilingual("studio.story.assetImport");
  const [category, setCategory] = useState<PlotrAssetCategory>("character");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const latest = useRef({ document, onChange, disabled }); latest.current = { document, onChange, disabled };
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  const upload = async (files: readonly File[]) => {
    if (busy || disabled || !files.length) return;
    setError(null);
    if (files.length > 24) { setError(bt("한 번에 소재 이미지 24장까지 가져올 수 있어요.", "Import up to 24 asset images at a time.")); return; }
    const projectId = document.projectId; const selectedCategory = category;
    const controller = new AbortController(); pending.current = controller; setBusy(true);
    try {
      const assets: PlotrConsistencyAsset[] = [];
      for (const file of files) assets.push({ id: `asset-${crypto.randomUUID()}`, category: selectedCategory,
        name: file.name.replace(/\.[^.]+$/u, "").slice(0, 160) || bt("가져온 소재", "Imported asset"), visualNote: "", costumeOrMaterial: "", swatchOklch: "oklch(0.66 0.16 250)", referenceImageDataUrl: await readStoryImageFile(file, controller.signal) });
      if (controller.signal.aborted || latest.current.disabled || pending.current !== controller) return;
      if (latest.current.document.projectId !== projectId) throw new Error(bt("프로젝트가 바뀌어 가져오기를 적용하지 않았어요.", "The project changed. The import was not applied."));
      const current = latest.current.document;
      if (current.assets.length + assets.length > 200) throw new Error(bt("프로젝트 소재는 200개까지 보관할 수 있어요.", "A project can contain at most 200 assets."));
      latest.current.onChange({ ...current, assets: [...current.assets, ...assets], updatedAtIso: new Date().toISOString() });
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("소재를 가져오지 못했어요.", "Could not import assets.")); }
    finally { if (pending.current === controller) { pending.current = null; setBusy(false); } }
  };
  return <section aria-label={bt("소재 이미지 가져오기", "Import asset images")} className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <label className="grid gap-1">{bt("소재 종류", "Asset category")}<select value={category} disabled={disabled || busy} onChange={(event) => { const next = event.target.value; if (next === "character" || next === "location" || next === "prop") setCategory(next); }} className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-fg">
      <option value="character">{bt("인물", "Character")}</option><option value="location">{bt("장소", "Location")}</option><option value="prop">{bt("소품", "Prop")}</option>
    </select></label>
    <label className="grid min-h-11 gap-1">{bt("이미지 파일 가져오기 (최대 24장)", "Import image files (up to 24)")}<input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={disabled || busy} className="min-h-11 min-w-0 max-w-full rounded-lg border border-line bg-panel p-2 text-xs text-fg file:min-h-11 file:rounded file:border-0 file:bg-raised file:text-fg" onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void upload(files); }} /></label>
    <p className="text-xs text-fg-2">{bt("파일마다 최대 12MiB. 원본 PNG·JPEG·WebP 바이트를 문서에 보관해요.", "Up to 12 MiB per file. Original PNG, JPEG and WebP bytes are kept in the document.")}</p>
    {busy && <p role="status">{bt("소재 이미지를 확인하고 있어요…", "Checking asset images…")}</p>}
    {error && <p role="alert" className="break-words">{error}</p>}
  </section>;
}
