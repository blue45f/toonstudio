// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";

import { writeStudioExactResumeContext } from "../workspace/exact-resume-context";
import { resolveStudioInitialPrimaryTool } from "../workspace/initial-primary-tool";
import { resolveStudioDocumentScopedInitialToolDecision } from "./studio-document-tool-isolation";

beforeEach(() => {
  window.localStorage.clear();
});

describe("resolveStudioDocumentScopedInitialToolDecision", () => {
  it("isolates brand-new canonical documents from a previous project's remembered select tool", () => {
    const decision = resolveStudioDocumentScopedInitialToolDecision({
      projectId: "project-new",
      documentId: "doc-new",
      focus: null,
      hasAutosave: false,
      rememberedPrimaryTool: "select",
      requestedPrimaryTool: null,
      storage: window.localStorage,
    });

    expect(decision).toEqual({
      savedDocumentContext: null,
      rememberedPrimaryTool: null,
      requestedPrimaryTool: null,
      hasExistingContent: false,
    });
  });

  it("still honors an explicit requested launch tool on a brand-new canonical document", () => {
    const decision = resolveStudioDocumentScopedInitialToolDecision({
      projectId: "project-new",
      documentId: "doc-new",
      focus: null,
      hasAutosave: false,
      rememberedPrimaryTool: "draw",
      requestedPrimaryTool: "select",
      storage: window.localStorage,
    });

    expect(decision.requestedPrimaryTool).toBe("select");
    expect(decision.rememberedPrimaryTool).toBeNull();
  });

  it("preserves an existing document's saved resume context over another project's remembered tool", () => {
    writeStudioExactResumeContext(window.localStorage, {
      projectId: "project-a",
      documentId: "doc-a",
      workspace: "comic",
      pageId: "page-2",
      selectedElementIds: ["layer-1"],
      tool: "draw",
      drawMode: "eraser",
    });

    const decision = resolveStudioDocumentScopedInitialToolDecision({
      projectId: "project-a",
      documentId: "doc-a",
      focus: null,
      hasAutosave: true,
      rememberedPrimaryTool: "select",
      requestedPrimaryTool: "draw",
      storage: window.localStorage,
    });

    expect(decision.savedDocumentContext).toMatchObject({
      projectId: "project-a",
      documentId: "doc-a",
      tool: "draw",
      drawMode: "eraser",
    });
    expect(decision.rememberedPrimaryTool).toBeNull();
    expect(decision.requestedPrimaryTool).toBeNull();
    expect(decision.hasExistingContent).toBe(true);
  });

  it("reopens an existing document without tool memory with the pen, not an un-chosen selection tool", () => {
    // 예제 원고 "이어서 작업": 저장된 내용(autosave)은 있지만 이 문서의 복원 문맥도, 사용자가 고른 도구도 없다.
    const decision = resolveStudioDocumentScopedInitialToolDecision({
      projectId: "project-sample",
      documentId: "doc-sample",
      focus: null,
      hasAutosave: true,
      rememberedPrimaryTool: null,
      requestedPrimaryTool: null,
      storage: window.localStorage,
    });

    expect(decision.savedDocumentContext).toBeNull();
    expect(decision.hasExistingContent).toBe(false);
    expect(resolveStudioInitialPrimaryTool({
      requestedTool: decision.requestedPrimaryTool,
      rememberedTool: decision.rememberedPrimaryTool,
      hasExistingContent: decision.hasExistingContent,
    })).toBe("draw");
  });

  it("keeps a selection tool the user picked by hand when reopening an existing document", () => {
    const decision = resolveStudioDocumentScopedInitialToolDecision({
      projectId: "project-sample",
      documentId: "doc-sample",
      focus: null,
      hasAutosave: true,
      rememberedPrimaryTool: "select",
      requestedPrimaryTool: null,
      storage: window.localStorage,
    });

    expect(resolveStudioInitialPrimaryTool({
      requestedTool: decision.requestedPrimaryTool,
      rememberedTool: decision.rememberedPrimaryTool,
      hasExistingContent: decision.hasExistingContent,
    })).toBe("select");
  });
});
