import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect } from "vitest";

import { allow, compact, type BrowserKvAllowance, type BrowserKvFinding } from "./studio-browser-kv-findings";

const ROOT = "apps/web/src/domains/creator/";

export const reviewedProductStorageAllowances: readonly BrowserKvAllowance[] = [
  allow(ROOT + "easy-comic/easy-comic-project-library.ts", "durable-storage-write", "easyComicLibraryKey(actorId)", 1,
    "주입 가능한 저장 포트의 제품 기본 구현은 studio-easy-comic-projects SQLite namespace다. browser KV 자동 선택이나 실패 폴백을 허용하지 않는다.",
    "easy-comic-project-library.test.ts가 계정·revision·손상·readback을, easy-comic-project-retry.test.ts가 제품 SQLite 선택과 개방 실패를 검증한다. 아래 변이는 기본 저장소 치환을 거부한다."),
  allow(ROOT + "easy-comic/easy-comic-project-recovery.ts", "durable-storage-write", "key", 1,
    "SQLite 저장이 실패한 같은 탭의 미저장 초안을 sessionStorage와 메모리에 보존하는 복구 sidecar다. 주 저장 완료와 구분하며 계정별 검증·원본 보존 뒤에만 정리한다.",
    "easy-comic-project-recovery.test.ts가 SPA 재진입·계정 분리·오래된 완료 응답·손상 원본·quota를 검증한다. 아래 변이는 localStorage 전환과 검증·소유자 범위 제거를 거부한다."),
  allow(ROOT + "bg3d/Studio3dCharacterStudioInspectorPanel.tsx", "local-storage-write", "presetKey(bookmarkScope)", 1,
    "계정·문서별 캐릭터 조형 설정 북마크 최대20개만 보관한다. 원고·장면·카메라 정본은 별도 장면 명령으로 확정하며 scope가 없으면 현재 패널 메모리만 사용한다.",
    "Studio3dCharacterStudioInspectorPanel.test.tsx가 명시 배치·거절·계정 전환·손상 원본 보존·scope 없는 비영속성을 검증한다. 아래 변이는 parser·개수 상한·scope 조건을 고정한다."),

];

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
    "fresh-ideas/serialization-pace-model.ts",
    "studio-shell/studio-project-team-kanban-store.ts",
    "virtual-space/studio-virtual-space-work-status.ts",
    "hyper-automation-os/hyper-automation-catalog.ts",
    "support-chat-ai/support-ai-chat-client.ts",
    "localization-sync-pro/studio-offline-sync-legacy-export.ts",
    "generative/layered-stage-legacy-reader.ts",
    "generative/creative-tools/creative-job-legacy-reader.ts",
    "character-platform/ui/character-preset-ink-choice-memory.ts",
    ...reviewedProductStorageAllowances.map(entry => entry.file.slice(ROOT.length)),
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
      call: "window.localStorage.setItem(presetKey(bookmarkScope),JSON.stringify(presets))",
      required: [
        'if(bookmarkScope)window.localStorage.setItem', 'if(disabled||presetStore.failed)return;',
        'raw.length>200_000)', 'values.length>20)', 'parseStudioCharacterCompositionDraft(value.draft)',
        'presets.push({id:value.id,name:value.name,draft});', 'presetStore.presets.length>=20',
      ],
      mutations: [
        ['if (bookmarkScope) window.localStorage.setItem', 'window.localStorage.setItem'],
        ['parseStudioCharacterCompositionDraft(value.draft)', 'value.draft'],
        ['values.length > 20', 'values.length > 2000'],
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
