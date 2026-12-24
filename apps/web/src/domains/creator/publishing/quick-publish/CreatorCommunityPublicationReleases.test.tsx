// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { CreatorCommunityPublicationReleases } from "./CreatorCommunityPublicationReleases";

import type { WorkDetail } from "@/platform/creator-client";

vi.mock("@/platform/creator-client", () => ({ listWorkReleases: async () => [], createWorkRelease: vi.fn() }));
vi.mock("@/platform/creator-self-publishing-client", () => ({ decideWorkRelease: vi.fn(), publishWorkRelease: vi.fn(), unpublishWork: vi.fn() }));

const sketch = { id: "sketch", type: "draw", layerRole: "rough" };
const ink = { id: "ink", type: "draw" };
const work = (doc: object, status: "draft" | "published" = "draft") => ({ id: "work", status, doc }) as unknown as WorkDetail;

async function show(detail: WorkDetail) {
  render(<CreatorCommunityPublicationReleases work={detail} onUpdated={vi.fn()} />);
  await act(async () => { await Promise.resolve(); });
  return screen.queryByRole("note")?.textContent ?? null;
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("릴리스를 만들기 전의 밑그림 안내", () => {
  it("초안으로 저장한 그림에 밑그림이 보이면 독자에게도 보인다고 알리고, 빼는 방법을 적는다", async () => {
    const note = await show(work({ version: 2, pagesList: [{ id: "p", elements: [sketch, ink] }], master: { elements: [{ ...sketch, id: "shared" }] } }));
    expect(note).toContain("밑그림이 2개 보여요");
    expect(note).toContain("«밑그림 숨기기»를 누르고 다시 저장");
  });

  it("영어 화면에는 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    expect(await show(work({ pagesList: [{ id: "p", elements: [sketch] }] }))).not.toMatch(/[가-힣]/u);
  });

  it.each([
    ["게시하면서 뺄지 물은 작품", work({ pagesList: [{ id: "p", elements: [sketch] }] }, "published")],
    ["밑그림을 숨기고 저장한 작품", work({ pagesList: [{ id: "p", elements: [{ ...sketch, hidden: true }, ink] }] })],
    ["페이지 목록이 없는 예전 작품", work({})],
  ])("%s에는 알리지 않는다", async (_name, detail) => {
    expect(await show(detail)).toBeNull();
  });
});
