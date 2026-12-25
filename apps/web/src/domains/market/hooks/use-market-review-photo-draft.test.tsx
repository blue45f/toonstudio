// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreatorMarketplaceReviewAttachment } from "@/shared/lib/creator-marketplace-review-photo-contract";
import { useMarketReviewPhotoDraft } from "./use-market-review-photo-draft";
import { deferredReviewPhoto, photoResourceId, photoAttachmentId, reviewPhotoFixture } from "../test-fixtures/review-photos";

const mocks = vi.hoisted(() => ({ owner: "buyer" as string | null, intent: vi.fn(), upload: vi.fn(), remove: vi.fn(), createUrl: vi.fn(), revokeUrl: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => mocks.owner }));
vi.mock("@/platform/api", () => ({ apiPath: (path: string) => path, isAppApiError: (error: unknown) => error instanceof Error && "code" in error }));
vi.mock("@/platform/creator-marketplace-review-photo-client", () => ({ createMarketplaceReviewPhotoIntent: mocks.intent, uploadMarketplaceReviewPhoto: mocks.upload, deleteMarketplaceReviewPhotoDraft: mocks.remove }));
const file = () => new File(["image bytes"], "review.png", { type: "image/png" });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.owner = "buyer";
  mocks.intent.mockImplementation(async (_resource: string, operationId: string) => ({ attachmentId: operationId, expiresAt: "2026-12-10T01:00:00.000Z" }));
  mocks.upload.mockImplementation(async (_resource: string, id: string) => reviewPhotoFixture(id));
  mocks.remove.mockResolvedValue(undefined);
  mocks.createUrl.mockImplementation(() => `blob:review-${mocks.createUrl.mock.calls.length}`);
  const OriginalURL = URL;
  vi.stubGlobal("URL", class extends OriginalURL { static createObjectURL = mocks.createUrl; static revokeObjectURL = mocks.revokeUrl; });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("계정별 리뷰 사진 초안", () => {
  it("마운트만으로 업로드하지 않으며 기존 사진 제거는 저장 전 서버를 바꾸지 않는다", () => {
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    expect(mocks.intent).not.toHaveBeenCalled();
    act(() => view.result.current.begin([reviewPhotoFixture()]));
    act(() => { void view.result.current.remove(photoAttachmentId); });
    expect(view.result.current.photos).toEqual([]);
    expect(view.result.current.changed).toBe(true);
    expect(view.result.current.startSave()).toEqual([]);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("파일 형식·크기·5장 상한은 서버 요청 전에 검사한다", async () => {
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([new File(["x"], "a.svg", { type: "image/svg+xml" })]));
    expect(view.result.current.issue).toBe("unsupported");
    await act(async () => view.result.current.addFiles([new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" })]));
    expect(view.result.current.issue).toBe("too-large");
    await act(async () => view.result.current.addFiles(Array.from({ length: 6 }, file)));
    expect(view.result.current.issue).toBe("too-many");
    expect(mocks.intent).not.toHaveBeenCalled();
    expect(mocks.createUrl).not.toHaveBeenCalled();
  });

  it("준비·업로드가 끝난 서버 ID만 저장 요청에 사용하고 URL이나 File은 넘기지 않는다", async () => {
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([file()]));
    const attachment = view.result.current.photos[0]?.attachment;
    expect(attachment).toBeTruthy();
    expect(view.result.current.ready).toBe(true);
    expect(view.result.current.startSave()).toEqual([attachment?.id]);
    act(() => view.result.current.markSaved());
    expect(mocks.revokeUrl).toHaveBeenCalledWith("blob:review-1");
    view.unmount();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("여러 파일을 동시에 폭주시키지 않고 순서대로 업로드한다", async () => {
    const first = deferredReviewPhoto<CreatorMarketplaceReviewAttachment>();
    mocks.upload.mockReturnValueOnce(first.promise);
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    act(() => { void view.result.current.addFiles([file(), file()]); });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    expect(mocks.intent).toHaveBeenCalledTimes(1);
    expect(view.result.current.startSave()).toBeNull();
    const firstId = mocks.intent.mock.calls.at(0)?.[1];
    if (typeof firstId !== "string") throw new Error("임시 첨부 fixture 없음");
    await act(async () => first.resolve(reviewPhotoFixture(firstId)));
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(2));
    expect(view.result.current.photos.every((photo) => photo.status === "ready")).toBe(true);
  });

  it("업로드 실패를 표시하고 명시적 재시도 후에만 준비 완료가 된다", async () => {
    mocks.upload.mockRejectedValueOnce(new Error("사진 형식을 확인하지 못했어요."));
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([file()]));
    const key = view.result.current.photos[0]?.key;
    if (!key) throw new Error("사진 초안 없음");
    expect(view.result.current.photos[0]?.status).toBe("error");
    expect(view.result.current.startSave()).toBeNull();
    await act(async () => view.result.current.retry(key));
    expect(view.result.current.ready).toBe(true);
    expect(mocks.intent).toHaveBeenCalledTimes(2);
  });

  it("취소 뒤 늦은 intent 응답은 업로드하지 않고 같은 계정의 임시본만 정리한다", async () => {
    const intent = deferredReviewPhoto<{ attachmentId: string; expiresAt: string }>();
    mocks.intent.mockReturnValueOnce(intent.promise);
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    act(() => { void view.result.current.addFiles([file()]); });
    act(() => view.result.current.cancel());
    await act(async () => intent.resolve({ attachmentId: photoAttachmentId, expiresAt: "2026-12-10T01:00:00.000Z" }));
    expect(view.result.current.photos).toEqual([]);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledWith(photoResourceId, photoAttachmentId);
    expect(mocks.revokeUrl).toHaveBeenCalledWith("blob:review-1");
  });

  it("계정 변경 직후의 늦은 업로드 결과를 숨기고 새 계정으로 이전 사진을 삭제하지 않는다", async () => {
    const upload = deferredReviewPhoto<CreatorMarketplaceReviewAttachment>();
    mocks.upload.mockReturnValueOnce(upload.promise);
    const view = renderHook(({ owner }) => useMarketReviewPhotoDraft(photoResourceId, owner), { initialProps: { owner: "buyer" } });
    act(() => { void view.result.current.addFiles([file()]); });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    mocks.owner = "another-buyer";
    view.rerender({ owner: "another-buyer" });
    expect(view.result.current.photos).toEqual([]);
    await act(async () => upload.resolve(reviewPhotoFixture()));
    expect(view.result.current.photos).toEqual([]);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("저장 요청을 시작한 뒤의 언마운트는 이미 등록됐을 수 있는 사진을 지우지 않는다", async () => {
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([file()]));
    expect(view.result.current.startSave()).toHaveLength(1);
    view.unmount();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.revokeUrl).toHaveBeenCalled();
  });

  it("임시 사진 삭제 실패는 항목을 유지하고 재시도할 수 있다", async () => {
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([file()]));
    const key = view.result.current.photos[0]?.key;
    if (!key) throw new Error("사진 초안 없음");
    mocks.remove.mockRejectedValueOnce(new Error("정리 실패"));
    await act(async () => view.result.current.remove(key));
    expect(view.result.current.photos).toHaveLength(1);
    expect(view.result.current.issue).toBe("cleanup-failed");
    await act(async () => view.result.current.retryCleanup());
    expect(view.result.current.photos).toHaveLength(0);
  });

  it.each(["ready-response-lost", "deleting"] as const)("서버가 %s인 업로드 실패는 새 예약으로 재시도한다", async (state) => {
    mocks.upload.mockRejectedValueOnce(new Error(state));
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([file()]));
    const key = view.result.current.photos[0]?.key;
    const previousId = mocks.intent.mock.calls.at(0)?.[1];
    if (!key || typeof previousId !== "string") throw new Error("실패한 업로드 fixture 없음");
    mocks.upload.mockImplementation(async (_resource: string, id: string) => {
      if (id === previousId) throw new Error("409: closed attachment");
      return reviewPhotoFixture(id);
    });
    await act(async () => view.result.current.retry(key));
    expect(mocks.remove).toHaveBeenCalledWith(photoResourceId, previousId);
    expect(mocks.intent).toHaveBeenCalledTimes(2);
    expect(mocks.intent.mock.calls.at(1)?.[1]).not.toBe(previousId);
    expect(view.result.current.photos[0]?.key).toBe(key);
    expect(view.result.current.photos[0]?.attachment?.id).not.toBe(previousId);
    expect(view.result.current.ready).toBe(true);
  });

  it("intent 응답만 유실되면 같은 operationId로 ID를 회수하고 파일을 한 번 업로드한다", async () => {
    mocks.intent.mockRejectedValueOnce(new Error("intent response lost"));
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([file()]));
    const key = view.result.current.photos[0]?.key;
    if (!key) throw new Error("사진 초안 없음");
    const operationId = mocks.intent.mock.calls.at(0)?.[1];
    await act(async () => view.result.current.retry(key));
    expect(mocks.intent.mock.calls.at(1)?.[1]).toBe(operationId);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(view.result.current.ready).toBe(true);
  });

  it("미확인 intent가 만료됐다는 서버 응답 후에는 새 operationId로 다시 예약한다", async () => {
    mocks.intent.mockRejectedValueOnce(new Error("intent response lost"));
    mocks.intent.mockRejectedValueOnce(Object.assign(new Error("expired intent"), { status: 409, code: "review_attachment_intent_expired" }));
    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => view.result.current.addFiles([file()]));
    const key = view.result.current.photos[0]?.key;
    if (!key) throw new Error("사진 초안 없음");
    await act(async () => view.result.current.retry(key));
    expect(view.result.current.ready).toBe(false);
    await act(async () => view.result.current.retry(key));
    expect(mocks.intent.mock.calls.at(1)?.[1]).toBe(mocks.intent.mock.calls.at(0)?.[1]);
    expect(mocks.intent.mock.calls.at(2)?.[1]).not.toBe(mocks.intent.mock.calls.at(0)?.[1]);
    expect(view.result.current.ready).toBe(true);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
  });

  it("WebP 파일은 브라우저에서 PNG로 변환한 뒤 업로드한다", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 640, height: 480, close }));
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      if (tag === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage: vi.fn() }),
          toBlob: (cb: (blob: Blob | null) => void) => cb(new Blob(["png-data"], { type: "image/png" })),
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tag);
    }) as typeof document.createElement);

    const view = renderHook(() => useMarketReviewPhotoDraft(photoResourceId, "buyer"));
    await act(async () => {
      await view.result.current.addFiles([new File(["webp-bytes"], "photo.webp", { type: "image/webp" })]);
    });

    expect(view.result.current.ready).toBe(true);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    const uploadedFile = mocks.upload.mock.calls[0]?.[2] as File;
    expect(uploadedFile.type).toBe("image/png");
    expect(uploadedFile.name).toBe("photo.png");
    expect(close).toHaveBeenCalledTimes(1);
  });
});
