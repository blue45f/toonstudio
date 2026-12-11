import type { ComponentType } from "react";
import { lazyRetry } from "@/shared/lib/lazy-retry";

/** 내보낸 컴포넌트 이름과 재시도 키가 같은 페이지만 사용한다. */
export function lazyPage<K extends string, T extends ComponentType>(load: () => Promise<Record<K, T>>, name: K) {
  return lazyRetry(() => load().then((module) => ({ default: module[name] })), name);
}
