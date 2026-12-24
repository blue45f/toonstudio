/**
 * 메모리에 둔 브라우저 파일 시스템(OPFS). SQLite 의 브라우저용 파일 층이 노드에서도 그대로 돈다.
 *
 * `stopAfter` 로 몇 번째 쓰기에서 탭이 꺼질지 정한다. 그 뒤의 쓰기는 모두 던지고 파일을 바꾸지 않으므로, 남은 파일은
 * 브라우저가 그 순간에 죽었을 때와 같다.
 */
export function createStudioMemoryOriginFiles() {
  const files = new Map<string, Uint8Array>();
  let writes = 0;
  let limit = Infinity;
  const beforeWrite = () => {
    if (writes >= limit) throw new Error("탭이 꺼졌다.");
    writes += 1;
  };
  const bytesOf = (view: ArrayBufferView) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const resized = (bytes: Uint8Array, size: number) => {
    const next = new Uint8Array(size);
    next.set(bytes.subarray(0, size));
    return next;
  };

  class MemoryHandle {}
  class MemoryFileHandle extends MemoryHandle {
    readonly kind = "file";
    constructor(readonly path: string) { super(); }
    get name() { return this.path.slice(this.path.lastIndexOf("/") + 1); }
    async createSyncAccessHandle() {
      const read = () => files.get(this.path) ?? new Uint8Array(0);
      return {
        getSize: () => read().length,
        flush: () => undefined,
        close: () => undefined,
        read: (view: ArrayBufferView, { at = 0 }: { at?: number } = {}) => {
          const target = bytesOf(view);
          const found = read().subarray(at, at + target.length);
          target.set(found);
          return found.length;
        },
        write: (view: ArrayBufferView, { at = 0 }: { at?: number } = {}) => {
          beforeWrite();
          const source = bytesOf(view);
          const bytes = read();
          const next = bytes.length < at + source.length ? resized(bytes, at + source.length) : bytes;
          next.set(source, at);
          files.set(this.path, next);
          return source.length;
        },
        truncate: (size: number) => {
          beforeWrite();
          files.set(this.path, resized(read(), size));
        },
      };
    }
  }
  class MemoryDirectoryHandle extends MemoryHandle {
    readonly kind = "directory";
    constructor(readonly path: string) { super(); }
    async getDirectoryHandle(name: string) { return new MemoryDirectoryHandle(`${this.path}/${name}`); }
    async getFileHandle(name: string, { create = false }: { create?: boolean } = {}) {
      const path = `${this.path}/${name}`;
      if (!files.has(path)) {
        if (!create) throw new DOMException("파일이 없다.", "NotFoundError");
        files.set(path, new Uint8Array(0));
      }
      return new MemoryFileHandle(path);
    }
    async removeEntry(name: string) { files.delete(`${this.path}/${name}`); }
    async *[Symbol.asyncIterator](): AsyncGenerator<[string, MemoryFileHandle]> {
      for (const path of [...files.keys()]) {
        const name = path.startsWith(`${this.path}/`) ? path.slice(this.path.length + 1) : "";
        if (name !== "" && !name.includes("/")) yield [name, new MemoryFileHandle(path)];
      }
    }
  }

  return {
    /** `vi.stubGlobal` 로 끼울 전역들. */
    globals: {
      FileSystemHandle: MemoryHandle,
      FileSystemFileHandle: MemoryFileHandle,
      FileSystemDirectoryHandle: MemoryDirectoryHandle,
      navigator: { storage: { getDirectory: async () => new MemoryDirectoryHandle("") } },
    },
    snapshot: () => new Map([...files].map(([path, bytes]) => [path, bytes.slice()])),
    restore: (saved: ReadonlyMap<string, Uint8Array>) => {
      files.clear();
      for (const [path, bytes] of saved) files.set(path, bytes.slice());
    },
    /** 앞으로 `count` 번만 쓰게 한다. */
    stopAfter: (count: number) => { limit = count; writes = 0; },
    keepWriting: () => { limit = Infinity; },
  };
}
