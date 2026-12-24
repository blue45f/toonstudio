import { useSyncExternalStore } from "react";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { DocumentMaster } from "../workspace/master-page";

/** 비교 막대의 상태. `opening`이면 캔버스가 원고를 열었을 때의 모습을 보여 준다. */
export type StudioOpeningCompare = "off" | "opening" | "now";

export interface StudioOpenedDocument {
  readonly pages: readonly PageState[];
  readonly master: DocumentMaster<El>;
}

let compare: StudioOpeningCompare = "off";
let opened: StudioOpenedDocument | null = null;
let shown = false;
const listeners = new Set<() => void>();

export const getStudioOpeningCompare = (): StudioOpeningCompare => compare;
export const getStudioOpenedDocument = (): StudioOpenedDocument | null => opened;

export function setStudioOpeningCompare(next: StudioOpeningCompare): void {
  if (next === compare) return;
  compare = next;
  for (const listener of listeners) listener();
}

/** 메뉴와 검색에서 부른다. 켜면 열었을 때의 모습부터 보여 준다. */
export function toggleStudioOpeningCompare(): void {
  setStudioOpeningCompare(compare === "off" ? "opening" : "off");
}

/** 원고를 열거나 통째로 바꿨을 때 부른다. 페이지는 고칠 때마다 새로 만들어지므로 그대로 들고 있어도 된다. */
export function rememberStudioOpenedDocument(document: StudioOpenedDocument): void {
  opened = document;
  setStudioOpeningCompare("off");
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useStudioOpeningCompare(): StudioOpeningCompare {
  return useSyncExternalStore(subscribe, getStudioOpeningCompare, () => "off");
}

/** 캔버스가 지금 원고가 아니라 열었을 때의 모습을 그리고 있는지. 그동안 캔버스를 눌러도 보이지 않는 지금 원고를 고치지 않는다. */
export const isStudioOpeningShown = (): boolean => shown;
export function markStudioOpeningShown(next: boolean): void {
  shown = next;
}
