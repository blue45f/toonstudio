// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { createEmptyStudioCommentsDocument } from "../review/comments";
import { CompareReviewRoom } from "./CompareReviewRoom";
import { parseCompareSession } from "./compare-review-model";
import { productionReviewLocalScope, readProductionReviewLocalState } from "./production-review-local-state";

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => "test-account" }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => "test-account" }));
vi.mock("./CompareReviewViewer", () => ({ CompareReviewViewer: () => null }));
vi.mock("./ProductionShotGridVersionLineageSuite", () => ({ ProductionShotGridVersionLineageSuite: () => null }));
vi.mock("./ProductionViewerControlsBar", () => ({ ProductionViewerControlsBar: () => null }));
vi.mock("./ProductionWebtoonNowPmsSuite", () => ({ ProductionWebtoonNowPmsSuite: () => null }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

it("실제 검수 룸에서 실패한 외부 이미지의 메모를 보존하고 성공한 항목에 함께 저장한다", async () => {
  const images: HTMLImageElement[] = [];
  vi.stubGlobal("Image", class {
    constructor() {
      const node = document.createElement("img");
      images.push(node);
      return node;
    }
  });
  render(<MemoryRouter>
    <CompareReviewRoom projectId="test-project" workId="test-work" episodeId="test-episode"
      comments={createEmptyStudioCommentsDocument()} onCommentsChange={vi.fn()}
      currentActor={{ id: "reviewer", displayName: "검수 담당자" }} />
  </MemoryRouter>);
  const url = screen.getByLabelText<HTMLInputElement>("공개 이미지 URL");
  const note = screen.getByLabelText<HTMLInputElement>("출처 메모");
  const form = url.closest("form")!;
  const scope = productionReviewLocalScope("test-account", "test-project", "test-work", "test-episode");
  const pool = () => parseCompareSession(readProductionReviewLocalState(scope, "compare-session"), "test-episode").pool;
  fireEvent.change(url, { target: { value: "https://example.test/review.png" } });
  fireEvent.change(note, { target: { value: "작가가 제공한 시안" } });
  fireEvent.submit(form);
  expect(screen.getByText("이미지를 확인하는 중…")).toBeTruthy();
  expect(pool()).toEqual([]);
  await act(async () => { images[0]?.dispatchEvent(new Event("error")); });
  expect(screen.getByText(/이미지를 불러오지 못했어요/u).getAttribute("role")).toBe("alert");
  expect(url.value).toBe("https://example.test/review.png");
  expect(note.value).toBe("작가가 제공한 시안");
  fireEvent.submit(form);
  await act(async () => { images[1]?.dispatchEvent(new Event("load")); });
  expect(pool()).toHaveLength(1);
  expect(pool()[0]).toMatchObject({ imageUrl: "https://example.test/review.png", rightsNote: "작가가 제공한 시안" });
  expect(url.value).toBe("");
  expect(note.value).toBe("");

  fireEvent.change(url, { target: { value: "https://example.test/review.png" } });
  fireEvent.change(note, { target: { value: "중복 제출에서 보존할 메모" } });
  await act(async () => { fireEvent.submit(form); });
  expect(screen.getByText("이미 비교 소스에 있는 이미지예요.").getAttribute("role")).toBe("alert");
  expect(images).toHaveLength(2);
  expect(pool()).toHaveLength(1);
  expect(pool()[0]?.rightsNote).toBe("작가가 제공한 시안");
  expect(url.value).toBe("https://example.test/review.png");
  expect(note.value).toBe("중복 제출에서 보존할 메모");
});
