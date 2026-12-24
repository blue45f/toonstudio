import { useEffect, useId, useRef, useState } from "react";
import { CreativeSelect } from "../CreativeSelect";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { USER_AI_SETTINGS_HREF } from "@/shared/ai/user-ai-types";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import type { StudioAiImageReferenceRole } from "../../ai/studio-ai-image-reference-roles";
import type { StudioAiResolvedImageReference } from "../../ai/studio-ai-reference-images";
import {
  CREATIVE_COMPARISON_LIMIT, CREATIVE_PROMPT_LIMIT, CREATIVE_REFERENCE_LIMIT, creativeCandidateFitsBoard, creativeGenerationRoutes, creativeImageCapabilities,
  compareCreativeCandidates, generateCreativeCandidates, readCreativeReferenceFile,
  type CreativeComparisonRoute, type CreativeGeneratedAsset, type CreativeGenerationCandidate, type CreativeImageAspect,
} from "./creative-generation";
import { CREATIVE_LIMITS } from "./creative-workspace-model";

const INPUT = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-4 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const RESULT_LIMIT = 12;
const ROLES: readonly { value: StudioAiImageReferenceRole; ko: string; en: string }[] = [
  { value: "character", ko: "인물", en: "Character" },
  { value: "method", ko: "구도", en: "Composition" },
  { value: "style", ko: "화풍", en: "Style" },
  { value: "prop", ko: "소품", en: "Object" },
  { value: "location", ko: "배경 공간", en: "Location" },
];
const ASPECTS: readonly { value: CreativeImageAspect; ko: string; en: string }[] = [
  { value: "auto", ko: "모델 기본 크기", en: "Model default" },
  { value: "square", ko: "정사각형", en: "Square" },
  { value: "portrait", ko: "세로형", en: "Portrait" },
  { value: "landscape", ko: "가로형", en: "Landscape" },
];
const COMPARISON_STATUS: Record<CreativeComparisonRoute["status"], { ko: string; en: string }> = {
  pending: { ko: "대기", en: "Pending" },
  running: { ko: "생성 중", en: "Generating" },
  completed: { ko: "완료", en: "Completed" },
  failed: { ko: "실패", en: "Failed" },
  cancelled: { ko: "취소됨", en: "Cancelled" },
  "not-run": { ko: "실행하지 않음", en: "Not run" },
};
export interface CreativeGenerationFormProps {
  readonly onSave?: (asset: CreativeGeneratedAsset) => void | Promise<void>;
}

