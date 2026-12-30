// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAuthSession, getAuthUserId, persistSession } from "@/platform/auth-session-bridge";
import { useApp } from "@/shared/lib/store";
import type { Bg3dModelImportItem } from "../bg3d/bg3d-model-library";
import { saveGenerated3dModelToBg3dLibrary } from "./studio-ai-3d-seed-handoff";

const { save } = vi.hoisted(() => ({
  save: vi.fn<(item: Bg3dModelImportItem, options: { signal: AbortSignal }) => Promise<void>>(),
}));
vi.mock("../bg3d/bg3d-model-library", () => ({ saveVerifiedBg3dModelV12: save }));
const initialSession = getAuthSession();
const original = useApp.getState();
const revision = "3drev_" + "a".repeat(24);
const stored = vi.fn();

beforeEach(() => {
  persistSession({ user: { id: "작가" } });
  useApp.setState({ userId: "작가", authGeneration: 3 });
  save.mockReset().mockImplementation(async ({ file }, { signal }) => {
    const owner = getAuthUserId();
    const bytes = await file.arrayBuffer();
    signal.throwIfAborted();
    stored(owner, bytes);
  });
});
afterEach(() => {
  persistSession(initialSession);
  useApp.setState({ userId: original.userId, authGeneration: original.authGeneration });
  stored.mockClear();
  vi.restoreAllMocks();
});

describe("생성 GLB의 원고와 보관함 계정", () => {
  it("보관함이 먼저 계정을 정하고, 검증에 쓸 바이트만 한 번 읽는다", async () => {
    const blob = new Blob(["glb"]);
    const read = vi.spyOn(blob, "arrayBuffer");
    const { signal } = new AbortController();
    await saveGenerated3dModelToBg3dLibrary(blob, revision, "작가", signal);
    expect(read).toHaveBeenCalledOnce();
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      file: expect.objectContaining({ name: revision + ".glb", size: blob.size, type: "model/gltf-binary" }),
      rights: { status: "unknown", commercialUse: false, attributionRequired: false },
      ingress: { kind: "studio-generated", modelFileExport: "allowed" },
    }), { signal });
    expect(stored).toHaveBeenCalledExactlyOnceWith("작가", await read.mock.results[0].value);
  });

  it.each(["다른 계정", undefined])("원고 소유자가 일치하지 않으면 저장 요청을 보내지 않는다 (%s)", async owner => {
    await expect(saveGenerated3dModelToBg3dLibrary(new Blob(["glb"]), revision, owner, new AbortController().signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(save).not.toHaveBeenCalled();
  });

  it("저장 모듈을 기다리는 사이 로그아웃했다 돌아오면 파일을 열지 않는다", async () => {
    const task = saveGenerated3dModelToBg3dLibrary(new Blob(["glb"]), revision, "작가", new AbortController().signal);
    persistSession(null);
    persistSession({ user: { id: "작가" } });
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
    expect(save).not.toHaveBeenCalled();
  });

  it.each(["다른 계정", "재로그인", "원고 세대", "닫기"])("바이트 판독 도중 %s 변경 후 저장하지 않는다", async reason => {
    const controller = new AbortController();
    const blob = new Blob(["glb"]);
    const pending = Promise.withResolvers<ArrayBuffer>();
    const read = vi.spyOn(blob, "arrayBuffer").mockReturnValue(pending.promise);
    const task = saveGenerated3dModelToBg3dLibrary(blob, revision, "작가", controller.signal);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    if (reason === "닫기") controller.abort();
    else if (reason === "원고 세대") useApp.setState({ authGeneration: 4 });
    else if (reason === "다른 계정") persistSession({ user: { id: "다른 작가" } });
    else { persistSession(null); persistSession({ user: { id: "작가" } }); }
    pending.resolve(new ArrayBuffer(3));
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
    expect(stored).not.toHaveBeenCalled();
  });

  it("저장 완료 직전에 계정이 바뀌면 다른 사용자에게 성공으로 알리지 않는다", async () => {
    save.mockImplementationOnce(async () => { persistSession({ user: { id: "다른 작가" } }); });
    await expect(saveGenerated3dModelToBg3dLibrary(new Blob(["glb"]), revision, "작가", new AbortController().signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(save).toHaveBeenCalledOnce();
  });
});
