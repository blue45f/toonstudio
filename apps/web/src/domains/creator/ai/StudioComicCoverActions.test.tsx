// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { StudioComicCoverActions } from "./StudioComicCoverActions";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { createStudioComicCoverSession } from "./studio-comic-derived-session";
import { appendScenarioImageCandidate, scenarioImageInputFingerprint } from "./studio-scenario-candidate-workflow";
import { createProductionDemoProject } from "../production-hub/production-demo";

const mocks = vi.hoisted(() => ({ render: vi.fn(), save: vi.fn(), get: vi.fn(), execute: vi.fn() }));
vi.mock("./studio-comic-cover-export", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-comic-cover-export")>(), renderStudioComicProjectCover: mocks.render,
}));
vi.mock("../studio-asset-library", () => ({ saveAsset: mocks.save }));
vi.mock("../production-hub/production-api", () => ({ getProductionProjectByWork: mocks.get, executeProductionCommand: mocks.execute }));

const output = { dataUrl: "data:image/jpeg;base64,cHJldmlldw==", width: 800, height: 1_200 };
const aggregate = { ...createProductionDemoProject(), projectId: "project-a", workId: "work-a", revision: 7 };
const session = createStudioComicCoverSession(createStudioAiComicDirectorSession({ id: "body", workId: "work-a" }),
  { title: "봄의 우편", subtitle: "첫 문", brief: "꽃 앞에 선 인물", bibleEntryIds: [] }, "cover");
const initial = session.scenes[0];
if (!initial) throw new Error("표지 테스트 컷 누락");
const candidate = appendScenarioImageCandidate(initial, { id: "candidate", imageDataUrl: "data:image/png;base64,b3JpZ2luYWw=", inputFingerprint: scenarioImageInputFingerprint(initial) });

function Workbench() {
  const [scene, setScene] = useState(candidate);
  return <StudioComicCoverActions session={session} scene={scene} referenceSignature="" onChange={patch => setScene(current => ({ ...current, ...patch }))} />;
}
async function prepare() {
  fireEvent.click(screen.getByRole("button", { name: "선택한 표지 후보 승인" }));
  fireEvent.click(screen.getByRole("button", { name: "표지 미리보기 만들고 소재로 저장" }));
  return screen.findByRole("button", { name: "이 표지를 프로젝트에 적용" });
}

beforeEach(() => {
  vi.clearAllMocks();
  useApp.setState({ userId: "actor-a", sessionToken: null, authGeneration: 1 });
  mocks.render.mockResolvedValue(output); mocks.save.mockResolvedValue({ id: "saved-cover" });
  mocks.get.mockResolvedValue({ aggregate, access: { edit: true } });
  mocks.execute.mockResolvedValue({ aggregate: { ...aggregate, revision: 8, coverImageUrl: output.dataUrl } });
});
afterEach(() => { cleanup(); useApp.setState({ userId: null, sessionToken: null, authGeneration: 0 }); });

it("후보를 승인하고 소재를 저장한 뒤 검토한 프로젝트 버전으로 표지를 적용한다", async () => {
  render(<Workbench />);
  expect((screen.getByRole("button", { name: "표지 미리보기 만들고 소재로 저장" }) as HTMLButtonElement).disabled).toBe(true);
  const apply = await prepare();
  expect(mocks.save).toHaveBeenCalledWith({ ...output, name: "봄의 우편", kind: "ai" });
  expect(mocks.get).toHaveBeenCalledWith("work-a");
  fireEvent.click(apply); fireEvent.click(apply);
  await screen.findByText("프로젝트 표지를 저장했어요.");
  expect(mocks.execute).toHaveBeenCalledOnce();
  expect(mocks.execute.mock.calls[0]).toEqual(["project-a", 7, { type: "set-project-cover", coverImageUrl: output.dataUrl }, expect.any(String)]);
  expect(session.scenes[0]?.imageDataUrl).toBeUndefined();
  expect((screen.getByLabelText("편집 가능한 표지 제목") as HTMLInputElement).value).toBe("봄의 우편");
});

it("표지 적용 실패를 알리고 같은 버전과 작업 ID로 재시도한다", async () => {
  mocks.execute.mockRejectedValueOnce(new Error("다른 창에서 프로젝트를 수정했어요."));
  render(<Workbench />);
  const apply = await prepare(); fireEvent.click(apply);
  await screen.findByRole("alert");
  const first = mocks.execute.mock.calls[0];
  fireEvent.click(apply);
  await screen.findByText("프로젝트 표지를 저장했어요.");
  expect(mocks.execute.mock.calls[1]).toEqual(first);
});

it("소재 저장이 실패하면 프로젝트를 바꾸지 않고 후보와 입력을 유지한다", async () => {
  mocks.save.mockRejectedValueOnce(new Error("저장 공간이 부족해요."));
  render(<Workbench />);
  fireEvent.click(screen.getByRole("button", { name: "선택한 표지 후보 승인" }));
  fireEvent.click(screen.getByRole("button", { name: "표지 미리보기 만들고 소재로 저장" }));
  await screen.findByRole("alert");
  expect(mocks.get).not.toHaveBeenCalled(); expect(mocks.execute).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "표지 미리보기 만들고 소재로 저장" }));
  await screen.findByRole("button", { name: "이 표지를 프로젝트에 적용" });
  expect(mocks.save).toHaveBeenCalledTimes(2);
});

it("프로젝트 편집 권한이 없으면 대표 이미지 적용 버튼을 만들지 않는다", async () => {
  mocks.get.mockResolvedValue({ aggregate, access: { edit: false } });
  render(<Workbench />);
  fireEvent.click(screen.getByRole("button", { name: "선택한 표지 후보 승인" }));
  fireEvent.click(screen.getByRole("button", { name: "표지 미리보기 만들고 소재로 저장" }));
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "이 표지를 프로젝트에 적용" })).toBeNull();
  expect(mocks.execute).not.toHaveBeenCalled();
});

it("같은 계정으로 돌아와도 이전 렌더 결과를 저장하거나 적용하지 않는다", async () => {
  let resolve = (_value: typeof output) => {};
  mocks.render.mockImplementationOnce(() => new Promise<typeof output>(done => { resolve = done; }));
  render(<Workbench />);
  fireEvent.click(screen.getByRole("button", { name: "선택한 표지 후보 승인" }));
  fireEvent.click(screen.getByRole("button", { name: "표지 미리보기 만들고 소재로 저장" }));
  await act(async () => {
    useApp.setState({ userId: "actor-b", authGeneration: 2 });
    useApp.setState({ userId: "actor-a", authGeneration: 3 });
    resolve(output);
  });
  await waitFor(() => expect(screen.queryByText("표지 처리 중…")).toBeNull());
  expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.get).not.toHaveBeenCalled();
});

it("너무 긴 제목을 잘라 저장하지 않고 수정 전 후보를 보존한다", async () => {
  render(<Workbench />);
  const input = screen.getByLabelText("편집 가능한 표지 제목") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "가".repeat(241) } });
  fireEvent.click(screen.getByRole("button", { name: "표지 글자 반영" }));
  await screen.findByRole("alert");
  expect(input.value).toHaveLength(241);
  expect(mocks.render).not.toHaveBeenCalled();
});
