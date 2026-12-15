// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioAutosaveDiscoveryFence,
  discoverStudioAutosaveRecovery,
  discoverStudioAutosaveRecoveryBounded,
  useStudioInitialRecoverySessionRevision,
} from "./autosave-discovery";
import { createStudioInitialRecoveryAdmission, guardStudioInitialRecoveryPointer } from "./initial-recovery";
import { studioCanvasInputStatus } from "../canvas/studio-canvas-input-status";
import { FakeAutosaveJournal, payload, session } from "../live/studio-autosave-opfs-test-fixtures";
import { reconcileStudioAutosaveWithOpfsPrimary } from "../storage/autosave-opfs-session";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";

import type { StudioAutosaveOpfsSession, StudioAutosaveReconciliation } from "../storage/autosave-opfs-session";
import type { StudioAutosaveSqlitePort } from "../storage/autosave-sqlite-store";
import type { StudioEditorMutationState } from "../workspace/editor-scope";

const KEY = "toonstudio-studio-autosave:v12:guest:work:session-recovery";
const OTHER_KEY = "toonstudio-studio-autosave:v12:guest:work:another-document";

function deferred<T>() {
  let release: (value: T) => void = () => { throw new Error("대기 작업이 아직 준비되지 않았어요."); };
  const promise = new Promise<T>((resolve) => { release = resolve; });
  return { promise, resolve: (value: T) => release(value) };
}

async function savedSession(name: string, key = KEY) {
  const target = session(new FakeAutosaveJournal(), key);
  await target.write(payload("2026-07-30T02:00:00.000Z", name));
  return target;
}

type Props = {
  documentKey: string;
  sessionPromise: Promise<StudioAutosaveOpfsSession | null>;
  leadership: "leader" | "follower" | null;
};

