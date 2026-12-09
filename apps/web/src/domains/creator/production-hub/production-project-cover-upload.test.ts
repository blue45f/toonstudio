// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prepareProductionProjectCoverUpload, PRODUCTION_PROJECT_COVER_MAX_BYTES } from "./production-project-cover-upload";

const request = vi.hoisted(() => ({ post: vi.fn(), json: vi.fn<() => Promise<unknown>>() }));
vi.mock("@/platform/api", () => ({
  api: { raw: { post: request.post } },
  apiPath: (path: string) => `/api${path}`,
}));

const prepared = { coverImageUrl: "data:image/png;base64,AA==", width: 16, height: 12, byteSize: 1, mimeType: "image/png" };
beforeEach(() => { request.post.mockReset().mockReturnValue({ json: request.json }); request.json.mockReset().mockResolvedValue(prepared); });

describe("제작 표지 실제 파일 업로드 클라이언트", () => {
  it("원본 File을 multipart로 서버에 보내고 응답을 파싱한다", async () => {
    const file = new File(["png"], "cover.png", { type: "image/png" });
    const controller = new AbortController();
    await expect(prepareProductionProjectCoverUpload("project / one", file, controller.signal)).resolves.toEqual(prepared);
    expect(request.post).toHaveBeenCalledTimes(1);
    const call = request.post.mock.calls[0];
    if (!call) throw new Error("upload request missing");
    expect(call[0]).toBe("/api/production/projects/project%20%2F%20one/cover/prepare");
    const options: unknown = call[1];
    expect(options).toMatchObject({ signal: controller.signal, retry: 0, timeout: 60_000 });
    if (typeof options !== "object" || options === null || !("body" in options) || !(options.body instanceof FormData)) throw new Error("multipart body missing");
    expect(options.body.get("file")).toEqual(file);
    expect([...options.body.keys()]).toEqual(["file"]);
  });
  it("5MiB 초과와 지원하지 않는 파일은 네트워크 요청 전에 차단한다", async () => {
    const signal = new AbortController().signal;
    await expect(prepareProductionProjectCoverUpload("p", new File([new Uint8Array(PRODUCTION_PROJECT_COVER_MAX_BYTES + 1)], "large.png", { type: "image/png" }), signal)).rejects.toThrow();
    await expect(prepareProductionProjectCoverUpload("p", new File(["webp"], "cover.webp", { type: "image/webp" }), signal)).rejects.toThrow();
    expect(request.post).not.toHaveBeenCalled();
  });
  it("준비 응답의 비정상 URL·크기를 정본 값으로 받지 않는다", async () => {
    request.json.mockResolvedValue({ ...prepared, width: 1024 });
    await expect(prepareProductionProjectCoverUpload("p", new File(["png"], "cover.png", { type: "image/png" }), new AbortController().signal)).rejects.toThrow();
    request.json.mockResolvedValue({ ...prepared, coverImageUrl: "https://unexpected.test/cover.png" });
    await expect(prepareProductionProjectCoverUpload("p", new File(["png"], "cover.png", { type: "image/png" }), new AbortController().signal)).rejects.toThrow();
  });
});
