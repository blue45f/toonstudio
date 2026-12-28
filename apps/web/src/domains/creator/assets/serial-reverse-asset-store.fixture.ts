import { expect } from "vitest";

import {
  SERIAL_ASSET_PROVENANCE_KV_NAMESPACE,
  type SerialReverseAssetWriteDatabase,
} from "./serial-reverse-asset-store";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";

/** 패널의 목록 읽기와 조건부 저장이 같은 카탈로그를 보도록 한다. */
export function createSerialAssetTestStore(): StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(key) ?? null; },
    async set(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
    async kvGet(namespace, key) {
      expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
      return map.get(key) ?? null;
    },
    async kvCompareAndSet(namespace, key, expected, next) {
      expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
      if ((map.get(key) ?? null) !== expected) return false;
      if (next === null) map.delete(key);
      else map.set(key, next);
      return true;
    },
  };
}
