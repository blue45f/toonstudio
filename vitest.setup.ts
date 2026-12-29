import { Blob as NodeBlob } from "node:buffer";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { URL as NodeURL } from "node:url";

import { afterAll, afterEach, beforeEach, expect } from "vitest";
import { APP_I18N_NAMESPACES, STUDIO_I18N_NAMESPACES } from "@/shared/lib/i18n-asset-manifest";
import { DICT, setAppI18nAssetSource } from "@/shared/lib/i18n";
import { parseStudioI18nDictionary, STUDIO_I18N_ASSET_LOCALES } from "@/domains/creator/localization/studio-i18n-loader";
import "@/domains/catalog/references/reference-i18n";

const WEB_PUBLIC = path.resolve(import.meta.dirname, "apps/web/public");
const BUILTIN_BASE_LOCALES = new Set<string>(["ko", "en"]);
const I18N_CACHE_SYMBOL = Symbol.for("toonstudio.vitest.setup.i18nCache");

interface VitestI18nCache {
  studioEntries: Map<string, Readonly<Record<string, string>>>;
  appAssets: Map<string, string | null>;
}

function getVitestI18nCache(): VitestI18nCache {
  const host = globalThis as Record<PropertyKey, unknown>;
  const existing = host[I18N_CACHE_SYMBOL] as VitestI18nCache | undefined;
  if (existing) return existing;
  const created: VitestI18nCache = {
    studioEntries: new Map(),
    appAssets: new Map(),
  };
  host[I18N_CACHE_SYMBOL] = created;
  return created;
}

function loadStudioLocaleEntries(locale: string): Record<string, string> {
  const { studioEntries } = getVitestI18nCache();
  const cached = studioEntries.get(locale);
  if (cached) return Object.assign({}, cached);

  const merged: Record<string, string> = {};
  for (const namespace of STUDIO_I18N_NAMESPACES) {
    const source = readFileSync(path.join(WEB_PUBLIC, "i18n", "studio", namespace, `${locale}.json`), "utf8");
    const dictionary = parseStudioI18nDictionary(source);
    if (!dictionary) throw new Error(`Invalid Studio test translation asset: ${locale}/${namespace}`);
    Object.assign(merged, dictionary);
  }
  const frozen = Object.freeze(merged);
  studioEntries.set(locale, frozen);
  return Object.assign({}, frozen);
}

for (const locale of STUDIO_I18N_ASSET_LOCALES) {
  const existing = Object.getOwnPropertyDescriptor(DICT, locale);
  if (existing && !BUILTIN_BASE_LOCALES.has(locale)) continue;
  const baseEntries = existing && "value" in existing
    ? existing.value as Record<string, string>
    : undefined;
  if (existing && !baseEntries) continue;
  Object.defineProperty(DICT, locale, {
    configurable: true,
    enumerable: true,
    get() {
      const studioEntries = loadStudioLocaleEntries(locale);
      const loaded = baseEntries ? Object.assign({}, baseEntries, studioEntries) : studioEntries;
      Object.defineProperty(DICT, locale, {
        value: loaded,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      return loaded;
    },
    set(value) {
      Object.defineProperty(DICT, locale, {
        value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    },
  });
}

function loadAppI18nAsset(assetLocale: string): string | null {
  const { appAssets } = getVitestI18nCache();
  if (appAssets.has(assetLocale)) return appAssets.get(assetLocale) ?? null;

  const merged: Record<string, string> = {};
  for (const namespace of APP_I18N_NAMESPACES) {
    const assetPath = path.join(WEB_PUBLIC, "i18n", "app", namespace, `${assetLocale}.json`);
    // contact/fortune/play ship only for a subset of locales (orphan key surfaces).
    if (!existsSync(assetPath)) continue;
    Object.assign(merged, JSON.parse(readFileSync(assetPath, "utf8")));
  }
  const serialized = Object.keys(merged).length > 0 ? JSON.stringify(merged) : null;
  appAssets.set(assetLocale, serialized);
  return serialized;
}

setAppI18nAssetSource(async (assetLocale) => loadAppI18nAsset(assetLocale));
//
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
