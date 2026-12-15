import { hasStudioLinked3dPassProjectArchiveReferences } from "./linked-3d-pass-project-archive";
import { hasStudioBg3dSixPassProjectBundles } from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-project-contract";

import type { StudioLinked3dPassCloudUploadReceipt } from "./linked-3d-pass-cloud-sync";
import type { StudioProjectFile } from "../project/project-file";

export class StudioLinked3dPassCloudProjectError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "StudioLinked3dPassCloudProjectError";
  }
}

/**
 * Uploads only when the exact canonical project contains linked-pass receipts. Ordinary documents
 * never probe OPFS or load the work-asset transport chunk.
 */
export async function ensureStudioLinked3dPassCloudProject(input: {
  readonly workId: string;
  readonly project: StudioProjectFile;
  readonly signal?: AbortSignal;
}): Promise<readonly StudioLinked3dPassCloudUploadReceipt[]> {
  if (!hasStudioLinked3dPassProjectArchiveReferences(input.project)) {
    return Object.freeze([]);
  }
  if (hasStudioBg3dSixPassProjectBundles(input.project)) {
    const { ensureStudioBg3dSixPassCloudProject } = await import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-cloud-project");
    await ensureStudioBg3dSixPassCloudProject(input);
  }
  const [
    { ensureStudioLinked3dPassCloudArtifacts },
    { acquireStudioLinked3dPassProductAuthority },
  ] = await Promise.all([
    import("./linked-3d-pass-cloud-sync"),
    import("./linked-3d-pass-product-authority"),
  ]);
  return await ensureStudioLinked3dPassCloudArtifacts({
    workId: input.workId,
    project: input.project,
    authority: await acquireStudioLinked3dPassProductAuthority(),
    signal: input.signal,
  });
}

/**
 * Restores every exact cloud PNG and owner receipt before exposing a canonical project to Studio.
 * The callback is the sole apply boundary and may reject a stale route by returning `false`.
 */
export async function hydrateStudioLinked3dPassCloudProject<T>(input: {
  readonly workId: string;
  readonly project: StudioProjectFile;
  readonly apply: (project: StudioProjectFile) => T | false | Promise<T | false>;
  readonly signal?: AbortSignal;
}): Promise<T> {
  if (!hasStudioLinked3dPassProjectArchiveReferences(input.project)) {
    const result = await input.apply(input.project);
    if (result === false) {
      throw new StudioLinked3dPassCloudProjectError(
        "Studio가 현재 경로와 다른 작품의 cloud hydration을 거절했어요.",
      );
    }
    return result;
  }
  const [
    { hydrateStudioLinked3dPassCloudArtifacts },
    { acquireStudioLinked3dPassProductAuthority },
  ] = await Promise.all([
    import("./linked-3d-pass-cloud-sync"),
    import("./linked-3d-pass-product-authority"),
  ]);
  const authority = await acquireStudioLinked3dPassProductAuthority();
  const hydrateLegacy = async (project: StudioProjectFile) => await hydrateStudioLinked3dPassCloudArtifacts({
    ...input, project, authority,
  });
  if (hasStudioBg3dSixPassProjectBundles(input.project)) {
    const { hydrateStudioBg3dSixPassCloudProject } = await import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-cloud-project");
    return await hydrateStudioBg3dSixPassCloudProject({ ...input, apply: hydrateLegacy });
  }
  return await hydrateLegacy(input.project);
}
