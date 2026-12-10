import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import { StudioStoryWorkspace } from "../StudioStoryWorkspace";
import { awaitClosingStoryWrite } from "../story-workspace-close";
import { storyWorkspaceStorageKey } from "../story-workspace-document";
import { STORY_WORKSPACE_NAMESPACE, storyWorkspaceStorage } from "../story-workspace-storage";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";

const INITIAL_TEXT = "브라우저 검증용 첫 장면입니다.\n-----\n브라우저 검증용 다음 장면입니다.";
const RESTORE_INITIAL_TEXT = "재로드 뒤의 임시 초기값입니다. 저장된 본문이 이 문장을 대체해야 합니다.";
const PROFILE = /^(?:desktop|mobile)-(?:light|dark|contrast)$/u;
const NONCE = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;

interface BrowserScope {
  readonly owner: "guest";
  readonly profileKey: string;
  readonly nonce: string;
  readonly workspaceId: string;
  readonly key: string;
}
interface MountedFixture {
  readonly root: Root;
  readonly node: HTMLDivElement;
  readonly scope: BrowserScope;
  readonly current: () => boolean;
  readonly accesses: () => { readonly reads: number; readonly writes: number; readonly removals: number };
  readonly restore: () => void;
}
let mounted: MountedFixture | null = null;
let mounting = false;

/** 네이티브 호출을 그대로 전달하며 이 합성 원고의 브라우저 KV 접근만 센다. 데이터나 저장 포트를 대체하지 않는다. */
function observeLegacyKey(key: string) {
  const native = { getItem: Storage.prototype.getItem, setItem: Storage.prototype.setItem, removeItem: Storage.prototype.removeItem };
  const counts = { reads: 0, writes: 0, removals: 0 };
  function getItem(this: Storage, name: string): string | null {
    if (name === key) counts.reads += 1;
    return native.getItem.call(this, name);
  }
  function setItem(this: Storage, name: string, value: string): void {
    if (name === key) counts.writes += 1;
    native.setItem.call(this, name, value);
  }
  function removeItem(this: Storage, name: string): void {
    if (name === key) counts.removals += 1;
    native.removeItem.call(this, name);
  }
  const restore = () => {
    const unchanged = Storage.prototype.getItem === getItem && Storage.prototype.setItem === setItem && Storage.prototype.removeItem === removeItem;
    // 다른 관찰자가 교체했으면 덮어쓰지 않고 소유권 변화를 실패로 보고한다.
    if (Storage.prototype.getItem === getItem) Storage.prototype.getItem = native.getItem;
    if (Storage.prototype.setItem === setItem) Storage.prototype.setItem = native.setItem;
    if (Storage.prototype.removeItem === removeItem) Storage.prototype.removeItem = native.removeItem;
    if (!unchanged) throw new Error("스토리 fixture의 브라우저 저장 관찰자가 실행 중 바뀌었습니다.");
  };
  try {
    Storage.prototype.getItem = getItem;
    Storage.prototype.setItem = setItem;
    Storage.prototype.removeItem = removeItem;
  } catch (cause) {
    // 설치 도중 실패해도 설치된 관찰자만 되돌린다. 최초 오류도 함께 보존한다.
    try { restore(); } catch (cleanup) { throw new AggregateError([cause, cleanup], "브라우저 저장 관찰자 설치와 정리가 실패했습니다.", { cause: cleanup }); }
    throw cause;
  }
  return { read: () => ({ ...counts }), restore };
}

function createScope(profileKey: string, nonce: string): BrowserScope {
  if (!PROFILE.test(profileKey) || !NONCE.test(nonce)) throw new Error("허용된 프로필과 새 UUID로 guest 스토리 검증을 시작해 주세요.");
  const workspaceId = JSON.stringify(["story", "guest", `browser-story-ui-${profileKey}-${nonce}`]);
  const key = storyWorkspaceStorageKey(workspaceId);
  if (!key) throw new Error("검증용 guest 스토리 저장 범위를 만들지 못했습니다.");
  return { owner: "guest", profileKey, nonce, workspaceId, key };
}

