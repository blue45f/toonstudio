// @vitest-environment jsdom
import "../../planning/__tests__/planning-device-database";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { createStudioAiComicDirectorSession } from "../../ai/studio-ai-comic-director-session";
import { writeDirectorDeviceDraft } from "../../ai/studio-director-device-draft";
import * as routes from "../../ai/studio-ai-personal-image-route";
import * as images from "../../image-tools/comic-image-task";
import * as history from "../../image-tools/comic-image-history";
import { resolveStudioRoute } from "../studio-route-manifest";
import { StudioAiComicDirectorRoute } from "./StudioAiComicDirectorRoute";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const image = { dataUrl: png, width: 1, height: 1, provenance: { action: "generated" as const } };
const { userId, authGeneration, sessionToken } = useApp.getState();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useApp.setState({ userId, authGeneration, sessionToken });
});

async function open() {
  const id = "recover-image";
  const pathname = "/studio/compose/" + id;
  const resolution = resolveStudioRoute({ pathname });
  if (resolution.kind !== "composition") throw Error("원고 경로가 없습니다.");
  useApp.setState({ userId: null, authGeneration: authGeneration + 1, sessionToken: null });
  const seed = { ...createStudioAiComicDirectorSession({ id, storyText: "봄" }), stage: "brief" as const };
  await writeDirectorDeviceDraft(id, null, JSON.stringify(seed), null);
  vi.spyOn(routes, "useStudioPersonalImageRoute").mockReturnValue(true);
  vi.spyOn(images, "runComicImage").mockResolvedValue(image);
  render(<MemoryRouter initialEntries={[pathname]}><StudioAiComicDirectorRoute resolution={resolution} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "만화 제작 도구" }));
  const search = await screen.findByRole("textbox", { name: "도구 검색" }, { timeout: 6000 });
  fireEvent.change(search, { target: { value: "manga-cover" } });
  fireEvent.click(screen.getByRole("button", { name: "만화 표지" }));
  return screen.findByRole("button", { name: "연결한 AI로 생성" }, { timeout: 6000 });
}

it("기록이 가득 차면 유료 요청을 보내기 전에 알려 준다", async () => {
  vi.spyOn(history, "changeHistory").mockResolvedValue(Array.from({ length: 8 }, (_, i) =>
    ({ ...image, title: "기록", id: String(i), createdAt: "2026-12-11T00:00:00Z" })));
  const generate = await open();
  expect(await screen.findByText(/기록 8칸/)).toBeTruthy();
  expect(generate.hasAttribute("disabled")).toBe(true);
  fireEvent.click(generate);
  expect(images.runComicImage).not.toHaveBeenCalled();
});

it("저장 실패 후 연출로 이동해도 같은 그림을 내려받고 원고 재검토 상태에서 재저장한다", async () => {
  let attempts = 0;
  vi.spyOn(history, "changeHistory").mockImplementation(async (_key, _current, edit) => {
    if (!edit || !("add" in edit)) return [];
    if (++attempts === 1) throw Error("기록을 쓰지 못했습니다.");
    return [edit.add];
  });
  const generate = await open();
  await waitFor(() => expect(generate.matches(":disabled")).toBe(false));
  fireEvent.click(generate);
  await screen.findByText("기록을 쓰지 못했습니다.");
  fireEvent.click(screen.getByRole("button", { name: /02.*컷 연출/ }));
  await screen.findByText(/저장하지 못한 이미지/);
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /01.*이야기·기준/ }));
  expect((await screen.findByRole("link", { name: "이미지 다운로드" })).getAttribute("href")).toBe(png);
  const retry = screen.getByRole("button", { name: "저장 재시도" });
  await waitFor(() => expect(retry.hasAttribute("disabled")).toBe(false));
  fireEvent.click(retry);
  expect(await screen.findByRole("button", { name: /현재 내용으로 재검토/ })).toBeTruthy();
  expect(attempts).toBe(2);
  expect(images.runComicImage).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true));
});
