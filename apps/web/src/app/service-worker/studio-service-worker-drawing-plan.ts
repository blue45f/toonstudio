import { collectStudioManifestClosure, type StudioViteManifest } from "./studio-service-worker-precache-plan";

// 스튜디오의 온라인 첫 사용 뒤에만 준비하며, 서비스 워커 설치 비용에는 포함하지 않는다.
export const DRAWING_ROOTS = [
  "StudioRouter", "StudioMobileEditingDock", "StudioBrushStudio", "StudioInspectorAside", "StudioToolHintBubble", "StudioColorVisionHintPreview",
  "StudioDraftSaveCenter", "StudioDurableSaveIntentPanel", "studio-legacy-editor-adapter", "pages-history-durable-runtime",
  "StudioPageThumbnails", "lowlatency-predictor", "studio-procedural-foley-audio",
  "StudioDrawingClarityExport", "StudioExportMenuPanel", "StudioImageLayerExportSection", "StudioPromoHandoffSection", "StudioEnhancedExportMenuPanel",
  "RuntimeRecoveryPanel", "worker-engine-client", "draw-studio-page-picture", "studio-checkpoints",
  // 첫 PNG 내보내기의 글꼴 준비는 지연 호출이어도 오프라인 팩에 반드시 있어야 한다.
  "studio-export", "capture-readiness", "studio-document-fonts", "project-file", "release-schedule",
  "publication-analytics", "project-thumbnail", "watermark-preferences-sqlite",
  "studio-skia-document-font-source", "studio-skia-document-export", "studio-unified-preflight-contract",
  "autosave-sqlite-store", "local-database-worker-client",
];

const SKIA_ENTRY = "../../packages/studio-engine-skia/src/index.ts";
const DOCUMENT_LOADER = "../../packages/studio-engine-skia/src/document-loader.ts";

/** 편집기와 첫 PNG에서 사용하는 Skia 진입점만 따라간다. 다른 엔진도 같은 청크 이름 src를 사용한다. */
function skiaDrawingEntries(manifest: StudioViteManifest): string[] {
  const imports = manifest[SKIA_ENTRY]?.dynamicImports ?? [];
  const script = imports.find((key) => key.endsWith("/canvaskit-wasm/bin/canvaskit.js"));
  const wasm = imports.find((key) => key.endsWith("/canvaskit-wasm/bin/canvaskit.wasm?url"));
  if (!imports.includes(DOCUMENT_LOADER) || !script || !wasm || !manifest[wasm.slice(0, -4)]) {
    throw new Error("Offline drawing Skia renderer/WASM missing");
  }
  return [SKIA_ENTRY, DOCUMENT_LOADER, script, wasm, wasm.slice(0, -4)];
}

/** Ink mesh uses a runtime URL import and explicit locateFile, not manifest import edges. */
export function resolveInkMeshDrawingUrls(manifest: StudioViteManifest): string[] {
  const base = "../../packages/studio-brush-platform/src/ink-mesh/ink_mesh";
  return ["mjs", "wasm"].map((extension) => {
    const file = manifest[`${base}.${extension}`]?.file;
    if (!file || !/^assets\/ink_mesh-[\w-]+\.(?:mjs|wasm)$/u.test(file) || !file.endsWith(`.${extension}`)) {
      throw new Error(`Offline Ink mesh ${extension} asset missing`);
    }
    return `/${file}`;
  });
}

/** 선택한 워커의 내부 지연 청크까지 준비한다. 앱의 다른 lazy 엔진과는 별개다. */
function drawingWorkerClosure(manifest: StudioViteManifest, workerName: string): string[] {
  const roots = Object.keys(manifest).filter((key) => key.startsWith(`_worker_assets/${workerName}.worker-`));
  if (roots.length !== 1) throw new Error(`Offline ${workerName} worker manifest missing or ambiguous`);
  const seen = new Set<string>();
  const urls = new Set<string>();
  const visit = (key: string) => {
    if (seen.has(key)) return;
    const node = manifest[key];
    if (!key.startsWith("_worker_assets/") || !node) throw new Error(`Offline worker dependency missing: ${key}`);
    seen.add(key);
    urls.add(`/${node.file}`);
    for (const dependency of [...(node.imports ?? []), ...(node.dynamicImports ?? [])]) visit(dependency);
  };
  visit(roots[0]);
  return [...urls];
}

/** 리소스 타이밍 버퍼가 가득 찬 경우에도 번들 매니페스트의 정적 의존성 전체를 포함한다. */
export function collectStudioOfflineDrawingUrls(manifest: StudioViteManifest, emittedFiles: readonly string[]): string[] {
  const roots = DRAWING_ROOTS.flatMap((name) => {
    const matches = Object.keys(manifest).filter((key) => manifest[key].name === name);
    if (matches.length === 1) return matches;
    // Rolldown이 공유 내부 청크(`_<name>-hash.js`)와 실제 동적 진입점을 함께 방출할 때 진입점 쪽을 선택해 두 청크를 모두 폐포에 포함한다.
    const entryMatches = matches.filter(
      (key) => !key.startsWith("_") && (manifest[key].isDynamicEntry || manifest[key].isEntry || Boolean(manifest[key].src)),
    );
    if (entryMatches.length === 1) return entryMatches;
    throw new Error(`Offline drawing root missing or ambiguous: ${name}`);
  });
  const urls = new Set([...roots, ...skiaDrawingEntries(manifest)].flatMap((key) => collectStudioManifestClosure(manifest, key)));
  for (const name of ["local-database", "paint"]) {
    for (const url of drawingWorkerClosure(manifest, name)) urls.add(url);
  }
  // 저장·페인트 워커와 WASM은 정적 import 대신 별도 빌드 산출물로 나온다.
  // 추론·코덱 워커 등 온라인 선택 기능은 여기서 포함하지 않는다.
  for (const file of emittedFiles) {
    if (/^(?:local-database\.worker-[\w-]+\.js|paint\.worker-[\w-]+\.js|sqlite3(?:-opfs-async-proxy|-worker1)?-[\w-]+\.(?:js|wasm))$/u.test(file)) urls.add(`/assets/${file}`);
  }
  if (![...urls].some((url) => /local-database\.worker-/u.test(url))
    || ![...urls].some((url) => /sqlite3-[\w-]+\.wasm$/u.test(url))) throw new Error("Offline storage worker/WASM missing");
  if (![...urls].some((url) => /paint\.worker-[\w-]+\.js$/u.test(url))) throw new Error("Offline paint worker missing");
  for (const url of resolveInkMeshDrawingUrls(manifest)) {
    if (!emittedFiles.includes(url.slice("/assets/".length))) throw new Error(`Offline Ink mesh emitted asset missing: ${url}`);
    urls.add(url);
  }
  return [...urls].sort((left, right) => left.localeCompare(right));
}