/** 생성 후보는 별도로 보관하고 사용자가 선택한 결과만 기존 보드 저장 경로에 전달한다. */
export function CreativeGenerationForm({ onSave }: CreativeGenerationFormProps) {
  const bt = useBilingual("CreativeGenerationForm");
  const id = useId();
  const ai = useUserAi();
  const routes = creativeGenerationRoutes(ai.configuration);
  const [routeId, setRouteId] = useState("");
  const route = routes.find(item => item.routeId === routeId) ?? routes[0];
  const capabilities = creativeImageCapabilities(route?.imageModel ?? "");
  const [mode, setMode] = useState<"single" | "compare">("single");
  const [comparisonRouteIds, setComparisonRouteIds] = useState<string[]>([]);
  const [comparisonProgress, setComparisonProgress] = useState<readonly CreativeComparisonRoute[]>([]);
  const comparing = mode === "compare";
  const comparisonRoutes = comparisonRouteIds.flatMap(selectedId => routes.filter(item => item.routeId === selectedId));
  const comparisonCapabilities = comparisonRoutes.map(item => creativeImageCapabilities(item.imageModel));
  const missingComparisonRoute = comparisonRoutes.length !== comparisonRouteIds.length;
  const referenceLimit = comparing
    ? comparisonCapabilities.length ? Math.min(...comparisonCapabilities.map(item => item.referenceLimit)) : 0
    : capabilities.referenceLimit;
  const [prompt, setPrompt] = useState("");
  const [count, setCount] = useState(1);
  const [aspect, setAspect] = useState<CreativeImageAspect>("auto");
  const selectedAspect = !comparing && aspect !== "auto" && !capabilities.sizes[aspect] ? "auto" : aspect;
  const unsupportedComparisonAspect = comparing && aspect !== "auto"
    && (comparisonCapabilities.length === 0 || comparisonCapabilities.some(item => !item.sizes[aspect]));
  const plannedCount = comparing ? comparisonRouteIds.length : count;
  const [referenceRole, setReferenceRole] = useState<StudioAiImageReferenceRole>("style");
  const [references, setReferences] = useState<StudioAiResolvedImageReference[]>([]);
  const [candidates, setCandidates] = useState<CreativeGenerationCandidate[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set());
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set());
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const activeSaves = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const fileRead = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const [owner, setOwner] = useState(captureStudioComicAuthScope);
  const currentOwner = studioComicAuthScopeIsCurrent(owner);
  const currentCandidates = currentOwner ? candidates : [];
  const currentReferences = currentOwner ? references : [];

  useEffect(() => {
    mounted.current = true;
    let scope = captureStudioComicAuthScope();
    const unsubscribe = useApp.subscribe(() => {
      if (studioComicAuthScopeIsCurrent(scope)) return;
      request.current?.abort();
      fileRead.current?.abort();
      request.current = null; fileRead.current = null;
      scope = captureStudioComicAuthScope();
      setOwner(scope);
      setPrompt(""); setReferences([]); setCandidates([]); setFavorites(new Set());
      setComparisonRouteIds([]); setComparisonProgress([]);
      activeSaves.current.clear(); setSavingIds(new Set()); setSavedIds(new Set());
      setError(null); setNotice(null); setBusy(false); setReading(false); setProgress(0);
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      request.current?.abort();
      fileRead.current?.abort();
    };
  }, []);

  const tooManyReferences = currentReferences.length > referenceLimit;
  const atResultLimit = currentCandidates.length + plannedCount > RESULT_LIMIT;
  const selectionReady = comparing ? comparisonRouteIds.length >= 2 && comparisonRouteIds.length <= CREATIVE_COMPARISON_LIMIT
    && !missingComparisonRoute && !unsupportedComparisonAspect : Boolean(route);
  const canGenerate = Boolean(selectionReady && prompt.trim() && !busy && !reading && !tooManyReferences && !atResultLimit);
  const visibleCandidates = favoritesOnly ? currentCandidates.filter(item => favorites.has(item.id)) : currentCandidates;

  async function upload(files: FileList | null) {
    if (!files?.length || reading || busy) return;
    const selectedFiles = Array.from(files);
    const limit = Math.min(CREATIVE_REFERENCE_LIMIT, referenceLimit);
    if (references.length + selectedFiles.length > limit) {
      setError(bt("현재 모델의 참조 개수를 초과했어요.", "The selected model's reference limit would be exceeded."));
      return;
    }
    const controller = new AbortController();
    const scope = captureStudioComicAuthScope();
    fileRead.current?.abort();
    fileRead.current = controller;
    setReading(true); setError(null);
    try {
      const added: StudioAiResolvedImageReference[] = [];
      for (const file of selectedFiles) {
        const dataUrl = await readCreativeReferenceFile(file, controller.signal);
        if (controller.signal.aborted || !studioComicAuthScopeIsCurrent(scope)) return;
        added.push({ referenceId: crypto.randomUUID(), role: referenceRole, dataUrl, label: file.name.slice(0, 160) });
      }
      if (mounted.current && fileRead.current === controller && studioComicAuthScopeIsCurrent(scope)) {
        setReferences(previous => [...previous, ...added]);
      }
    } catch (cause) {
      if (mounted.current && fileRead.current === controller && !controller.signal.aborted && studioComicAuthScopeIsCurrent(scope)) {
        setError(cause instanceof Error ? cause.message : bt("참조 이미지를 읽지 못했어요.", "Could not read the reference image."));
      }
    } finally {
      if (mounted.current && fileRead.current === controller) { fileRead.current = null; setReading(false); }
    }
  }

  async function generate() {
    if (!canGenerate || !route || request.current) return;
    const controller = new AbortController();
    const scope = captureStudioComicAuthScope();
    request.current = controller;
    setOwner(scope); setBusy(true); setError(null); setNotice(null); setProgress(0); setComparisonProgress([]);
    const accepted = () => mounted.current && request.current === controller && studioComicAuthScopeIsCurrent(scope);
    try {
      const options = {
        signal: controller.signal,
        onCandidate: (candidate: CreativeGenerationCandidate) => {
          if (!accepted() || controller.signal.aborted) return;
          setCandidates(previous => [...previous, candidate]);
          setProgress(candidate.ordinal);
        },
      };
      const outcome = comparing ? await compareCreativeCandidates({
        routeIds: comparisonRouteIds, prompt, aspect: selectedAspect, references: currentReferences,
      }, { ...options, onProgress: routes => { if (accepted()) setComparisonProgress(routes); } })
        : await generateCreativeCandidates({ routeId: route.routeId, prompt, count, aspect: selectedAspect, references: currentReferences }, options);
      if (!accepted()) return;
      if (outcome.status === "failed") {
        setError(outcome.error ?? bt("생성에 실패했어요.", "Generation failed."));
        setNotice(bt("완성된 후보는 남아 있어요. 다시 만들기는 새 요청이며 비용이 발생할 수 있어요.", "Completed candidates are retained. Generating again is a new request and may incur a charge."));
      } else if (outcome.status === "cancelled") {
        setNotice(bt("남은 생성을 중단했어요. 완성된 후보는 보존돼요. 이미 전송한 요청의 비용은 제공자에서 결정해요.", "Remaining generation stopped. Completed candidates are retained. The provider determines charges for requests already sent."));
      } else {
        setNotice(bt("후보를 만들었어요. 내려받거나 보드에 저장해 주세요.", "Candidates are ready. Download them or save them to your board."));
      }
    } catch (cause) {
      if (accepted() && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : bt("이미지 생성에 실패했어요.", "Image generation failed."));
    } finally {
      if (accepted()) { request.current = null; setBusy(false); }
    }
  }

  async function save(candidate: CreativeGenerationCandidate) {
    if (!onSave || !creativeCandidateFitsBoard(candidate) || !studioComicAuthScopeIsCurrent(owner) || activeSaves.current.has(candidate.id)) return;
    const scope = captureStudioComicAuthScope();
    activeSaves.current.add(candidate.id);
    setSavingIds(previous => new Set(previous).add(candidate.id));
    setError(null);
    try {
      await onSave({
        dataUrl: candidate.dataUrl, name: candidate.name, width: candidate.width, height: candidate.height,
        prompt: candidate.prompt, provider: candidate.provider, model: candidate.model,
      });
      if (mounted.current && studioComicAuthScopeIsCurrent(scope)) {
        setSavedIds(previous => new Set(previous).add(candidate.id));
        setNotice(bt("선택한 이미지를 보드에 저장했어요.", "The selected image was saved to the board."));
      }
    } catch (cause) {
      if (mounted.current && studioComicAuthScopeIsCurrent(scope)) {
        setError(cause instanceof Error ? cause.message : bt("보드에 저장하지 못했어요. 후보를 보존했으니 다시 저장할 수 있어요.", "Could not save to the board. The candidate is retained so you can try again."));
      }
    } finally {
      activeSaves.current.delete(candidate.id);
      if (mounted.current && studioComicAuthScopeIsCurrent(scope)) setSavingIds(previous => {
        const remaining = new Set(previous); remaining.delete(candidate.id); return remaining;
      });
    }
  }

  return <section className="min-w-0 space-y-5 [word-break:keep-all] [overflow-wrap:anywhere]" aria-labelledby={id + "-title"}>
    <header className="space-y-1">
      <h2 id={id + "-title"} className="text-lg font-bold text-fg">{bt("이미지 만들기", "Create images")}</h2>
      <p className="text-sm text-fg-2">{bt("설명과 참조로 후보를 만들고 원하는 결과를 보드에 모으세요.", "Create candidates from a prompt and references, then collect your chosen results on the board.")}</p>
    </header>
    {!route && <div className="space-y-3 rounded-2xl border border-line bg-card p-4" role="status">
      <p className="text-sm">{bt("사용 가능한 이미지 AI 연결이 없어요. 통합 AI 설정에서 이미지 모델과 사용 조건을 확인해 주세요.", "No image AI connection is available. Configure an image model and its usage settings in unified AI settings.")}</p>
      <a className={BUTTON + " inline-flex items-center"} href={USER_AI_SETTINGS_HREF}>{bt("AI 설정 열기", "Open AI settings")}</a>
    </div>}
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,0.55fr)]">
      <div className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-4">
        <label htmlFor={id + "-prompt"} className="block text-sm font-semibold">{bt("만들 이미지 설명", "Describe your image")}</label>
        <textarea id={id + "-prompt"} className={INPUT} rows={5} value={currentOwner ? prompt : ""} maxLength={CREATIVE_PROMPT_LIMIT}
          disabled={busy} onChange={event => setPrompt(event.target.value)}
          placeholder={bt("비가 갠 골목, 따뜻한 창문 불빛, 웹툰 배경", "A rain-washed alley, warm window light, webtoon background")} />
        <fieldset className="min-w-0 space-y-1" disabled={busy || reading}>
          <legend className="text-sm font-semibold">{bt("생성 방식", "Generation mode")}</legend>
          <div className="flex flex-wrap gap-2">
            <label className="flex min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm">
              <input type="radio" name={id + "-mode"} value="single" checked={!comparing} onChange={() => setMode("single")} className="accent-accent" />
              {bt("한 모델로 생성", "Generate with one model")}
            </label>
            <label className="flex min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm">
              <input type="radio" name={id + "-mode"} value="compare" checked={comparing} onChange={() => setMode("compare")} className="accent-accent" />
              {bt("모델 비교", "Compare models")}
            </label>
          </div>
        </fieldset>
        {comparing && <fieldset className="min-w-0 space-y-2 rounded-xl border border-line p-3" disabled={busy || reading} aria-describedby={id + "-comparison-help"}>
          <legend className="px-1 text-sm font-semibold">{bt("비교할 모델 선택", "Select models to compare")} · {comparisonRouteIds.length}/{CREATIVE_COMPARISON_LIMIT}</legend>
          <p id={id + "-comparison-help"} className="text-xs leading-5 text-fg-2">{bt("2~4개를 직접 선택하세요. 선택한 순서대로 같은 설명과 참조를 보내 모델마다 한 장씩 만듭니다.", "Choose 2–4 models. The same prompt and references are sent in selection order, once per model.")}</p>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">{routes.map(item => {
            const position = comparisonRouteIds.indexOf(item.routeId);
            return <label key={item.routeId} className="flex min-h-11 min-w-0 cursor-pointer items-start gap-2 rounded-lg border border-line bg-panel p-3 text-sm">
              <input type="checkbox" className="mt-1 shrink-0 accent-accent" checked={position >= 0}
                disabled={position < 0 && comparisonRouteIds.length >= CREATIVE_COMPARISON_LIMIT}
                onChange={event => {
                  const checked = event.target.checked;
                  setComparisonRouteIds(previous => checked
                    ? previous.includes(item.routeId) || previous.length >= CREATIVE_COMPARISON_LIMIT ? previous : [...previous, item.routeId]
                    : previous.filter(selectedId => selectedId !== item.routeId));
                }} />
              <span className="min-w-0 break-words">{item.label}<span className="block break-all text-xs text-fg-2">{item.imageModel}</span>
                {position >= 0 && <span className="block text-xs text-fg-2">{bt("요청 순서", "Request order")} {position + 1}</span>}
              </span>
            </label>;
          })}</div>
          {routes.length < 2 && <p role="status" className="text-sm text-fg-2">{bt("비교에는 사용 가능한 이미지 모델이 두 개 이상 필요해요. AI 설정에서 모델과 사용 조건을 확인하세요.", "Comparison needs at least two available image models. Check models and usage settings in AI settings.")} <a className="inline-flex min-h-11 items-center underline" href={USER_AI_SETTINGS_HREF}>{bt("AI 설정 열기", "Open AI settings")}</a></p>}
          {missingComparisonRoute && <p role="alert" className="text-sm">{bt("선택한 모델 구성이 바뀌었어요. 선택을 지운 뒤 사용할 모델을 다시 고르세요.", "A selected model is no longer available. Clear the selection and choose models again.")}</p>}
          <button type="button" className={BUTTON} disabled={!comparisonRouteIds.length} onClick={() => setComparisonRouteIds([])}>{bt("비교 선택 지우기", "Clear comparison selection")}</button>
        </fieldset>}
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {!comparing && <label className="block min-w-0 space-y-1 text-sm font-semibold">{bt("이미지 모델", "Image model")}
            <CreativeSelect className={INPUT} disabled={busy || !route} value={route?.routeId ?? ""} onChange={event => setRouteId(event.target.value)}>
              {!route && <option value="">{bt("연결 필요", "Connection required")}</option>}
              {routes.map(item => <option key={item.routeId} value={item.routeId}>{item.label} · {item.imageModel}</option>)}
            </CreativeSelect>
          </label>}
          <label className="block min-w-0 space-y-1 text-sm font-semibold">{bt("크기", "Size")}
            <CreativeSelect className={INPUT} disabled={busy || !route} value={selectedAspect} onChange={event => {
              const next = ASPECTS.find(item => item.value === event.target.value);
              if (next) setAspect(next.value);
            }}>
              {ASPECTS.filter(item => comparing || item.value === "auto" || capabilities.sizes[item.value]).map(item =>
                <option key={item.value} value={item.value} disabled={comparing && item.value !== "auto"
                  && (!comparisonCapabilities.length || comparisonCapabilities.some(entry => !entry.sizes[item.value]))}>
                  {bt(item.ko, item.en)}{!comparing && capabilities.sizes[item.value] ? " · " + capabilities.sizes[item.value] : ""}
                </option>)}
            </CreativeSelect>
          </label>
        </div>
        {unsupportedComparisonAspect && <p role="alert" className="text-sm">{bt("선택한 모델 모두가 지원하는 크기를 고르세요. 크기를 바꾸기 전에는 요청하지 않아요.", "Choose a size supported by every selected model. No request is sent until you change it.")}</p>}
        <p className="text-xs text-fg-2">{bt("시드 고정은 현재 연결에서 지원하지 않아요. 표시한 크기는 요청값이며 결과에 실제 크기를 표시해요.", "Seed locking is not supported by this connection. Requested sizes are shown here; results show their actual dimensions.")}</p>
        <div className="flex flex-wrap items-end gap-3">
          {!comparing && <label className="block space-y-1 text-sm font-semibold">{bt("후보 수", "Candidates")}
            <CreativeSelect className={INPUT} value={count} disabled={busy} onChange={event => setCount(Number(event.target.value))}>
              {[1, 2, 3, 4].map(value => <option key={value} value={value}>{value}</option>)}
            </CreativeSelect>
          </label>}
          <button type="button" className={BUTTON} disabled={!canGenerate} onClick={() => void generate()}>
            {busy ? bt("생성 중", "Generating") + " " + progress + "/" + plannedCount : comparing
              ? bt(`모델 비교 · ${plannedCount}회 요청`, `Compare models · ${plannedCount} requests`)
              : error ? bt("새 후보 만들기", "Generate new candidates") : bt("후보 만들기", "Generate candidates")}
          </button>
          {busy && <button type="button" className={BUTTON} onClick={() => request.current?.abort()}>{bt("남은 생성 취소", "Cancel remaining")}</button>}
        </div>
        <p className="text-xs text-fg-2">{comparing
          ? bt(`선택한 모델마다 1회, 총 ${plannedCount}회 요청하며 모델별 비용이 발생할 수 있어요. 실패하거나 취소하면 남은 요청은 보내지 않아요.`, `One request per selected model, ${plannedCount} requests in total. Each may incur a charge. Failure or cancellation stops the remaining requests.`)
          : bt("후보마다 한 번씩 순서대로 요청해요. 지시문과 선택한 참조가 선택한 모델로 전송돼요.", "One request is sent per candidate, in order. Your prompt and selected references are sent to the chosen model.")}</p>
        {atResultLimit && <p role="status" className="text-sm">{bt("이 화면에는 후보 12개까지 보관해요. 내려받거나 보드에 저장한 뒤 필요 없는 후보를 제거하세요.", "This view holds up to 12 candidates. Download or save them, then remove candidates you no longer need.")}</p>}
      </div>
      <section className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-4" aria-label={bt("참조 이미지", "Reference images")}>
        <h3 className="font-semibold">{bt("참조 이미지", "Reference images")} <span className="text-sm text-fg-2">{currentReferences.length}/{referenceLimit}</span></h3>
        <label className="block space-y-1 text-sm font-semibold">{bt("추가할 참조 역할", "Role for new references")}
          <CreativeSelect className={INPUT} value={referenceRole} disabled={busy || reading} onChange={event => {
            const role = ROLES.find(item => item.value === event.target.value);
            if (role) setReferenceRole(role.value);
          }}>
            {ROLES.map(role => <option key={role.value} value={role.value}>{bt(role.ko, role.en)}</option>)}
          </CreativeSelect>
        </label>
        <label className="block space-y-1 text-sm font-semibold">{bt("이미지 추가", "Add images")}
          <input className={INPUT} type="file" accept="image/png,image/jpeg,image/webp" multiple
            disabled={!route || referenceLimit === 0 || busy || reading || currentReferences.length >= referenceLimit}
            onChange={event => { void upload(event.target.files); event.target.value = ""; }} />
        </label>
        {reading && <p role="status" className="text-sm">{bt("참조 이미지 확인 중…", "Checking reference images…")}</p>}
        {!referenceLimit && <p className="text-xs text-fg-2">{comparing
          ? bt("선택한 모든 모델이 참조를 지원해야 같은 참조로 비교할 수 있어요.", "Every selected model must support references to compare with the same references.")
          : bt("이 모델의 다중 참조 지원을 확인하지 못했어요. 지원하는 이미지 모델을 설정에서 선택하세요.", "Multi-reference support has not been verified for this model. Select a supported image model in settings.")}</p>}
        {tooManyReferences && <p role="alert" className="text-sm">{bt("선택한 모델에 참조가 너무 많아요. 참조를 줄이거나 모델을 바꾸세요.", "Too many references for this model. Remove references or change the model.")}</p>}
        <ul className="space-y-3">{currentReferences.map(reference => <li key={reference.referenceId} className="space-y-2 rounded-xl border border-line p-2">
          <div className="flex min-w-0 items-center gap-2">
            <img className="h-14 w-14 shrink-0 rounded-lg object-cover" src={reference.dataUrl} alt={reference.label ?? bt("참조", "Reference")} />
            <span className="min-w-0 flex-1 break-all text-xs">{reference.label}</span>
            <button type="button" className={BUTTON + " px-2"} disabled={busy || reading}
              aria-label={bt("참조 제거", "Remove reference") + ": " + (reference.label ?? "")}
              onClick={() => setReferences(previous => previous.filter(item => item.referenceId !== reference.referenceId))}>{bt("제거", "Remove")}</button>
          </div>
          <label className="block space-y-1 text-xs">{bt("참조 역할", "Reference role")}
            <CreativeSelect className={INPUT} value={reference.role} disabled={busy || reading} onChange={event => {
              const role = ROLES.find(item => item.value === event.target.value);
              if (role) setReferences(previous => previous.map(item => item.referenceId === reference.referenceId ? { ...item, role: role.value } : item));
            }}>{ROLES.map(role => <option key={role.value} value={role.value}>{bt(role.ko, role.en)}</option>)}</CreativeSelect>
          </label>
        </li>)}</ul>
      </section>
    </div>
    {currentOwner && comparisonProgress.length > 0 && <section className="min-w-0 space-y-2 rounded-2xl border border-line bg-card p-3" aria-label={bt("모델별 비교 상태", "Comparison status by model")}>
      <h3 className="text-sm font-semibold">{bt("최근 모델 비교", "Latest model comparison")}</h3>
      <ol className="grid min-w-0 gap-2 sm:grid-cols-2" aria-live="polite">{comparisonProgress.map((item, index) => {
        const status = COMPARISON_STATUS[item.status];
        return <li key={item.routeId} className="min-w-0 rounded-xl border border-line p-3 text-sm">
          <p className="break-words font-semibold">{index + 1}. {item.label}</p>
          <p className="break-all text-xs text-fg-2">{item.model}</p>
          <p>{bt(status.ko, status.en)}</p>
          {item.error && <p className="break-words text-xs text-fg-2">{item.error}</p>}
        </li>;
      })}</ol>
    </section>}
    {error && <p role="alert" className="rounded-xl border border-line bg-card p-3 text-sm">{error}</p>}
    {notice && <p role="status" className="text-sm text-fg-2">{notice}</p>}
    <section className="space-y-3" aria-label={bt("생성 후보", "Generated candidates")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{bt("생성 후보", "Generated candidates")} · {currentCandidates.length}</h3>
        <button type="button" className={BUTTON} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(value => !value)}>
          {bt("즐겨찾기만 보기", "Show favorites only")}
        </button>
      </div>
      {visibleCandidates.length === 0 && <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-fg-2">
        {favoritesOnly ? bt("즐겨찾기한 후보가 없어요.", "No favorite candidates yet.") : bt("만든 이미지가 여기에 모여요.", "Generated images will appear here.")}
      </p>}
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">{visibleCandidates.map(candidate =>
        <article key={candidate.id} className="min-w-0 overflow-hidden rounded-2xl border border-line bg-card">
          <img src={candidate.dataUrl} alt={candidate.prompt} className="aspect-square w-full object-contain" loading="lazy" />
          <div className="space-y-3 p-3">
            <p className="line-clamp-2 text-sm font-semibold">{candidate.name}</p>
            {candidate.comparison && <p className="break-words text-xs text-fg-2">{bt("요청 모델", "Requested model")}: {candidate.comparison.routeLabel} · {candidate.comparison.requestedModel}</p>}
            <p className="break-all text-xs text-fg-2">{candidate.width}×{candidate.height} · {candidate.model || bt("모델 정보 없음", "Model metadata unavailable")}</p>
            {candidate.modelMetadataOmitted && <p className="text-xs text-fg-2">{bt("제공자가 보낸 모델 ID가 길이 한도를 넘어 기록하지 않았어요. 이미지 원본은 유지되며 보드에는 모델 정보 없이 저장됩니다.", "The provider's model ID exceeded the metadata limit and was omitted. The original image is retained and can be saved to the board without model metadata.")}</p>}
            {candidate.comparison && <p className="break-all text-xs text-fg-2">{candidate.provider}</p>}
            {!creativeCandidateFitsBoard(candidate) && <p className="text-xs text-fg-2">{bt(
              `원본은 내려받을 수 있어요. 보드 저장은 한 변 ${CREATIVE_LIMITS.imageEdge}px, 전체 ${CREATIVE_LIMITS.pixels.toLocaleString()}픽셀 이하를 지원해요.`,
              `You can download the original. Board storage supports up to ${CREATIVE_LIMITS.imageEdge}px per edge and ${CREATIVE_LIMITS.pixels.toLocaleString()} total pixels.`,
            )}</p>}
            <div className="flex flex-wrap gap-2">
              <a className={BUTTON + " inline-flex items-center"} href={candidate.dataUrl}
                download={"creative-image-" + candidate.ordinal + (candidate.dataUrl.startsWith("data:image/jpeg") ? ".jpg" : candidate.dataUrl.startsWith("data:image/webp") ? ".webp" : ".png")}>
                {bt("내려받기", "Download")}
              </a>
              {onSave && <button type="button" className={BUTTON} disabled={!creativeCandidateFitsBoard(candidate) || savingIds.has(candidate.id)} onClick={() => void save(candidate)}>
                {savingIds.has(candidate.id) ? bt("저장 중…", "Saving…") : savedIds.has(candidate.id) ? bt("다시 저장", "Save again") : bt("보드에 저장", "Save to board")}
              </button>}
              <button type="button" className={BUTTON} aria-pressed={favorites.has(candidate.id)} onClick={() => setFavorites(previous => {
                const next = new Set(previous);
                if (next.has(candidate.id)) next.delete(candidate.id); else next.add(candidate.id);
                return next;
              })}>{bt("즐겨찾기", "Favorite")}</button>
              <button type="button" className={BUTTON} disabled={savingIds.has(candidate.id)} onClick={() => { setCandidates(previous => previous.filter(item => item.id !== candidate.id)); setFavorites(previous => {
                const next = new Set(previous); next.delete(candidate.id); return next;
              }); }}>{bt("후보 제거", "Remove candidate")}</button>
            </div>
          </div>
        </article>)}</div>
      {currentCandidates.length > 0 && <p className="text-xs text-fg-2">{bt("후보와 즐겨찾기는 이 화면을 닫기 전까지 유지돼요. 보관할 이미지는 보드에 저장하거나 내려받으세요.", "Candidates and favorites remain until this view is closed. Save to your board or download images you want to keep.")}</p>}
    </section>
  </section>;
}

