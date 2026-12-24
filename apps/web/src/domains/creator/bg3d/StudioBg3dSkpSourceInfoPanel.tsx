import { ChevronDown, ChevronLeft, ChevronRight, FileDown, FileSearch, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useT } from "@/shared/lib/i18n";
import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";

import { parseStudioBg3dSkpSceneSource } from "./studio-bg3d-skp-scene-source";
import type { StudioBg3dSkpManifestPage } from "./studio-bg3d-skp-scene-manifest";
import type { StudioBg3dSkpSceneSource, StudioBg3dSkpSceneSourceReason } from "./studio-bg3d-skp-scene-source";
import type { StudioBg3dReadSkpSceneSource, StudioBg3dSkpSourceSelection } from "./studio-bg3d-skp-source-read-command";
import type { StudioBg3dApplySkpSourceCamera, StudioBg3dImportSkpSourceShots } from "./studio-bg3d-skp-camera-restore-types";

import "./studio-bg3d-panels-i18n";

export interface StudioBg3dSkpSourceInfoPanelProps {
  readonly disabled?: boolean;
  readonly selection?: StudioBg3dSkpSourceSelection;
  readonly onReadSource?: StudioBg3dReadSkpSceneSource;
  readonly onApplyCamera?: StudioBg3dApplySkpSourceCamera;
  readonly cameraDisabled?: boolean;
  readonly onImportShots?: StudioBg3dImportSkpSourceShots;
}

type ReadState = { readonly status: "idle" | "loading" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "ready"; readonly source: StudioBg3dSkpSceneSource };
type DownloadState = "idle" | "loading" | "requested" | "error";
const BUTTON = "inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-1.5 whitespace-normal rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2 disabled:opacity-50";
const PAGE_SIZE = 20;
const UNAVAILABLE_REASONS: Readonly<Record<StudioBg3dSkpSceneSourceReason, string>> = {
  "metadata-pass-size-limit": "원본 크기가 장면 정보 재파싱 한도를 넘어 형상만 가져왔어요.",
  "parser-unavailable": "가져오기에 사용한 변환기가 원본 장면 정보 읽기를 제공하지 않았어요.",
  "metadata-parse-failed": "형상은 가져왔지만 원본 장면 정보를 다시 읽지 못했어요.",
  "manifest-invalid-source": "파서의 원본 장면 정보가 검증 형식과 맞지 않아 보관하지 않았어요.",
  "manifest-budget-exceeded": "원본 장면 정보가 보관 한도를 넘어 부분 정보 대신 상태와 이유를 기록했어요.",
};

