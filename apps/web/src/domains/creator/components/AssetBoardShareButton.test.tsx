// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AssetBoardShareButton } from "./AssetBoardShareButton";

import { useI18n } from "@/shared/lib/i18n";

const mocks = vi.hoisted(() => ({
  ownerId: "member-a" as string | null, revision: 1,
  shrink: vi.fn(), stage: vi.fn(), navigate: vi.fn(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.ownerId,
  getAuthSessionRevision: () => mocks.revision,
}));
vi.mock("@/shared/lib/image-attach", () => ({ fileToAttachmentDataUrl: mocks.shrink }));
vi.mock("@/domains/community/public/creation-share", () => ({ stageCreationShareDraft: mocks.stage }));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4//8/AwAI/AL+Xx+/AAAAAElFTkSuQmCC";
const attachment = "data:image/webp;base64,UklGRgAAAABXRUJQ";
const asset = { id: "image-a", name: "나의 이미지", dataUrl: png };

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("테스트 Promise가 초기화되지 않았어요."); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function shareButton() {
  return screen.getByRole<HTMLButtonElement>("button", { name: /그룹 보드에 공유 준비/u });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.ownerId = "member-a";
  mocks.revision = 1;
  mocks.shrink.mockResolvedValue(attachment);
  mocks.stage.mockReturnValue({ id: "draft-a", url: "/community/creation-share?draft=draft-a" });
  useI18n.setState({ lang: "ko" });
});
afterEach(cleanup);

it("중복 클릭을 막고 축소한 이미지와 원래 이름만 로컬 공유 준비에 넘긴다", async () => {
  const pending = deferred<string>();
  mocks.shrink.mockReturnValueOnce(pending.promise);
  render(<StrictMode><AssetBoardShareButton asset={asset} /></StrictMode>);
  fireEvent.click(shareButton());
  fireEvent.click(shareButton());
  await waitFor(() => expect(mocks.shrink).toHaveBeenCalledTimes(1));
  expect(shareButton().disabled).toBe(true);
  expect(shareButton().getAttribute("aria-busy")).toBe("true");
  const file: File = mocks.shrink.mock.calls[0][0];
  expect(file).toBeInstanceOf(File);
  expect(file.type).toBe("image/png");
  expect(file.size).toBeGreaterThan(0);
  expect(mocks.stage).not.toHaveBeenCalled();
  await act(async () => { pending.resolve(attachment); });
  await waitFor(() => expect(mocks.stage).toHaveBeenCalledTimes(1));
  expect(mocks.stage).toHaveBeenCalledWith({
    source: "image", title: asset.name, text: asset.name, images: [attachment],
  }, "member-a", expect.any(Function));
  const canAccess: () => boolean = mocks.stage.mock.calls[0][2];
  expect(canAccess()).toBe(true);
  mocks.revision += 1;
  expect(canAccess()).toBe(false);
  expect(mocks.navigate).toHaveBeenCalledWith("/community/creation-share?draft=draft-a");
});

it("로그인이 없으면 이미지를 변환하거나 초안을 저장하지 않는다", () => {
  mocks.ownerId = null;
  render(<AssetBoardShareButton asset={asset} />);
  fireEvent.click(shareButton());
  expect(screen.getByRole("alert").textContent).toContain("로그인한 뒤");
  expect(mocks.shrink).not.toHaveBeenCalled();
  expect(mocks.stage).not.toHaveBeenCalled();
});

it("100자를 넘는 이름은 자르거나 원본을 바꾸지 않고 수정 안내를 한다", () => {
  const longName = "원".repeat(101);
  const namedAsset = { ...asset, name: longName };
  render(<AssetBoardShareButton asset={namedAsset} />);
  fireEvent.click(shareButton());
  expect(screen.getByRole("alert").textContent).toContain("100자를 넘어요");
  expect(namedAsset.name).toBe(longName);
  expect(namedAsset.dataUrl).toBe(png);
  expect(mocks.shrink).not.toHaveBeenCalled();
  expect(mocks.stage).not.toHaveBeenCalled();
});

