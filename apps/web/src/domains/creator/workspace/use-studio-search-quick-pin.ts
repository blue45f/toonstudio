import { useLayoutEffect, useMemo } from "react";

import type { StudioQuickAccessCommandMeta, StudioQuickAccessState } from "../studio-quick-access";
import type { StudioQuickAccessCommandAvailability, StudioQuickAccessSaveStatus } from "../studio-quick-access-integration";

/** 편집기는 설정의 유일한 소유자다. 검색에는 명령 실행기나 원고 변경 함수를 넘기지 않는다. */
export interface StudioSearchQuickPinSource {
  readonly state: StudioQuickAccessState | null;
  readonly busy: boolean;
  readonly readOnly: boolean;
  readonly availability: Partial<StudioQuickAccessCommandAvailability>;
  readonly catalog: readonly StudioQuickAccessCommandMeta[];
  readonly prepare: (showPalette?: boolean, initialCommandId?: string) => Promise<boolean>;
  readonly persist: (state: StudioQuickAccessState) => Promise<StudioQuickAccessSaveStatus>;
}

export interface StudioSearchQuickPinOwner extends StudioSearchQuickPinSource {
  readonly token: symbol;
}

const owners = new Map<symbol, StudioSearchQuickPinOwner>();
const listeners = new Set<() => void>();

export function studioSearchQuickPinOwner(): StudioSearchQuickPinOwner | null {
  // 두 편집기가 겹친 짧은 구간에는 어느 쪽 설정인지 추측하지 않는다.
  return owners.size === 1 ? owners.values().next().value ?? null : null;
}

export function subscribeStudioSearchQuickPin(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function emit(): void {
  for (const listener of listeners) listener();
}

/** 검색창이 열린 동안에만 구독한다. 팔레트와 저장소는 첫 고정 전까지 불러오지 않는다. */
export function useStudioSearchQuickPin(ownerScope: string, source: StudioSearchQuickPinSource): void {
  const token = useMemo(() => Symbol(ownerScope), [ownerScope]);
  useLayoutEffect(() => () => {
    owners.delete(token);
    emit();
  }, [token]);
  useLayoutEffect(() => {
    owners.set(token, { ...source, token });
    emit();
  }, [source, token]);
}
