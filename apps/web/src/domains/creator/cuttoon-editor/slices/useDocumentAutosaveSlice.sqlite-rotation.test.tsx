// @vitest-environment jsdom

import { useRef } from "react";

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_AUTOSAVE_SQLITE_NAMESPACE,
  createStudioAutosaveSqliteStore,
  studioAutosaveSqliteLastKnownGoodKey,
} from "../../storage/autosave-sqlite-store";
import { createStudioAutosaveMonotonicGate } from "../../studio-cuttoon-editor/runtime/studio-autosave-monotonic-gate";
import { createStudioSaveSyncSignalStore } from "../../workspace/save-sync-signals";
import { useDocumentAutosaveSlice } from "./useDocumentAutosaveSlice";
import { readStudioCuttoonEditorHostSource } from "../../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

import type { PageState } from "../../project/page-state";
import type { StudioAutosavePayload } from "../../studio-autosave";
import type { StudioLocalDatabase } from "../../workspace/local-database";

function memoryDatabase(): StudioLocalDatabase {
  const store = new Map<string, string>();
  const keyOf = (namespace: string, key: string) => `${namespace}::${key}`;
  return {
    close: async () => undefined,
    kvGet: async (namespace: string, key: string) => store.get(keyOf(namespace, key)) ?? null,
    kvSet: async (namespace: string, key: string, value: string) => { store.set(keyOf(namespace, key), value); },
    kvDelete: async (namespace: string, key: string) => { store.delete(keyOf(namespace, key)); },
  } as unknown as StudioLocalDatabase;
}

