import { useSyncExternalStore } from "react";

/** 마술봉이 새지 않게 하는 설정. 편집기를 열어 둔 동안만 기억한다. */
export interface MagicWandOptions {
  /** 끊어진 선 사이로 막을 틈(그림 픽셀). 0이면 막지 않는다. */
  readonly closeGapPx: number;
  /** 고른 그림 대신 참조 선화의 닫힌 경계만 본다. */
  readonly referenceOnly: boolean;
}

export const MAGIC_WAND_CLOSE_GAP_RANGE = { min: 0, max: 16, step: 1 } as const;

let options: MagicWandOptions = { closeGapPx: 0, referenceOnly: false };
const listeners = new Set<() => void>();

export const readMagicWandOptions = (): MagicWandOptions => options;

export function changeMagicWandOptions(patch: Partial<MagicWandOptions>): void {
  options = { ...options, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useMagicWandOptions = (): MagicWandOptions =>
  useSyncExternalStore(subscribe, readMagicWandOptions, readMagicWandOptions);
