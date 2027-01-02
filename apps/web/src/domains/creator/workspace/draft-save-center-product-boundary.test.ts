import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const view = read("../studio-cuttoon-editor/StudioCuttoonEditorView.tsx");
const adapter = read("./StudioDraftSaveCenter.tsx");
const implementation = read("../StudioDraftSaveCenterImpl.tsx");
const metrics = read("../studio-cuttoon-editor/drawing-save/StudioDraftSaveRecordMetrics.tsx");
const center = `${adapter}\n${implementation}\n${metrics}`;
const model = read("./draft-save-center-model.ts");
const outbox = read("./draft-save-outbox.ts");

function namedValueImports(source: string, moduleSpecifier: string) {
  const file = ts.createSourceFile("component.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  return file.statements.flatMap((node) => {
    if (!ts.isImportDeclaration(node)
      || !ts.isStringLiteral(node.moduleSpecifier)
      || node.moduleSpecifier.text !== moduleSpecifier
      || !node.importClause
      || node.importClause.isTypeOnly) return [];
    const bindings = node.importClause.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) return [];
    return bindings.elements.filter((element) => !element.isTypeOnly).map((element) => ({
      imported: element.propertyName?.text ?? element.name.text,
      local: element.name.text,
    }));
  });
}

describe("draft save center product boundary", () => {
  it("mounts one real save center in the editor render tree", () => {
    expect(view).toMatch(/lazyRetry\(\(\) => import\("\.\.\/workspace\/StudioDraftSaveCenter"\)/u);
    expect(view).toContain("default: module.StudioDraftSaveCenter");
    expect(read("../../../app/service-worker/studio-service-worker-drawing-plan.ts")).toContain('"StudioDraftSaveCenter"');
    expect(view.match(/<StudioDraftSaveCenter\b/gu)).toHaveLength(1);
    expect(view).toContain('s.studioMenubarContentHandlers.handleSave("draft")');
    expect(view).toContain("s.onContinuePendingSave()");
    expect(view).toContain("s.setCheckpointPanelOpen(true)");
    expect(view).toContain("s.studioMenubarContentHandlers.handleExportProject()");
  });

  it("wires hydration, pending intent and local recovery receipts from the live session", () => {
    expect(view).toContain("workHydrated={s.workHydrated}");
    expect(view).toContain("workHydrationFailed={s.workHydrationFailed}");
    expect(view).toContain("pendingSaveIntent={s.pendingSaveIntent}");
    expect(view).toContain("localCheckpointCount={s.checkpoints?.length ?? 0}");
    expect(view).toContain('key={JSON.stringify([s.saveIntentScope, s.effectiveWorkId ?? s.workId ?? "new-work"])}');
    expect(view).toContain("saveIntentScope={s.saveIntentScope}");
  });

  it("does not introduce a second document-content or network authority", () => {
    expect(center).not.toContain("fetch(");
    expect(center).not.toContain("api.");
    expect(center).not.toContain("localStorage");
    expect(center).not.toContain("indexedDB");
    expect(center).not.toContain("navigator.locks");
    expect(center).toContain("sessionStorage");
    expect(center).toContain("onSaveDraft");
    expect(center).toContain("onContinuePendingSave");
    expect(center).toContain("onExportBackup");
    expect(center).toContain("useStudioReliabilityStatus");
  });

  it("keeps the reload outbox content-free, document-scoped and bounded", () => {
    expect(outbox).toContain("STUDIO_DRAFT_SAVE_OUTBOX_TTL_MS");
    expect(outbox).toContain("serverRevisionAtQueue");
    expect(outbox).toContain("hadServerDocumentAtQueue");
    expect(outbox).toContain("encodeURIComponent(normalized)");
    expect(outbox).toContain("parseStudioDraftSaveOutboxEntry");
    expect(outbox).not.toContain("readonly pages");
    expect(outbox).not.toContain("readonly title");
    expect(outbox).not.toContain("readonly content");
    expect(outbox).not.toContain("readonly assets");
  });

  it("retains a cleared receipt until save acknowledgement and coalesces duplicate requests", () => {
    expect(adapter).toContain("consumeRecentlyClearedStudioDraftSaveOutbox");
    expect(adapter).toContain("saveInFlightRef");
    expect(adapter).toContain("writeStudioDraftSaveOutbox");
    expect(adapter).toContain("clearStudioDraftSaveOutbox");
    expect(adapter).toContain("serverRevisionLoading");
    expect(adapter).toContain("serverRevisionError");
    expect(outbox).toContain("queueMicrotask");
    expect(outbox).toContain("cancelledSentinel");
  });

  it("keeps device recovery, server revision and offline queue semantically distinct", () => {
    expect(center).toContain("이 기기");
    expect(center).toContain("서버 초안");
    expect(center).toContain("기기 체크포인트");
    // 표시 카드와 import 블록을 공유해도 저장 지표의 실제 값 연결은 유지해야 한다.
    expect(namedValueImports(implementation, "./studio-cuttoon-editor/drawing-save/StudioDraftSaveRecordMetrics")
      .filter(({ imported }) => imported === "StudioDraftSaveRecordMetrics"))
      .toEqual([{ imported: "StudioDraftSaveRecordMetrics", local: "StudioDraftSaveRecordMetrics" }]);
    expect(implementation).toContain("<StudioDraftSaveRecordMetrics checkpointCount={checkpointCount} serverRevision={serverRevision} serverRevisionLoading={serverRevisionLoading} serverRevisionCount={serverRevisions.length} lastServerSaveAt={lastServerSaveAt}");
    expect(metrics).toContain("서버 저장 번호");
    expect(metrics).toContain("{serverRevision ?? \"—\"}");
    expect(metrics).toContain("{checkpointCount}");
    expect(metrics).toContain('lastServerSaveAt === null ? "—" : formatStudioDraftSaveTime(lastServerSaveAt)');
    expect(center).toContain('window.addEventListener("online", onOnline)');
    expect(center).toContain("setDeferredSave(true)");
    expect(center).toContain("readStudioDraftSaveOutbox");
    expect(center).toContain("isStudioDraftSaveOutboxSatisfied");
    expect(center).toContain('autosaveDocumentLeadership?.role === "follower"');
    expect(model).toContain('phase = "local-risk"');
    expect(model).toContain('phase = "server-risk"');
    expect(model).toContain('phase = "offline"');
    expect(model).toContain('phase = "queued"');
    expect(model).toContain("서버 저장 기록 #");
  });

  it("pairs every save-center status line with English through the caller's translator", () => {
    // 화면(StudioDraftSaveCenterImpl)은 bt를 넘긴다. 모델 문구가 t() 밖에 남으면 영어 화면에 한국어가 샌다.
    expect(model).toContain('t("서버 저장 전", "Not on server yet")');
    expect(model).toContain('t("지금 서버에 저장", "Save to server now")');
    expect(model).toContain("deviceSection(input, t)");
    const bareKorean = model.split("\n").filter((line) => /["`][^"`]*[가-힣]/u.test(line)
      && !/\bt\(/u.test(line) && !/^\s*(?:\/\/|\*|\/\*\*)/u.test(line));
    // 남는 것은 시각 표기 함수(formatStudioDraftSaveTime·Interval)뿐이다.
    expect(bareKorean.every((line) => /분 전|시간 전|방금|시각 미확인|"자동"|초`|분`/u.test(line))).toBe(true);
  });

  it("blocks pre-hydration overwrite and resumes the exact pending draft intent", () => {
    expect(model).toContain('phase = "load-risk"');
    expect(model).toContain('phase = "loading"');
    expect(model).toContain('phase = "metadata-required"');
    expect(model).toContain('primaryAction: StudioDraftSavePrimaryAction');
    expect(model).toContain("빈 그림으로 덮어쓰지 않았어요");
    expect(center).toContain('pendingSaveIntent === "draft"');
    expect(center).toContain('model.primaryAction === "metadata"');
  });

  it("keeps conflict recovery non-destructive and exposes existing version history", () => {
    expect(model).toContain("저장 충돌을 검토해 주세요");
    expect(model).toContain("actionableServerConflict");
    expect(center).toContain("버전·체크포인트");
    expect(center).toContain("자동으로 덮어쓰지 않고 ‘버전 비교·복원’으로 넘어가요");
    expect(center).toContain('aria-live="polite"');
    expect(center).toContain('event.key !== "Escape"');
  });
});
