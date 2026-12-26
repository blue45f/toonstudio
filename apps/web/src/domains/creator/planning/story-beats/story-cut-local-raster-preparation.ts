import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyCutLocalEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { STORY_LOCAL_PNG_MAX_DIMENSION } from "./story-local-conti-png-limits";

export type LocalCutEditCommit = (
  updater: (previous: PlotrDocumentState) => PlotrDocumentState,
  notice?: string,
  guard?: () => boolean,
) => boolean | void | Promise<boolean | void>;

export type PreparedCutSources = ReadonlyMap<string, RawRgbaBuffer>;

const MAX_PREPARED_BYTES = 24 * 1024 * 1024;
const LOCAL_BROWSER_RASTER = /^data:image\/(?:jpeg|webp);base64,/u;

export async function decodeStoryCutLocalBrowserRaster(source: string, signal?: AbortSignal): Promise<RawRgbaBuffer> {
  signal?.throwIfAborted();
  if (!LOCAL_BROWSER_RASTER.test(source)) throw new Error("컷에 저장된 JPEG·정적 WebP 원본만 확인해 주세요.");
  const { decodeVerifiedStoryColorBitmap, inspectStoryColorBytes, storyColorBlobFromDataUrl } = await import("./story-color-source");
  signal?.throwIfAborted();
  const blob = storyColorBlobFromDataUrl(source);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  signal?.throwIfAborted();
  const { width, height } = inspectStoryColorBytes(bytes, blob.type);
  if (Math.max(width, height) > STORY_LOCAL_PNG_MAX_DIMENSION) throw new Error("로컬 편집은 768픽셀 이하의 이미지만 지원해요. 원본은 변경하지 않았어요.");
  // Use the same EXIF orientation as the preview <img>. A 90° orientation
  // that changes dimensions is rejected by the verified bitmap boundary.
  const bitmap = await decodeVerifiedStoryColorBitmap(blob, width, height, signal, "from-image", "premultiply");
  try {
    signal?.throwIfAborted();
    const surface = document.createElement("canvas");
    surface.width = width;
    surface.height = height;
    const context = surface.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("이 브라우저에서 원본 이미지의 픽셀을 확인하지 못했어요.");
    context.drawImage(bitmap, 0, 0);
    return { width, height, pixels: new Uint8Array(context.getImageData(0, 0, width, height).data) };
  } finally {
    bitmap.close();
  }
}

export function applyPreparedStoryCutEdit(options: {
  readonly snapshot: PlotrDocumentState;
  readonly targetIds: readonly string[];
  readonly lineartOnly: boolean;
  readonly commit: LocalCutEditCommit;
  readonly edit: (current: PlotrDocumentState, sources: PreparedCutSources) => PlotrDocumentState;
  readonly notice: string;
  readonly signal?: AbortSignal;
  readonly requireSameCutList?: boolean;
  readonly decode?: typeof decodeStoryCutLocalBrowserRaster;
}): ReturnType<LocalCutEditCommit> {
  const { snapshot, targetIds, lineartOnly, commit, edit, notice, signal, requireSameCutList } = options;
  const ids = new Set(targetIds);
  const targets = snapshot.cuts.filter((cut) => ids.has(cut.id))
    .map((cut) => ({ id: cut.id, source: storyCutLocalEditSource(cut, lineartOnly),
      outputUrl: cut.generatedImage?.dataUrl, outputFingerprint: cut.generatedImage?.inputFingerprint,
      outputCreatedAt: cut.generatedImage?.createdAtIso }));
  if (targets.length !== targetIds.length || signal?.aborted) return false;
  const pending = targets.filter((target): target is typeof target & { source: string } =>
    target.source !== undefined && LOCAL_BROWSER_RASTER.test(target.source));
  // PNG and blank-source edits use the existing synchronous, exact path.
  if (!pending.length) return commit(current => edit(current, new Map()), notice);
  const authUserId = getAuthUserId(), revision = getAuthSessionRevision();
  const live = () => !signal?.aborted && getAuthUserId() === authUserId && getAuthSessionRevision() === revision;
  const sameSources = (current: PlotrDocumentState) => {
    if (current.projectId !== snapshot.projectId || (requireSameCutList && current.cuts.length !== targetIds.length)) return false;
    const currentCuts = new Map(current.cuts.map(cut => [cut.id, cut]));
    // 선화가 그대로여도 해독 중 다른 도구가 출력 컷을 교체/복원했으면 최신 편집을 보존한다.
    return targets.every(target => {
      const cut = currentCuts.get(target.id);
      return cut !== undefined && storyCutLocalEditSource(cut, lineartOnly) === target.source
        && cut.generatedImage?.dataUrl === target.outputUrl
        && cut.generatedImage?.inputFingerprint === target.outputFingerprint
        && cut.generatedImage?.createdAtIso === target.outputCreatedAt;
    });
  };
  const confirmSources = (current: PlotrDocumentState) => {
    if (!sameSources(current)) throw new Error("편집 중 컷 원본이 바뀌었어요. 현재 원본은 변경하지 않았어요.");
  };
  return (async () => {
    const prepared = new Map<string, RawRgbaBuffer>();
    let preparedBytes = 0;
    try {
      for (const { id, source } of pending) {
        if (!live()) return false;
        const raster = await (options.decode ?? decodeStoryCutLocalBrowserRaster)(source, signal);
        preparedBytes += raster.pixels.byteLength;
        if (preparedBytes > MAX_PREPARED_BYTES) throw new Error("한 번에 처리할 수 있는 이미지의 크기를 넘었어요. 컷을 나눠 편집해 주세요.");
        prepared.set(id, raster);
      }
    } catch (cause) {
      if (!live()) return false;
      return commit(current => {
        confirmSources(current);
        throw new Error(cause instanceof Error ? `${cause.message} 원본을 그대로 유지했어요.` : "이미지를 해독하지 못했어요. 원본은 변경하지 않았어요.");
      }, undefined, live);
    }
    if (!live()) return false;
    return commit(current => { confirmSources(current); return edit(current, prepared); }, notice, live);
  })();
}
