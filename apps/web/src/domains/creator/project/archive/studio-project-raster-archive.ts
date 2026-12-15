import { collectStudioBundleArchiveAttachments } from "../../catalog/studio-bundle-project-archive";
import { collectStudioBg3dBackplateArchiveAttachments, verifyStudioBg3dBackplateArchive,
  type StudioBg3dBackplateArchiveEvidence } from "../../bg3d/studio-bg3d-backplate-archive";
import type { StudioProjectFile } from "../project-file";

/** 번들 이미지와 사용자가 가져온 장면 배경을 동일한 raster 아카이브 경계로 전달한다. */
export async function collectStudioRasterArchiveAttachments(...args: Parameters<typeof collectStudioBundleArchiveAttachments>): Promise<Awaited<ReturnType<typeof collectStudioBundleArchiveAttachments>>> {
  const [project, limits, options = {}] = args;
  const bundle = await collectStudioBundleArchiveAttachments(project, limits, options);
  const backplates = await collectStudioBg3dBackplateArchiveAttachments(project, options);
  return { attachments: [...bundle.attachments, ...backplates], assertSuppliedReferences: bundle.assertSuppliedReferences };
}

export async function verifyStudioBg3dProjectArchiveBodies(project: StudioProjectFile,
  read: (hash: `sha256:${string}`) => Promise<Uint8Array | null>, evidence: readonly StudioBg3dBackplateArchiveEvidence[]): Promise<void> {
  await verifyStudioBg3dBackplateArchive(project, read, evidence);
  const { verifyStudioBg3dSixPassProjectArchiveBodies } = await import("../../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-project-archive");
  await verifyStudioBg3dSixPassProjectArchiveBodies(project, read);
}