function recoveryHarness(initialProps: Props, strict = false, options: {
  readonly protectInitial?: boolean;
  readonly sqlite?: Promise<StudioAutosaveSqlitePort | null>;
} = {}) {
  const sqlitePromise = options.sqlite ?? Promise.resolve<StudioAutosaveSqlitePort | null>(null);
  const reconcile = vi.fn(reconcileStudioAutosaveWithOpfsPrimary);
  const published = vi.fn<(value: StudioAutosaveReconciliation) => void>();
  const rejected = vi.fn<(cause: unknown) => void>();
  const delayed = vi.fn();
  const strokes = vi.fn();
  const blockedStroke = vi.fn();
  const controllers: AbortController[] = [];
  const storage = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() };
  const hook = renderHook(({ documentKey, sessionPromise, leadership }: Props) => {
    const [admission] = useState(() => createStudioInitialRecoveryAdmission(options.protectInitial === false ? null : documentKey));
    const [checked, setChecked] = useState(false);
    const [checkFailed, setCheckFailed] = useState(false);
    const [candidate, setCandidate] = useState<StudioAutosaveReconciliation["candidate"]>(null);
    const sessionRef = useRef<Promise<StudioAutosaveOpfsSession | null> | null>(sessionPromise);
    sessionRef.current = sessionPromise;
    const keyRef = useRef(documentKey);
    keyRef.current = documentKey;
    const mountedRef = useRef(true);
    const accessRef = useRef<StudioEditorMutationState>({
      authScopeKey: null, workId: null, accessGeneration: 0, documentGeneration: 0,
      mounted: true, aborted: false, locked: false,
    });
    const revision = useStudioInitialRecoverySessionRevision({
      admission, key: documentKey, session: sessionRef, leadership,
    });
    useLayoutEffect(() => {
      mountedRef.current = true;
      return () => { mountedRef.current = false; };
    }, []);
    useLayoutEffect(() => {
      admission.commit(documentKey, checked && candidate === null);
    }, [admission, documentKey, checked, candidate]);
    useEffect(() => {
      const controller = new AbortController();
      controllers.push(controller);
      const capturedSession = sessionRef.current;
      const fence = createStudioAutosaveDiscoveryFence({
        key: documentKey, session: capturedSession, sqlite: sqlitePromise,
        ticket: { ...accessRef.current },
      }, () => ({
        key: keyRef.current, session: sessionRef.current, sqlite: sqlitePromise,
        access: { ...accessRef.current, mounted: mountedRef.current, aborted: controller.signal.aborted },
        leaseDocumentKey: keyRef.current, saving: false, drawing: false, pendingStroke: false,
      }));
      setChecked(false);
      setCheckFailed(false);
      setCandidate(null);
      const protectedInitialRead = admission.blocked(documentKey);
      const discovered = protectedInitialRead ? discoverStudioAutosaveRecovery({
        key: documentKey, storage, session: capturedSession ?? Promise.resolve(null), sqlite: sqlitePromise,
        signal: controller.signal, isCurrent: fence.isCurrent,
        onDelayed: (phase) => { delayed(phase); setCheckFailed(true); },
        loadReconcile: () => Promise.resolve(reconcile),
      }) : discoverStudioAutosaveRecoveryBounded({
        key: documentKey, storage, session: capturedSession ?? Promise.resolve(null), sqlite: sqlitePromise,
      });
      void discovered.then((result) => {
        if (controller.signal.aborted || !fence.isCurrent()) return;
        published(result);
        setCandidate(result.candidate);
        setCheckFailed(false);
        setChecked(true);
      }).catch((cause: unknown) => {
        if (!controller.signal.aborted) rejected(cause);
      });
      return () => controller.abort();
      // 세션 ref·leadership만 바뀌면 제품 hook이 올린 revision을 통해서만 다시 조회한다.
    }, [admission, documentKey, revision]);
    const draw = guardStudioInitialRecoveryPointer(
      () => admission.blocked(documentKey), blockedStroke,
      () => { accessRef.current.documentGeneration += 1; strokes(); },
    );
    return {
      admission, candidate, checked, revision, draw,
      status: studioCanvasInputStatus({
        saving: false, documentReloadRequired: false, sourceHydrationPending: false, workHydrationFailed: false,
        collaborationDocumentUnavailable: false, initialRecoveryBlocked: admission.renderBlocked(documentKey, checked && candidate === null),
        autosaveCheckFailed: checkFailed, hasAutosave: candidate !== null, collaborationDocumentLocked: false,
        collaborationOperationSyncPending: false, reviewLocked: false, follower: false,
      }),
      // 복구 runtime이 성공한 뒤 후보를 비우는 기존 Host 경계를 모형화한다.
      completeRecovery: () => setCandidate(null),
      captureWrite: () => admission.captureWrite(documentKey),
    };
  }, {
    initialProps,
    reactStrictMode: strict,
  });
  return { ...hook, reconcile, published, rejected, delayed, strokes, blockedStroke, controllers, storage };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("최초 복구의 세션 교체와 React 생명주기", () => {
  it("3.5초 준비 지연 동안 입력·쓰기를 막고 실제 후보가 온 뒤에만 확인을 마친다", async () => {
    const target = await savedSession("delayed-stroke");
    const pending = deferred<StudioAutosaveOpfsSession | null>();
    vi.useFakeTimers();
    const h = recoveryHarness({ documentKey: KEY, sessionPromise: pending.promise, leadership: "leader" });
    const unadmittedWrite = h.result.current.captureWrite();
    expect(h.result.current.status).toBe("recovering");
    await act(async () => { await vi.advanceTimersByTimeAsync(3500); });

    expect(h.delayed).toHaveBeenCalledExactlyOnceWith("authority");
    expect(h.result.current.status).toBe("recovery-error");
    expect(h.result.current.admission.blocked(KEY)).toBe(true);
    expect(h.result.current.checked).toBe(false);
    expect(h.published).not.toHaveBeenCalled();
    expect(unadmittedWrite()).toBe(false);
    act(() => { h.result.current.draw(undefined); });
    expect(h.strokes).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(target); });

    expect(h.reconcile).toHaveBeenCalledOnce();
    expect(h.published).toHaveBeenCalledOnce();
    expect(h.result.current.status).toBe("recovery-choice");
    expect(h.result.current.checked).toBe(true);
    expect(h.result.current.admission.blocked(KEY)).toBe(true);
    act(() => { h.result.current.completeRecovery(); });
    expect(h.result.current.status).toBe("ready");
    expect(h.result.current.captureWrite()()).toBe(true);
    expect(unadmittedWrite()).toBe(false);
  });

  it("실제로 빈 새 문서의 조회가 끝나면 최초 gate를 열고 쓰기를 허용한다", async () => {
    const target = session(new FakeAutosaveJournal(), KEY);
    const h = recoveryHarness({ documentKey: KEY, sessionPromise: Promise.resolve(target), leadership: "leader" });
    await waitFor(() => expect(h.result.current.checked).toBe(true));

    expect(h.result.current.candidate).toBeNull();
    expect(h.result.current.status).toBe("ready");
    expect(h.result.current.admission.blocked(KEY)).toBe(false);
    expect(h.result.current.captureWrite()()).toBe(true);
    expect(h.published).toHaveBeenCalledOnce();
    expect(h.rejected).not.toHaveBeenCalled();
  });

  it("준비 중인 세션을 바꾸면 이전 조회를 취소하고 새 세션의 실제 후보만 전달한다", async () => {
    const previous = deferred<StudioAutosaveOpfsSession | null>();
    const oldSession = await savedSession("old-session-stroke");
    const oldRead = vi.spyOn(oldSession, "readLatest");
    const nextSession = await savedSession("new-session-stroke");
    const h = recoveryHarness({ documentKey: KEY, sessionPromise: previous.promise, leadership: "follower" });
    expect(h.result.current.admission.blocked(KEY)).toBe(true);
    expect(h.result.current.revision).toBe(0);
    expect(h.result.current.checked).toBe(false);

    await act(async () => {
      h.rerender({ documentKey: KEY, sessionPromise: Promise.resolve(nextSession), leadership: "leader" });
    });
    await waitFor(() => expect(h.published).toHaveBeenCalledOnce());
    expect(h.result.current.revision).toBe(1);
    expect(h.controllers[0]?.signal.aborted).toBe(true);
    expect(h.result.current.candidate?.payload.pagesList).toMatchObject([{ elements: [{ id: "new-session-stroke" }] }]);
    expect(h.result.current.checked).toBe(true);
    expect(h.result.current.admission.blocked(KEY)).toBe(true);

    await act(async () => { previous.resolve(oldSession); });
    expect(oldRead).not.toHaveBeenCalled();
    expect(h.published).toHaveBeenCalledOnce();
    expect(h.rejected).not.toHaveBeenCalled();
  });

  it("이전 세션의 실제 읽기가 이미 시작됐어도 늦은 결과는 새 후보를 덮어쓰지 않는다", async () => {
    const oldSession = await savedSession("late-old-stroke");
    const oldSnapshot = await oldSession.readLatest();
    const lateRead = deferred<Awaited<ReturnType<StudioAutosaveOpfsSession["readLatest"]>>>();
    const oldRead = vi.spyOn(oldSession, "readLatest").mockReturnValueOnce(lateRead.promise);
    const nextSession = await savedSession("current-stroke");
    const h = recoveryHarness({ documentKey: KEY, sessionPromise: Promise.resolve(oldSession), leadership: "follower" });
    await waitFor(() => expect(oldRead).toHaveBeenCalledOnce());

    await act(async () => {
      h.rerender({ documentKey: KEY, sessionPromise: Promise.resolve(nextSession), leadership: "leader" });
    });
    await waitFor(() => expect(h.published).toHaveBeenCalledOnce());
    expect(h.controllers[0]?.signal.aborted).toBe(true);
    await act(async () => { lateRead.resolve(oldSnapshot); });

    expect(h.result.current.candidate?.payload.pagesList).toMatchObject([{ elements: [{ id: "current-stroke" }] }]);
    expect(h.published).toHaveBeenCalledOnce();
    expect(h.rejected).not.toHaveBeenCalled();
    expect(h.storage.setItem).not.toHaveBeenCalled();
    expect(h.storage.removeItem).not.toHaveBeenCalled();
  });

  it("복구 완료를 commit한 뒤에는 세션·leadership 변경이 조회와 쓰기 admission을 되감지 않는다", async () => {
    const first = await savedSession("restored-stroke");
    const h = recoveryHarness({ documentKey: KEY, sessionPromise: Promise.resolve(first), leadership: "leader" });
    await waitFor(() => expect(h.result.current.checked).toBe(true));
    const pendingWrite = h.result.current.captureWrite();
    expect(pendingWrite()).toBe(false);
    act(() => { h.result.current.completeRecovery(); });
    expect(h.result.current.admission.blocked(KEY)).toBe(false);
    act(() => { h.result.current.draw(undefined); });
    expect(h.strokes).toHaveBeenCalledOnce();
    const admittedWrite = h.result.current.captureWrite();
    const revision = h.result.current.revision;
    const replacement = deferred<StudioAutosaveOpfsSession | null>();

    await act(async () => {
      h.rerender({ documentKey: KEY, sessionPromise: replacement.promise, leadership: "follower" });
    });
    expect(h.result.current.revision).toBe(revision);
    expect(h.result.current.checked).toBe(true);
    expect(h.controllers).toHaveLength(1);
    expect(h.reconcile).toHaveBeenCalledOnce();
    expect(admittedWrite()).toBe(true);
    expect(pendingWrite()).toBe(false);
    const nextSession = await savedSession("must-not-replace-new-stroke");
    await act(async () => {
      replacement.resolve(nextSession);
      h.rerender({ documentKey: KEY, sessionPromise: replacement.promise, leadership: "leader" });
    });
    expect(h.result.current.checked).toBe(true);
    expect(h.result.current.revision).toBe(revision);
    expect(h.published).toHaveBeenCalledOnce();
    expect(h.result.current.captureWrite()()).toBe(true);
    expect(h.blockedStroke).not.toHaveBeenCalled();
  });

  it("workId가 모두 null인 로컬 문서를 바꿔도 이전 문서 조회는 취소된다", async () => {
    const previous = deferred<StudioAutosaveOpfsSession | null>();
    const oldSession = await savedSession("other-document-old-stroke");
    const nextSession = await savedSession("new-document-stroke", OTHER_KEY);
    const h = recoveryHarness({ documentKey: KEY, sessionPromise: previous.promise, leadership: "leader" });
    await act(async () => {
      h.rerender({ documentKey: OTHER_KEY, sessionPromise: Promise.resolve(nextSession), leadership: "leader" });
    });
    await waitFor(() => expect(h.published).toHaveBeenCalledOnce());
    expect(h.controllers[0]?.signal.aborted).toBe(true);
    await act(async () => { previous.resolve(oldSession); });

    expect(h.result.current.candidate?.key).toBe(OTHER_KEY);
    expect(h.result.current.candidate?.payload.pagesList).toMatchObject([{ elements: [{ id: "new-document-stroke" }] }]);
    expect(h.published).toHaveBeenCalledOnce();
    expect(h.rejected).not.toHaveBeenCalled();
  });

  it("StrictMode의 재설정에서는 중단된 조회를 버리고 실제 결과를 한 번만 전달한다", async () => {
    const pending = deferred<StudioAutosaveOpfsSession | null>();
    const target = await savedSession("strict-mode-stroke");
    const h = recoveryHarness({ documentKey: KEY, sessionPromise: pending.promise, leadership: "leader" }, true);
    expect(h.controllers).toHaveLength(2);
    expect(h.controllers[0]?.signal.aborted).toBe(true);
    expect(h.controllers[1]?.signal.aborted).toBe(false);

    await act(async () => { pending.resolve(target); });
    await waitFor(() => expect(h.published).toHaveBeenCalledOnce());
    expect(h.reconcile).toHaveBeenCalledOnce();
    expect(h.result.current.candidate?.payload.pagesList).toMatchObject([{ elements: [{ id: "strict-mode-stroke" }] }]);
    expect(h.rejected).not.toHaveBeenCalled();
    h.unmount();
    expect(h.controllers.every((controller) => controller.signal.aborted)).toBe(true);
  });
});