function SourceList<T>({ label, items, name, itemKey, renderItem, initiallyOpen = false }: {
  readonly label: string;
  readonly items: readonly T[];
  readonly name: (item: T) => string;
  readonly itemKey: (item: T) => string;
  readonly renderItem: (item: T) => ReactNode;
  readonly initiallyOpen?: boolean;
}) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(initiallyOpen);
  const [query, setQuery] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const needle = query.trim().toLocaleLowerCase();
  const filtered = needle ? items.filter((item) => name(item).toLocaleLowerCase().includes(needle)) : items;
  const lastPage = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1);
  const page = Math.min(pageIndex, lastPage);
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  return (
    <section aria-labelledby={`${id}-heading`} className="min-w-0 overflow-hidden rounded-lg border border-line">
      <h4 id={`${id}-heading`}>
        <button type="button" aria-expanded={open} aria-controls={`${id}-list`} onClick={() => setOpen((previous) => !previous)}
          className={`${BUTTON} w-full justify-between border-0 text-left`}>
          <span className="min-w-0 break-words">{t("studio.bg3d.skpSource.listTitle", { label, count: items.length }, "{label} 목록 · {count}개")}</span>
          <ChevronDown className={`size-4 shrink-0 ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h4>
      <div id={`${id}-list`} hidden={!open} className="space-y-2 border-t border-line p-2.5">{open ? <>
        <label htmlFor={`${id}-search`} className="block space-y-1 text-fg-2">
          <span>{t("studio.bg3d.skpSource.search", { label }, "{label} 이름 검색")}</span>
          <input id={`${id}-search`} type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPageIndex(0); }}
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
        {visible.length ? <ul className="space-y-2">{visible.map((item) => <li key={itemKey(item)} className="min-w-0 space-y-1 rounded-lg bg-panel p-2.5 break-words [overflow-wrap:anywhere]">{renderItem(item)}</li>)}</ul>
          : <p className="text-fg-2">{items.length === 0 ? t("studio.bg3d.skpSource.emptyList", "파서가 읽은 기록이 없어요.") : t("studio.bg3d.skpSource.noMatches", "검색한 이름과 일치하는 기록이 없어요.")}</p>}
        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
          <button type="button" disabled={page === 0} aria-label={t("studio.bg3d.skpSource.previousPage", { label }, "{label} 이전 페이지")} onClick={() => setPageIndex(page - 1)} className={BUTTON}>
            <ChevronLeft className="size-4" aria-hidden /><span>{t("studio.bg3d.skpSource.previous", "이전")}</span>
          </button>
          <p role="status" className="min-w-0 text-center text-fg-2">{t("studio.bg3d.skpSource.visibleRange", { from: filtered.length ? page * PAGE_SIZE + 1 : 0, to: Math.min((page + 1) * PAGE_SIZE, filtered.length), count: filtered.length }, "{from}~{to} / {count}개")}</p>
          <button type="button" disabled={page === lastPage} aria-label={t("studio.bg3d.skpSource.nextPage", { label }, "{label} 다음 페이지")} onClick={() => setPageIndex(page + 1)} className={BUTTON}>
            <span>{t("studio.bg3d.skpSource.next", "다음")}</span><ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </> : null}</div>
    </section>
  );
}

/** 모델 변환과 무관하게 적용할 수 없는 카메라는 선택 수에도 포함하지 않는다. */
function hasCamera(page: StudioBg3dSkpManifestPage): boolean {
  const { eye, target, up } = page;
  if (!eye || !target || !up || (page.parallel ? page.orthoHeight : page.fov) <= 0) return false;
  const x = target[0] - eye[0], y = target[1] - eye[1], z = target[2] - eye[2];
  const cross = Math.hypot(y * up[2] - z * up[1], z * up[0] - x * up[2], x * up[1] - y * up[0]);
  return cross > 1e-6 * Math.hypot(x, y, z) * Math.hypot(...up);
}

function SourceContent({
  source,
  renderCameraAction,
  renderShotSelection,
}: {
  readonly source: StudioBg3dSkpSceneSource;
  readonly renderShotSelection?: (pageKey: string, label: string) => ReactNode;
  readonly renderCameraAction: (pageKey: string, isPerspective: boolean, fovDegrees: number) => ReactNode;
}) {
  const t = useT();
  if (source.status === "legacy") return <p data-testid="bg3d-skp-source-legacy" role="status" className="rounded-lg border border-line bg-panel p-3 text-fg-2">{t("studio.bg3d.skpSource.legacy", "이 자산에는 원본 장면 정보가 기록되어 있지 않아요. 기존 가져오기 자산은 원본 카메라·태그 정보를 확인할 수 없어요.")}</p>;
  if (source.status === "unavailable") return <div data-testid="bg3d-skp-source-unavailable" className="space-y-1 rounded-lg border border-line bg-panel p-3 text-fg-2">
    <p role="status" className="font-semibold text-fg">{t("studio.bg3d.skpSource.unavailable", "원본 장면 정보를 보관하지 못한 자산이에요.")}</p>
    <p>{t(`studio.bg3d.skpSource.unavailableReason.${source.reason}`, UNAVAILABLE_REASONS[source.reason])}</p>
  </div>;
  const manifest = source.manifest;
  return <div data-testid="bg3d-skp-source-available" className="space-y-3">
    <p role="status" className="text-fg-2">{t("studio.bg3d.skpSource.available", "파서가 읽은 원본 정보를 확인했어요. 원본 파일 전체의 개수와 생략된 정보는 확인되지 않았어요.")}</p>
    <dl aria-label={t("studio.bg3d.skpSource.counts", "파서가 읽은 기록 수")} className="grid grid-cols-2 gap-2">
      {[
        { label: t("studio.bg3d.skpSource.cameraCount", "카메라"), value: manifest.pages.items.filter(hasCamera).length },
        { label: t("studio.bg3d.skpSource.tagCount", "태그"), value: manifest.tags.stored },
        { label: t("studio.bg3d.skpSource.definitionCount", "정의 (루트 포함)"), value: manifest.definitions.stored },
        { label: t("studio.bg3d.skpSource.instanceCount", "배치 기록 (정의별)"), value: manifest.instances.stored },
      ].map(({ label, value }) => <div key={label} className="min-w-0 rounded-lg border border-line bg-panel p-2.5"><dt className="text-fg-2">{label}</dt><dd className="mt-1 text-base font-bold text-fg">{value}</dd></div>)}
    </dl>
    <p className="text-fg-2">{t("studio.bg3d.skpSource.cameraLimit", "원근 카메라의 원본 화각 기준은 확인되지 않았어요. 세로 화각으로 추정하는 데 동의하면 선택할 수 있어요.")}</p>
    <SourceList label={t("studio.bg3d.skpSource.sceneLabel", "장면")} items={manifest.pages.items} name={(page) => page.name} itemKey={(page) => page.key} initiallyOpen
      renderItem={(page) => <>
        <p className="font-semibold text-fg">{page.name || t("studio.bg3d.skpSource.unnamedScene", "이름 없는 장면")}</p>
        {hasCamera(page) ? <>
          <p className="text-fg-2">{page.parallel ? t("studio.bg3d.skpSource.parallel", "평행 투영") : t("studio.bg3d.skpSource.perspective", "원근 투영")}</p>
          <p className="text-fg-2">{t("studio.bg3d.skpSource.originalFov", { value: page.fov }, "원본 FOV {value}° · 기준 미확인")}</p>
          {page.parallel ? <p className="text-fg-2">{t("studio.bg3d.skpSource.originalOrthoHeight", { value: page.orthoHeight }, "원본 평행 높이 {value} in")}</p> : null}
          {renderShotSelection?.(page.key, page.name || t("studio.bg3d.skpSource.unnamedScene", "이름 없는 장면"))}
          {renderCameraAction(page.key, !page.parallel, page.fov)}
        </> : <p className="text-fg-2">{t("studio.bg3d.skpSource.noSavedCamera", "저장된 카메라 정보 없음")}</p>}
      </>} />
    <SourceList label={t("studio.bg3d.skpSource.tagLabel", "태그")} items={manifest.tags.items} name={(tag) => tag.name} itemKey={(tag) => tag.key}
      renderItem={(tag) => <><p className="font-semibold text-fg">{tag.name || t("studio.bg3d.skpSource.unnamedTag", "이름 없는 태그")}</p><p className="text-fg-2">{tag.hidden ? t("studio.bg3d.skpSource.tagHidden", "파서 상태: 숨김") : t("studio.bg3d.skpSource.tagVisible", "파서 상태: 표시")}</p></>} />
    <p className="text-fg-2">{t("studio.bg3d.skpSource.parserDefaults", "카메라·태그의 생략된 원본 필드는 파서 기본값일 수 있어요. 원본 좌표는 인치·Z-up으로 보관돼요.")}</p>
  </div>;
}

/** key 경계에서 선택별 조회 수명을 분리한다. 이전 선택의 비동기 결과와 검색 상태를 새 선택에 노출하지 않는다. */
export function StudioBg3dSkpSourceInfoPanel(props: StudioBg3dSkpSourceInfoPanelProps) {
  const scopeKey = props.selection?.scopeKey;
  return <SkpSourceInfoScope key={scopeKey == null ? "none" : `selected:${scopeKey}`} {...props} />;
}

function SkpSourceInfoScope({ disabled = false, selection, onReadSource, onApplyCamera, onImportShots, cameraDisabled = false }: StudioBg3dSkpSourceInfoPanelProps) {
  const t = useT();
  const id = useId();
  const mounted = useRef(false);
  const requestSequence = useRef(0);
  const busy = useRef(false);
  const [readState, setReadState] = useState<ReadState>({ status: "idle" });
  const [downloadState, setDownloadState] = useState<DownloadState>("idle");
  const [allowPerspectiveFov, setAllowPerspectiveFov] = useState(false);
  const [selectedPages, setSelectedPages] = useState<ReadonlySet<string>>(() => new Set());
  const [importing, setImporting] = useState(false);
  const [cameraState, setCameraState] = useState<{ readonly loading: boolean; readonly message: string; readonly error: boolean }>({ loading: false, message: "", error: false });
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; requestSequence.current += 1; };
  }, []);
  const blockedReason = disabled ? t("studio.bg3d.skpSource.disabled", "현재 원본 정보를 읽을 수 없어요. 장면 작업이 끝난 뒤 다시 시도하세요.")
    : !selection?.scopeKey ? t("studio.bg3d.skpSource.noSelection", "원본 정보를 확인할 3D 모델 하나를 선택하세요.")
    : !onReadSource ? t("studio.bg3d.skpSource.noReader", "원본 정보 조회가 연결된 3D 배경 편집기를 열어 주세요.") : null;
  const selectionNotice = selection?.blockedReason ? translateCurrentStaticSourceText("domains.creator.bg3d.skpSource.hostReason", "ko", selection.blockedReason) : null;
  const notice = blockedReason ?? (readState.status === "idle" || readState.status === "loading" ? selectionNotice : null);
  const loading = readState.status === "loading";
  const source = !blockedReason && readState.status === "ready" ? readState.source : null;
  const pages = source?.status === "available" ? source.manifest.pages.items : [];
  const availablePages = pages.filter((page) => hasCamera(page) && (page.parallel || allowPerspectiveFov));
  const availableKeys = new Set(availablePages.map((page) => page.key));
  const selectedKeys = availablePages.filter((page) => selectedPages.has(page.key)).map((page) => page.key);
  const locked = cameraDisabled || disabled || importing || cameraState.loading;
  const importShots = async () => {
    if (!onImportShots || !selection?.scopeKey || !source || busy.current || locked || !selectedKeys.length) return;
    const request = requestSequence.current;
    busy.current = true;
    setImporting(true);
    setCameraState({ loading: false, error: false, message: "" });
    try {
      const result = await onImportShots({
        scopeKey: selection.scopeKey, expectedSource: source, pageKeys: selectedKeys,
        ...(allowPerspectiveFov ? { allowPerspectiveVerticalFovEstimate: true } : {}),
      });
      if (!mounted.current || request !== requestSequence.current) return;
      if (result.ok) setSelectedPages(new Set());
      setCameraState({ loading: false, error: !result.ok, message: result.ok
        ? t("studio.bg3d.skpSource.imported", { count: result.added, estimated: result.estimated, skipped: result.skipped },
          "컷 {count}개를 추가했어요. 원근 추정 {estimated}개 · 건너뜀 {skipped}개")
        : translateCurrentStaticSourceText("domains.creator.bg3d.skpSource.shotFailure", "ko", result.messageKo) });
    } catch {
      if (mounted.current && request === requestSequence.current) {
        setCameraState({ loading: false, error: true, message: t("studio.bg3d.skpSource.importError", "컷을 추가하지 못했어요. 모델을 확인하고 다시 시도하세요.") });
      }
    } finally {
      if (mounted.current && request === requestSequence.current) {
        busy.current = false;
        setImporting(false);
      }
    }
  };
  const readSource = async () => {
    if (blockedReason || busy.current || !onReadSource) return;
    busy.current = true;
    const request = ++requestSequence.current;
    setReadState({ status: "loading" });
    setSelectedPages(new Set());
    setAllowPerspectiveFov(false);
    setDownloadState("idle");
    setCameraState({ loading: false, message: "", error: false });
    try {
      const result = await onReadSource();
      if (!mounted.current || request !== requestSequence.current) return;
      if (!result.ok) {
        setReadState({ status: "error", message: translateCurrentStaticSourceText("domains.creator.bg3d.skpSource.readFailure", "ko", result.messageKo) });
        return;
      }
      const parsed = parseStudioBg3dSkpSceneSource(result.value);
      setReadState(parsed.ok ? { status: "ready", source: parsed.value }
        : { status: "error", message: t("studio.bg3d.skpSource.invalidResult", "원본 정보 형식을 확인하지 못했어요. 다시 읽어 주세요.") });
    } catch {
      if (mounted.current && request === requestSequence.current) setReadState({ status: "error", message: t("studio.bg3d.skpSource.readError", "원본 정보를 읽지 못했어요. 모델 상태를 확인한 뒤 다시 시도하세요.") });
    } finally {
      if (mounted.current && request === requestSequence.current) busy.current = false;
    }
  };
  const downloadSource = async () => {
    if (!source || downloadState === "loading") return;
    const request = requestSequence.current;
    setDownloadState("loading");
    try {
      const { downloadBlob } = await import("../export/studio-export");
      if (!mounted.current || request !== requestSequence.current) return;
      downloadBlob(new Blob([JSON.stringify(source, null, 2)], { type: "application/json" }), "skp-source-information.json");
      setDownloadState("requested");
    } catch {
      if (mounted.current && request === requestSequence.current) setDownloadState("error");
    }
  };
  const applyCamera = async (pageKey: string, isPerspective = false) => {
    if (!source || busy.current || cameraDisabled || disabled || !selection?.scopeKey || !onApplyCamera) return;
    busy.current = true;
    const request = requestSequence.current;
    setCameraState({ loading: true, message: "", error: false });
    try {
      const result = await onApplyCamera({
        scopeKey: selection.scopeKey,
        pageKey,
        ...(isPerspective ? { allowPerspectiveVerticalFovEstimate: true } : {}),
      });
      if (!mounted.current || request !== requestSequence.current) return;
      setCameraState({ loading: false, error: !result.ok, message: result.ok
        ? isPerspective
          ? t("studio.bg3d.skpSource.perspectiveCameraApplied", { name: result.pageName }, "원근 카메라 ‘{name}’의 구도를 세로 화각 추정으로 적용했어요.")
          : t("studio.bg3d.skpSource.cameraApplied", { name: result.pageName }, "파서가 읽은 평행 카메라 ‘{name}’을(를) 적용했어요. 다른 Page 상태는 적용하지 않았어요.")
        : translateCurrentStaticSourceText("domains.creator.bg3d.skpSource.cameraFailure", "ko", result.messageKo) });
    } catch {
      if (mounted.current && request === requestSequence.current) setCameraState({ loading: false, error: true, message: t("studio.bg3d.skpSource.cameraError", "원본 카메라를 적용하지 못했어요. 다시 시도하세요.") });
    } finally {
      if (mounted.current && request === requestSequence.current) busy.current = false;
    }
  };
  return <section data-testid="bg3d-skp-source-info-panel" aria-labelledby={`${id}-title`} className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3 text-xs text-fg [overflow-wrap:anywhere]">
    <h3 id={`${id}-title`} className="flex items-center gap-1.5 text-sm font-bold"><FileSearch className="size-4 shrink-0 text-accent" aria-hidden />{t("studio.bg3d.skpSource.title", "SKP 원본 정보")}</h3>
    <p className="text-fg-2">{t("studio.bg3d.skpSource.description", "선택한 모델의 원본 장면을 확인하고 카메라를 적용하거나 여러 구도를 컷으로 저장하세요.")}</p>
    {selection?.scopeKey ? <p data-testid="bg3d-skp-source-model" className="font-semibold">{t("studio.bg3d.skpSource.selectedModel", { name: selection.modelName }, "선택 모델: {name}")}</p> : null}
    {notice ? <p id={`${id}-blocked`} role="status" className="text-fg-2">{notice}</p> : null}
    <button type="button" data-testid="bg3d-skp-source-read" disabled={Boolean(blockedReason || loading || cameraState.loading || importing)} aria-describedby={notice ? `${id}-blocked` : undefined}
      onClick={() => { void readSource(); }} className={BUTTON}>
      {loading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <FileSearch className="size-4" aria-hidden />}
      {loading ? t("studio.bg3d.skpSource.reading", "원본 정보 읽는 중") : readState.status === "error" ? t("studio.bg3d.skpSource.retry", "원본 정보 다시 읽기") : source ? t("studio.bg3d.skpSource.refresh", "원본 정보 새로 읽기") : t("studio.bg3d.skpSource.read", "SKP 원본 정보 읽기")}
    </button>
    {!blockedReason && loading ? <p role="status" aria-live="polite" className="text-fg-2">{t("studio.bg3d.skpSource.loading", "선택 모델의 원본 정보를 읽고 있어요.")}</p> : null}
    {!blockedReason && readState.status === "error" ? <p role="alert" className="text-danger">{readState.message}</p> : null}
    {source ? <div className="space-y-3">
      {source.status === "available" && pages.some((p) => !p.parallel && hasCamera(p)) && (onApplyCamera || onImportShots) ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-xs text-fg-2">
          <input
            type="checkbox"
            checked={allowPerspectiveFov}
            disabled={locked}
            onChange={(event) => {
              if (!event.target.checked) setSelectedPages(new Set(pages.filter((p) => p.parallel && selectedPages.has(p.key)).map((p) => p.key)));
              setAllowPerspectiveFov(event.target.checked);
            }}
            className="size-4 accent-accent"
          />
          <span>{t("studio.bg3d.skpSource.estimateFov", "원근 장면 FOV를 세로 화각 기준으로 추정 적용하기")}</span>
        </label>
      ) : null}
      {onImportShots && pages.some(hasCamera) ? (
        <fieldset className="min-w-0 space-y-2 rounded-lg border border-line bg-panel p-2.5" disabled={locked}>
          <legend className="px-1 text-xs font-semibold text-fg">{t("studio.bg3d.skpSource.makeShots", "원본 카메라로 컷 만들기")}</legend>
          <p className="text-fg-2">{t("studio.bg3d.skpSource.shotScope", "선택한 구도를 원본 순서대로 추가해요. 물체 표시와 조명은 현재 장면을 유지해요.")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={BUTTON} disabled={!availableKeys.size}
              onClick={() => setSelectedPages(selectedKeys.length === availableKeys.size ? new Set() : availableKeys)}>
              {availableKeys.size > 0 && selectedKeys.length === availableKeys.size
                ? t("studio.bg3d.skpSource.clearShots", "선택 해제")
                : t("studio.bg3d.skpSource.allShots", { count: availableKeys.size }, "전체 {count}개 선택")}
            </button>
            <button type="button" data-testid="bg3d-skp-add-shots" disabled={!selectedKeys.length || locked}
              className={BUTTON + " grow"} onClick={() => { void importShots(); }}>
              {importing ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {importing ? t("studio.bg3d.skpSource.importing", "컷 추가 중")
                : t("studio.bg3d.skpSource.addShots", { count: selectedKeys.length }, "선택한 {count}개를 컷으로 추가")}
            </button>
          </div>
        </fieldset>
      ) : null}
      {cameraState.message ? <p role={cameraState.error ? "alert" : "status"} className={cameraState.error ? "text-danger" : "text-fg-2"}>{cameraState.message}</p> : null}
      <SourceContent source={source} renderShotSelection={(key, label) =>
        onImportShots && availableKeys.has(key) ? <label className="flex min-h-11 items-center gap-2 text-fg">
          <input type="checkbox" className="size-4 shrink-0 accent-accent" disabled={locked}
            aria-label={t("studio.bg3d.skpSource.selectShot", { name: label }, "{name} 구도 선택")}
            checked={selectedPages.has(key)} onChange={(event) => {
              const next = new Set(selectedPages);
              if (event.target.checked) next.add(key);
              else next.delete(key);
              setSelectedPages(next);
            }} />
          {t("studio.bg3d.skpSource.includeShot", "컷에 포함")}
        </label> : null}
        renderCameraAction={(pageKey, isPerspective) => {
        if (!onApplyCamera) return null;
        if (isPerspective && !allowPerspectiveFov) return null;
        return (
          <button type="button" className={BUTTON}
            disabled={locked} onClick={() => { void applyCamera(pageKey, isPerspective); }}>
            {cameraState.loading
              ? (isPerspective ? "원근 카메라 적용 중" : t("studio.bg3d.skpSource.applyingCamera", "평행 카메라 적용 중"))
              : (isPerspective ? "이 원근 카메라 추정 적용" : t("studio.bg3d.skpSource.applyCamera", "이 평행 카메라 적용"))}
          </button>
        );
      }} />
      <button type="button" onClick={() => { void downloadSource(); }} disabled={downloadState === "loading"} className={BUTTON}><FileDown className="size-4" aria-hidden />{t("studio.bg3d.skpSource.download", "검증된 원본 정보 JSON 내려받기")}</button>
      {downloadState === "requested" ? <p role="status" className="text-fg-2">{t("studio.bg3d.skpSource.downloadRequested", "원본 정보 JSON 다운로드를 요청했어요.")}</p> : null}
      {downloadState === "error" ? <p role="alert" className="text-danger">{t("studio.bg3d.skpSource.downloadError", "JSON 다운로드를 시작하지 못했어요. 내려받기 버튼으로 다시 시도하세요.")}</p> : null}
    </div> : null}
  </section>;
}
