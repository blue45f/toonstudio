import path from "node:path";

export const manuscriptSources = Object.freeze([
  "apps/web/src/app/service-worker/studio-service-worker-registration.ts",
  "apps/web/src/domains/creator/studio-update-safety.ts",
  "apps/web/src/domains/creator/storage/autosave-opfs-session.ts",
  "apps/web/src/domains/creator/studio-autosave.ts",
  "apps/web/src/domains/creator/workspace/unsaved-work-guard.ts",
  "apps/web/src/shared/lib/chunk-load-recovery.ts",
]);

/** 새 loopback 브라우저에서만 사용하는 합성 원고 클라이언트다. */
export function createManuscriptFixtureSource(root) {
  const source = (index) => JSON.stringify(path.resolve(root, manuscriptSources[index]));
  return `
import { registerStudioServiceWorker, resetStudioServiceWorker } from ${source(0)};
import { registerStudioUpdateSafetySource, refreshStudioUpdateSafety, getStudioUpdateSafetySnapshot } from ${source(1)};
import { createStudioAutosaveOpfsSession, persistStudioAutosaveWithOpfsPrimary } from ${source(2)};
import { serializeStudioAutosave, parseStudioAutosave } from ${source(3)};
import { installStudioUnloadGuard } from ${source(4)};
import { loadChunkWithReloadRecovery, CHUNK_RELOAD_FLAG } from ${source(5)};
const syntheticManuscript = ${syntheticManuscript.toString()};
(${manuscriptFixtureBrowser.toString()})({
  registerStudioServiceWorker, resetStudioServiceWorker, registerStudioUpdateSafetySource,
  refreshStudioUpdateSafety, getStudioUpdateSafetySnapshot, createStudioAutosaveOpfsSession,
  persistStudioAutosaveWithOpfsPrimary, serializeStudioAutosave, parseStudioAutosave, syntheticManuscript,
  installStudioUnloadGuard, loadChunkWithReloadRecovery, CHUNK_RELOAD_FLAG,
});
`;
}

export function syntheticManuscript(revision) {
    if (!Number.isSafeInteger(revision) || revision < 1 || revision > 10_000) {
      throw new Error("합성 원고 revision은 1~10000 정수여야 합니다.");
    }
    return {
      version: 2, savedAt: new Date(Date.UTC(2026, 0, 2, 3, 4, 0) + revision * 1_000).toISOString(),
      title: `배포 전환 원고 🖌️ ${revision}`, description: "두 쪽의 마지막 획과 한글·이모지를 함께 보존합니다.",
      tagsText: "합성,회귀검사", currentPageId: "page-two",
      pagesList: [
        { id: "page-one", canvasH: 2_000, elements: [
          { id: "first-ink", type: "draw", points: [16, 18, 72, 74, 113, 121], color: "#123456", strokeWidth: 6 },
          { id: "lettering", type: "text", text: "첫 장 · 원고 보존 🐈", x: 25, y: 42, width: 240, height: 50 },
        ] },
        { id: "page-two", canvasH: 2_400, elements: [
          { id: "second-ink", type: "draw", points: [3, 9, 27, 81], color: "#abcdef", strokeWidth: 4 },
          { id: `last-ink-${revision}`, type: "draw", points: [31, 43, 101 + revision, 131 + revision, 211, 223 + revision], color: "#9a2345", strokeWidth: 3 + revision / 10 },
        ] },
      ],
  };
}