describe("bare /studio/canvas의 지연된 실제 복구", () => {
  const host = readFileSync(new NodeURL("../StudioCuttoonEditorHost.tsx", import.meta.url), "utf8");
  const expression = host.match(/const initialRecoveryLocalDraft = ([\s\S]*?);/)?.[1];
  if (!expression) throw new Error("Host eligibility expression missing");
  // 별도 정책을 복제하지 않고 실제 Host의 대상 조건을 실행한다.
  const eligible = new Function("studioRoute", "workId", "remixId", "expectsSharedDocument", "joinedStudioLiveJam", `return ${expression}`) as (...values: unknown[]) => boolean;

  it.each(["opfs-authority", "sqlite-authority", "journal-read"] as const)(
    "%s가 기존 기한을 넘어도 bare 캔버스의 실제 저장본을 끝까지 받아 보호한다",
    async (phase) => {
      const route = parseStudioWorkspaceRoute(new URL("https://studio.test/studio/canvas"));
      expect(route.valid).toBe(true);
      if (!route.valid) throw new Error(route.errorCode);
      expect([route.draftId, route.projectId, route.documentId, route.workId, route.remixSourceWorkId]).toEqual([null, null, null, null, null]);
      const protectedLocal = eligible(route, route.workId, route.remixSourceWorkId, false, false);
      const saved = payload("2026-12-09T04:00:00.000Z", `bare-late-${phase}`);
      const target = session(new FakeAutosaveJournal(), KEY);
      await target.write(saved);
      const snapshot = await target.readLatest();
      const opening = deferred<StudioAutosaveOpfsSession | null>();
      const sqliteOpening = deferred<StudioAutosaveSqlitePort | null>();
      const reading = deferred<Awaited<ReturnType<StudioAutosaveOpfsSession["readLatest"]>>>();
      const emptySqlite: StudioAutosaveSqlitePort = {
        read: vi.fn(async () => null), write: vi.fn(async () => {}), clear: vi.fn(async () => {}),
      };
      const savedSqlite: StudioAutosaveSqlitePort = {
        ...emptySqlite,
        read: vi.fn(async () => ({ state: "snapshot" as const, savedAt: saved.savedAt, payload: saved })),
      };
      if (phase === "journal-read") vi.spyOn(target, "readLatest").mockReturnValueOnce(reading.promise);
      const sessionPromise = phase === "opfs-authority" ? opening.promise
        : Promise.resolve(phase === "sqlite-authority" ? null : target);
      const sqlitePromise = phase === "sqlite-authority" ? sqliteOpening.promise : Promise.resolve(emptySqlite);
      vi.useFakeTimers();
      const h = recoveryHarness({ documentKey: KEY, sessionPromise, leadership: "leader" }, false, {
        protectInitial: protectedLocal, sqlite: sqlitePromise,
      });
      const preReadWrite = h.result.current.captureWrite();
      await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
      const atDeadline = {
        checked: h.result.current.checked, published: h.published.mock.calls.length,
        blocked: h.result.current.admission.blocked(KEY), status: h.result.current.status,
      };
      await act(async () => {
        if (phase === "opfs-authority") opening.resolve(target);
        if (phase === "sqlite-authority") sqliteOpening.resolve(savedSqlite);
        if (phase === "journal-read") reading.resolve(snapshot);
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });

      // 옛 Host 조건으로 되돌리면 이 실제 후보 assertion이 세 경로 모두 실패한다.
      expect(h.result.current.candidate?.payload.pagesList).toEqual(saved.pagesList);
      expect(h.result.current.candidate?.authority).toBe(phase === "sqlite-authority" ? "sqlite-fallback" : "opfs-journal");
      expect(atDeadline).toEqual({ checked: false, published: 0, blocked: true, status: "recovery-error" });
      expect(h.delayed).toHaveBeenCalledExactlyOnceWith(phase === "journal-read" ? "reconciliation" : "authority");
      expect(h.reconcile).toHaveBeenCalledOnce();
      expect(h.reconcile.mock.calls[0]?.[0]).toMatchObject({ readOnly: true, allowLegacy: false });
      expect(h.published).toHaveBeenCalledOnce();
      expect(h.rejected).not.toHaveBeenCalled();
      expect(h.result.current.status).toBe("recovery-choice");
      expect(h.storage.setItem).not.toHaveBeenCalled();
      expect(h.storage.removeItem).not.toHaveBeenCalled();
      expect(savedSqlite.write).not.toHaveBeenCalled();
      expect(savedSqlite.clear).not.toHaveBeenCalled();
      act(() => { h.result.current.draw(undefined); });
      expect(h.strokes).not.toHaveBeenCalled();
      expect(h.result.current.captureWrite()()).toBe(false);
      act(() => { h.result.current.completeRecovery(); });
      expect(h.result.current.status).toBe("ready");
      expect(h.result.current.captureWrite()()).toBe(true);
      expect(preReadWrite()).toBe(false);
    },
  );
});
