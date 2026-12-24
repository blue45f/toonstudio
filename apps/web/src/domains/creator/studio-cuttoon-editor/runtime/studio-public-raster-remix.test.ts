// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { deflateSync } from "node:zlib";
import { sha256HexPortable } from "../../studio-sha256";
import { hydrateStudioPublicRasterRemix } from "./studio-public-raster-remix";
import { creatorWorkSnapshotToStudioProject } from "../../studio-creator-work-project";
import { loadPixelEditImage } from "../../canvas/studio-canvas-image-io";
import type { WorkDetail } from "@/platform/creator-client";

vi.mock("../../canvas/studio-canvas-image-io", () => ({
  studioCanvasDecodedPixelLimit: () => 100000,
  loadPixelEditImage: vi.fn(async () => ({ naturalWidth: 100, naturalHeight: 100 })),
}));
vi.mock("../../drawing/vector-fill-reference-io", () => ({
  blobToDataUrl: async () => "data:image/png;base64," + Buffer.from(png).toString("base64"),
}));

function chunk(type: string, data: Uint8Array) {
  const buf = Buffer.alloc(data.length + 12);
  buf.writeUInt32BE(data.length, 0);
  buf.write(type, 4);
  Buffer.from(data).copy(buf, 8);
  let crc = 0xffffffff;
  for (const byte of buf.subarray(4, -4)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  buf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, buf.length - 4);
  return buf;
}
const ihdr = Buffer.from([0,0,0,100,0,0,0,100,8,6,0,0,0]);
const raster = Buffer.alloc(401 * 100);
for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) raster.set([255,0,0,255], y * 401 + 1 + x * 4);
const png = Uint8Array.from(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raster)), chunk("IEND", new Uint8Array())]));
const sourceId = "work-1";
const source = `/api/creator/works/${sourceId}/media/pages/0/${sha256HexPortable(png)}`;
const work: WorkDetail = {
  id: sourceId, title: "원작", description: "", cover: "", tags: [], titleId: null,
  status: "published", format: "upload", isOwner: false, pages: [source],
  author: { id: "owner", name: "작가", avatar: "" },
  likes: 0, comments: 0, views: 0, liked: false, createdAt: "2026-01-01T00:00:00Z",
  doc: { publicDraftRasterOnly: true },
};
afterEach(() => vi.unstubAllGlobals());

describe("public raster remix hydration", () => {
  it("verifies public media bytes and turns them into exactly one editable raster layer per page", async () => {
    const fetcher = vi.fn(async () => new Response(png, { headers: { "content-type": "image/png" } }));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const result = await hydrateStudioPublicRasterRemix(work, sourceId, signal);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(source, { credentials: "omit", cache: "no-store", redirect: "error", signal });
    const project = creatorWorkSnapshotToStudioProject(result);
    expect(project.pagesList).toHaveLength(1);
    expect(project.pagesList[0]).toMatchObject({ canvasW: 100, canvasH: 100, elements: [{ type: "image", src: "data:image/png;base64," + Buffer.from(png).toString("base64"), width: 100, height: 100 }] });
    expect(result.doc).not.toHaveProperty("publicDraftRasterOnly");
    expect(result.doc).not.toHaveProperty("master");
    expect(loadPixelEditImage).toHaveBeenCalledTimes(1);
  });
  it.each([
    { ...work, isOwner: true }, { ...work, revision: 7 }, { ...work, status: "draft" },
    { ...work, doc: {} }, { ...work, doc: { publicDraftRasterOnly: false } },
    { ...work, doc: { publicDraftRasterOnly: true, pagesList: [] } },
    { ...work, pages: [source.replace("work-1", "other-work")] },
    { ...work, pages: [source.replace("/0/", "/1/")] },
  ])("rejects a source without proven public raster provenance", async (bad) => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(hydrateStudioPublicRasterRemix(bad, sourceId, new AbortController().signal)).rejects.toThrow(/공개된 원고/u);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects changed bytes before producing any editable layer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(Uint8Array.from([1,2,3]), { headers: { "content-type": "image/png" } })));
    await expect(hydrateStudioPublicRasterRemix(work, sourceId, new AbortController().signal)).rejects.toThrow(/공개된 원고/u);
  });
});
