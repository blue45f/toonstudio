/// <reference types="node" />

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { allow, compact, finding, type BrowserKvAllowance, type BrowserKvFinding } from "./__fixtures__/studio-browser-kv-findings";
import { ALLOWANCES } from "./__fixtures__/studio-browser-kv-allowances";
import { browserKvDeleteCases } from "./__fixtures__/studio-browser-kv-delete-cases";
import { createMemoryMapReceiverCheck, receiverAndMethod } from "./__fixtures__/studio-browser-kv-receiver";
import { assertReviewedProductStorageBoundaries, assertReviewedStorageNarrowness } from "./__fixtures__/studio-browser-kv-reviewed-product-stores";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = resolve(HERE, "../../../../../");
const CREATOR_ROOT = resolve(WORKSPACE_ROOT, "apps/web/src/domains/creator");
const PACKAGE_ROOT = resolve(WORKSPACE_ROOT, "packages");
const PAGES_HISTORY_DURABLE_RUNTIME_SOURCE = readFileSync(
  resolve(CREATOR_ROOT, "studio-cuttoon-editor/runtime/history/studio-pages-history-durable-factory.ts"),
  "utf8",
);
const COMPANION_PAGE_SOURCE = readFileSync(
  resolve(CREATOR_ROOT, "StudioToolsCompanionPage.tsx"), "utf8",
);
const COMPANION_LAYOUT_HOOK_SOURCE = readFileSync(
  resolve(CREATOR_ROOT, "use-studio-companion-window-layout.ts"), "utf8",
);

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);
const EXCLUDED_DIRECTORY_NAMES = new Set([
  "__fixtures__",
  "__tests__",
  "fixtures",
  "generated",
  "testing",
]);
const TEST_FILE_PATTERN = /(?:\.boundary)?\.(?:spec|test)\.[cm]?[jt]sx?$/u;
const DURABLE_AUTHORITY_PATTERN =
  /(?:asset|autosave|bible|brand|brush|calibration|catalog|checkpoint|clip|collab|crdt|document|effect|filter|font|journal|library|mannequin|marketplace|outbox|pack|palette|pose|preset|project|recovery|scene|snapshot|texture|timeline|translation|workspace)/iu;
// 계정별 검수 초안과 수신함의 주입 Storage 포트도 키 이름에 관계없이 검사한다.
const REVIEW_LOCAL_STORAGE_PORT_FILES = new Set([
  "apps/web/src/domains/creator/production-hub/production-review-local-state.ts",
  "apps/web/src/domains/creator/production-hub/compare-send-inbox.ts",
]);
const BROWSER_KV_LEXICAL_SURFACE_PATTERN =
  /\b(?:Dexie|IDBDatabase|IDBFactory|IDBObjectStore|indexedDB|localStorage|openDB|removeItem|sessionStorage|setItem)\b|["'](?:dexie|idb|idb-keyval)["']/u;

function slash(value: string): string {
  return value.replaceAll("\\", "/");
}

function sourceExtension(file: string): string {
  const match = file.match(/(\.[^.]+)$/u);
  return match?.[1] ?? "";
}

function isProductSourceFile(file: string): boolean {
  const name = file.slice(file.lastIndexOf("/") + 1);
  return SOURCE_EXTENSIONS.has(sourceExtension(name))
    && !name.endsWith(".d.ts")
    && !TEST_FILE_PATTERN.test(name)
    && !name.includes(".stories.");
}

function mayContainBrowserKvAuthority(source: string): boolean {
  // Every finding produced below requires at least one of these exact language/library surfaces.
  // This conservative prefilter only avoids building a TypeScript AST for provably inert files;
  // it does not narrow the repository roots, allowance checks, or finding rules.
  // A backslash may encode an identifier or string-literal escape that TypeScript normalises to
  // one of those surfaces (for example `set\u0049tem`), so those files always reach the AST gate.
  return source.includes("\\") || BROWSER_KV_LEXICAL_SURFACE_PATTERN.test(source);
}

function walkProductSources(root: string): string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (EXCLUDED_DIRECTORY_NAMES.has(entry.name)) continue;
      const absolute = resolve(directory, entry.name);
      const kind = entry.isSymbolicLink() ? statSync(absolute) : entry;
      if (kind.isDirectory()) visit(absolute);
      else if (kind.isFile() && isProductSourceFile(slash(absolute))) files.push(absolute);
    }
  };
  visit(root);
  return files.sort();
}