/** 실제 컴포넌트와 기본 SQLite hook을 쓴다. 실제 원고 route 진입이나 원고에 적용하는 fixture는 아니다. */
export async function mountStoryWorkspaceBrowserFixture(options: {
  readonly profileKey: string;
  readonly restoreNonce?: string;
}) {
  if (mounted || mounting) throw new Error("이전 스토리 검증 화면을 먼저 닫아 주세요.");
  const auth = captureStudioComicAuthScope();
  if (auth.userId !== null) throw new Error("스토리 브라우저 검증은 실제 guest 세션에서만 실행할 수 있습니다.");
  const current = () => studioComicAuthScopeIsCurrent(auth);
  const restoring = options.restoreNonce !== undefined;
  const scope = createScope(options.profileKey, options.restoreNonce ?? crypto.randomUUID());
  const application = document.getElementById("root");
  if (!application) throw new Error("검증 화면 뒤에 보존할 앱 루트가 없습니다.");
  const display = application.style.getPropertyValue("display");
  const priority = application.style.getPropertyPriority("display");
  const inert = application.inert;
  const scroll = { x: window.scrollX, y: window.scrollY };
  const node = document.createElement("div");
  node.dataset.storyWorkspaceBrowserFixture = "true";
  const observer = observeLegacyKey(scope.key);
  const restore = () => {
    try {
      if (display) application.style.setProperty("display", display, priority); else application.style.removeProperty("display");
      application.inert = inert;
      window.scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
    } finally { observer.restore(); }
  };
  mounting = true;
  try {
    // 합성 범위만 읽는다. hook에 이 snapshot을 주입하지 않으며 저장은 실제 UI가 수행한다.
    const prior = await storyWorkspaceStorage.read(scope.key, current);
    if (prior.warning) throw new Error(prior.warning);
    if (restoring ? prior.receipt.raw === null || prior.document === null : prior.receipt.raw !== null) {
      throw new Error(restoring ? "재로드할 검증용 SQLite 저장본이 없습니다." : "새 guest 검증 범위에 이미 원고가 있습니다.");
    }
    if (!current()) throw new DOMException("검증 화면을 여는 동안 계정이 바뀌었습니다.", "AbortError");
    application.style.setProperty("display", "none", "important");
    application.inert = true;
    document.body.append(node);
    const root = createRoot(node);
    mounted = { root, node, scope, current, accesses: observer.read, restore };
    const initialText = restoring ? RESTORE_INITIAL_TEXT : INITIAL_TEXT;
    flushSync(() => root.render(
      <main className="mx-auto min-h-screen w-full max-w-5xl bg-panel px-3 py-4 text-fg [word-break:keep-all]">
        <header className="mb-4 space-y-1">
          <h1 className="text-lg font-semibold">스토리 컴포넌트 저장 검증</h1>
          <p className="text-sm text-fg-2">guest 검증 원고 · 실제 SQLite 저장과 재로드 · 전체 원고 진입 경로는 별도 검증</p>
        </header>
        <StudioStoryWorkspace workspaceId={scope.workspaceId} scriptInput={initialText} />
      </main>,
    ));
    window.scrollTo({ left: 0, top: 0, behavior: "instant" });
    return { scope, initialText, restoring, documentTimeOrigin: performance.timeOrigin,
      namespace: STORY_WORKSPACE_NAMESPACE, actualComponent: "StudioStoryWorkspace", storagePortInjected: false,
      fullManuscriptRouteTested: false };
  } catch (cause) {
    try {
      if (mounted) await unmountStoryWorkspaceBrowserFixture();
      else { try { node.remove(); } finally { restore(); } }
    } catch (cleanup) { throw new AggregateError([cause, cleanup], "스토리 fixture 시작과 정리가 모두 실패했습니다.", { cause: cleanup }); }
    throw cause;
  } finally { mounting = false; }
}

/** 실제 read가 발급한 영수증의 원문/세대만 관찰한다. 반환값을 저장 권한으로 재구성하지 않는다. */
export async function readStoryWorkspaceBrowserFixture() {
  const active = mounted;
  if (!active || !active.current()) throw new Error("현재 guest 검증 화면의 저장본만 확인할 수 있습니다.");
  const snapshot = await storyWorkspaceStorage.read(active.scope.key, active.current);
  if (mounted !== active || !active.current()) throw new DOMException("저장본 확인 중 스토리 화면이 바뀌었습니다.", "AbortError");
  return { scope: active.scope, raw: snapshot.receipt.raw, storageRevision: snapshot.receipt.storageRevision,
    receiptKey: snapshot.receipt.key, document: snapshot.document, warning: snapshot.warning,
    legacyKeyAccesses: active.accesses(), documentTimeOrigin: performance.timeOrigin };
}

export async function unmountStoryWorkspaceBrowserFixture(): Promise<void> {
  const active = mounted; mounted = null;
  if (!active) return;
  const failures: unknown[] = [];
  try { flushSync(() => active.root.unmount()); } catch (cause) { failures.push(cause); }
  try { active.node.remove(); } catch (cause) { failures.push(cause); }
  try { active.restore(); } catch (cause) { failures.push(cause); }
  try {
    if (!active.current()) throw new DOMException("스토리 검증 중 계정이 바뀌었습니다.", "AbortError");
    const retained = await awaitClosingStoryWrite(active.scope.key, active.current);
    if (!active.current()) throw new DOMException("스토리 검증 종료 중 계정이 바뀌었습니다.", "AbortError");
    if (retained) throw new Error(retained.error || "스토리 종료 저장이 확인되지 않아 편집 원본을 보존했습니다.");
  } catch (cause) { failures.push(cause); }
  if (failures.length) throw new AggregateError(failures, "스토리 fixture 정리를 완료하지 못했습니다.");
}
