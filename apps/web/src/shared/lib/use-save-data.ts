import { useSyncExternalStore } from "react";

type NetworkPreference = Partial<EventTarget> & { readonly saveData?: boolean };

function connection() {
  if (typeof navigator === "undefined") return;
  return (navigator as Navigator & { readonly connection?: NetworkPreference }).connection;
}

export function prefersSaveData(): boolean {
  return connection()?.saveData === true;
}

function subscribe(update: () => void) {
  const network = connection();
  network?.addEventListener?.("change", update);
  return () => network?.removeEventListener?.("change", update);
}

/** 화면을 연 뒤에 데이터 절약을 켜도 다음 장면부터 장식용 파일을 받지 않는다. */
export function useSaveData(): boolean {
  return useSyncExternalStore(subscribe, prefersSaveData, () => true);
}
