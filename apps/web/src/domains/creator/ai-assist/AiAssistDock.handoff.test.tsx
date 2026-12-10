// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiAssistDock } from "./AiAssistDock";
import { readModelerImageHandoff } from "./modeler-image-handoff";

const session = vi.hoisted(() => ({ ownerId: "owner", authGeneration: 2, authSessionRevision: 5 }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./use-modeler-image-handoff-scope", () => ({
  useModelerImageHandoffScope: (projectId: string) => ({ ...session, projectId }),
  currentModelerImageHandoffScope: (projectId: string) => ({ ...session, projectId }),
}));
vi.mock("./ai-motion", () => ({ useCountUp: (value: number) => value, useScrollReveal: () => ({ current: null }), staggerDelay: () => ({}) }));
vi.mock("./AiColorHintStudio", () => ({ AiColorHintStudio: () => null }));
vi.mock("./AiStrokeStudio", () => ({ AiStrokeStudio: () => null }));
vi.mock("./AiPerspectiveStudio", () => ({ AiPerspectiveStudio: () => null }));
vi.mock("./AiBalloonStudio", () => ({ AiBalloonStudio: () => null }));
vi.mock("./AiFeatureArt", () => ({ AiFeatureArt: () => null }));
afterEach(cleanup);

describe("실제 AI 보조 도크의 모델러 입력 연결", () => {
  it("모델러의 긍정·부정 설명을 기존 생성 화면 링크로 준비하고 자동 요청하지 않는다", async () => {
    render(<MemoryRouter initialEntries={["/studio/ai-assist?projectId=project"]}><AiAssistDock /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "컷 프롬프트 준비" }));
    const link = await screen.findByRole("link", { name: "이미지 생성 화면에서 확인" });
    const href = link.getAttribute("href"); if (!href) throw new Error("이동할 주소가 필요해요.");
    const url = new URL(href, "https://toonstudio.example");
    const brief = readModelerImageHandoff(url.searchParams.get("modelerBrief") ?? "", { ...session, projectId: "project" });
    expect(url.pathname).toBe("/studio/generate"); expect(url.searchParams.get("view")).toBe("images");
    expect(brief?.prompt).toContain("Avoid:"); expect(brief?.size).toBe("1024x1792");
    expect(screen.queryByText(/전송됨|서버 컴파일 완료/u)).toBeNull();
    fireEvent.change(screen.getByLabelText("배경 연출 프롬프트"), { target: { value: "수정한 배경" } });
    expect(screen.queryByRole("link", { name: "이미지 생성 화면에서 확인" })).toBeNull();
  });
});
