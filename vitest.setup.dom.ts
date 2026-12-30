import { Blob as NodeBlob } from "node:buffer";
import { createRequire } from "node:module";
import { URL as NodeURL } from "node:url";

import { afterAll, afterEach, beforeEach, expect } from "vitest";

// The timer is captured here, at setup time, because a test file that installs fake timers and
// never restores them would otherwise leave this hook awaiting a `setTimeout` that never fires —
// which is exactly how the first attempt at this hung StudioCompanionReferenceDisplay for 30s.
const scheduleRealMacrotask = globalThis.setTimeout;
const PROJECT_CENTER_TEST_STORAGE_KEYS = Object.freeze([
  "toonstudio-studio-project-center:favorites:v1",
  "toonstudio-studio-project-center:recent-actions:v1",
]);

function isStudioMenubarContentTest(testPath: unknown): testPath is string {
  return typeof testPath === "string"
    && testPath.replaceAll("\\", "/").endsWith("/StudioMenubarContent.test.tsx");
}

if (typeof document !== "undefined") {
  // jsdom 31+는 setPointerCapture 호출 뒤에도 합성 PointerEvent에 대해 hasPointerCapture가 false를 돌려준다.
  // 요소 인스턴스의 스파이·실패 주입 스텁은 그대로 우선하면서 프로토타입 포인터 캡처 상태만 동기화한다.
  if (typeof Element !== "undefined" && typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom")) {
    const capturedPointers = new WeakMap<Element, Set<number>>();
    Object.defineProperties(Element.prototype, {
      setPointerCapture: {
        configurable: true,
        writable: true,
        value(this: Element, pointerId: number): void {
          let ids = capturedPointers.get(this);
          if (!ids) {
            ids = new Set<number>();
            capturedPointers.set(this, ids);
          }
          ids.add(pointerId);
        },
      },
      releasePointerCapture: {
        configurable: true,
        writable: true,
        value(this: Element, pointerId: number): void {
          capturedPointers.get(this)?.delete(pointerId);
        },
      },
      hasPointerCapture: {
        configurable: true,
        writable: true,
        value(this: Element, pointerId: number): boolean {
          return capturedPointers.get(this)?.has(pointerId) ?? false;
        },
      },
    });

    // vitest 4.1.12의 jsdom 어댑터는 jsdom <=30의 Symbol(impl)._buffer만 읽는다.
    // jsdom 31+는 webidl2js-internals의 implForWrapper(blob)._bytes를 사용하므로,
    // 프로브 실패 시에만 URL.createObjectURL과 Request(Blob body)를 안전하게 연결한다.
    let needsJsdom31BlobShim = false;
    try {
      const probeUrl = URL.createObjectURL(new Blob(["x"]));
      URL.revokeObjectURL(probeUrl);
    } catch {
      needsJsdom31BlobShim = true;
    }
    if (needsJsdom31BlobShim) {
      try {
        const requireFromSetup = createRequire(import.meta.url);
        const { implForWrapper } = requireFromSetup("jsdom/lib/generated/idl/webidl2js-internals.js") as {
          implForWrapper: (wrapper: unknown) => { _bytes?: Uint8Array; _buffer?: Uint8Array } | null;
        };
        const toNodeBlob = (blob: Blob): InstanceType<typeof NodeBlob> => {
          const impl = implForWrapper(blob);
          const raw = impl?._bytes ?? impl?._buffer;
          const bytes: Uint8Array<ArrayBuffer> = raw
            ? raw.buffer instanceof ArrayBuffer
              ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
              : new Uint8Array(raw)
            : new Uint8Array(0);
          return new NodeBlob([bytes], { type: blob.type });
        };
        URL.createObjectURL = (obj: Blob | MediaSource): string => (
          obj instanceof Blob
            ? NodeURL.createObjectURL(toNodeBlob(obj))
            : NodeURL.createObjectURL(obj as unknown as InstanceType<typeof NodeBlob>)
        );
        const NodeRequestBase = Object.getPrototypeOf(globalThis.Request) as typeof Request;
        if (typeof NodeRequestBase === "function") {
          class Jsdom31CompatRequest extends NodeRequestBase {
            constructor(input: RequestInfo | URL, init?: RequestInit) {
              if (init?.body instanceof Blob) {
                super(input, { ...init, body: toNodeBlob(init.body) as unknown as BodyInit });
              } else {
                super(input, init);
              }
            }
          }
          globalThis.Request = Jsdom31CompatRequest;
        }
      } catch {
        // jsdom internals unavailable; leave default environment intact.
      }
    }
  }

  // Pure Node suites do not need React DOM. Keep DOM cleanup and file isolation unchanged.
  const { cleanup } = await import("@testing-library/react");
  afterEach(() => {
    // Vitest does not expose its hooks as globals in this repository. Testing Library's
    // implicit auto-cleanup therefore never registers, leaving prior React roots and DOM
    // nodes alive for the next test in the same file. Always unmount explicitly.
    cleanup();
  });

  beforeEach(() => {
    // Project Center persistence is product behaviour and must remain visible to its own tests.
    // Only the broad Menubar fixture needs isolation because delegated actions in that same file
    // intentionally create recent/favourite proxy buttons with duplicate accessible names.
    if (!isStudioMenubarContentTest(expect.getState().testPath)) return;
    for (const key of PROJECT_CENTER_TEST_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
  });

  afterAll(async () => {
    await new Promise((resolve) => { scheduleRealMacrotask(resolve, 0); });
  });
}
