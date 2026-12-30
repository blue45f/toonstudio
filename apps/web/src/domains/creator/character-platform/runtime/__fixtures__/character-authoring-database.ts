import { assertAtomicKeyValueWrite, type StudioAtomicKeyValueDatabase } from "../../../storage/studio-local-conditional-writes";

/** 계정별 네임스페이스와 문서 키를 구분하고 일반 읽기와 비교 쓰기가 같은 행을 보도록 한다. */
export function createCharacterAuthoringDatabase(
  rows: Map<string, string>,
  onRead?: (key: string) => void,
): Pick<StudioAtomicKeyValueDatabase, "asAsyncKeyValueStore" | "kvCompareAndSet"> {
  const address = (namespace: string, key: string) => JSON.stringify([namespace, key]);
  return {
    asAsyncKeyValueStore: namespace => ({
      async get(key) {
        onRead?.(key);
        return rows.get(address(namespace, key)) ?? null;
      },
      async set(key, value) { rows.set(address(namespace, key), value); },
      async delete(key) { rows.delete(address(namespace, key)); },
    }),
    async kvCompareAndSet(namespace, key, expected, next) {
      assertAtomicKeyValueWrite(namespace, key, expected, next);
      // SQLite의 단일 트랜잭션처럼 비교와 변경 사이에 다른 요청을 실행하지 않는다.
      const id = address(namespace, key);
      if ((rows.get(id) ?? null) !== expected) return false;
      if (next === null) rows.delete(id);
      else rows.set(id, next);
      return true;
    },
  };
}