describe("useDocumentAutosaveSlice sqlite emergency rotation", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-10-02T12:00:00.000Z"));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("rotates sqlite last-known-good on debounced normal save even after emergency write advanced durable generation", async () => {
    const db = memoryDatabase();
    const sqlite = createStudioAutosaveSqliteStore(db);
    const autosaveKey = "toonstudio:autosave:draft:test-rotation";
    const gate = createStudioAutosaveMonotonicGate();
    const saveSyncStore = createStudioSaveSyncSignalStore();
    const page: PageState = {
      id: "page-1",
      bg: "#ffffff",
      bgGrad: null,
      canvasH: 1080,
      elements: [
        { id: "draw-1", type: "draw", points: [0, 0, 20, 20], stroke: "#111111", strokeWidth: 2 },
      ],
    };
    const buildSnapshot = (pages: readonly PageState[], savedAt: string): StudioAutosavePayload => ({
      version: 2,
      savedAt,
      title: "",
      description: "",
      tagsText: "",
      linkedTitleId: null,
      linkedSeriesId: null,
      linkedChallengeId: null,
      pagesList: [...pages],
      currentPageId: "page-1",
      webtoonTheme: "classic",
      panelGutter: 12,
      publishPack: {
        profile: "generic",
        aiUsage: "none",
        disclosure: "",
        packageCredits: "",
        packageSettings: {
          includeReviewPdf: false,
          includeCredits: true,
          requestedThumbnailSlots: ["episode"],
        },
        compliance: {},
      },
    } as unknown as StudioAutosavePayload);

    const emergencySeq = gate.issueSnapshotSeq(autosaveKey);
    const emergencyPayload: StudioAutosavePayload = buildSnapshot([page], "2026-10-02T11:59:59.000Z");
    await sqlite.write(autosaveKey, emergencyPayload, { mode: "emergency" });
    expect(await db.kvGet(STUDIO_AUTOSAVE_SQLITE_NAMESPACE, studioAutosaveSqliteLastKnownGoodKey(autosaveKey))).toBeNull();

    const rotationRef = { current: { key: autosaveKey, snapshotSeq: emergencySeq } as { key: string; snapshotSeq: number } | null };
    const durableGenRef = { current: 7 };
    const durableFpRef = { current: "" };

    renderHook(() => {
      const generationRef = useRef(7);
      const mountedRef = useRef(true);
      const collaborationAccessRef = useRef({ locked: false, mode: "full" as const });
      const autosaveOpfsSessionRef = useRef(null);
      const autosaveDocumentLeaseRef = useRef({ role: "leader" as const, documentKey: autosaveKey });
      const autosaveSqliteStoreRef = useRef(Promise.resolve(sqlite));
      const pendingStrokeCommitsRef = useRef(null);
      const drawingRef = useRef(false);
      const drawingPointerTransportRef = useRef({ current: null });
      const pagesHistoryRef = useRef([[page]]);
      const pagesHiRef = useRef(0);
      const routedSurfaceRef = useRef("cuttoon");
      const lastRetryRef = useRef(0);
      const readinessRef = useRef({ documentKey: autosaveKey });
      const recoveryCandidateRef = useRef(null);
      return useDocumentAutosaveSlice({
        props: {
          studioRoute: { projectId: "proj-1", draftId: "draft-1", documentId: null },
          remixId: null,
        } as never,
        editorNavigationCrdtSlice: {
          workId: null, linkedTitleId: null, linkedSeriesId: null, linkedChallengeId: null,
          saveSyncStore,
          autosaveMonotonicGateRef: { current: gate },
          workHydrated: true,
          collaborationDocumentLocked: false,
          autosaveKey,
          studioRevisionProjectGenerationRef: generationRef,
          editorMountedRef: mountedRef,
          collaborationAccessRef,
          sharedDocument: null,
          scenarioImageReferenceDocument: null,
          loggedIn: false,
          documentSaveInFlightRef: { current: false },
          captureStudioMutationTicket: () => ({ generation: 0 }),
          pagesHistoryRef,
          pagesHiRef,
          pages: [page],
          pagesHistory: [[page]],
          currentPageId: "page-1",
          master: { elements: [] },
          characterBible: null,
          writerRoom: null,
          aiProvenance: { operations: {} },
          releaseSchedule: {},
          publicationAnalytics: {},
          referenceBoard: {},
          studioComments: [],
          autosaveOpfsSessionRef,
          autosaveDocumentLeaseRef,
          autosaveSqliteStoreRef,
          autosaveDocumentLeadership: { attach: () => () => undefined },
          pendingStrokeCommitsRef,
          drawingRef,
          drawingPointerTransportRef,
        } as never,
        artboardMacroSlice: {
          canvasW: 720,
          webtoonTheme: "classic",
          previousRoutedSurfaceRef: routedSurfaceRef,
        } as never,
        workspacePersistenceSlice: {
          panelGutter: 12,
          hasAutosave: false,
          setHasAutosave: vi.fn(),
          autosaveChecked: true,
          setAutosaveChecked: vi.fn(),
          setAutosaveCheckedDocumentKey: vi.fn(),
          setAutosaveCheckFailed: vi.fn(),
          setAutosaveRetryNonce: vi.fn(),
          autosaveRetryNonce: 0,
          lastAutosaveRetryNonceRef: lastRetryRef,
          sharedRecoveryVisit: { resolved: () => true },
          setInitialRecoveryChecked: vi.fn(),
          initialRecoveryAdmission: { blocked: () => false, captureWrite: () => () => true },
          initialRecoveryBlocked: false,
          initialRecoverySessionRevision: 0,
          projectBackupReadinessRef: readinessRef,
          autosaveRecoveryCandidateRef: recoveryCandidateRef,
          setAutosaveRestoreBlockedReason: vi.fn(),
          studioLifecycleDurableGenerationRef: durableGenRef,
          studioLifecycleDurablePendingFingerprintRef: durableFpRef,
          studioSqliteRecoveryRotationPendingRef: rotationRef,
        } as never,
        quickStartViewportSlice: {
          title: "테스트",
          description: "",
          tagsText: "",
          publishProfile: "webtoon",
          publishAiUsage: "none",
          publishAiDisclosure: "",
          publishPackageSettings: {},
          publishPackageCredits: "",
          publishCompliance: {},
          buildCurrentStudioProjectFileSnapshot: buildSnapshot,
        } as never,
        forwardSlots: { handleSave: vi.fn() } as never,
      });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
      await Promise.resolve();
      await Promise.resolve();
    });

    const lkgRaw = await vi.waitFor(async () => {
      const raw = await db.kvGet(
        STUDIO_AUTOSAVE_SQLITE_NAMESPACE,
        studioAutosaveSqliteLastKnownGoodKey(autosaveKey),
      );
      expect(raw).not.toBeNull();
      return raw;
    });
    expect(lkgRaw).toContain("2026-10-02T11:59:59.000Z");
    expect(rotationRef.current).toBeNull();

    const source = readStudioCuttoonEditorHostSource();
    expect(source).toContain("studioSqliteRecoveryRotationPendingRef.current = { key: autosaveKey, snapshotSeq }");
  });
});
