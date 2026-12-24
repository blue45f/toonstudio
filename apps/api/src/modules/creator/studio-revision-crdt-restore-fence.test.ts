import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { STUDIO_CRDT_RASTER_ROOT_NAMES } from "@toonstudio/contracts/studio-crdt-raster-document-contract";
import { canonicalStudioRasterJson } from "@toonstudio/contracts/studio-crdt-raster-json";
import { createStudioFilterMaskSurfaceSpec } from "@toonstudio/contracts/studio-filter-mask-surface-spec";

import {
  loadStudioCrdtDocumentInTransaction,
  type DrizzleStudioCrdtTransaction,
  type StudioCrdtHydrationState,
} from "./studio-crdt.repository";
import { hasValidStudioCrdtRootSchema } from "./studio-crdt-root-schema";
import { mapCreatorWorkRevisionRestoreError } from "./creator-error-mapping";
import { CreatorWorkRevisionConflictError, CreatorWorkRevisionNotFoundError } from "../../server/creator-work-revisions";
import { StudioRevisionCrdtRestoreConflict, assertStudioRevisionCrdtRestoreAligned } from "./studio-revision-crdt-restore-fence";

vi.mock("./studio-crdt.repository", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-crdt.repository")>(),
  loadStudioCrdtDocumentInTransaction: vi.fn(),
}));

const transaction = {} as DrizzleStudioCrdtTransaction;
const workId = "work-a";
const document = (bg: string) => ({ version: 2, pagesList: [{ id: "page-a", elements: [], bg, bgGrad: null, canvasH: 1080 }] });
const old = document("#ffffff"), latest = document("#222222");
const conflict = { status: 409, response: { code: "studio_revision_crdt_restore_conflict" } };

function durablePage(suffix: boolean, raster = false): StudioCrdtHydrationState {
  const doc = new Y.Doc();
  try {
    doc.getMap("studio-pages").set("page-a", true);
    const page = doc.getMap("studio-page:page-a");
    for (const [key, value] of Object.entries({ id: "page-a", payloadVersion: 1, deleted: false,
      "prop:bg": "#ffffff", "prop:bgGrad": null, "prop:canvasH": 1080 })) page.set(key, value);
    const order = new Y.Map(); order.set("pageId", "page-a"); order.set("active", true);
    doc.getArray("page-order").push([order]);
    const base = Y.encodeStateAsUpdate(doc), vector = Y.encodeStateVector(doc);
    page.set("prop:bg", "#222222");
    if (raster) {
      const surface = createStudioFilterMaskSurfaceSpec({ surfaceId: "filter-mask:v1:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", width: 1, height: 1 });
      doc.getMap(STUDIO_CRDT_RASTER_ROOT_NAMES[0]).set(surface.surfaceId, canonicalStudioRasterJson(surface));
    }
    expect(hasValidStudioCrdtRootSchema(doc)).toBe(true);
    return {
      snapshot: { workId, snapshot: suffix ? base : Y.encodeStateAsUpdate(doc), compactedSequence: 1n, updatedAt: new Date(0) },
      updates: suffix ? [{ workId, sequence: 2n, updateId: "update-a", actorUserId: "owner", payload: Y.encodeStateAsUpdate(doc, vector), createdAt: new Date(1) }] : [],
    };
  } finally { doc.destroy(); }
}

afterEach(() => vi.clearAllMocks());

describe("공동 편집 기록과 서버 revision 복원 경계", () => {
  it("공동 편집 이력이 없는 원고는 정상 복원한다", async () => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue({ snapshot: null, updates: [] });
    await expect(assertStudioRevisionCrdtRestoreAligned(transaction, workId, old)).resolves.toBeUndefined();
  });

  it.each([false, true])("compacted=%s 기록의 실제 페이지가 다르면 구 서버 버전 복원을 거절한다", async suffix => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durablePage(suffix));
    await expect(assertStudioRevisionCrdtRestoreAligned(transaction, workId, old)).rejects.toMatchObject(conflict);
    // 편집 정보는 이미 같은 값이면 별도 revision 메타데이터 복원은 허용한다.
    await expect(assertStudioRevisionCrdtRestoreAligned(transaction, workId, latest)).resolves.toBeUndefined();
    expect(loadStudioCrdtDocumentInTransaction).toHaveBeenCalledWith(transaction, workId);
  });

  it("복원 요청에 페이지가 없어 공유 기록과 일치시킬 수 없으면 거절한다", async () => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durablePage(true));
    await expect(assertStudioRevisionCrdtRestoreAligned(transaction, workId, {})).rejects.toMatchObject(conflict);
  });
  it("JSON이 같아도 과거 픽셀을 증명할 revision sequence가 없으면 raster 복원을 거절한다", async () => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durablePage(false, true));
    await expect(assertStudioRevisionCrdtRestoreAligned(transaction, workId, latest)).rejects.toMatchObject(conflict);
  });

});


it("공동 기록 충돌과 기존 revision 오류의 상태·응답 계약을 그대로 보존한다", () => {
  const refusal = new StudioRevisionCrdtRestoreConflict();
  expect(mapCreatorWorkRevisionRestoreError(refusal)).toBe(refusal);
  expect(mapCreatorWorkRevisionRestoreError(new CreatorWorkRevisionConflictError(8))).toMatchObject({
    status: 409, response: { code: "creator_work_revision_conflict", currentRevision: 8 },
  });
  expect(mapCreatorWorkRevisionRestoreError(new CreatorWorkRevisionNotFoundError()).getStatus()).toBe(404);
  expect(mapCreatorWorkRevisionRestoreError(new Error("internal")).getStatus()).toBe(400);
});