it.each([
  "https://example.invalid/image.png",
  "blob:example-image",
  "data:image/svg+xml;base64,PHN2Zy8+",
  "data:image/png;base64,PHN2Zy8+",
  "data:image/png;base64,***",
])("외부 주소·SVG·잘못된 래스터 입력을 차단한다: %s", async (dataUrl) => {
  render(<AssetBoardShareButton asset={{ ...asset, dataUrl }} />);
  fireEvent.click(shareButton());
  expect((await screen.findByRole("alert")).textContent).toContain("PNG");
  expect(mocks.shrink).not.toHaveBeenCalled();
  expect(mocks.stage).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
});

it("첨부용 변환이 실패하면 원본을 유지하고 공유 준비를 저장하지 않는다", async () => {
  mocks.shrink.mockRejectedValueOnce(new Error("image conversion failed"));
  render(<AssetBoardShareButton asset={asset} />);
  fireEvent.click(shareButton());
  expect((await screen.findByRole("alert")).textContent).toContain("2MB 이하");
  expect(asset.dataUrl).toBe(png);
  expect(mocks.stage).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(shareButton().disabled).toBe(false);
});

it.each(["account", "revision"] as const)("변환 대기 중 %s 변경 후에는 저장·이동하지 않는다", async (change) => {
  const pending = deferred<string>();
  mocks.shrink.mockReturnValueOnce(pending.promise);
  render(<AssetBoardShareButton asset={asset} />);
  fireEvent.click(shareButton());
  await waitFor(() => expect(mocks.shrink).toHaveBeenCalledTimes(1));
  if (change === "account") mocks.ownerId = "member-b";
  else mocks.revision += 1;
  await act(async () => { pending.resolve(attachment); });
  expect((await screen.findByRole("alert")).textContent).toContain("로그인 상태가 바뀌어");
  expect(mocks.stage).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(shareButton().disabled).toBe(false);
});

it("변환이 끝나기 전에 카드를 닫으면 뒤늦게 저장하거나 이동하지 않는다", async () => {
  const pending = deferred<string>();
  mocks.shrink.mockReturnValueOnce(pending.promise);
  const view = render(<AssetBoardShareButton asset={asset} />);
  fireEvent.click(shareButton());
  await waitFor(() => expect(mocks.shrink).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => { pending.resolve(attachment); });
  expect(mocks.stage).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
});

it("로컬 초안 저장 실패는 원본을 보존하고 다시 준비할 수 있게 한다", async () => {
  mocks.stage.mockImplementationOnce(() => { throw new Error("storage blocked"); });
  render(<AssetBoardShareButton asset={asset} />);
  fireEvent.click(shareButton());
  expect((await screen.findByRole("alert")).textContent).toContain("내 소재에 그대로");
  expect(asset.name).toBe("나의 이미지");
  expect(asset.dataUrl).toBe(png);
  expect(mocks.navigate).not.toHaveBeenCalled();
  fireEvent.click(shareButton());
  await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
});

it("GIF를 공유하기 전에 정지 이미지 안내를 제공한다", async () => {
  const gif = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  render(<AssetBoardShareButton asset={{ ...asset, dataUrl: gif }} />);
  const hint = screen.getByText("GIF는 한 장의 이미지로 공유돼요.");
  expect(shareButton().getAttribute("aria-describedby")).toContain(hint.id);
  fireEvent.click(shareButton());
  await waitFor(() => expect(mocks.shrink).toHaveBeenCalledTimes(1));
  expect((mocks.shrink.mock.calls[0][0] as File).type).toBe("image/gif");
  await waitFor(() => expect(mocks.stage).toHaveBeenCalledTimes(1));
});

it("영어 로케일에서도 버튼과 오류 안내를 영어로 표시한다", () => {
  useI18n.setState({ lang: "en" });
  mocks.ownerId = null;
  render(<AssetBoardShareButton asset={asset} />);
  fireEvent.click(screen.getByRole("button", { name: "Prepare 나의 이미지 for a group board" }));
  expect(screen.getByText("Group board")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Sign in to share an image with a group board.");
});