function studioSourceRoots(): readonly string[] {
  const packageSources = existsSync(PACKAGE_ROOT)
    ? readdirSync(PACKAGE_ROOT)
      .filter((name) => name.startsWith("studio-"))
      .map((name) => resolve(PACKAGE_ROOT, name, "src"))
      .filter(existsSync)
      .sort()
    : [];
  return Object.freeze([CREATOR_ROOT, ...packageSources]);
}

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".mts")) return ts.ScriptKind.TS;
  if (file.endsWith(".cts")) return ts.ScriptKind.TS;
  return ts.ScriptKind.TS;
}

function unwrapExpression(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isAsExpression(current)
    || ts.isTypeAssertionExpression(current)
    || ts.isParenthesizedExpression(current)
    || ts.isNonNullExpression(current)
    || ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

type BrowserStorageName = "localStorage" | "sessionStorage";

function isDirectBrowserStorageReference(
  receiver: string,
  storageName: BrowserStorageName,
): boolean {
  return receiver === storageName
    || receiver === `globalThis.${storageName}`
    || receiver === `window.${storageName}`;
}

function collectStorageBindings(sourceFile: ts.SourceFile) {
  const localStorageAliases = new Set(["localStorage"]);
  const sessionStorageAliases = new Set(["sessionStorage"]);
  const candidates = new Map<string, Set<string>>();
  let hasMapConstructor = false;
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Map") hasMapConstructor = true;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const name = node.name.text;
      const initializer = compact(unwrapExpression(node.initializer).getText(sourceFile));
      if (isDirectBrowserStorageReference(initializer, "localStorage")) localStorageAliases.add(name);
      if (isDirectBrowserStorageReference(initializer, "sessionStorage")) sessionStorageAliases.add(name);
      const values = candidates.get(name) ?? new Set<string>();
      values.add(initializer);
      candidates.set(name, values);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  const initializers = new Map([...candidates]
    .filter(([, values]) => values.size === 1)
    .map(([name, values]) => [name, [...values][0]!] as const));
  return { localStorageAliases, sessionStorageAliases, initializers, hasMapConstructor };
}

function resolvedKeyText(
  expression: ts.Expression | undefined,
  sourceFile: ts.SourceFile,
  initializers: ReadonlyMap<string, string>,
): string {
  if (!expression) return "<none>";
  const unwrapped = unwrapExpression(expression);
  const direct = compact(unwrapped.getText(sourceFile));
  if (!ts.isIdentifier(unwrapped)) return direct;
  const initializer = initializers.get(unwrapped.text);
  if (!initializer) return direct;
  return /^[A-Z][A-Z0-9_]*$/u.test(unwrapped.text)
    || /^["'`]/u.test(initializer)
    || DURABLE_AUTHORITY_PATTERN.test(initializer)
    ? initializer
    : direct;
}

function isDirectBrowserStorageReceiver(
  receiver: string,
  storageName: BrowserStorageName,
  aliases: ReadonlySet<string>,
): boolean {
  return isDirectBrowserStorageReference(receiver, storageName) || aliases.has(receiver);
}

function durableAuthorityPatternSubject(file: string): string {
  return file.replace(
    /^apps\/web\/src\/domains\/creator\/(?:workspace|project|character-platform\/sculpt-workspace)\//u,
    "apps/web/src/domains/creator/",
  );
}

function isIndexedDbFactoryReceiver(receiver: string, source: string): boolean {
  if (/^(?:(?:globalThis|window)\.)?indexedDB$/u.test(receiver)) return true;
  if (!/\b(?:IDBFactory|IDBDatabase|indexedDB)\b/u.test(source)) return false;
  return /(?:factory|indexedDB|indexedDb)$/u.test(receiver);
}

/**
 * 제품 코드를 실행하지 않는 정적 권한 경계 검사다. 사례와 저장소 게이트는 이 동일한 검사기를 쓴다.
 * 결과의 불변 자료형·표현 정규화만 테스트 fixture로 분리한다.
 */
function analyzeBrowserKvSource(file: string, source: string): readonly BrowserKvFinding[] {
  if (!mayContainBrowserKvAuthority(source)) return Object.freeze([]);
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  );
  const { localStorageAliases, sessionStorageAliases, initializers, hasMapConstructor } = collectStorageBindings(sourceFile);
  const isMemoryMapReceiver = hasMapConstructor ? createMemoryMapReceiverCheck(sourceFile) : undefined;
  const findings: BrowserKvFinding[] = [];
  const compactSource = compact(source);
  const wrapperModule =
    /(?:from|import\()["'](?:dexie|idb|idb-keyval)["']/u.test(compactSource);

  const visit = (node: ts.Node): void => {
    if (
      ts.isNewExpression(node)
      && (compact(node.expression.getText(sourceFile)) === "Dexie" || wrapperModule)
    ) {
      findings.push(finding(file, sourceFile, node, "indexeddb-wrapper", "Dexie"));
    }
    if (ts.isCallExpression(node)) {
      const call = receiverAndMethod(node.expression, sourceFile);
      if (call?.method === "setItem") {
        const key = resolvedKeyText(node.arguments[0], sourceFile, initializers);
        if (isDirectBrowserStorageReceiver(call.receiver, "localStorage", localStorageAliases)) {
          findings.push(finding(file, sourceFile, node, "local-storage-write", key));
        } else if (
          !isDirectBrowserStorageReceiver(
            call.receiver,
            "sessionStorage",
            sessionStorageAliases,
          )
          && (REVIEW_LOCAL_STORAGE_PORT_FILES.has(file)
            || DURABLE_AUTHORITY_PATTERN.test(`${durableAuthorityPatternSubject(file)}:${key}:${call.receiver}`))
        ) {
          // Unknown/injected Storage-like receivers remain reviewable. Explicit sessionStorage is
          // tab-scoped and cannot become durable authority, even when its key describes a pose.
          findings.push(finding(file, sourceFile, node, "durable-storage-write", key));
        }
      } else if (
        call?.method === "removeItem"
        && isDirectBrowserStorageReceiver(call.receiver, "localStorage", localStorageAliases)
      ) {
        const key = resolvedKeyText(node.arguments[0], sourceFile, initializers);
        findings.push(finding(file, sourceFile, node, "local-storage-cleanup", key));
      } else if (call?.method === "open" && isIndexedDbFactoryReceiver(call.receiver, source)) {
        const key = resolvedKeyText(node.arguments[0], sourceFile, initializers);
        findings.push(finding(file, sourceFile, node, "indexeddb-open", key));
      } else if (
        call
        && /^(?:add|put)$/u.test(call.method)
        && (wrapperModule || /\b(?:IDBDatabase|IDBObjectStore|indexedDB)\b/u.test(source))
        && /(?:db|store|table|transaction)/iu.test(call.receiver)
      ) {
        findings.push(finding(file, sourceFile, node, "indexeddb-write", call.method));
      } else if (
        call?.method === "delete"
        && (wrapperModule || /\b(?:IDBDatabase|IDBObjectStore|indexedDB)\b/u.test(source))
        && /(?:db|store|table|transaction)/iu.test(call.receiver)
        && !isMemoryMapReceiver?.(call.expression)
      ) {
        findings.push(finding(file, sourceFile, node, "indexeddb-cleanup", "delete"));
      } else if (
        wrapperModule
        && (compact(node.expression.getText(sourceFile)) === "openDB" || call?.method === "openDB")
      ) {
        const key = resolvedKeyText(node.arguments[0], sourceFile, initializers);
        findings.push(finding(file, sourceFile, node, "indexeddb-wrapper", key));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  return Object.freeze(findings);
}

function analyzeWorkspace(): readonly BrowserKvFinding[] {
  return Object.freeze(studioSourceRoots().flatMap((root) =>
    walkProductSources(root).flatMap((absolute) => {
      const file = slash(relative(WORKSPACE_ROOT, absolute));
      return analyzeBrowserKvSource(file, readFileSync(absolute, "utf8"));
    })));
}


function allowanceId(value: Pick<BrowserKvFinding | BrowserKvAllowance, "file" | "kind" | "key">) {
  return `${value.file}\u0000${value.kind}\u0000${value.key}`;
}

function unauthorizedFindings(
  findings: readonly BrowserKvFinding[],
  allowances: readonly BrowserKvAllowance[],
): readonly string[] {
  const allowanceById = new Map(allowances.map((entry) => [allowanceId(entry), entry] as const));
  const grouped = new Map<string, BrowserKvFinding[]>();
  for (const entry of findings) {
    const id = allowanceId(entry);
    const group = grouped.get(id) ?? [];
    group.push(entry);
    grouped.set(id, group);
  }
  const problems: string[] = [];
  for (const [id, entries] of grouped) {
    const allowance = allowanceById.get(id);
    if (!allowance) {
      problems.push(...entries.map((entry) =>
        `${entry.file}:${entry.line} ${entry.kind} key=${entry.key} call=${entry.call}`));
      continue;
    }
    if (entries.length !== allowance.occurrences) {
      problems.push(
        `${allowance.file} ${allowance.kind} key=${allowance.key}: `
        + `expected ${allowance.occurrences} occurrence(s), found ${entries.length}`,
      );
    }
  }
  for (const allowance of allowances) {
    if (!grouped.has(allowanceId(allowance))) {
      problems.push(
        `${allowance.file} ${allowance.kind} key=${allowance.key}: stale allowance (0 found)`,
      );
    }
  }
  return Object.freeze(problems.sort());
}

describe("Studio browser-KV authority boundary", () => {
  it.each(browserKvDeleteCases)("$name", ({ source, expected }) => {
    const findings = analyzeBrowserKvSource("studio-kv-delete.ts", source);
    expect(findings.map(({ kind, call }) => ({ kind, call }))).toEqual(expected);
  });

  it("keeps companion layout and presentation-safe product paths free of localStorage authority", () => {
    for (const source of [COMPANION_PAGE_SOURCE, COMPANION_LAYOUT_HOOK_SOURCE]) {
      expect(source).not.toContain("localStorage");
      expect(source).not.toMatch(/\b(?:getItem|setItem|removeItem)\s*\(/u);
    }
    expect(COMPANION_LAYOUT_HOOK_SOURCE).toContain(
      "createStudioCompanionWindowPreferencesRuntime",
    );
    expect(COMPANION_PAGE_SOURCE).toContain("buildStudioCompanionPresentationSafe");
  });

  it("keeps pages-history IndexedDB behind an explicit legacy vault seam", () => {
    const factoryStart = PAGES_HISTORY_DURABLE_RUNTIME_SOURCE.indexOf(
      "export async function createDefaultStudioPagesHistoryDurableRuntime(",
    );
    expect(factoryStart).toBeGreaterThanOrEqual(0);
    const defaultFactory = PAGES_HISTORY_DURABLE_RUNTIME_SOURCE.slice(factoryStart);

    expect(defaultFactory).not.toContain("createStudioPagesHistoryIndexedDbRecoveryVault(");
    expect(defaultFactory).not.toContain("scope.indexedDB");
    expect(defaultFactory).toContain("existingRecoveryVault: options.legacyRecoveryVault ?? null");
    expect(defaultFactory).toContain("createStudioPagesHistoryMemoryRecovery(identity)");
    expect(defaultFactory).toContain('persistenceKind = "memory-only"');
  });

  it("rejects direct, aliased, key-obscured, native-IDB, and wrapper-IDB durable writes", () => {
    const fixtures = [
      `localStorage.setItem("toonstudio-studio-autosave", payload);`,
      `window.localStorage.setItem("studio-project-v12", payload);`,
      `globalThis.localStorage.setItem("studio-vrm-calibration", payload);`,
      `window.localStorage.setItem("studio_pose_clipboard", payload);`,
      `const browserKv = globalThis.localStorage; browserKv.setItem("brush-library", payload);`,
      `const typedKv = (globalThis.localStorage as Storage); typedKv["setItem"]("studio-project", payload);`,
      `const AUTOSAVE_KEY = "opaque"; storage.setItem(AUTOSAVE_KEY, payload);`,
      `const key = "toonstudio-studio-autosave"; storage.setItem(key, payload);`,
      `indexedDB.open("studio-crdt", 1);`,
      `function open(factory: IDBFactory) { return factory.open("studio-filter", 1); }`,
      `function write(store: IDBObjectStore) { store.put(payload); }`,
      `import Dexie from "dexie"; const db = new Dexie("studio-project"); db.table("p").put(payload);`,
      `import { openDB } from "idb"; openDB("studio-scene", 1);`,
      `const { openDB } = await import("idb"); openDB("studio-document", 1);`,
      String.raw`storage.set\u0049tem("studio-project", payload);`,
      String.raw`storage["set\Item"]("studio-project", payload);`,
    ] as const;

    for (const [index, fixture] of fixtures.entries()) {
      expect(mayContainBrowserKvAuthority(fixture), fixture).toBe(true);
      expect(
        analyzeBrowserKvSource(`fixture-${index}-studio-project.ts`, fixture),
        fixture,
      ).not.toHaveLength(0);
    }
  });

  it("검수 초안과 비교 수신함의 주입 저장 포트는 불투명한 키도 검사한다", () => {
    for (const file of REVIEW_LOCAL_STORAGE_PORT_FILES) {
      expect(analyzeBrowserKvSource(file, `storage.setItem("opaque", payload);`)).toEqual([
        expect.objectContaining({ file, kind: "durable-storage-write", key: '"opaque"' }),
      ]);
    }
  });

  it("skips AST construction only when no detectable browser-KV surface exists", () => {
    const inertSource = `
      export function renderStudioPreview(frame: Uint8Array): number {
        return frame.reduce((sum, value) => sum + value, 0);
      }
    `.repeat(2_000);

    expect(mayContainBrowserKvAuthority(inertSource)).toBe(false);
    expect(analyzeBrowserKvSource("large-inert-studio-source.ts", inertSource)).toEqual([]);
  });

  it("does not classify direct, qualified, or aliased sessionStorage writes as durable authority", () => {
    const fixtures = [
      `sessionStorage.setItem("studio_pose_clipboard", payload);`,
      `window.sessionStorage.setItem("studio_vrm_full_clip", payload);`,
      `globalThis.sessionStorage["setItem"]("studio-project-draft", payload);`,
      `const sessionKv = globalThis.sessionStorage; sessionKv.setItem("studio-scene", payload);`,
      `const typedSessionKv = (window.sessionStorage as Storage); typedSessionKv.setItem("studio-brush", payload);`,
    ] as const;

    for (const [index, fixture] of fixtures.entries()) {
      expect(
        analyzeBrowserKvSource(`fixture-${index}-studio-project.ts`, fixture),
        fixture,
      ).toEqual([]);
    }
  });

  it("accepts an exact UI preference, cleanup, and legacy-import allowance", () => {
    const fixtures = [
      {
        file: "fixture-ui.ts",
        source: `localStorage.setItem("studio-ui-density", "compact");`,
        kind: "local-storage-write" as const,
        key: `"studio-ui-density"`,
        rationale: "UI density only; no project or creative payload.",
        proof: "The key stores one closed enum and is not consumed by an IR repository.",
      },
      {
        file: "fixture-cleanup.ts",
        source: `globalThis.localStorage.removeItem("toonstudio-studio-autosave");`,
        kind: "local-storage-cleanup" as const,
        key: `"toonstudio-studio-autosave"`,
        rationale: "Deletion-only cleanup cannot create browser-KV authority.",
        proof: "The source contains removeItem and no setItem call.",
      },
      {
        file: "fixture-legacy.ts",
        source: `function legacy(factory: IDBFactory) { return factory.open("legacy-studio", 1); }`,
        kind: "indexeddb-open" as const,
        key: `"legacy-studio"`,
        rationale: "Explicit legacy import/test seam; product boot cannot call it.",
        proof: "The production factory owns SQLite/OPFS and LEGACY_DATA_MIGRATION is false.",
      },
    ] as const;

    const findings = fixtures.flatMap(({ file, source }) => analyzeBrowserKvSource(file, source));
    const allowances = fixtures.map(({ file, kind, key, rationale, proof }) => ({
      file,
      kind,
      key,
      occurrences: 1,
      rationale,
      proof,
    }));
    expect(unauthorizedFindings(findings, allowances)).toEqual([]);
  });

  it("requires cleanup allowances to match the exact finding kind and occurrence count", () => {
    const file = "fixture-cleanup-count.ts";
    const rationale = "Deletion-only compatibility cleanup cannot establish durable authority.";
    const proof = "The exact key and expected number of removeItem calls are independently pinned.";
    const allowance = allow(
      file,
      "local-storage-cleanup",
      '"legacy-studio-project"',
      1,
      rationale,
      proof,
    );
    const duplicateCleanup = analyzeBrowserKvSource(
      file,
      `localStorage.removeItem("legacy-studio-project");\nlocalStorage.removeItem("legacy-studio-project");`,
    );
    expect(unauthorizedFindings(duplicateCleanup, [allowance])).toContain(
      `${file} local-storage-cleanup key="legacy-studio-project": expected 1 occurrence(s), found 2`,
    );

    const writeInstead = analyzeBrowserKvSource(
      file,
      `localStorage.setItem("legacy-studio-project", payload);`,
    );
    expect(unauthorizedFindings(writeInstead, [allowance])).toEqual(expect.arrayContaining([
      expect.stringContaining("local-storage-write"),
      expect.stringContaining("stale allowance"),
    ]));
  });


  it("명시적 초안 원문 백업은 정확한 owner·key·sourceAuthoring 쓰기만 소유한다", () => {
    const file = "apps/web/src/domains/creator/brush/stroke-sandbox/StudioBrushDraftGuard.tsx";
    const source = readFileSync(resolve(WORKSPACE_ROOT, file), "utf8");
    const exact = (text: string) => {
      const findings = analyzeBrowserKvSource(file, text);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file, kind: "local-storage-write", key: '`${key}:source-mixbox`',
        call: "globalThis.localStorage.setItem(backupKey,migration.sourceAuthoring)" });
      expect(unauthorizedFindings(findings, ALLOWANCES.filter((allowance) => allowance.file === file))).toEqual([]);
    };
    exact(source);
    expect(() => exact(source.replace("migration.sourceAuthoring);", "migration.program);"))).toThrow();
    expect(() => exact(source.replace("`${key}:source-mixbox`", "`${key}:new-authority`"))).toThrow();
    expect(() => exact(`${source}\nlocalStorage.setItem("studio-project", payload);`)).toThrow();
    const otherOwner = analyzeBrowserKvSource("apps/web/src/domains/creator/other-owner.tsx", source);
    expect(unauthorizedFindings(otherOwner, ALLOWANCES.filter((allowance) => allowance.file === file))).not.toEqual([]);
  });

  it.each([
    {
      owner: "studio-shell/ActiveProjectContextBridge.tsx",
      key: '"toonstudio:active-project-bridge:return:v1"',
      call: "contextStorage()?.setItem(RETURN_KEY,JSON.stringify({historyKey,pathname,routeProjectId:explicitProjectId,projectId:selectedProject.id,action}))",
      required: ['returntypeofwindow==="undefined"?null:window.sessionStorage;', 'raw.length>2048', 'contextStorage()?.removeItem(RETURN_KEY)'],
      payload: ["routeProjectId: explicitProjectId", "document: manuscript, routeProjectId: explicitProjectId"],
    },
    {
      owner: "studio-shell/guided-flow/studio-assistant-session-store.ts",
      key: 'studioAssistantSessionKey(projectId,ownerId)',
      call: "storage.setItem(studioAssistantSessionKey(projectId,ownerId),JSON.stringify({prompt:snapshot.prompt.slice(0,MAX_PROMPT_CHARS),openAiMode:snapshot.openAiMode,lastResult:sanitizedResult,submittedPrompt:sanitizedResult?readSubmittedPrompt(snapshot.submittedPrompt):undefined,pendingRequests:pendingRequests.length?pendingRequests:undefined,}),)",
      required: [
        'if(override!==undefined)returnoverride;',
        'returntypeofwindow==="undefined"?null:window.sessionStorage;',
        'conststorage=resolveStudioAssistantSessionStorage(storageOverride);',
        'constSESSION_KEY_PREFIX="toonstudio:assistant-draft:v2:";',
        'ownerId===null?["guest",projectId]:["account",ownerId,projectId]',
        'getItem(studioAssistantSessionKey(projectId,ownerId))',
        'removeItem(studioAssistantSessionKey(projectId,ownerId))',
        'if(!ownerId||!record)return[];',
        'if(!Array.isArray(list)||list.length>MAX_PENDING_REQUESTS)returnnull;',
        'constmarker=readPendingRequest(value);',
        'constMAX_PENDING_REQUESTS=32;',
        'return{key:value.key,requestHash:value.requestHash,issuedAt:value.issuedAt};',
        'constMAX_PROMPT_CHARS=6_000;',
        'raw.length>MAX_SESSION_CHARS',
        'value.length<=MAX_PROMPT_CHARS',
        'isValidStudioOpenAiAssistSuccess(record.lastResult)',
        'isValidStudioOpenAiAssistSuccess(snapshot.lastResult)',
        'lastResult?readSubmittedPrompt(record.submittedPrompt):undefined',
      ],
      payload: ["lastResult: sanitizedResult,", "lastResult: snapshot.lastResult,"],
    },
  ])("$owner의 세션 허용은 원고·영구 저장·검증하지 않은 payload로 확장될 수 없다", ({ owner, key, call, required, payload }) => {
    const file = `apps/web/src/domains/creator/${owner}`;
    const source = readFileSync(resolve(WORKSPACE_ROOT, file), "utf8");
    const allowances = ALLOWANCES.filter((allowance) => allowance.file === file);
    const exact = (text: string) => {
      expect(text).not.toMatch(/\blocalStorage\b/u);
      for (const contract of required) expect(compact(text)).toContain(contract);
      const findings = analyzeBrowserKvSource(file, text);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file, kind: "durable-storage-write", key, call });
      expect(unauthorizedFindings(findings, allowances)).toEqual([]);
    };
    exact(source);
    expect(() => exact(source.replaceAll("window.sessionStorage", "window.localStorage"))).toThrow();
    expect(() => exact(source.replace(payload[0]!, payload[1]!))).toThrow();
    expect(() => exact(`${source}\nlocalStorage.setItem("studio-project-document", payload);`)).toThrow();
    const findings = analyzeBrowserKvSource(file, source);
    expect(unauthorizedFindings([...findings, ...findings], allowances)).not.toEqual([]);
    expect(unauthorizedFindings(findings.map((item) => ({ ...item, key: "other-key" })), allowances)).not.toEqual([]);
    expect(unauthorizedFindings(analyzeBrowserKvSource(`${file}.other.ts`, source), allowances)).not.toEqual([]);
  });

  it("검토한 로컬 작업 사본·표시 설정·정리 허용은 정확한 소유자·키·호출 수에만 적용한다", () => {
    const reviewedFiles = [
      "easy-comic/easy-comic-project-library.ts",
      "easy-comic/easy-comic-project-recovery.ts",
      "bg3d/Studio3dCharacterStudioInspectorPanel.tsx",
      "ai-quick-blueprint/ai-quick-blueprint-handoff.ts",
      "studio-shell/StudioSaveFirstProjectLibraryPage.tsx",
      "virtual-space/office2d/studio-virtual-space-stage-mode.ts",
      "virtual-space/studio-virtual-space-entry-preference.ts",
      "virtual-space/three/studio-virtual-space-three-motion.ts",
      "virtual-space/use-studio-space-lighting.ts",
    ];
    for (const relativePath of reviewedFiles) {
      const file = `apps/web/src/domains/creator/${relativePath}`;
      const source = readFileSync(resolve(WORKSPACE_ROOT, file), "utf8");
      const allowances = ALLOWANCES.filter((allowance) => allowance.file === file);
      const findings = analyzeBrowserKvSource(file, source);
      expect(unauthorizedFindings(findings, allowances), file).toEqual([]);
      expect(unauthorizedFindings(findings.map((item) => ({ ...item, key: "other-key" })), allowances), file).not.toEqual([]);
      expect(unauthorizedFindings([...findings, ...findings], allowances), file).not.toEqual([]);
      expect(unauthorizedFindings(analyzeBrowserKvSource(`${file}.other.ts`, source), allowances), file).not.toEqual([]);
      const newAuthority = analyzeBrowserKvSource(file, `${source}\nlocalStorage.setItem("studio-project-document", payload);`);
      expect(unauthorizedFindings(newAuthority, allowances), file).not.toEqual([]);
      if (relativePath.startsWith("studio-shell/")) {
        expect(unauthorizedFindings(analyzeBrowserKvSource(file, source.replace(
          "window.localStorage.removeItem(studioProjectDocumentStorageKey(project.id))",
          "window.localStorage.setItem(studioProjectDocumentStorageKey(project.id), payload)",
        )), allowances)).not.toEqual([]);
      }
    }
  });

  it.each([
    {
      owner: "easy-comic/easy-comic-project-library.ts", kind: "durable-storage-write",
      key: "easyComicLibraryKey(actorId)", call: "target.setItem(key,raw)",
      required: ['(awaitacquireStudioLocalDatabase()).asAsyncKeyValueStore("studio-easy-comic-projects")',
        'awaitdatabase.set(key,value)', 'awaitdatabase.get(key)!==value'],
      mutation: ['asAsyncKeyValueStore("studio-easy-comic-projects")', 'asAsyncKeyValueStore("other-authority")'],
    },
    {
      owner: "easy-comic/easy-comic-project-recovery.ts", kind: "durable-storage-write",
      key: "key", call: "target.setItem(key,raw)",
      required: ['constproductRecovery=createEasyComicRecoveryRepository(()=>{try{returnglobalThis.sessionStorage??null;}catch{returnnull;}})',
        'if(!primaryStorage)returnproductRecovery;', 'value.ownerId!==ownerId', 'raw.length>MAX_RECOVERY_LENGTH'],
      mutation: ["globalThis.sessionStorage", "globalThis.localStorage"],
    },
    {
      owner: "bg3d/Studio3dCharacterStudioInspectorPanel.tsx", kind: "local-storage-write",
      key: "presetKey(bookmarkScope)", call: "window.localStorage.setItem(key,raw)",
      required: ['presets.length>20||raw.length>200_000', 'window.localStorage.getItem(key)!==raw',
        'parseStudioCharacterCompositionDraft(value.draft)'],
      mutation: ["setItem(key, raw)", "setItem(key, manuscript)"],
    },
  ])("$owner의 검토된 저장 포트·payload·실패 처리를 고정한다", ({ owner, kind, key, call, required, mutation }) => {
    const file = `apps/web/src/domains/creator/${owner}`;
    const source = readFileSync(resolve(WORKSPACE_ROOT, file), "utf8");
    const exact = (text: string) => {
      if (owner.startsWith("easy-comic/")) expect(text).not.toMatch(/\blocalStorage\b/u);
      for (const contract of required) expect(compact(text)).toContain(contract);
      const findings = analyzeBrowserKvSource(file, text);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file, kind, key, call });
      expect(unauthorizedFindings(findings, ALLOWANCES.filter(entry => entry.file === file))).toEqual([]);
    };
    exact(source);
    expect(source).toContain(mutation[0]!);
    expect(() => exact(source.replaceAll(mutation[0]!, mutation[1]!))).toThrow();
  });

  it("쉬운 만화의 실제 라우트는 외부 저장 포트를 주입하지 않는다", () => {
    const file = resolve(WORKSPACE_ROOT, "apps/web/src/app/routes/groups/creator.routes.tsx");
    const exact = (source: string) => {
      const syntax = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const calls: ts.JsxAttributes[] = [];
      const visit = (node: ts.Node): void => {
        if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node))
          && ts.isIdentifier(node.tagName) && node.tagName.text === "EasyComicStudioPage") calls.push(node.attributes);
        ts.forEachChild(node, visit);
      };
      visit(syntax);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.properties).toHaveLength(0);
    };
    const source = readFileSync(file, "utf8");
    exact(source);
    expect(() => exact(source.replace("<EasyComicStudioPage />", "<EasyComicStudioPage storage={localStorage} />"))).toThrow();
    expect(() => exact(source.replace("<EasyComicStudioPage />", "<EasyComicStudioPage {...props} />"))).toThrow();
  });
  it("추가 검토한 생성·인계·제작 메모·배지·캐시 selector의 허용은 소유자·키·종류·호출 수를 넘지 않는다", () => {
    for (const relativePath of [
      "easy-comic/easy-comic-project-storage.ts",
      "illustration/IllustrationToolsPanel.tsx",
      "offline/studio-offline-owner-receipt.ts",
      "ai/studio-ai-generation-queue-store.ts",
      "bg3d/studio-bg3d-live-ink-bake-bridge.ts",
      "editorial-remix/pacing/serialization-pace-model.ts",
      "studio-shell/studio-project-team-kanban-store.ts",
      "virtual-space/studio-virtual-space-work-status.ts",
      "batch-macro-automation/hyper-automation-catalog.ts",
      "support-chat-ai/support-ai-chat-client.ts",
      "localization-model-sync/studio-offline-sync-legacy-export.ts",
      "generative/layered-stage-legacy-reader.ts",
      "generative/creative-tools/creative-job-legacy-reader.ts",
      "character-platform/ui/character-preset-ink-choice-memory.ts",
      "planning/story-structure-map-storage.ts",
    ]) {
      const file = `apps/web/src/domains/creator/${relativePath}`;
      const source = readFileSync(resolve(WORKSPACE_ROOT, file), "utf8");
      const allowances = ALLOWANCES.filter(entry => entry.file === file);
      const findings = analyzeBrowserKvSource(file, source);
      expect(unauthorizedFindings(findings, allowances), file).toEqual([]);
      expect(unauthorizedFindings([...findings, ...findings], allowances), file).not.toEqual([]);
      expect(unauthorizedFindings(findings.map(entry => ({ ...entry, key: "other-key" })), allowances), file).not.toEqual([]);
      expect(unauthorizedFindings(analyzeBrowserKvSource(`${file}.other.ts`, source), allowances), file).not.toEqual([]);
      expect(unauthorizedFindings(analyzeBrowserKvSource(file, `${source}\nlocalStorage.setItem("studio-project-document", payload);`), allowances), file).not.toEqual([]);
      const cleanup = findings.find(entry => entry.kind === "local-storage-cleanup");
      if (cleanup) expect(unauthorizedFindings(findings.map(entry => entry === cleanup
        ? { ...entry, kind: "local-storage-write" as const } : entry), allowances)).not.toEqual([]);
    }
  });

  it("검토한 SQLite 포트·세션 복구·설정·제작 설계는 기본 저장소와 검증 경계를 유지한다", () => {
    const harness = { root: WORKSPACE_ROOT, allowances: ALLOWANCES, analyze: analyzeBrowserKvSource, unauthorized: unauthorizedFindings };
    assertReviewedStorageNarrowness(harness);
    assertReviewedProductStorageBoundaries(harness);
  });

  it("keeps every allowance narrow, justified, and reviewable", () => {
    const ids = new Set<string>();
    for (const allowance of ALLOWANCES) {
      expect(allowance.file).toMatch(/^(?:apps\/web\/src\/domains\/creator|src\/domains\/creator|packages\/studio-[^/]+\/src)\//u);
      expect(allowance.file).not.toMatch(/[?*{}[\]]/u);
      expect(allowance.key.length).toBeGreaterThan(0);
      expect(allowance.key).not.toBe("*");
      expect(allowance.occurrences).toBeGreaterThan(0);
      expect(allowance.rationale.length).toBeGreaterThanOrEqual(24);
      expect(allowance.proof.length).toBeGreaterThanOrEqual(24);
      expect(ids.has(allowanceId(allowance))).toBe(false);
      ids.add(allowanceId(allowance));
    }
  });

  it(
    "scans creator plus every discovered studio package and admits no unreviewed authority",
    () => {
      const roots = studioSourceRoots().map((root) => slash(relative(WORKSPACE_ROOT, root)));
      expect(roots).toContain("apps/web/src/domains/creator");
      expect(roots).toContain("packages/studio-project-model/src");
      expect(roots).toContain("packages/studio-brush-platform/src");
      expect(roots.length).toBeGreaterThanOrEqual(8);

      expect(unauthorizedFindings(analyzeWorkspace(), ALLOWANCES)).toEqual([]);
    },
    60_000,
  );
});
