import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { DEFAULT_CHARACTER_PALETTES } from "../../fill/studio-underpainting-three-layer-engine";
import { studioMediaProvenanceSchema, type StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import type { PlotrDocumentState } from "./story-beat-types";
import { createStoryColorManager } from "./story-color-manager";
import { DEFAULT_STORY_COLOR_SETTINGS, STORY_COLOR_LABELS, STORY_COLOR_LIMITS, storyColorSourcesBytes, type StoryColorJob, type StoryColorMark, type StoryColorPalette, type StoryColorSettings, type StoryColorSource } from "./story-color-model";
import { readStoryColorSource, storyColorBlobFromDataUrl } from "./story-color-source";
import { runStoryColorTask } from "./story-color-worker-client";
import { downloadStoryColorFile, storyColorFileName, storyColorLayerPngArchive, storyColorLineartArchive, storyColorOriginalExtension, storyColorPsd, storyColorPsdArchive, storyColorRetainedBytes } from "./story-color-export";
import { storyColorDisplayedComposite, type StoryColorLayerView } from "./story-color-output";
import { readStoryColorClipboard, storyColorSharedAssets, type StoryColorImportFile, type StoryColorSharedAsset } from "./story-color-imports";
import type { StoryColorLineartMethod } from "./story-color-lineart";

export function useStoryColorWorkspace(document: PlotrDocumentState, ownerId: string | null, authRevision: number, disabled: boolean) {
  const projectId = document.projectId;
  const manager = useMemo(() => createStoryColorManager({ ownerId, projectId }, { expectedAuthRevision: authRevision }), [ownerId, projectId, authRevision]);
  const state = useSyncExternalStore(manager.subscribe, manager.snapshot, manager.snapshot);
  const [sources, setSources] = useState<readonly StoryColorSource[]>([]);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [marks, setMarks] = useState<Readonly<Record<string, readonly StoryColorMark[]>>>({});
  const [palettes, setPalettes] = useState<readonly StoryColorPalette[]>(() => STORY_COLOR_LABELS.map(label => ({ ...DEFAULT_CHARACTER_PALETTES[label] })));
  const [settings, setSettings] = useState<StoryColorSettings>(DEFAULT_STORY_COLOR_SETTINGS);
  const [sharedAssets, setSharedAssets] = useState<readonly StoryColorSharedAsset[] | null>(null);
  const [ioBusy, setIoBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null); const live = useRef({ disabled, ownerId, authRevision, projectId }); live.current = { disabled, ownerId, authRevision, projectId };
  const busy = Boolean(state.busy) || ioBusy;
  useLayoutEffect(() => { void manager.load(); return () => { manager.dispose(); pending.current?.abort(); }; }, [manager]);
  useLayoutEffect(() => { if (disabled) { manager.cancel(); pending.current?.abort(); } }, [disabled, manager]);
  const current = (controller: AbortController) => pending.current === controller && !controller.signal.aborted && !live.current.disabled && live.current.ownerId === ownerId && getAuthUserId() === ownerId && getAuthSessionRevision() === authRevision && live.current.projectId === projectId;
  const operation = async (task: (controller: AbortController) => Promise<void>) => {
    if (pending.current || live.current.disabled || state.busy || state.loading) return;
    const controller = new AbortController(); pending.current = controller; setIoBusy(true); setError(null);
    try { await task(controller); } catch (cause) { if (current(controller)) setError(cause instanceof Error ? cause.message : "채색 파일 작업을 완료하지 못했어요."); }
    finally { if (pending.current === controller) { pending.current = null; setIoBusy(false); } }
  };
  const inputBytes = (extra: readonly StoryColorSource[] = []) => storyColorSourcesBytes([...sources, ...palettes.flatMap(palette => palette.reference ? [palette.reference] : []), ...extra]);
  const importSources = (input: readonly StoryColorImportFile[] | ((controller: AbortController) => readonly StoryColorImportFile[] | Promise<readonly StoryColorImportFile[]>)) => operation(async controller => {
    const files = typeof input === "function" ? await input(controller) : input;
    if (!current(controller)) return;
    if (sources.length + files.length > STORY_COLOR_LIMITS.maxSources) throw new Error("채색할 원본은 24장까지 가져올 수 있어요.");
    const additions: StoryColorSource[] = []; const failures: string[] = [];
    for (const file of files) {
      try {
        const source = await readStoryColorSource(file.blob, file.name, controller.signal, file.provenance, file.origin); if (!current(controller)) return;
        if ([...sources, ...additions].some(value => value.sha256 === source.sha256)) throw new Error("같은 원본이 이미 있어요.");
        if (inputBytes([...additions, source]) > STORY_COLOR_LIMITS.maxSourceTotalBytes) throw new Error("원본·참조 합계가 128MiB를 넘어요."); additions.push(source);
      } catch (cause) { if (controller.signal.aborted || !current(controller)) return; failures.push(file.name + ": " + (cause instanceof Error ? cause.message : "읽기 실패")); }
    }
    if (!current(controller)) return;
    setSources(previous => [...previous, ...additions]); setSelected(previous => [...previous, ...additions.map(source => source.id)]); if (failures.length) setError(failures.join(" · "));
  });
  const importPalette = (label: StoryColorPalette["label"], file: File) => operation(async controller => {
    const source = await readStoryColorSource(file, file.name, controller.signal); if (!current(controller)) return;
    const otherRefs = palettes.flatMap(palette => palette.label !== label && palette.reference ? [palette.reference] : []);
    if (storyColorSourcesBytes([...sources, ...otherRefs, source]) > STORY_COLOR_LIMITS.maxSourceTotalBytes) throw new Error("원본·참조 합계가 128MiB를 넘어요.");
    setPalettes(previous => previous.map(palette => palette.label === label ? { ...palette, reference: source } : palette));
    const reply = await runStoryColorTask({ type: "palette", source, retainedBytes: inputBytes([source]) + storyColorRetainedBytes(state.jobs) }, controller.signal);
    if (!current(controller)) return; if (reply.type !== "palette") throw new Error("실제 대표 색 추출을 확인하지 못했어요.");
    setPalettes(previous => previous.map(palette => palette.label === label ? { ...palette, reference: source, baseRgb: reply.baseRgb, shadowRgb: reply.shadowRgb, highlightRgb: reply.highlightRgb } : palette));
  });
  const download = (job: StoryColorJob, type: "png" | "psd" | "source" | "ai-original" | "initial-png") => operation(async controller => {
    let blob: Blob; let extension: string;
    if (type === "source") { blob = job.snapshot.source.blob; extension = storyColorOriginalExtension(blob.type); }
    else if (type === "ai-original") { if (!job.artifact) throw new Error("보관된 AI 원본이 없어요."); blob = job.artifact.blob; extension = storyColorOriginalExtension(blob.type); }
    else if (type === "png" || type === "initial-png") { if (!job.result) throw new Error("완료 PNG가 없어요."); blob = type === "initial-png" ? job.result.composite : storyColorDisplayedComposite(job.result); extension = "png"; }
    else { blob = await storyColorPsd(job, storyColorRetainedBytes(state.jobs) + inputBytes(), controller.signal); extension = "psd"; }
    downloadStoryColorFile(blob, storyColorFileName(job.snapshot.source.name) + "-" + type + "." + extension, controller.signal, () => current(controller));
  });
  return {
    state, manager, sources, selected, marks, palettes, settings, sharedAssets, busy, error,
    setSelected, setSettings, setPalettes,
    setSourceMarks: (id: string, next: readonly StoryColorMark[]) => { if (next.length <= STORY_COLOR_LIMITS.maxMarks) setMarks(previous => ({ ...previous, [id]: next })); },
    importFiles: (files: readonly File[]) => importSources(files.map(file => ({ blob: file, name: file.name }))),
    importClipboard: () => importSources(controller => readStoryColorClipboard(controller.signal, () => current(controller))),
    pasteFiles: (files: readonly File[]) => importSources(files.map(file => ({ blob: file, name: file.name || "clipboard.png", origin: { kind: "clipboard", capturedAtIso: new Date().toISOString() } }))),
    loadSharedAssets: () => operation(async controller => { const entries = await storyColorSharedAssets.list(controller.signal, () => current(controller)); if (current(controller)) setSharedAssets(entries); }),
    importSharedAsset: (entry: StoryColorSharedAsset) => importSources(async controller => [await storyColorSharedAssets.read(entry, controller.signal, () => current(controller))]),
    extractLineart: (source: StoryColorSource, method: StoryColorLineartMethod, threshold: number) => operation(async controller => {
      const blob = await storyColorLineartArchive(source, method, threshold, inputBytes() + storyColorRetainedBytes(state.jobs), controller.signal);
      downloadStoryColorFile(blob, storyColorFileName(source.name) + "-local-lineart-original.zip", controller.signal, () => current(controller));
    }),
    importStory: () => importSources(() => document.cuts.flatMap(cut => {
      const image = cut.generatedImage; if (!image) return [];
      const parsed = studioMediaProvenanceSchema.safeParse({ schemaVersion: 1, origin: "ai-generated", provider: image.provider, model: image.model, generatedAtIso: image.createdAtIso });
      const provenance: StudioMediaProvenance = parsed.success ? parsed.data : { schemaVersion: 1, origin: "ai-generated" };
      return [{ blob: storyColorBlobFromDataUrl(image.dataUrl), name: cut.sceneTitle + ".png", provenance }];
    })),
    importPalette,
    removeSource: (id: string) => { setSources(previous => previous.filter(source => source.id !== id)); setSelected(previous => previous.filter(value => value !== id)); },
    start: (consent: boolean) => { if (!disabled && !busy) void manager.start(sources.filter(source => selected.includes(source.id)).map(source => ({ source, marks: marks[source.id] ?? [], palettes, settings })), consent); },
    download,
    downloadLayer: (job: StoryColorJob, role: StoryColorLayerView["role"]) => operation(async controller => {
      const blob = await storyColorLayerPngArchive(job, role, storyColorRetainedBytes(state.jobs) + inputBytes(), controller.signal);
      downloadStoryColorFile(blob, storyColorFileName(job.snapshot.source.name) + "-" + role + "-png-provenance.zip", controller.signal, () => current(controller));
    }),
    archive: (ids: readonly string[]) => operation(async controller => { const jobs = state.jobs.filter(job => ids.includes(job.snapshot.id)); const blob = await storyColorPsdArchive(jobs, storyColorRetainedBytes(state.jobs) + inputBytes(), controller.signal); downloadStoryColorFile(blob, "story-color-psd-originals.zip", controller.signal, () => current(controller)); }),
    cancel: () => { manager.cancel(); pending.current?.abort(); },
  };
}
export function useStoryColorBlobUrl(blob: Blob | undefined): string | undefined {
  const [state, setState] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => { if (!blob) return; const url = URL.createObjectURL(blob); setState({ blob, url }); return () => URL.revokeObjectURL(url); }, [blob]);
  return state?.blob === blob ? state?.url : undefined;
}
