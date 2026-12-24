import { describe, expect, it } from "vitest";
import { buildStudioProjectArchive, collectStudioBg3dProjectArchivePlan, importStudioProjectArchive } from "../project-archive";

function project(src: string, extra: Record<string, unknown> = {}) {
  return { version: 2, title: "Archive proof", description: "", tagsText: "", currentPageId: "p", webtoonTheme: "classic", panelGutter: 24,
    pagesList: [{ id: "p", bg: "#fff", bgGrad: null, canvasH: 1080, elements: [{ id: "i", type: "image", x: 0, y: 0, width: 10, height: 10, rotation: 0, src }] }], ...extra };
}
const rasterBytes = Uint8Array.from({ length: 16_384 }, (_, index) => index < 8 ? [137, 80, 78, 71, 13, 10, 26, 10][index]! : index % 251);
const raster = `data:image/png;base64,${Buffer.from(rasterBytes).toString("base64")}`;
const limits = { maxProjectBytes: 2048, maxAttachmentBytes: 32_768, maxTotalAttachmentBytes: 32_768 };
const options = { limits, crc32ExecutionMode: "direct-headless" as const };

describe("archive preflight distinguishes bounded embedded raster bytes from canonical JSON", () => {
  it("externalizes the large original before charging its canonical project JSON size", async () => {
    const input = project(raster);
    const plan = collectStudioBg3dProjectArchivePlan(input, { limits });
    expect((plan.project.pagesList[0]!.elements[0] as { src: string }).src).toBe(raster);
    const output = await buildStudioProjectArchive({ project: input }, options);
    expect(output.manifest.project.byteSize).toBeLessThan(limits.maxProjectBytes);
    expect(output.manifest.attachments).toHaveLength(1);
    expect(output.manifest.attachments[0]).toMatchObject({ byteSize: rasterBytes.byteLength, mimeType: "image/png" });
    const imported = await importStudioProjectArchive(output.blob, { limits });
    expect((imported.project.pagesList[0]!.elements[0] as { src: string }).src).toBe(raster);
    await expect(importStudioProjectArchive(output.blob, { limits: { ...limits, maxProjectBytes: output.manifest.project.byteSize - 1 } })).rejects.toMatchObject({ code: "PROJECT_SIZE_LIMIT" });
  });
  it("does not loosen ordinary or unsupported inline JSON limits", async () => {
    for (const input of [project("image.png", { description: "x".repeat(4096) }), project("data:image/svg+xml," + "x".repeat(4096))]) {
      await expect(buildStudioProjectArchive({ project: input }, options)).rejects.toMatchObject({ code: "PROJECT_SIZE_LIMIT" });
    }
  });
  it("denies oversize candidate and aggregate raster input before extracting", async () => {
    await expect(buildStudioProjectArchive({ project: project(raster) }, { ...options, limits: { ...limits, maxAttachmentBytes: 4096 } })).rejects.toMatchObject({ code: "ATTACHMENT_SIZE_LIMIT" });
    const twice = project(raster, { referenceRaster: raster });
    await expect(buildStudioProjectArchive({ project: twice }, { ...options, limits: { ...limits, maxTotalAttachmentBytes: 24_000 } })).rejects.toMatchObject({ code: "ATTACHMENT_SIZE_LIMIT" });
    await expect(buildStudioProjectArchive({ project: twice }, { ...options, limits: { ...limits, maxAttachments: 1 } })).rejects.toMatchObject({ code: "ATTACHMENT_COUNT_LIMIT" });
  });
  it("still validates MIME signatures on candidate strings instead of declaring them trusted assets", async () => {
    const invalid = `data:image/png;base64,${Buffer.alloc(8192).toString("base64")}`;
    await expect(buildStudioProjectArchive({ project: project(invalid) }, options)).rejects.toMatchObject({ code: "MIME_SIGNATURE_MISMATCH" });
    await expect(buildStudioProjectArchive({ project: project("data:image/png;base64," + "!".repeat(8192)) }, options)).rejects.toMatchObject({ code: "MIME_SIGNATURE_MISMATCH" });
  });
});