function manuscriptFixtureBrowser({
  registerStudioServiceWorker, resetStudioServiceWorker, registerStudioUpdateSafetySource,
  refreshStudioUpdateSafety, getStudioUpdateSafetySnapshot, createStudioAutosaveOpfsSession,
  persistStudioAutosaveWithOpfsPrimary, serializeStudioAutosave, parseStudioAutosave, syntheticManuscript,
  installStudioUnloadGuard, loadChunkWithReloadRecovery, CHUNK_RELOAD_FLAG,
}) {
  const KEY = "toonstudio-sw-manuscript-regression";
  const EPOCH = Date.UTC(2026, 0, 2, 3, 4, 0);
  const state = {
    status: "booting", draftRevision: null, dirtyRevision: null, savedDraftRevision: null, saving: false,
    heldCloseReached: false, heldCloseReleased: false, failNext: false,
    lastSaveStatus: null, lastReceipt: null, lastError: null, lifecycleCounter: 0,
    lifecycle: [], bootstrapJournalWrites: 0,
    native: { getDirectoryCalls: 0, writableCalls: 0, journalWrites: 0, closeCalls: 0, lockCalls: 0 },
  };
  let draft = null;
  let draftSerialized = null;
  let savedSerialized = null;
  let held = null;
  let pendingHeldSave = null;
  let editListener = null;
  let unloadGuardInstalled = false;
  const chunkAttempts = [];
  const recoveryChunkId = "manuscript-lazy";

  function recoverySnapshot() {
    return {
      attempts: JSON.parse(JSON.stringify(chunkAttempts)),
      guard: sessionStorage.getItem("chunk-reload:" + recoveryChunkId),
      flag: sessionStorage.getItem(CHUNK_RELOAD_FLAG),
      owner: sessionStorage.getItem(CHUNK_RELOAD_FLAG + ":owner"),
      renderedBuild: document.getElementById("manuscript-lazy-result")?.dataset.build ?? null,
    };
  }
  function requestChunk(url, chunkId = recoveryChunkId) {
    const parsed = new URL(url, location.href);
    if (parsed.origin !== location.origin || !/^\/assets\/(lazy|after)-[ab]\.js$/u.test(parsed.pathname) || parsed.search || parsed.hash) {
      throw new Error("청크 회귀 요청은 합성 원고의 로컬 lazy/after 자산만 허용합니다.");
    }
    const attempt = { path: parsed.pathname, chunkId, status: "pending", importError: null, build: null };
    chunkAttempts.push(attempt);
    // 취소된 reload의 Promise는 제품 설계대로 pending이다. 실행기는 await하지 않는다.
    void loadChunkWithReloadRecovery(async () => {
      try { return await import(/* @vite-ignore */ parsed.href); }
      catch (error) { attempt.importError = String(error); throw error; }
    }, chunkId).then((module) => {
      attempt.status = "loaded";
      attempt.build = module.build;
      const output = document.getElementById("manuscript-lazy-result");
      output.dataset.build = module.build;
      output.textContent = "실제로 불러온 합성 청크 " + module.build;
    }, (error) => { attempt.status = "rejected"; attempt.error = String(error); });
  }
  function enableChunkRecovery() {
    if (unloadGuardInstalled) return;
    // 실제 Editor가 사용하는 설치 함수를 재사용한다. Editor의 React 배선까지 검증하는 것은 아니다.
    installStudioUnloadGuard({ target: window, hasUnsavedWork: () => !safety().safe });
    unloadGuardInstalled = true;
    const button = document.createElement("button");
    button.id = "manuscript-load-old-chunk";
    button.textContent = "이전 배포의 미방문 청크 열기";
    button.addEventListener("click", () => requestChunk("/assets/lazy-a.js"));
    const output = document.createElement("output");
    output.id = "manuscript-lazy-result";
    document.body.append(button, output);
  }

  function record(event, details = {}) {
    state.lifecycleCounter += 1;
    state.lifecycle.push({ number: state.lifecycleCounter, event, ...details });
  }
  function errorShape(error) {
    return { name: error?.name ?? "Error", message: String(error?.message ?? error), code: error?.code ?? null };
  }
  function payloadRevision(payload) {
    if (!payload) return null;
    const revision = (Date.parse(payload.savedAt) - EPOCH) / 1_000;
    return Number.isSafeInteger(revision) && revision > 0 ? revision : null;
  }
  function normalize(payload) {
    const normalized = parseStudioAutosave(serializeStudioAutosave(payload));
    if (!normalized) throw new Error("합성 원고를 제품 판독기로 정규화하지 못했습니다.");
    return normalized;
  }
  function syntheticPayload(revision) {
    return normalize(syntheticManuscript(revision));
  }
  async function fingerprint(payload) {
    if (!payload) return null;
    const normalized = normalize(payload);
    const serialized = serializeStudioAutosave(normalized);
    const bytes = new TextEncoder().encode(serialized);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return {
      sha256: [...digest].map((value) => value.toString(16).padStart(2, "0")).join(""),
      byteLength: bytes.byteLength, serialized, payload: JSON.parse(serialized),
      payloadRevision: payloadRevision(normalized), revision: payloadRevision(normalized), currentPageId: normalized.currentPageId,
      pageIds: normalized.pagesList.map((page) => page.id),
      elementIds: normalized.pagesList.map((page) => page.elements.map((element) => element.id)),
    };
  }
  function safety() {
    if (state.status !== "ready") {
      return { safe: false, reason: "unsaved-work", message: "실제 원고 저장소를 확인하고 있습니다." };
    }
    if (state.saving) {
      return { safe: false, reason: "save-in-progress", message: "원고의 실제 OPFS 기록 완료를 기다립니다." };
    }
    if (draftSerialized !== savedSerialized) {
      return { safe: false, reason: "unsaved-work", message: "마지막 획의 영속 저장 확인이 필요합니다." };
    }
    return { safe: true };
  }

  // 모든 핸들은 브라우저 OPFS에 위임한다. 실패와 대기는 실제 쓰기 경계에만 주입한다.
  function nativeScope(control = {}) {
    function wrapFile(handle, filePath) {
      return {
        getFile: () => handle.getFile(),
        async createWritable(options) {
          state.native.writableCalls += 1;
          if (filePath.includes("/recovery-journals/")) {
            state.native.journalWrites += 1;
            if (state.status === "booting") state.bootstrapJournalWrites += 1;
          }
          if (control.active && control.fail) {
            control.fail = false;
            record("native-write-rejected");
            throw new DOMException("합성 원고의 저장 실패 회귀 검사", "QuotaExceededError");
          }
          const writable = await handle.createWritable(options);
          return {
            write: (bytes) => writable.write(bytes),
            async close() {
              if (control.active && control.gate && !control.gate.used) {
                control.gate.used = true;
                state.heldCloseReached = true;
                record("native-close-held");
                control.gate.reached();
                await control.gate.promise;
              }
              await writable.close();
              state.native.closeCalls += 1;
            },
          };
        },
      };
    }
    function wrapDirectory(handle, directoryPath = "") {
      return {
        async getDirectoryHandle(name, options) { return wrapDirectory(await handle.getDirectoryHandle(name, options), directoryPath + "/" + name); },
        async getFileHandle(name, options) { return wrapFile(await handle.getFileHandle(name, options), directoryPath + "/" + name); },
        removeEntry: (name, options) => handle.removeEntry(name, options),
        keys: () => handle.keys(),
      };
    }
    return {
      navigator: {
        storage: {
          async getDirectory() {
            state.native.getDirectoryCalls += 1;
            return wrapDirectory(await navigator.storage.getDirectory());
          },
          estimate: () => navigator.storage.estimate(),
        },
        locks: {
          request(name, options, callback) {
            state.native.lockCalls += 1;
            return navigator.locks.request(name, options, callback);
          },
        },
      },
      localStorage, crypto,
    };
  }
  async function sessionFor(control, readOnly = false) {
    const session = await createStudioAutosaveOpfsSession(KEY, nativeScope(control), { readOnly });
    if (!session) {
      const error = new Error("실제 OPFS와 Web Locks를 사용할 수 없어 원고 보존을 검증하지 못했습니다.");
      error.code = "NATIVE_STORAGE_UNAVAILABLE";
      throw error;
    }
    return session;
  }
  async function readDurable() {
    const session = await sessionFor(undefined, true);
    try {
      const result = await session.readLatest();
      if (result === null) return null;
      if (result.state !== "snapshot") throw new Error("원고 회귀 검사 중 예상하지 않은 clear tombstone을 읽었습니다.");
      return { ...await fingerprint(result.payload), state: result.state, authority: "opfs-journal", savedAt: result.savedAt, revision: result.revision, sequence: result.sequence };
    } finally { await session.dispose(); }
  }
  function edit(revision) {
    if (state.status !== "ready") throw new Error("원고 저장소 준비 전 편집을 시작할 수 없습니다.");
    draft = syntheticPayload(revision);
    draftSerialized = serializeStudioAutosave(draft);
    state.dirtyRevision = revision;
    state.draftRevision = revision;
    record("edit", { revision });
    refreshStudioUpdateSafety();
    return { revision, serialized: draftSerialized };
  }
  async function save(mode = "ok") {
    await api.ready;
    if (!["ok", "held", "fail"].includes(mode)) throw new Error(`알 수 없는 저장 모드: ${mode}`);
    if (state.saving) throw new Error("이 합성 원고는 이미 저장 중입니다.");
    if (!draft) throw new Error("저장할 합성 원고가 없습니다. 먼저 edit()를 호출하세요.");
    const captured = normalize(draft);
    const capturedSerialized = serializeStudioAutosave(captured);
    const fail = state.failNext || mode === "fail";
    state.failNext = false;
    const control = { active: false, fail, gate: mode === "held" ? held : null };
    state.saving = true;
    state.lastError = null;
    state.lastSaveStatus = "saving";
    record("save-start", { revision: payloadRevision(captured) });
    refreshStudioUpdateSafety();
    let session;
    try {
      session = await sessionFor(control);
      // 선택기의 실제 OPFS 접근 확인 이후에만 쓰기 실패·대기를 활성화한다.
      control.active = true;
      const receipt = await persistStudioAutosaveWithOpfsPrimary({
        session, storage: localStorage, key: KEY, payload: captured,
        isCurrent: () => draftSerialized === capturedSerialized,
      });
      if (receipt.authority !== "opfs-journal" || !Number.isSafeInteger(receipt.sequence) || receipt.sequence < 1) {
        throw new Error("실제 OPFS 영속 저장 영수증을 받지 못했습니다.");
      }
      await session.flush();
      await session.dispose();
      session = null;
      const durable = await readDurable();
      if (!durable || durable.serialized !== capturedSerialized || durable.revision !== receipt.revision || durable.sequence !== receipt.sequence) {
        throw new Error("저장 영수증과 새 세션에서 다시 읽은 전체 원고가 다릅니다.");
      }
      savedSerialized = durable.serialized;
      state.savedDraftRevision = durable.payloadRevision;
      state.lastReceipt = receipt;
      state.lastSaveStatus = "saved";
      record("save-durable", { revision: durable.payloadRevision, sequence: receipt.sequence });
      return { receipt, durable };
    } catch (error) {
      state.lastError = errorShape(error);
      state.lastSaveStatus = "failed";
      record("save-failed", { name: state.lastError.name });
      throw error;
    } finally {
      control.active = false;
      await session?.dispose();
      state.saving = false;
      refreshStudioUpdateSafety();
    }
  }
  async function beginHeldSave() {
    await api.ready;
    if (state.saving || pendingHeldSave) throw new Error("이미 대기 중인 저장이 있습니다.");
    state.heldCloseReached = false;
    state.heldCloseReleased = false;
    let reached;
    let release;
    const reachedPromise = new Promise((resolve) => { reached = resolve; });
    const promise = new Promise((resolve) => { release = resolve; });
    held = { promise, reached, release, used: false };
    pendingHeldSave = save("held");
    // 백그라운드 저장의 실패를 기록하되 호출자가 결과를 다시 await할 수 있게 유지한다.
    pendingHeldSave.catch(() => undefined);
    await Promise.race([
      reachedPromise,
      pendingHeldSave.then(() => { throw new Error("native close 대기 지점 없이 저장이 끝났습니다."); }),
    ]);
    return { heldCloseReached: state.heldCloseReached, saving: state.saving };
  }
  async function releaseHeldSave() {
    if (!held || !pendingHeldSave || !state.heldCloseReached) throw new Error("해제할 native close 대기가 없습니다.");
    state.heldCloseReleased = true;
    record("native-close-released");
    held.release();
    try { return await pendingHeldSave; }
    finally { held = null; pendingHeldSave = null; }
  }
  async function snapshot() {
    await api.ready;
    return {
      draft: await fingerprint(draft), durable: await readDurable(),
      safety: getStudioUpdateSafetySnapshot(), state: JSON.parse(JSON.stringify(state)),
    };
  }
  function armEditOnControllerChange(revision) {
    syntheticPayload(revision);
    if (editListener) navigator.serviceWorker.removeEventListener("controllerchange", editListener);
    editListener = () => {
      record("controllerchange-edit", { revision });
      edit(revision);
      editListener = null;
    };
    navigator.serviceWorker.addEventListener("controllerchange", editListener, { once: true });
  }
  async function boot() {
    if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) || location.protocol !== "http:") {
      throw new Error("원고 회귀 fixture는 격리된 HTTP loopback에서만 실행할 수 있습니다.");
    }
    if (typeof navigator.storage?.getDirectory !== "function" || typeof navigator.locks?.request !== "function") {
      const error = new Error("native OPFS 또는 Web Locks가 지원되지 않습니다.");
      error.code = "NATIVE_STORAGE_UNAVAILABLE";
      throw error;
    }
    // 새 문서 진입은 기존 저장소를 읽기만 한다. 초기 원고는 실행기가 A에서 명시적으로 만든다.
    const durable = await readDurable();
    if (durable) {
      draft = parseStudioAutosave(durable.serialized);
      draftSerialized = durable.serialized;
      savedSerialized = durable.serialized;
      state.savedDraftRevision = durable.payloadRevision;
      state.dirtyRevision = durable.payloadRevision;
      state.draftRevision = durable.payloadRevision;
      record("reopened", { revision: durable.payloadRevision, sequence: durable.sequence });
    } else record("empty-open");
    state.status = "ready";
    document.documentElement.dataset.manuscriptFixture = "ready";
    refreshStudioUpdateSafety();
    registerStudioServiceWorker();
    return { restored: Boolean(durable), durable };
  }
  const api = {
    ready: null, state, edit, save, snapshot, beginHeldSave, releaseHeldSave,
    enableChunkRecovery, requestChunk, recoverySnapshot,
    failNextSave() { state.failNext = true; },
    armEditOnControllerChange,
    async reset() { await api.ready; await resetStudioServiceWorker(); record("sw-reset"); },
  };
  globalThis.__manuscriptFixture = api;
  registerStudioUpdateSafetySource("native-manuscript-fixture", safety);
  window.addEventListener("pagehide", (event) => record("pagehide", { persisted: event.persisted }));
  window.addEventListener("pageshow", (event) => record("pageshow", { persisted: event.persisted }));
  api.ready = boot().catch((error) => {
    state.status = error?.code === "NATIVE_STORAGE_UNAVAILABLE" ? "unsupported" : "error";
    state.lastError = errorShape(error);
    document.documentElement.dataset.manuscriptFixture = state.status;
    refreshStudioUpdateSafety();
    throw error;
  });
  api.ready.catch(() => undefined);
}
