/** 붙여넣기 준비용 원본은 별도 캐시에 두고 확정한 원본만 장면 캐시로 넘긴다. */
export function createStudioBg3dClipboardCacheLease<Entry extends { dispose(): void }>(source: Map<string, Entry>) {
  const before = new Map(source), cache = new Map(source), pending = new Map<string, Promise<Entry>>();
  const expected = new Map<string, Entry | undefined>(), owned = new Map<string, Entry>();
  let installed = false, released = false;
  const current = () => [...expected].every(([key, entry]) => source.get(key) === entry);
  return { cache, pending, current,
    use(key: string) { if (!expected.has(key)) expected.set(key, before.get(key)); },
    created(key: string, entry: Entry) { owned.set(key, entry); },
    install() {
      if (released || !current()) throw new Error("붙여넣기 원본 캐시가 바뀌어 장면을 변경하지 않았어요.");
      for (const [key, entry] of owned) source.set(key, entry);
      installed = true;
    },
    retain() {
      if (!installed) throw new Error("확정하지 않은 모델을 장면 캐시에 넘길 수 없어요.");
      for (const [key, entry] of owned) expected.set(key, entry);
      owned.clear(); released = true;
    },
    dispose() {
      if (released) return;
      released = true;
      for (const [key, entry] of owned) {
        if (installed && source.get(key) === entry) {
          const previous = before.get(key); if (previous) source.set(key, previous); else source.delete(key);
        }
        entry.dispose();
      }
      owned.clear(); cache.clear(); pending.clear();
    },
  };
}
