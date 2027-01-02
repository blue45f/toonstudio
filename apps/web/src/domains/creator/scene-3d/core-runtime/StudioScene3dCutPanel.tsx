import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { isStudioLocalDatabaseOwnershipBusyError } from "../../workspace/local-database-ownership";
import { StudioScene3dCutSession } from "./studio-scene3d-cut-session";
import { StudioScene3dShotList } from "./StudioScene3dShotList";
import { LensFovFrustumGuide } from "./StudioSceneVisualWidgets";
import type { compareStudioScene3dCutSource } from "./studio-scene3d-shot-versions";

const LazyStudio3dBgCharacterCompositorPanel = lazyRetry(
  () => import("../../stage-3d-compositor/Studio3dBgCharacterCompositorPanel"),
  "Studio3dBgCharacterCompositorPanel",
);

const BUTTON =
  "min-h-11 min-w-11 rounded-md border border-line bg-card px-3 py-2 text-xs text-fg hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
export function StudioScene3dCutPanel({
  session,
  preferredExpanded,
  hostPreparing = false,
  onEditStage,
  retryStaleLoad,
}: {
  readonly session: StudioScene3dCutSession;
  /** 사용자 선택 전의 권장 상태다. 생략한 기존 소비자는 펼쳐진 상태를 유지한다. */
  readonly preferredExpanded?: boolean;
  readonly hostPreparing?: boolean;
  /** 현재 배경 편집기 안에서 배치 도구만 연다. 예시나 고정 컷의 원본은 전달하지 않는다. */
  readonly onEditStage?: () => void;
  readonly retryStaleLoad?: () => boolean;
}) {
  const t = useBilingual("scene3d-cut-versions");
  const state = useSyncExternalStore(
    session.subscribe,
    session.read,
    session.read
  );
  const [name, setName] = useState("");
  const [comparison, setComparison] = useState<{
    id: string;
    value: ReturnType<typeof compareStudioScene3dCutSource>;
  } | null>(null);
  const [updateScene, setUpdateScene] = useState(true);
  const [characters, setCharacters] = useState<Set<string>>(new Set());
  const [json, setJson] = useState("");
  const [previewMounted, setPreviewMounted] = useState(false);
  const summaryRef = useRef<HTMLElement>(null);
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const expanded = userExpanded ?? preferredExpanded ?? true;
  const backupUrl = useRef<string | null>(null);
  const localAction = useRef<symbol | null>(null);
  const [localActionSession, setLocalActionSession] = useState<StudioScene3dCutSession | null>(null);
  useEffect(() => {
    if (session.read().phase === "loading") void session.restore();
    return () => {
      localAction.current = null;
      session.dispose();
      if (backupUrl.current) URL.revokeObjectURL(backupUrl.current);
    };
  }, [session]);
  const blockedReason = session.host.blockedReason();
  useEffect(() => {
    if (state.phase === "waiting" && !hostPreparing && !blockedReason) void session.restore();
  }, [blockedReason, hostPreparing, session, state.phase]);
  const operationBusy = ["loading", "saving", "applying"].includes(state.phase);
  const busy = hostPreparing || operationBusy || localActionSession === session;
  const available = Boolean(state.project) && !busy;
  const ownershipBusy = state.phase === "error" && isStudioLocalDatabaseOwnershipBusyError(state.notice);
  const preserveUnsavedCuts = ownershipBusy && state.dirty;
  const cuts = state.project?.shotVersions?.cuts ?? [];
  const selected = cuts.find((cut) => cut.id === state.selectedId);
  const act = (fn: () => void) => session.run(fn);
  const download = (raw: string, type: string, filename: string) => {
    if (backupUrl.current) URL.revokeObjectURL(backupUrl.current);
    backupUrl.current = URL.createObjectURL(new Blob([raw], { type }));
    const anchor = document.createElement("a");
    anchor.href = backupUrl.current;
    anchor.download = filename;
    anchor.click();
  };
  const asyncAct = (fn: () => Promise<void>) => {
    void fn().catch((error: unknown) =>
      session.run(() => {
        throw error;
      })
    );
  };
  const runLocalAction = async (mode: "restore" | "save") => {
    if (localAction.current || busy) return;
    const snapshot = session.read();
    const ownershipFailed = snapshot.phase === "error" && isStudioLocalDatabaseOwnershipBusyError(snapshot.notice);
    if (mode === "restore" && ownershipFailed && snapshot.dirty) return;
    const token = Symbol("local-cut-action");
    localAction.current = token;
    setLocalActionSession(session);
    try {
      if (ownershipFailed) {
        const { resetFailedStudioLocalDatabaseOwnership } = await import("../../workspace/local-database-runtime");
        await resetFailedStudioLocalDatabaseOwnership();
      }
      if (localAction.current !== token) return;
      // 연결을 기다리는 사이 추가된 미저장 컷도 다시 불러오기로 덮지 않는다.
      if (mode === "restore" && ownershipFailed && session.read().dirty) return;
      if (mode === "restore" && retryStaleLoad?.()) return;
      await session[mode]();
    } finally {
      if (localAction.current === token) {
        localAction.current = null;
        setLocalActionSession(null);
      }
    }
  };
  const compare = () => {
    if (selected)
      act(() => {
        const value = session.compare(selected.id);
        setComparison({ id: selected.id, value });
        setCharacters(new Set());
      });
  };
  return (
    <details
      className="shrink-0 border-b border-line bg-panel text-fg"
      open={expanded}
      onToggle={preferredExpanded === undefined ? undefined : (event) => {
        if (event.target !== event.currentTarget) return;
        const next = event.currentTarget.open;
        // 첫 activation 전의 prop-only toggle은 사용자 선택으로 기록하지 않는다.
        setUserExpanded((previous) => previous === null ? previous : next);
      }}
      data-testid="scene3d-cut-panel"
    >
      <summary
        ref={summaryRef}
        className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        onClick={preferredExpanded === undefined ? undefined : (event) => {
          if (event.defaultPrevented) return;
          const details = event.currentTarget.parentElement;
          // 기본 toggle 전에 현재 open prop을 고정해 resize가 뒤늦게 사용자 선택을 덮지 않게 한다.
          if (details instanceof HTMLDetailsElement) {
            const baseline = details.open;
            setUserExpanded((previous) => previous ?? baseline);
          }
        }}
      >
        <span>{t("컷 버전 · 원본 고정", "Cut versions · pinned sources")}</span>
        <span data-testid="scene3d-cut-summary-state" aria-live={expanded ? "off" : "polite"} className="ml-2 inline-flex flex-wrap gap-1 text-xs font-normal text-fg-2">
          <span>{t("고정한 컷", "Pinned cuts")} {cuts.length}</span>
          {state.dirty && <span>· {t("저장하지 않은 변경", "Unsaved changes")}</span>}
          {busy && <span>· {t("작업 중", "Working")}</span>}
          {state.phase === "error" && <span>· {t("확인 필요", "Needs attention")}</span>}
        </span>
      </summary>
      <div className="max-h-[55dvh] space-y-3 overflow-auto p-3">
        <div className="grid gap-3" data-scene-cut-overview>
          <div className="grid content-center gap-2 [word-break:keep-all]">
            <p className="text-xs text-fg-2">
              {t(
                "컷마다 장면·모델 포즈·카메라 원본을 보존해요. 승인한 다른 컷은 자동으로 변경되지 않아요.",
                "Each cut preserves its scene, model pose and camera. Other approved cuts stay unchanged."
              )}
            </p>
            {onEditStage && (
              <button
                type="button"
                disabled={busy}
                data-testid="scene3d-cut-edit-stage"
                className={`${BUTTON} w-full font-semibold [word-break:keep-all]`}
                onClick={() => {
                  if (busy) return;
                  onEditStage();
                  setUserExpanded(false);
                  summaryRef.current?.focus({ preventScroll: true });
                }}
              >
                {t("현재 3D 장면에서 인물과 배경 배치", "Arrange characters and backgrounds in this scene")}
              </button>
            )}
          </div>
          <LensFovFrustumGuide
            focalLengthMm={selected?.camera.projection === "perspective" ? selected.camera.focalLengthMm : undefined}
            isOrthographic={selected?.camera.projection === "orthographic"}
            english={t("ko", "en") === "en"}
          />
        </div>
        <div
          role={state.phase === "error" ? "alert" : "status"}
          aria-live="polite"
          className="text-xs"
        >
          {ownershipBusy
            ? t("이 기기의 저장소를 사용할 수 없어요. 다른 작업 창을 확인한 뒤 다시 시도해 주세요.", "Local storage is unavailable. Check other work windows, then try again.")
            : state.notice}
          {state.dirty
            ? ` · ${t("저장하지 않은 변경", "Unsaved changes")}`
            : ""}
        </div>
        {ownershipBusy && (
          <details data-testid="scene3d-cut-error-details" className="rounded border border-line">
            <summary className={BUTTON}>{t("문제 해결 정보", "Troubleshooting details")}</summary>
            <p className="whitespace-pre-wrap break-words px-3 pb-3 text-xs text-fg-2">{state.notice}</p>
          </details>
        )}
        {blockedReason && state.phase !== "waiting" && (
          <p role="note" className="text-xs text-fg-2">
            {blockedReason}
          </p>
        )}
        {!session.repository.supportsAtomicWrites && (
          <p role="note" className="text-xs text-fg-2">
            {t(
              "이 환경은 문서 잠금을 지원하지 않아 로컬 저장을 사용할 수 없어요. JSON 백업을 사용하세요.",
              "Local saving requires document locks. Use a JSON backup in this environment."
            )}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={busy || preserveUnsavedCuts}
            onClick={() => asyncAct(() => runLocalAction("restore"))}
          >
            {t("로컬 다시 불러오기", "Reload local project")}
          </button>
          {operationBusy && (
            <button
              type="button"
              className={BUTTON}
              onClick={() => session.cancel()}
            >
              {t("작업 취소", "Cancel operation")}
            </button>
          )}
          <button
            type="button"
            className={BUTTON}
            disabled={!available || !session.repository.supportsAtomicWrites}
            onClick={() => asyncAct(() => runLocalAction("save"))}
          >
            {t("로컬 저장", "Save locally")}
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={!available || !state.canUndo}
            title={t("고정 컷 목록·버전 변경만 되돌려요 (3D 오브젝트 이동은 뷰포트 실행 취소 사용)", "Restores pinned cut list and version edits only")}
            onClick={() => act(() => session.step("undo"))}
          >
            {t("컷 실행 취소", "Undo cut edit")}
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={!available || !state.canRedo}
            title={t("되돌린 고정 컷 목록·버전 변경을 다시 적용해요", "Reapplies pinned cut list and version edits")}
            onClick={() => act(() => session.step("redo"))}
          >
            {t("컷 다시 실행", "Redo cut edit")}
          </button>
        </div>
        {preserveUnsavedCuts && (
          <p role="note" className="text-xs text-fg-2">
            {t("저장하지 않은 컷을 유지하고 있어요. 로컬 저장을 다시 시도하거나 아래에서 JSON으로 백업하세요.", "Your unsaved cuts are kept. Retry Save locally or back them up as JSON below.")}
          </p>
        )}
        <p className="text-xs text-fg-3">
          {t(
            "컷 실행 취소는 고정 컷 목록만 되돌려요 · 3D 배치 변경은 뷰포트 실행 취소(⌘Z)를 쓰세요.",
            "Cut undo restores pinned cuts only · use viewport Undo (⌘Z) for 3D scene edits."
          )}
        </p>
        <label className="block text-xs">
          {t("컷 이름", "Cut name")}
          <input
            className="mt-1 min-h-11 w-full rounded border border-line bg-card px-2 text-fg"
            value={name}
            maxLength={160}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button
          type="button"
          className={BUTTON}
          disabled={
            !available ||
            Boolean(blockedReason) ||
            cuts.length >= 128
          }
          onClick={() =>
            act(() => {
              session.capture(name);
              setName("");
            })
          }
        >
          {t("현재 장면으로 컷 만들기", "Create cut from current scene")}
        </button>
        <ul
          className="flex flex-wrap gap-2"
          aria-label={t("고정한 컷 목록", "Pinned cuts")}
        >
          {cuts.map((cut) => (
            <li key={cut.id}>
              <button
                type="button"
                className={BUTTON}
                aria-pressed={cut.id === state.selectedId}
                disabled={!available}
                onClick={() =>
                  act(() => {
                    session.select(cut.id);
                    setComparison(null);
                    setName(cut.name);
                  })
                }
              >
                {cut.name} ·{" "}
                {cut.status === "approved"
                  ? t("승인", "Approved")
                  : cut.status === "needs-review"
                  ? t("재검토 필요", "Needs review")
                  : t("초안", "Draft")}
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <section
            aria-label={t("선택한 컷 버전", "Selected cut version")}
            className="space-y-2 rounded border border-line p-2"
          >
            <p className="break-all text-xs">
              {selected.name} · {t("컷 버전", "Cut revision")}{" "}
              {selected.revision} · {t("장면 버전", "Scene revision")}{" "}
              {selected.source.scene.revision}
            </p>
            <StudioScene3dShotList cuts={cuts} selected={selected}
              onDownload={text => act(() => download(text, "text/plain;charset=utf-8", "studio-3d-shot-list.txt"))} />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={BUTTON}
                disabled={!available}
                onClick={() => asyncAct(() => session.apply(selected.id))}
              >
                {t("이 컷으로 복귀", "Return to this cut")}
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={!available}
                onClick={() => act(() => session.savePerformance(selected.id))}
              >
                {t("현재 카메라·포즈 저장", "Save current camera and pose")}
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={!available}
                onClick={() => act(() => session.duplicate(selected.id))}
              >
                {t("컷 복제", "Duplicate cut")}
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={!available || !name.trim()}
                onClick={() => act(() => session.rename(selected.id, name))}
              >
                {t("이름 변경", "Rename")}
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={!available}
                onClick={() => act(() => session.remove(selected.id))}
              >
                {t("컷 삭제", "Delete cut")}
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={!available}
                onClick={compare}
              >
                {t("현재 원본과 비교", "Compare with current source")}
              </button>
              <button
                type="button"
                className={BUTTON}
                disabled={
                  !available ||
                  selected.corrections.some(
                    (item) => item.status === "needs-review"
                  )
                }
                onClick={() => act(() => session.approve(selected.id))}
              >
                {t("이 버전 승인", "Approve this version")}
              </button>
            </div>
            <p className="text-xs text-fg-2">
              {t(
                "원고에 넣기 전에 이 컷으로 복귀하면 선택한 원본 버전과 승인 상태가 Linked3D 레이어에 남아요.",
                "Return to this cut before inserting it to retain the source version and approval in Linked3D."
              )}
            </p>
            {comparison?.id === selected.id && (
              <fieldset className="space-y-2">
                <legend className="text-xs">
                  {t(
                    "변경 비교 및 선택 업데이트",
                    "Compare and selectively update"
                  )}
                </legend>
                <p className="text-xs" role="status">
                  {comparison.value.sceneChanged
                    ? t("장면 원본 변경됨", "Scene source changed")
                    : t("장면 원본 동일", "Scene source unchanged")}{" "}
                  · {t("변경 캐릭터", "Changed characters")}{" "}
                  {comparison.value.changedCharacterIds.length}
                </p>
                <label className="flex min-h-11 items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={updateScene}
                    onChange={(event) => setUpdateScene(event.target.checked)}
                  />
                  {t(
                    "장면·BG3D 모델 원본 업데이트",
                    "Update scene and BG3D model sources"
                  )}
                </label>
                {comparison.value.changedCharacterIds.map((id) => (
                  <label
                    key={id}
                    className="flex min-h-11 items-center gap-2 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={characters.has(id)}
                      onChange={(event) =>
                        setCharacters((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(id);
                          else next.delete(id);
                          return next;
                        })
                      }
                    />
                    {id}
                  </label>
                ))}
                <button
                  type="button"
                  className={BUTTON}
                  disabled={!available || (!updateScene && !characters.size)}
                  onClick={() =>
                    act(() => {
                      session.update(selected.id, {
                        scene: updateScene,
                        characterIds: [...characters],
                      });
                      setComparison(null);
                    })
                  }
                >
                  {t("선택한 원본만 업데이트", "Update selected sources")}
                </button>
              </fieldset>
            )}
            {selected.corrections.map((correction) => (
              <div key={correction.id} className="text-xs">
                <p>
                  {correction.kind === "screen-space"
                    ? t("화면 좌표 보정", "Screen-space correction")
                    : t("표면 부착 보정", "Surface-attached correction")}{" "}
                  · {correction.elementId} ·{" "}
                  {correction.status === "needs-review"
                    ? t("재검토 필요", "Needs review")
                    : t("검토됨", "Reviewed")}
                </p>
                {correction.status === "needs-review" &&
                  (correction.kind === "screen-space" ? (
                    <button
                      type="button"
                      className={BUTTON}
                      disabled={!available}
                      onClick={() =>
                        act(() =>
                          session.reviewScreen(selected.id, correction.id)
                        )
                      }
                    >
                      {t(
                        "화면 보정 확인 완료",
                        "Confirm screen correction review"
                      )}
                    </button>
                  ) : (
                    <p>
                      {t(
                        "자동 재투영을 지원하지 않아요. 원본 도구에서 표면을 다시 부착해야 해요.",
                        "Automatic reprojection is unavailable. Reattach the surface in its source tool."
                      )}
                    </p>
                  ))}
              </div>
            ))}
          </section>
        )}
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-xs">
            {t("JSON 백업·가져오기", "JSON backup and import")}
          </summary>
          <p className="text-xs text-fg-2">
            {t(
              "모델 파일은 포함하지 않아요. 같은 모델 원본이 이 기기에 있어야 복원할 수 있어요.",
              "Model files are not embedded. The same model sources must be available on this device."
            )}
          </p>
          <button
            type="button"
            className={BUTTON}
            disabled={!available}
            onClick={() =>
              act(() => {
                const raw = session.backup();
                setJson(raw);
                download(raw, "application/json", "studio-3d-cuts.json");
              })
            }
          >
            {t("JSON 백업 다운로드", "Download JSON backup")}
          </button>
          <label className="block text-xs">
            {t("프로젝트 JSON", "Project JSON")}
            <textarea
              className="min-h-24 w-full rounded border border-line bg-card p-2 text-fg"
              value={json}
              onChange={(event) => setJson(event.target.value)}
            />
          </label>
          <button
            type="button"
            className={BUTTON}
            disabled={!available || !json.trim()}
            onClick={() => asyncAct(() => session.importJson(json))}
          >
            {t("JSON 가져오기", "Import JSON")}
          </button>
        </details>
        <details
          className="min-w-0 rounded-xl border border-line bg-card/40"
          data-testid="scene3d-cut-bg-char-compositor-details"
          onToggle={(event) => {
            // 처음 열 때만 로드하고, 접어 두는 동안에도 구도·인물 설정을 보존한다.
            if (event.target === event.currentTarget && event.currentTarget.open) setPreviewMounted(true);
          }}
        >
          <summary className="min-h-11 cursor-pointer px-3 py-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            {t("배경과 인물 구도 미리보기", "Preview character and background layouts")}
            <span className="ml-1 rounded-md bg-raised px-1.5 py-1 font-medium text-fg-2">
              {t("예시 전용", "Samples only")}
            </span>
          </summary>
          {previewMounted ? (
            <div className="min-w-0 border-t border-line">
              <Suspense
                fallback={
                  <p role="status" className="p-2 text-xs text-fg-2">
                    {t("구도 예시를 불러오고 있어요…", "Loading sample layouts…")}
                  </p>
                }
              >
                <LazyStudio3dBgCharacterCompositorPanel />
              </Suspense>
            </div>
          ) : null}
        </details>
      </div>
    </details>
  );
}
