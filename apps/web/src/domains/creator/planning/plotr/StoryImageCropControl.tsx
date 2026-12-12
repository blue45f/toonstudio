import "./story-production-i18n";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { DEFAULT_STORY_IMAGE_CROP, resolveStoryImagePlacement, storyPanelViewportHeight, type StoryImageCrop } from "./story-image-crop";
import { storyImageFingerprint } from "./story-image-generation";
import type { StoryProductionControlProps } from "./use-story-production-candidate";

export function StoryImageCropControl({ document, readCurrent, readOnly = false, onUpdateDocument, cutId }: StoryProductionControlProps & { readonly cutId: string }) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const cut = document.cuts.find((entry) => entry.id === cutId);
  const key = storyImageFingerprint([document.projectId, cutId, cut?.generatedImage]);
  const live = useRef({ key, readOnly }); live.current = { key, readOnly };
  if (!cut?.generatedImage) return null;
  const source = cut.generatedImage;
  const crop = cut.imageCrop ?? DEFAULT_STORY_IMAGE_CROP;
  const height = storyPanelViewportHeight(320, source.width, source.height, cut.panelHeightWeight);
  const placement = resolveStoryImagePlacement(source.width, source.height, 320, height, crop);
  const patch = async (next: Partial<StoryImageCrop>) => {
    if (readOnly) return;
    setError(null);
    const currentInput = () => { const current = readCurrent(); return mounted.current && !live.current.readOnly && live.current.key === key && storyImageFingerprint([current.projectId, cutId, current.cuts.find((entry) => entry.id === cutId)?.generatedImage]) === key; };
    try {
      const applied = await onUpdateDocument((current) => {
        if (!currentInput()) throw new Error(t("storyProduction.theCropCouldNotBeSaved"));
        return { ...current, cuts: current.cuts.map((entry) => entry.id === cutId ? { ...entry, imageCrop: { ...(entry.imageCrop ?? DEFAULT_STORY_IMAGE_CROP), ...next } } : entry) };
      }, undefined, currentInput);
      if (applied === false) throw new Error(t("storyProduction.theCropCouldNotBeSaved"));
    } catch (cause) { if (mounted.current && live.current.key === key) setError(cause instanceof Error ? cause.message : t("storyProduction.theCropCouldNotBeSaved")); }
  };
  return <section className="space-y-2 rounded-lg border border-line p-3 [word-break:keep-all]" aria-label={t("storyProduction.selectedPanelCrop")}>
    <div className="relative w-full overflow-hidden bg-white" style={{ aspectRatio: `320 / ${height}` }}><img alt={t("storyProduction.outputCropPreview")} src={source.dataUrl} draggable={false} className="absolute max-w-none" style={{ left: `${placement.x / 320 * 100}%`, top: `${placement.y / height * 100}%`, width: `${placement.width / 320 * 100}%`, height: `${placement.height / height * 100}%` }} /></div>
    <label className="flex min-h-11 items-center gap-2 text-xs text-fg">{t("storyProduction.imageFit")}<select className="min-h-11 rounded border border-line bg-field px-2" value={crop.fit} disabled={readOnly} onChange={(event) => void patch({ fit: event.target.value === "cover" ? "cover" : "contain" })}><option value="contain">{t("storyProduction.containWholeImage")}</option><option value="cover">{t("storyProduction.coverPanel")}</option></select></label>
    <label className="block text-xs text-fg">{t("storyProduction.horizontalFocus")}<input className="block min-h-11 w-full" type="range" min={0} max={100} step={1} value={Math.round(crop.focusX * 100)} disabled={readOnly} onChange={(event) => void patch({ focusX: Number(event.target.value) / 100 })} /></label>
    <label className="block text-xs text-fg">{t("storyProduction.verticalFocus")}<input className="block min-h-11 w-full" type="range" min={0} max={100} step={1} value={Math.round(crop.focusY * 100)} disabled={readOnly} onChange={(event) => void patch({ focusY: Number(event.target.value) / 100 })} /></label>
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </section>;
}
