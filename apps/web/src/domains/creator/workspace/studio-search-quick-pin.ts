import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { addStudioQuickAccessCommand, STUDIO_QUICK_ACCESS_MAX_COMMANDS } from "../studio-quick-access";
import {
  studioSearchQuickPinOwner,
  subscribeStudioSearchQuickPin,
  type StudioSearchQuickPinOwner,
} from "./use-studio-search-quick-pin";

/** 단축키나 메뉴의 표시 이름은 같은 동작임을 보장하지 않는다. 카탈로그의 출처만 따른다. */
export function studioSearchQuickPinId(commandId: string): string | null {
  const command = STUDIO_COMMAND_CATALOG.find(({ id }) => id === commandId);
  const origins = command?.origins.filter(({ source }) => source === "quick-access");
  return origins?.length === 1 ? origins[0]?.nativeId ?? null : null;
}

type PinState = "unsupported" | "busy" | "locked" | "read-only" | "full" | "pinned" | "ready";
export type StudioSearchQuickPinResult = Exclude<PinState, "ready"> | "retry" | "session" | "changed";

export function studioSearchQuickPinState(owner: StudioSearchQuickPinOwner, id: string): PinState {
  const available = Object.entries(owner.availability).find(([key]) => key === id)?.[1];
  if (available === undefined) return "unsupported";
  if (owner.busy) return "busy";
  if (owner.state) {
    const current = owner.state.sets.find((set) => set.id === owner.state?.activeSetId);
    const command = owner.catalog.find((candidate) => candidate.id === id);
    if (!current || !command) return "unsupported";
    if (current.commandIds.includes(id)) return "pinned";
    if (current.commandIds.length >= STUDIO_QUICK_ACCESS_MAX_COMMANDS) return "full";
    if (command.available !== true) return "locked";
  }
  if (owner.readOnly) return "read-only";
  return available ? "ready" : "locked";
}

// 저장소 로드는 React가 새 세트를 반영하기 전에 끝날 수 있다. 계정이 바뀌거나 검색을 닫으면 취소한다.
function waitForLoadedSet(token: symbol, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    function check() {
      const owner = studioSearchQuickPinOwner();
      if (!signal.aborted && owner?.token === token && (!owner.state || owner.busy)) return;
      unsubscribe();
      signal.removeEventListener("abort", check);
      resolve();
    }
    const unsubscribe = subscribeStudioSearchQuickPin(check);
    signal.addEventListener("abort", check, { once: true });
    check();
  });
}

const inFlight = new Set<symbol>();

export async function pinStudioSearchCommand(
  commandId: string,
  displayed: StudioSearchQuickPinOwner,
  signal: AbortSignal,
): Promise<StudioSearchQuickPinResult> {
  const id = studioSearchQuickPinId(commandId);
  if (!id) return "unsupported";
  const { token } = displayed;
  let owner = studioSearchQuickPinOwner();
  if (signal.aborted || owner?.token !== token || displayed.state !== owner.state) return "changed";
  if (inFlight.has(token)) return "busy";
  const status = studioSearchQuickPinState(owner, id);
  if (status !== "ready") return status;

  inFlight.add(token);
  try {
    if (!owner.state) {
      if (!await owner.prepare()) return "retry";
      await waitForLoadedSet(token, signal);
      owner = studioSearchQuickPinOwner();
      if (signal.aborted || owner?.token !== token || !owner.state) return "changed";
    }
    // 다른 기기에서 고른 세트, 이미 고정된 명령, 선택 영역과 잠금을 모두 다시 확인한다.
    const loadedStatus = studioSearchQuickPinState(owner, id);
    if (loadedStatus !== "ready") return loadedStatus;
    const current = owner.state;
    if (!current) return "changed";
    const next = addStudioQuickAccessCommand(current, current.activeSetId, id);
    if (next === current) return "changed";
    const saved = await owner.persist(next);
    if (saved === "invalid-owner" || studioSearchQuickPinOwner()?.token !== token) return "changed";
    return saved === "persisted" ? "pinned" : "session";
  } catch (error) {
    console.warn("빠른 액세스에 명령을 고정하지 못했어요.", error);
    return "retry";
  } finally {
    inFlight.delete(token);
  }
}
