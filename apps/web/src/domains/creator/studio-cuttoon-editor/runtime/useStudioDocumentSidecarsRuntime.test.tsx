// @vitest-environment jsdom

import { useRef } from "react";

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createEmptyStudioAiProvenanceDocument } from "../../ai/studio-ai-provenance";
import { useStudioDocumentSidecarsRuntime } from "./useStudioDocumentSidecarsRuntime";

import type { StudioPageHistoryJournal } from "../../project/page-editor-types";

describe("useStudioDocumentSidecarsRuntime", () => {
  afterEach(() => {
    cleanup();
  });

  it("invalidates retained redo and advances revision generation in setAiProvenanceOperationState", () => {
    const advanceStudioRevisionProjectGeneration = vi.fn();
    const onAcceptedMutation = vi.fn();
    const { result } = renderHook(() => {
      const historyJournalRef = useRef<StudioPageHistoryJournal>({ entries: [], cursor: 0 });
      return useStudioDocumentSidecarsRuntime({
        advanceStudioRevisionProjectGeneration,
        beforeRecordSidecar: vi.fn(),
        onAcceptedMutation,
        commitStudioHistoryJournal: vi.fn(),
        historyJournalRef,
        markStudioDocumentChanged: () => true,
      });
    });

    const initial = createEmptyStudioAiProvenanceDocument();
    const updated = {
      ...initial,
      operations: [
        ...initial.operations,
        {
          id: "op-1",
          kind: "text" as const,
          task: "scenario" as const,
          provider: "local",
          model: "local",
          transport: "local" as const,
          promptVersion: 1,
          prompt: {
            sha256: "a".repeat(64),
            summary: "텍스트 AI 프롬프트 · 내용 비공개",
            retention: "hash-only" as const,
          },
          status: "succeeded" as const,
          createdAt: "2026-10-02T00:00:00.000Z",
          updatedAt: "2026-10-02T00:00:05.000Z",
          references: [],
        },
      ],
    };

    act(() => {
      result.current.setAiProvenanceOperationState(updated);
    });

    expect(advanceStudioRevisionProjectGeneration).toHaveBeenCalledTimes(1);
    expect(onAcceptedMutation).toHaveBeenCalledTimes(1);
    expect(result.current.aiProvenance.operations.some((op) => op.id === "op-1")).toBe(true);
  });
});
