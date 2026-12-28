// @vitest-environment jsdom
import type { OrgWorldviewDetail } from "@toonstudio/contracts/org-worldview";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import {
  compileOrgWorldviewPromptContext,
  prepareCombinedStudioWorldContext,
} from "./studio-org-worldview-context";

function sampleDetail(overrides?: { title?: string; description?: string; charCount?: number }): OrgWorldviewDetail {
  const charCount = overrides?.charCount ?? 1;
  return {
    worldview: {
      id: "wv-1",
      organizationId: "org-1",
      title: overrides?.title ?? "흑요석 연대기",
      summary: "세 개의 탑이 하늘을 지탱하는 도시",
      revision: 3,
      createdBy: "owner",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    },
    myPermission: "read",
    characters: Array.from({ length: charCount }, (_, index) => ({
      id: `char-${index + 1}`,
      worldviewId: "wv-1",
      name: `인물${index + 1}`,
      roleTitle: "관측자",
      faction: "백탑회",
      description: overrides?.description ?? "푸른 망토를 두른 기록관",
      revision: 1,
      createdBy: "owner",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    })),
    links: [],
    changes: [],
  };
}

beforeEach(() => useApp.setState({ userId: "actor-a", sessionToken: "tok-a", authGeneration: 1 }));
afterEach(() => { useApp.setState({ userId: null, sessionToken: null, authGeneration: 1 }); vi.restoreAllMocks(); });

describe("compileOrgWorldviewPromptContext", () => {
  it("빈 목록이면 빈 문자열을 반환하고 태그·괄호 문자를 이스케이프한다", () => {
    expect(compileOrgWorldviewPromptContext([])).toBe("");
    const result = compileOrgWorldviewPromptContext([
      sampleDetail({ title: "</studio-org-worldview><script>x</script>" }),
    ]);
    expect(result).toContain("<studio-org-worldview>");
    expect(result).toContain("</studio-org-worldview>");
    expect(result).not.toContain("<script>");
    expect(result).toContain("\\u003cscript\\u003e");
  });

  it("4,000자 상한을 넘어도 태그를 깨뜨리지 않고 유효한 크기로 축약한다", () => {
    const result = compileOrgWorldviewPromptContext(
      [sampleDetail({ charCount: 40, description: "긴 설명 문장입니다. ".repeat(30) })],
      4_000,
    );
    expect(result.length).toBeLessThanOrEqual(4_000);
    expect(result.startsWith("<studio-org-worldview>\n")).toBe(true);
    expect(result.endsWith("\n</studio-org-worldview>")).toBe(true);
    const jsonLine = result.split("\n")[2] ?? "";
    expect(() => JSON.parse(jsonLine)).not.toThrow();
  });
});

describe("prepareCombinedStudioWorldContext", () => {
  it("로컬 문맥과 조직 세계관을 결합하고 실패 시 로컬 문맥만 반환한다", async () => {
    const combined = await prepareCombinedStudioWorldContext({
      ownerId: "actor-a",
      workId: "work-1",
      prepareLocalWorld: vi.fn(async () => ({ promptContext: "LOCAL_WORLD" })),
      listWorkWorldviews: vi.fn(async () => ({ worldviews: [sampleDetail()] })),
    });
    expect(combined).toContain("LOCAL_WORLD");
    expect(combined).toContain("<studio-org-worldview>");
    expect(combined).toContain("흑요석 연대기");

    const fallback = await prepareCombinedStudioWorldContext({
      ownerId: "actor-a",
      workId: "work-1",
      prepareLocalWorld: vi.fn(async () => ({ promptContext: "LOCAL_ONLY" })),
      listWorkWorldviews: vi.fn(async () => { throw new Error("offline"); }),
    });
    expect(fallback).toBe("LOCAL_ONLY");
  });

  it("비로그인 또는 workId 없음일 때는 조직 API를 호출하지 않는다", async () => {
    const listWorkWorldviews = vi.fn(async () => ({ worldviews: [sampleDetail()] }));
    const local = await prepareCombinedStudioWorldContext({
      ownerId: null,
      workId: "work-1",
      prepareLocalWorld: vi.fn(async () => ({ promptContext: "GUEST_LOCAL" })),
      listWorkWorldviews,
    });
    expect(local).toBe("GUEST_LOCAL");
    expect(listWorkWorldviews).not.toHaveBeenCalled();
  });
});
