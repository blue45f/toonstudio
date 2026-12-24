import { runStoryImagePool } from "./story-image-pool";
import { storyProductionScenes, storySceneCutIds } from "./story-scene-batch";
import { useCallback, useEffect, useRef, useState } from "react";
import { isGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { buildStoryAssetImageRequest, buildStoryCutImageRequest, storyAssetImage, storyImageFingerprint,
  type StoryCutImageOptions, type StoryImageGenerator, type StoryImageRequest } from "./story-image-generation";
import { createStoryImageGenerator } from "./story-image-provider";
import { isStoryRasterDataUrl } from "./story-image-model";
import { storyImageText as t } from "./story-image-copy";

export { runStoryImagePool } from "./story-image-pool";

export const STORY_IMAGE_BATCH_LIMIT = 24;

export function storyEmptyCutsForBatch(cuts: PlotrDocumentState["cuts"], ids?: readonly string[]) {
  const selected = ids === undefined ? null : new Set(ids);
  return cuts.filter((cut) => !cut.generatedImage && (selected === null || selected.has(cut.id)))
    .slice(0, STORY_IMAGE_BATCH_LIMIT);
}

export type StoryImageJobState = "queued" | "running" | "completed" | "failed" | "cancelled";
export interface StoryImageJobStatus {
  readonly id: string;
  readonly kind: "asset" | "cut";
  readonly label: string;
  readonly state: StoryImageJobState;
  readonly error?: string;
  readonly options?: StoryCutImageOptions;
  readonly emptyOnly?: true;
  readonly sceneId?: string;
}
export interface StoryImageGenerationStatus {
  readonly phase: "idle" | "assets" | "cuts" | "done" | "cancelled";
  readonly jobs: readonly StoryImageJobStatus[];
  readonly message: string | null;
}
const initialStatus: StoryImageGenerationStatus = { phase: "idle", jobs: [], message: null };
const defaultGenerator = createStoryImageGenerator();
const keyOf = (job: Pick<StoryImageJobStatus, "kind" | "id">) => `${job.kind}:${job.id}`;

function validResult(image: StoryCutImage, request: StoryImageRequest): boolean {
  return isStoryRasterDataUrl(image.dataUrl) && Number.isInteger(image.width) && Number.isInteger(image.height)
    && image.width > 0 && image.height > 0 && image.width <= 16_384 && image.height <= 16_384
    && image.width * image.height <= 64_000_000 && Boolean(image.model.trim()) && Boolean(image.prompt.trim())
    && Number.isFinite(Date.parse(image.createdAtIso)) && image.inputFingerprint === request.inputFingerprint;
}

/** 동시 생성 결과도 항상 최신 문서에 병합한다. 탭 종료 뒤 실행 지속을 약속하지 않는 브라우저 작업이다. */
export function useStoryImageGeneration({ document, onChange, readOnly = false, generator = defaultGenerator, readCurrent }: {
  readonly document: PlotrDocumentState;
  readonly onChange: (next: PlotrDocumentState, guard?: () => boolean) => boolean | void | Promise<boolean | void>;
  readonly readCurrent?: () => PlotrDocumentState;
  readonly readOnly?: boolean;
  readonly generator?: StoryImageGenerator;
}) {
  const latest = useRef({ document, onChange, readOnly, generator, readCurrent }); latest.current = { document, onChange, readOnly, generator, readCurrent };
  const readDocument = useCallback(() => latest.current.readCurrent?.() ?? latest.current.document, []);
  const active = useRef<{ controller: AbortController; projectId: string } | null>(null);
  const statusScope = useRef<{ projectId: string; engine: StoryImageGenerator; configurationKey: string } | null>(null);
  const mounted = useRef(true);
  const [status, setStatus] = useState<StoryImageGenerationStatus>(initialStatus);
  const statusRef = useRef(status); statusRef.current = status;
  const [busy, setBusy] = useState(false);
  const publish = useCallback((update: (current: StoryImageGenerationStatus) => StoryImageGenerationStatus) => {
    const next = update(statusRef.current); statusRef.current = next; if (mounted.current) setStatus(next);
  }, []);
  const cancel = useCallback(() => {
    const operation = active.current; if (!operation) return;
    operation.controller.abort(); active.current = null;
    if (mounted.current) setBusy(false);
    publish((current) => ({ ...current, phase: "cancelled", message: t("생성을 중지했어요. 이미 완료된 결과는 유지하며, 공급자에서 실행 중인 요청은 요금이 발생할 수 있어요.", "Generation stopped. Completed results are retained; requests already running at a provider may incur charges."),
      jobs: current.jobs.map((job) => job.state === "queued" || job.state === "running" ? { ...job, state: "cancelled" } : job) }));
  }, [publish]);
  useEffect(() => {
    mounted.current = true;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && active.current) { event.preventDefault(); cancel(); } };
    window.addEventListener("keydown", escape);
    return () => { mounted.current = false; active.current?.controller.abort(); active.current = null; window.removeEventListener("keydown", escape); };
  }, [cancel]);
  useEffect(() => {
    if (active.current && active.current.projectId !== document.projectId) cancel();
    if (statusScope.current && statusScope.current.projectId !== document.projectId) {
      statusScope.current = null;
      publish(() => initialStatus);
    }
  }, [document.projectId, cancel, publish]);
  useEffect(() => { if (readOnly) cancel(); }, [readOnly, cancel]);

  const run = useCallback(async (targets: readonly Pick<StoryImageJobStatus, "id" | "kind" | "options" | "emptyOnly" | "sceneId">[]) => {
    if (active.current || latest.current.readOnly || !mounted.current) return;
    const initial = readDocument(); const engine = latest.current.generator;
    const configurationKey = engine.configurationKey();
    const operation = { controller: new AbortController(), projectId: initial.projectId }; active.current = operation;
    const signal = operation.controller.signal;
    const scopeFingerprint = storyImageFingerprint({ projectId: initial.projectId, format: initial.format, style: initial.artStyle });
    const isCurrent = () => mounted.current && active.current === operation && !signal.aborted && !latest.current.readOnly && isGenerativeAiOn()
      && readDocument().projectId === initial.projectId && latest.current.generator === engine && engine.configurationKey() === configurationKey;
    const ensureCurrent = () => {
      if (!isCurrent()) throw new DOMException("Aborted", "AbortError");
      const current = readDocument();
      if (storyImageFingerprint({ projectId: current.projectId, format: current.format, style: current.artStyle }) !== scopeFingerprint) {
        throw new Error(t("화풍·출력 형식이 바뀌어 이전 입력의 결과를 적용하지 않았어요. 변경한 입력으로 다시 실행해 주세요.", "Style or output format changed. The old result was not applied. Run again with the updated inputs."));
      }
    };
    const cutTargets = targets.filter((target) => {
      if (target.kind !== "cut") return false;
      const cut = initial.cuts.find((entry) => entry.id === target.id);
      if (target.sceneId && (cut?.productionSceneId !== target.sceneId
        || !storyProductionScenes(initial).some((scene) => scene.id === target.sceneId))) return false;
      return !target.emptyOnly || (cut !== undefined && !cut.generatedImage);
    });
    const explicitAssetIds = new Set(targets.filter((target) => target.kind === "asset").map((target) => target.id));
    const assetIds = new Set(explicitAssetIds);
    for (const target of cutTargets) for (const id of initial.cuts.find((cut) => cut.id === target.id)?.referencedAssetIds ?? []) {
      const asset = initial.assets.find((entry) => entry.id === id); if (asset && !storyAssetImage(asset)) assetIds.add(id);
    }
    const assetTargets = [...assetIds].filter((id) => { const asset = initial.assets.find((entry) => entry.id === id); return explicitAssetIds.has(id) || !asset || !storyAssetImage(asset); }).map((id) => ({ kind: "asset" as const, id }));
    const all = [...assetTargets, ...cutTargets];
    const jobs: StoryImageJobStatus[] = all.map((target) => ({ ...target, state: "queued", label: target.kind === "asset" ? initial.assets.find((asset) => asset.id === target.id)?.name ?? target.id : initial.cuts.find((cut) => cut.id === target.id)?.sceneTitle ?? target.id }));
    statusScope.current = { projectId: initial.projectId, engine, configurationKey };
    setBusy(true); publish(() => ({ phase: assetTargets.length ? "assets" : "cuts", jobs, message: jobs.length ? null : t("생성할 빈 이미지가 없어요.", "There are no empty images to generate.") }));
    const inputByKey = new Map(all.map((target) => [keyOf(target), storyImageFingerprint(target.kind === "cut" ? initial.cuts.find((cut) => cut.id === target.id) : initial.assets.find((asset) => asset.id === target.id))]));
    const setJob = (target: Pick<StoryImageJobStatus, "id" | "kind">, patch: Partial<StoryImageJobStatus>) => {
      if (active.current !== operation || !mounted.current) return;
      publish((current) => ({ ...current, jobs: current.jobs.map((job) => keyOf(job) === keyOf(target) ? { ...job, ...patch } : job) }));
    };
    let applying: Promise<void> = Promise.resolve();
    const ensureScene = (target: Pick<StoryImageJobStatus, "sceneId" | "id">, current: PlotrDocumentState) => {
      if (target.sceneId && !storySceneCutIds(current, target.sceneId).includes(target.id)) {
        throw new Error(t("컷과 장면의 연결이 바뀌어 이전 결과를 적용하지 않았어요.", "The panel changed scenes. The old result was not applied."));
      }
    };
    const work = async (target: Pick<StoryImageJobStatus, "id" | "kind" | "options" | "sceneId">) => {
      try {
        ensureCurrent();
        const current = readDocument();
        ensureScene(target, current);
        const existing = target.kind === "cut" ? current.cuts.find((cut) => cut.id === target.id) : current.assets.find((asset) => asset.id === target.id);
        if (storyImageFingerprint(existing) !== inputByKey.get(keyOf(target))) throw new Error(t("생성 대기 중 입력이 수정되었어요. 수정된 내용으로 다시 생성해 주세요.", "The input changed while queued. Generate again with the updated content."));
        const baseRequest = target.kind === "cut" ? buildStoryCutImageRequest(current, target.id, target.options) : buildStoryAssetImageRequest(current, target.id);
        const request = { ...baseRequest, inputFingerprint: storyImageFingerprint([baseRequest.inputFingerprint, configurationKey]) };
        setJob(target, { state: "running" });
        const image = await engine.generate(request, signal); ensureCurrent();
        if (!validResult(image, request)) throw new Error(t("공급자가 유효한 원본 이미지를 반환하지 않았어요.", "The provider did not return a valid original image."));
        const adoption = applying.then(async () => {
        ensureCurrent();
        const destination = readDocument();
        ensureScene(target, destination);
        const currentRequest = target.kind === "cut" ? buildStoryCutImageRequest(destination, target.id, target.options) : buildStoryAssetImageRequest(destination, target.id);
        if (request.inputFingerprint !== storyImageFingerprint([currentRequest.inputFingerprint, configurationKey])) throw new Error(t("생성 중 컷·참조·소재가 바뀌어 이전 결과를 덮어쓰지 않았어요.", "The panel, references or asset changed during generation. The old result was not applied."));
        let next: PlotrDocumentState;
        if (target.kind === "asset") {
          next = { ...destination, assets: destination.assets.map((asset) => asset.id === target.id ? { ...asset, generatedImage: image, referenceImageDataUrl: image.dataUrl,
            ...(storyAssetImage(asset) ? { originalVisualSnapshot: asset.originalVisualSnapshot ?? { visualNote: asset.visualNote, costumeOrMaterial: asset.costumeOrMaterial, referenceImageDataUrl: storyAssetImage(asset), savedAtIso: new Date().toISOString() } } : {}) } : asset), updatedAtIso: new Date().toISOString() };
        } else {
          next = { ...destination, cuts: destination.cuts.map((cut) => {
            if (cut.id !== target.id) return cut;
            const originals = cut.generatedImage && !cut.sourceImages?.some((original) => original.dataUrl === cut.generatedImage?.dataUrl)
              ? [...(cut.sourceImages ?? []), cut.generatedImage] : cut.sourceImages;
            if ((originals?.length ?? 0) > 200) throw new Error(t("보존할 원본이 200개를 넘었어요. 원본을 내보내고 정리한 후 다시 실행해 주세요.", "More than 200 originals would be retained. Export and organize them before generating again."));
            return { ...cut, generatedImage: image, renderReady: true, ...(originals ? { sourceImages: originals } : {}) };
          }), updatedAtIso: new Date().toISOString() };
        }
        const applied = await latest.current.onChange(next, isCurrent); ensureCurrent();
        if (applied === false) throw new Error(t("기존 원본을 보관하지 못했거나 원고가 바뀌어 생성 결과를 적용하지 않았어요. 현재 원본은 유지했습니다.", "The existing original could not be archived or the draft changed, so the generated result was not applied. Current originals were retained."));
        if (!latest.current.readCurrent) latest.current = { ...latest.current, document: next };
        setJob(target, { state: "completed" });
        });
        applying = adoption.then(() => undefined, () => undefined);
        await adoption;
      } catch (error) {
        if (!isCurrent()) { setJob(target, { state: "cancelled" }); return; }
        setJob(target, { state: "failed", error: error instanceof Error ? error.message : t("이미지 생성에 실패했어요.", "Image generation failed.") });
      }
    };
    try {
      await runStoryImagePool(assetTargets, work, signal);
      if (isCurrent()) publish((current) => ({ ...current, phase: "cuts" }));
      await runStoryImagePool(cutTargets, work, signal);
      if (isCurrent()) publish((current) => ({ ...current, phase: "done" }));
    } finally { if (active.current === operation) {
      if (!isCurrent()) publish((current) => ({ ...current, phase: "cancelled", message: !isGenerativeAiOn()
        ? t("생성형 AI를 꺼 두어서 남은 이미지는 만들지 않았어요. 이미 만든 이미지는 그대로 있어요.", "Generative AI is turned off, so the remaining images were not made. Images already made are kept.")
        : t("계정·권한·프로젝트가 바뀌어 이전 요청을 중지했어요.", "The account, permission or project changed. Previous requests were stopped.") }));
      active.current = null; if (mounted.current) setBusy(false);
    } }
  }, [publish, readDocument]);
  const generateEmptyCuts = useCallback((ids?: readonly string[]) => run(
    storyEmptyCutsForBatch(readDocument().cuts, ids).map((cut) => ({ kind: "cut", id: cut.id, emptyOnly: true })),
  ), [run, readDocument]);
  const generateAll = useCallback(() => generateEmptyCuts(), [generateEmptyCuts]);
  const generateScene = useCallback((sceneId: string) => {
    const current = readDocument();
    return run(storyEmptyCutsForBatch(current.cuts, storySceneCutIds(current, sceneId))
      .map((cut) => ({ kind: "cut", id: cut.id, sceneId, emptyOnly: true })));
  }, [run, readDocument]);
  const generateCut = useCallback((id: string, options: StoryCutImageOptions = {}) => run([{ kind: "cut", id, options }]), [run]);
  const generateAsset = useCallback((id: string) => run([{ kind: "asset", id }]), [run]);
  const retryFailed = useCallback(async () => {
    if (active.current || latest.current.readOnly) return;
    const failed = statusRef.current.jobs.filter((job) => job.state === "failed");
    if (!failed.length) return;
    const scope = statusScope.current;
    const current = readDocument();
    const engine = latest.current.generator;
    if (scope?.projectId !== current.projectId) return;
    if (scope.engine !== engine || scope.configurationKey !== engine.configurationKey()) {
      publish(() => ({
        ...initialStatus,
        message: t("AI 연결이 바뀌었어요. 현재 연결로 생성하려면 대상을 다시 선택해 주세요.", "The AI connection changed. Select the items again to generate with the current connection."),
      }));
      return;
    }
    await run(failed.map(({ id, kind, options, emptyOnly, sceneId }) => ({ id, kind, options, emptyOnly, sceneId })));
  }, [publish, readDocument, run]);
  return { status: statusScope.current?.projectId === document.projectId ? status : initialStatus, busy, generateAll, generateEmptyCuts, generateScene, generateCut, generateAsset, retryFailed, cancel };
}
