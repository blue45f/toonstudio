type Loader = typeof import("./studio-mannequin-imported-loader");
let pending: Promise<Loader> | null = null;

/** 파일 선택·저장 모델 복원 때만 변환/자산 런타임을 읽고 chunk 실패 후에는 재시도할 수 있다. */
function load() {
  if (!pending) pending = import("./studio-mannequin-imported-loader").catch(cause => { pending = null; throw cause; });
  return pending;
}
export async function importStudioMannequinModelFiles(...args: Parameters<Loader["importStudioMannequinModelFiles"]>) {
  const module = await load();
  if (args[1].signal.aborted) throw new DOMException("Model import was cancelled.", "AbortError");
  return module.importStudioMannequinModelFiles(...args);
}
export async function restoreStudioMannequinImportedModel(...args: Parameters<Loader["restoreStudioMannequinImportedModel"]>) {
  const module = await load();
  if (args[1].signal.aborted) throw new DOMException("Model restore was cancelled.", "AbortError");
  return module.restoreStudioMannequinImportedModel(...args);
}
