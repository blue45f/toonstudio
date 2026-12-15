/// <reference types="node" />

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect } from "vitest";

import { compact, type BrowserKvAllowance, type BrowserKvFinding } from "./studio-browser-kv-findings";

const ROOT = "apps/web/src/domains/creator/";

// 허용 정본은 전달된 전체 목록 하나뿐이며, 이 목록은 추가 검증할 제품 파일만 고른다.
const reviewedProductStorageFiles = [
  "easy-comic/easy-comic-project-library.ts",
  "easy-comic/easy-comic-project-recovery.ts",
  "bg3d/Studio3dCharacterStudioInspectorPanel.tsx",
] as const;

interface StorageBoundaryHarness {
  readonly root: string;
  readonly allowances: readonly BrowserKvAllowance[];
  readonly analyze: (file: string, source: string) => readonly BrowserKvFinding[];
  readonly unauthorized: (findings: readonly BrowserKvFinding[], allowances: readonly BrowserKvAllowance[]) => readonly string[];
}

/** 기존 검토 표면의 파일·키·종류·횟수 회귀 검사를 같은 검출기로 유지한다. */
export function assertReviewedStorageNarrowness(harness: StorageBoundaryHarness): void {
  for (const relativePath of [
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
    "image-tools/comic-video-keeper.ts",
    ...reviewedProductStorageFiles,
  ]) {
    const file = ROOT + relativePath;
    const source = readFileSync(resolve(harness.root, file), "utf8");
    const allowances = harness.allowances.filter(entry => entry.file === file);
    const findings = harness.analyze(file, source);
    expect(harness.unauthorized(findings, allowances), file).toEqual([]);
    expect(harness.unauthorized([...findings, ...findings], allowances), file).not.toEqual([]);
    expect(harness.unauthorized(findings.map(entry => ({ ...entry, key: "other-key" })), allowances), file).not.toEqual([]);
    expect(harness.unauthorized(harness.analyze(`${file}.other.ts`, source), allowances), file).not.toEqual([]);
    expect(harness.unauthorized(harness.analyze(file, `${source}\nlocalStorage.setItem("studio-project-document", payload);`), allowances), file).not.toEqual([]);
    const cleanup = findings.find(entry => entry.kind === "local-storage-cleanup");
    if (cleanup) expect(harness.unauthorized(findings.map(entry => entry === cleanup
      ? { ...entry, kind: "local-storage-write" as const } : entry), allowances)).not.toEqual([]);
  }
}

/** 주입형 포트의 실제 제품 경계까지 고정해 정확한 호출 허용이 정본 권위로 확대되지 않게 한다. */
export function assertReviewedProductStorageBoundaries(harness: StorageBoundaryHarness): void {
  const contracts = [
    {
      owner: "easy-comic/easy-comic-project-library.ts", call: "target.setItem(key,raw)",
      required: [
        'if(storage)returnstorage;',
        '(awaitacquireStudioLocalDatabase()).asAsyncKeyValueStore("studio-easy-comic-projects")',
        'awaitdatabase.set(key,value)', 'awaitdatabase.get(key)!==value',
        'constkey=easyComicLibraryKey(actorId);', 'constvalidated=validateEasyComicProject(project);',
        '(existing?.revision??null)!==expectedRevision', 'assertCurrent(canAccess);',
      ],
      mutations: [
        ['(await acquireStudioLocalDatabase()).asAsyncKeyValueStore("studio-easy-comic-projects")', 'window.localStorage'],
        ['const key = easyComicLibraryKey(actorId);', 'const key = easyComicLibraryKey(null);'],
        ['const validated = validateEasyComicProject(project);', 'const validated = project;'],
      ],
      noLocalStorage: true,
    },
    {
      owner: "easy-comic/easy-comic-project-recovery.ts", call: "target.setItem(key,raw)",
      required: [
        'returnglobalThis.sessionStorage??null;', 'constrecord=parseRecovery(raw,draft.ownerId);',
        'value.ownerId!==ownerId', 'constkey=keyFor(draft.ownerId);',
        'if(!target||protectedKeys.has(key))returnrecord;', 'if(target.getItem(key)!==raw)returnrecord;',
      ],
      mutations: [
        ['globalThis.sessionStorage', 'globalThis.localStorage'],
        ['value.ownerId !== ownerId', 'false'],
        ['const key = keyFor(draft.ownerId);', 'const key = keyFor(null);'],
      ],
      noLocalStorage: true,
    },
    {
      owner: "bg3d/Studio3dCharacterStudioInspectorPanel.tsx",
      call: "window.localStorage.setItem(key,raw)",
      required: [
        'if(bookmarkScope){constkey=presetKey(bookmarkScope);window.localStorage.setItem(key,raw);',
        'if(disabled||presetStore.failed)return;', 'constraw=JSON.stringify(presets);',
        'if(raw.length>200_000)return{presets:[],failed:true};',
        'if(!Array.isArray(values)||values.length>20)return{presets:[],failed:true};',
        'if(presets.length>20||raw.length>200_000)thrownewError(',
        'window.localStorage.setItem(key,raw);if(window.localStorage.getItem(key)!==raw)thrownewError(',
        'parseStudioCharacterCompositionDraft(value.draft)',
        'presets.push({id:value.id,name:value.name,draft});', 'presetStore.presets.length>=20',
      ],
      mutations: [
        ['if (bookmarkScope) {', 'if (true) {'],
        ['parseStudioCharacterCompositionDraft(value.draft)', 'value.draft'],
        ['values.length > 20', 'values.length > 2000'],
        ['if (raw.length > 200_000)', 'if (raw.length > 2_000_000)'],
        ['presets.length > 20 || raw.length > 200_000', 'presets.length > 2000 || raw.length > 2_000_000'],
        ['window.localStorage.getItem(key) !== raw', 'false'],
      ],
      noLocalStorage: false,
    },
  ] as const;
  for (const contract of contracts) {
    const file = ROOT + contract.owner;
    const source = readFileSync(resolve(harness.root, file), "utf8");
    const exact = (text: string) => {
      if (contract.noLocalStorage) expect(text).not.toMatch(/\blocalStorage\b/u);
      for (const required of contract.required) expect(compact(text), file).toContain(required);
      const findings = harness.analyze(file, text);
      expect(findings, file).toHaveLength(1);
      expect(findings[0], file).toMatchObject({ call: contract.call });
      expect(harness.unauthorized(findings, harness.allowances.filter(entry => entry.file === file))).toEqual([]);
    };
    exact(source);
    for (const [before, after] of contract.mutations) {
      expect(source, file).toContain(before);
      expect(() => exact(source.replaceAll(before, after)), `${file}: ${before}`).toThrow();
    }
  }
}
