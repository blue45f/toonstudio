import { ArrowRight, Download, ImageIcon, LoaderCircle, Palette, Plus, RotateCcw, Square, Wand2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useUserAi } from "@/shared/ai/user-ai-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { studioPersonalImageRoutes } from "../ai/studio-ai-personal-image-route";
import type { StudioAiImageSize } from "../ai/studio-ai-client";
import { STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS } from "../ai/studio-ai-reference-images";
import { STUDIO_AI_IMAGE_REFERENCE_LIMITS } from "../ai/studio-ai-image-reference-roles";
import type { BrandKit } from "../workspace/brand-kit";
import { getProductStudioBrandKitSqliteRepository } from "../workspace/brand-kit-sqlite-repository";
import type { StudioNamedPalette } from "../color/palette-library";
import { getProductStudioPaletteSqliteRepository } from "../color/palette-sqlite-repository";
import {
  creativeImageUsesRequestedSize, runCreativeImageBatch, validateCreativeImageRequest,
  type CreativeImageOperation, type CreativeImageReference, type CreativeImageRequest, type CreativeImageResult,
} from "./creative-image-engine";
import { downloadCreativeImage, readCreativeImageFile, type CreativeImageInput } from "./creative-image-files";
import { CREATIVE_IMAGE_HISTORY_LIMITS, creativeImageHistoryStore } from "./creative-image-history";
import { creativeImagePendingStore, type CreativeImagePendingLease } from "./creative-image-pending";
import { ModelerImageHandoffNotice } from "../ai-assist/ModelerImageHandoffNotice";
import { sameModelerImageHandoffScope, type ModelerImageHandoffScope } from "../ai-assist/modeler-image-handoff";
import { currentModelerImageHandoffScope, useModelerImageHandoffScope } from "../ai-assist/use-modeler-image-handoff-scope";
import { CreativeRegionEditor } from "./CreativeRegionEditor";
import { CreativeShotPlanner } from "./CreativeShotPlanner";
import { CreativeConceptBoardSection } from "./CreativeConceptBoardSection";
import { downloadCreativeFile } from "./creative-workspace/creative-workspace-model";
import {
  REFERENCE_BUNDLE_BYTES, exportReferenceBundle, importReferenceBundle, referenceBytes,
  savedReference, validateWorkspaceReferences, type WorkspaceReference,
} from "./creative-reference-bundle";

const FIELD = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";
const OPERATIONS: readonly { id: CreativeImageOperation; ko: string; en: string }[] = [
  { id: "generate", ko: "새 이미지", en: "New image" }, { id: "edit", ko: "자유 수정", en: "Edit" },
  { id: "restyle", ko: "화풍 변경", en: "Restyle" }, { id: "background", ko: "배경 변경", en: "Change background" },
  { id: "lighting", ko: "조명 변경", en: "Change lighting" }, { id: "camera", ko: "시점 변경", en: "Change viewpoint" },
  { id: "remove-object", ko: "대상 지우기", en: "Remove an object" },
];
const ROLES: readonly { id: CreativeImageReference["role"]; ko: string; en: string }[] = [
  { id: "character", ko: "캐릭터", en: "Character" }, { id: "method", ko: "구도", en: "Composition" },
  { id: "style", ko: "화풍", en: "Style" }, { id: "location", ko: "장소", en: "Location" },
  { id: "prop", ko: "소품·제품", en: "Prop or product" },
];
const SIZES: readonly { id: StudioAiImageSize; ko: string; en: string }[] = [
  { id: "1024x1024", ko: "정사각형", en: "Square" }, { id: "1024x1792", ko: "세로", en: "Portrait" },
  { id: "1792x1024", ko: "가로", en: "Landscape" },
];
interface Candidate { readonly result: CreativeImageResult; readonly saved: boolean }
export interface StudioCreativeImageWorkspaceProps {
  readonly ownerId: string;
  readonly projectId: string;
  readonly onUseBatch?: (items: readonly CreativeImageResult[]) => void;
  readonly onUseForVideo: (result: CreativeImageResult) => void;
}

/** 계정·작품 변경 시 요청과 미리보기의 소유자를 같은 렌더에서 분리한다. */
export function StudioCreativeImageWorkspace(props: StudioCreativeImageWorkspaceProps) {
  const authScope = useModelerImageHandoffScope(props.projectId);
  const sessionScope = { ...authScope, ownerId: props.ownerId };
  return <CreativeImageWorkspace key={JSON.stringify(sessionScope)} {...props} sessionScope={sessionScope} />;
}

function CreativeImageWorkspace({ ownerId, projectId, onUseForVideo, onUseBatch, sessionScope }: StudioCreativeImageWorkspaceProps & { readonly sessionScope: ModelerImageHandoffScope }) {
  const bt = useBilingual("StudioCreativeImageWorkspace");
  const uid = useId();
  const { configuration, revision } = useUserAi();
  const route = studioPersonalImageRoutes(configuration)[0];
  const [operation, setOperation] = useState<CreativeImageOperation>("generate");
  const [prompt, setPrompt] = useState("");
  const [source, setSource] = useState<CreativeImageInput | null>(null);
  const [regionMask, setRegionMask] = useState<string | null>(null);
  const [references, setReferences] = useState<WorkspaceReference[]>([]);
  const [addRole, setAddRole] = useState<CreativeImageReference["role"]>("character");
  const [size, setSize] = useState<StudioAiImageSize>("1024x1024");
  const [sizeChosen, setSizeChosen] = useState(false);
  const [batchCount, setBatchCount] = useState(1);
  const [kits, setKits] = useState<BrandKit[]>([]);
  const [palettes, setPalettes] = useState<StudioNamedPalette[]>([]);
  const [kitId, setKitId] = useState("");
  const [rules, setRules] = useState("");
  const [brandError, setBrandError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyBusy, setHistoryBusy] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const alive = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const inputRevision = useRef(0);
  const sourceInput = useRef<HTMLInputElement>(null);
  const referenceInput = useRef<HTMLInputElement>(null);
  const bundleInput = useRef<HTMLInputElement>(null);
  const storageInFlight = useRef(false);
  const pendingLease = useRef<CreativeImagePendingLease | null>(null);
  const selected = candidates.find((candidate) => candidate.result.id === selectedId) ?? candidates[0];
  const unsaved = candidates.some((candidate) => !candidate.saved);
  const locked = busy || reading || saving;
  const savedImages = candidates.filter((candidate) => candidate.saved).map((candidate) => candidate.result);
  const savedCount = savedImages.length;
  const referencesFull = references.length >= STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages;
  const canBundle = references.length > 0 && references.every((reference) => reference.saved);
  const libraryLocked = locked || historyBusy || Boolean(historyError);
  const libraryFull = savedCount >= CREATIVE_IMAGE_HISTORY_LIMITS.maxResults;
  const batchExceedsCapacity = savedCount + batchCount > CREATIVE_IMAGE_HISTORY_LIMITS.maxResults;
  const kit = kits.find((item) => item.id === kitId);
  const logo = kit?.logo;
  const colors = palettes.find((item) => item.id === kit?.paletteId)?.colors.slice(0, 12) ?? [];
  const needsSource = operation !== "generate";

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; inputRevision.current += 1; controller.current?.abort(); pendingLease.current?.release(); };
  }, []);
  useEffect(() => () => { controller.current?.abort(); }, [revision]);
  useEffect(() => {
    let current = true;
    setHistoryBusy(true); setHistoryError(null);
    const scope = { ownerId, projectId };
    try {
      const pending = creativeImagePendingStore.get(scope);
      if (pending) { setCandidates([{ result: pending, saved: false }]); setSelectedId(pending.id); }
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : "복구할 이미지를 읽지 못했어요.");
      setHistoryBusy(false);
      return () => { current = false; };
    }
    void creativeImageHistoryStore.list({ ownerId, projectId }).then((results) => {
      if (!current) return;
      for (const result of results) creativeImagePendingStore.acknowledgeSaved(scope, result);
      const pending = creativeImagePendingStore.get(scope);
      const restored: Candidate[] = results.filter((result) => result.id !== pending?.id).map((result) => ({ result, saved: true }));
      if (pending) {
        restored.unshift({ result: pending, saved: false });
        if (results.some((result) => result.id === pending.id)) setHistoryError("같은 식별자의 저장 결과가 복구할 이미지와 달라요. 복구한 이미지를 먼저 내려받아 주세요.");
      }
      setCandidates(restored);
      setSelectedId(restored[0]?.result.id ?? null);
    }).catch((cause: unknown) => {
      if (current) setHistoryError(cause instanceof Error ? cause.message : "이미지 보관함을 열지 못했어요.");
    }).finally(() => { if (current) setHistoryBusy(false); });
    return () => { current = false; };
  }, [ownerId, projectId, loadAttempt]);
  useEffect(() => {
    let current = true;
    void Promise.all([getProductStudioBrandKitSqliteRepository().list(), getProductStudioPaletteSqliteRepository().list()])
      .then(([nextKits, nextPalettes]) => { if (current) { setKits(nextKits); setPalettes(nextPalettes); } })
      .catch((cause: unknown) => { if (current) setBrandError(cause instanceof Error ? cause.message : "브랜드 킷을 읽지 못했어요."); });
    return () => { current = false; };
  }, []);
  useEffect(() => {
    // 미저장 결과는 pending store가 ACK까지 보호한다. 화면은 실제 요청만 보호해
    // 저장 ACK 뒤 다음 렌더까지 이전 unsaved 상태로 경고가 남는 일을 막는다.
    const protect = (event: BeforeUnloadEvent) => {
      if (!controller.current) return;
      event.preventDefault(); event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, []);

  const makeRequest = (): CreativeImageRequest => ({
    operation, prompt, size, batchCount,
    ...(needsSource && source ? { sourceDataUrl: source.dataUrl } : {}),
    ...(needsSource && source && regionMask !== null ? { regionMaskDataUrl: regionMask } : {}),
    references: needsSource ? [] : references.map(({ id, role, label, guidance, dataUrl }) => ({ id, role, label, guidance, dataUrl })),
    ...(kit ? { brand: { name: kit.name, colors, headingFont: kit.headingFont.slice(0, 160), bodyFont: kit.bodyFont.slice(0, 160), rules } } : {}),
  });
  const requestUsesSize = creativeImageUsesRequestedSize(makeRequest());

  const checkSession = () => {
    if (!sameModelerImageHandoffScope(sessionScope, currentModelerImageHandoffScope(projectId))) {
      throw new Error(bt("로그인 정보가 바뀌어 현재 입력을 유지했어요.", "Your session changed. Current inputs were kept."));
    }
  };
  const updateReferences = (next: WorkspaceReference[]) => {
    try {
      validateWorkspaceReferences(next);
      setReferences(next); setError(null); setNotice(null);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : bt("참고 이미지를 확인해 주세요.", "Check the reference images."));
      return false;
    }
  };
  const addSelectedReference = () => {
    if (!selected?.saved || needsSource || libraryLocked) return;
    try {
      checkSession();
      const number = savedImages.indexOf(selected.result) + 1;
      const reference = savedReference(selected.result, addRole, bt("보관함 이미지 " + number, "Library image " + number));
      if (!updateReferences([...references, reference])) return;
      setNotice(bt("선택한 결과를 참고 이미지에 추가했어요. 이름과 참고할 부분을 적어 주세요.", "Added the selected result. Name it and describe what to reference."));
      document.getElementById(uid + "-references")?.focus();
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("선택한 결과를 확인해 주세요.", "Check the selected result.")); }
  };
  const exportBundle = () => {
    if (libraryLocked || !canBundle) return;
    try {
      checkSession();
      const raw = exportReferenceBundle({ ownerId, projectId }, references, savedImages);
      downloadCreativeFile(new Blob([raw], { type: "application/json" }), "toonstudio-references.json");
      setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("참고 묶음을 내보내지 못했어요.", "Could not export the reference bundle.")); }
  };
  const importBundle = async (file: File) => {
    if (libraryLocked || needsSource) return;
    const ticket = ++inputRevision.current;
    setReading(true); setError(null); setNotice(null);
    try {
      if (file.size > REFERENCE_BUNDLE_BYTES) throw new Error(bt("128KiB 이하의 참고 묶음을 선택해 주세요.", "Select a reference bundle up to 128 KiB."));
      const raw = await file.text();
      if (!alive.current || ticket !== inputRevision.current) return;
      checkSession();
      const next = importReferenceBundle(raw, { ownerId, projectId }, savedImages);
      if (references.length && !window.confirm(bt("현재 참고 이미지와 지시를 이 묶음으로 바꿀까요?", "Replace the current references and guidance with this bundle?"))) return;
      setReferences(next);
      setNotice(bt("참고 묶음을 불러왔어요. 역할과 지시를 확인한 뒤 생성해 주세요.", "Reference bundle loaded. Review the roles and guidance before generating."));
    } catch (cause) {
      if (alive.current && ticket === inputRevision.current) setError(cause instanceof Error ? cause.message : bt("참고 묶음을 읽지 못했어요.", "Could not read the reference bundle."));
    } finally { if (alive.current && ticket === inputRevision.current) setReading(false); }
  };

  const upload = async (files: readonly File[], target: "source" | "references") => {
    if (locked || files.length === 0) return;
    if (target === "references" && references.length + files.length > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages) {
      setError(bt("참고 이미지는 16장까지 넣을 수 있어요.", "You can add up to 16 reference images.")); return;
    }
    if (target === "references" && references.filter((item) => item.role === addRole).length + files.length > STUDIO_AI_IMAGE_REFERENCE_LIMITS.maxReferencesPerRole) {
      setError(bt("한 역할에는 6장까지 넣을 수 있어요. 추가할 역할을 바꾸거나 파일을 줄여 주세요.", "Each role supports up to 6 images. Change the new reference role or choose fewer files.")); return;
    }
    const ticket = ++inputRevision.current;
    setReading(true); setError(null);
    try {
      if (target === "references" && referenceBytes(references) + files.reduce((total, file) => total + file.size, 0) > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxTotalDecodedBytes) {
        throw new Error(bt("참고 이미지의 전체 파일 크기는 50MiB 이하로 선택해 주세요.", "Keep the combined reference image files within 50 MiB."));
      }
      const inputs: CreativeImageInput[] = [];
      for (const file of files) {
        inputs.push(await readCreativeImageFile(file));
        if (!alive.current || ticket !== inputRevision.current) return;
      }
      if (target === "source") {
        const first = inputs[0];
        if (first) { setRegionMask(null); setSource(first); if (operation === "generate") setOperation("edit"); }
      } else {
        updateReferences([...references, ...inputs.map((input) => ({
          id: crypto.randomUUID(), dataUrl: input.dataUrl, role: addRole, label: input.name.slice(0, STUDIO_AI_IMAGE_REFERENCE_LIMITS.maxLabelLength), guidance: "",
        }))]);
      }
    } catch (cause) {
      if (alive.current && ticket === inputRevision.current) setError(cause instanceof Error ? cause.message : bt("이미지를 읽지 못했어요.", "Could not read the image."));
    } finally { if (alive.current && ticket === inputRevision.current) setReading(false); }
  };
  const saveCandidate = async (result: CreativeImageResult, acknowledge?: () => void) => {
    await creativeImageHistoryStore.save({ ownerId, projectId }, result);
    if (acknowledge) acknowledge();
    else creativeImagePendingStore.acknowledgeSaved({ ownerId, projectId }, result);
    if (alive.current) setCandidates((previous) => previous.map((candidate) => candidate.result.id === result.id ? { result, saved: true } : candidate));
  };
  const run = async () => {
    if (!route || controller.current || locked || unsaved || batchExceedsCapacity || historyBusy || historyError || (needsSource && (!source || regionMask === ""))) return;
    setError(null); setNotice(null);
    const request = makeRequest();
    let lease: CreativeImagePendingLease;
    try {
      if (!needsSource && references.some((reference) => reference.saved)) checkSession();
      validateCreativeImageRequest(request); lease = creativeImagePendingStore.reserve({ ownerId, projectId });
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : bt("입력을 확인해 주세요.", "Check the inputs.")); return; }
    pendingLease.current = lease;
    const active = new AbortController(); controller.current = active; setBusy(true);
    try {
      const summary = await runCreativeImageBatch(route, request, {
        signal: active.signal,
        onResult: async (result) => {
          if (!alive.current || active.signal.aborted) throw new DOMException("Cancelled", "AbortError");
          const candidate = needsSource && source?.resultId ? { ...result, sourceId: source.resultId } : result;
          lease.remember(candidate);
          setCandidates((previous) => [{ result: candidate, saved: false }, ...previous]);
          setSelectedId(candidate.id);
          await saveCandidate(candidate, () => lease.clear(candidate.id));
        },
      });
      if (alive.current) setNotice(summary.cancelled
        ? bt("중단했어요. 저장된 결과는 보관함에 남아 있어요.", "Stopped. Saved results remain in your library.")
        : summary.completed > 0 ? bt("이미지를 만들고 저장했어요.", "Images created and saved.")
          : bt("완료된 생성 결과를 확인하지 못했어요. 작업 상태를 확인해 주세요.", "No completed generation result was confirmed. Check the job status."));
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : bt("이미지 작업을 완료하지 못했어요.", "Could not finish the image request."));
    } finally {
      lease.release();
      if (pendingLease.current === lease) pendingLease.current = null;
      if (controller.current === active) controller.current = null;
      if (alive.current) setBusy(false);
    }
  };
  const retrySave = async (result: CreativeImageResult) => {
    if (locked || storageInFlight.current) return;
    storageInFlight.current = true;
    setSaving(true); setError(null);
    try { await saveCandidate(result); if (alive.current) setNotice(bt("이미지를 저장했어요.", "Image saved.")); }
    catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : bt("저장하지 못했어요.", "Could not save.")); }
    finally { storageInFlight.current = false; if (alive.current) setSaving(false); }
  };
  const removeCandidate = async (candidate: Candidate) => {
    if (locked || storageInFlight.current) return;
    const inUse = references.some((reference) => reference.saved?.id === candidate.result.id);
    if (!window.confirm(inUse
      ? bt("보관함과 참고 이미지에서 지울까요? 이 원본을 쓰는 참고 묶음도 불러올 수 없게 돼요.", "Remove this image from the library and references? Bundles that use it will no longer load.")
      : bt("선택한 이미지를 보관함에서 지울까요? 필요한 이미지는 먼저 내려받아 주세요.", "Remove the selected image from this library? Download a copy first if you need it."))) return;
    storageInFlight.current = true; setSaving(true); setError(null);
    try {
      if (candidate.saved) await creativeImageHistoryStore.remove({ ownerId, projectId }, candidate.result.id);
      creativeImagePendingStore.discard({ ownerId, projectId }, candidate.result.id);
      if (alive.current) {
        setCandidates((previous) => previous.filter((item) => item.result.id !== candidate.result.id));
        if (inUse) setReferences((previous) => previous.filter((reference) => reference.saved?.id !== candidate.result.id));
        setSelectedId(null);
      }
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : bt("이미지를 지우지 못했어요.", "Could not remove the image.")); }
    finally { storageInFlight.current = false; if (alive.current) setSaving(false); }
  };
  const download = (result: CreativeImageResult) => {
    try { downloadCreativeImage(result.dataUrl, "toonstudio-image-" + result.id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : bt("파일을 내려받지 못했어요.", "Could not download the image.")); }
  };

  return <section aria-label={bt("이미지 제작 작업공간", "Image creation workspace")} className="min-w-0 space-y-5 break-keep">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-bold text-fg">{bt("이미지 만들기", "Create images")}</h2>
        <p className="mt-1 text-sm leading-6 text-fg-2">{bt("참고 이미지와 작품의 스타일로 만들고, 결과를 골라 이어서 수정해요.", "Create with references and your visual style, then choose a result to refine.")}</p></div>
      {busy || unsaved ? <span className={cn(BUTTON, "opacity-60")} aria-disabled="true">{bt("이미지 AI 연결", "Connect image AI")}</span>
        : <Link to="/settings/ai" className={BUTTON}>{bt("이미지 AI 연결", "Connect image AI")}<ArrowRight size={16} aria-hidden="true" /></Link>}
    </header>
    <ModelerImageHandoffNotice scope={sessionScope} locked={locked || unsaved} hasExistingInput={Boolean(prompt.trim() || source || references.length || operation !== "generate" || sizeChosen)}
      inputFingerprint={JSON.stringify([operation, prompt, size, inputRevision.current, source?.name, source?.resultId, references.map(({ id, role, label, guidance }) => [id, role, label, guidance])])} onApply={(handoff) => {
        if (!alive.current || controller.current || locked || unsaved || !sameModelerImageHandoffScope(sessionScope, currentModelerImageHandoffScope(projectId))) return false;
        setRegionMask(null); setOperation("generate"); setPrompt(handoff.prompt); setSize(handoff.size); setError(null); return true;
      }} />
    {!route ? <p role="status" className="rounded-xl border border-line bg-panel p-4 text-sm text-fg-2">{bt("AI 설정에서 이미지 생성에 사용할 연결을 선택해 주세요. 저장한 이미지와 파일 작업은 계속 사용할 수 있어요.", "Choose an image connection in AI settings. Your saved images and file tools remain available.")}</p> : null}
    {historyError ? <div role="alert" className="rounded-xl border border-bad/40 p-4 text-sm text-fg"><p>{historyError}</p>
      <button type="button" className={cn(BUTTON, "mt-2")} onClick={() => setLoadAttempt((value) => value + 1)}>{bt("보관함 다시 열기", "Retry library")}</button></div> : null}
    {error ? <p role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-4 text-sm text-fg [overflow-wrap:anywhere]">{error}</p> : null}
    {notice ? <p role="status" className="rounded-xl bg-accent-soft p-3 text-sm text-fg">{notice}</p> : null}
    {libraryFull ? <p role="status" className="rounded-xl border border-line bg-panel p-3 text-sm text-fg">{bt("보관함이 가득 찼어요. 필요한 이미지를 내려받고 이전 결과를 지우면 계속 만들 수 있어요.", "The library is full. Download the images you need and remove an earlier result to continue.")}</p> : null}
    {unsaved ? <p role="alert" className="rounded-xl border border-bad/40 p-3 text-sm leading-6 text-fg">{bt("아직 보관함에 저장하지 못한 이미지가 있어요. 이미지를 내려받거나 저장을 다시 시도해 주세요. 다음 생성은 저장 후에 시작할 수 있어요.", "An image has not been saved to your library. Download it or retry saving before starting another request.")}</p> : null}
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]">
      <div className="min-w-0 space-y-4 rounded-2xl border border-line bg-card p-4 sm:p-5">
        <label className="block text-sm font-semibold text-fg" htmlFor={uid + "-operation"}>{bt("작업", "Task")}</label>
        <select id={uid + "-operation"} className={FIELD} value={operation} disabled={locked} onChange={(event) => {
          const choice = OPERATIONS.find((item) => item.id === event.target.value); if (choice) { if (choice.id === "generate") setRegionMask(null); setOperation(choice.id); }
        }}>{OPERATIONS.map((item) => <option key={item.id} value={item.id}>{bt(item.ko, item.en)}</option>)}</select>
        <input ref={sourceInput} type="file" accept="image/png,image/jpeg,image/webp" hidden data-testid="creative-source-file" onChange={(event) => {
          const files = Array.from(event.target.files ?? []); event.currentTarget.value = ""; void upload(files.slice(0, 1), "source");
        }} />
        {needsSource ? <div className="space-y-2">
          <button type="button" className={cn(BUTTON, "w-full")} disabled={locked} onClick={() => sourceInput.current?.click()}><ImageIcon size={16} aria-hidden="true" />{bt(source ? "원본 바꾸기" : "수정할 이미지 선택", source ? "Replace source" : "Choose an image to edit")}</button>
          {source ? <figure className="rounded-xl border border-line bg-panel p-2"><img src={source.dataUrl} alt={bt("수정 전 원본", "Original before editing")} className="max-h-48 w-full rounded-lg object-contain" /><figcaption className="mt-2 truncate text-xs text-fg-2">{source.name} · {source.width}×{source.height}</figcaption></figure> : null}
          {source ? <CreativeRegionEditor source={source} disabled={locked} value={regionMask} onChange={setRegionMask} /> : null}
          {regionMask === null ? <p className="text-xs leading-5 text-fg-2">{bt("전체 이미지에 자연어 수정을 요청해요. 변경 범위는 결과를 보고 확인해 주세요.", "Describe a whole-image edit. Review the result to check which areas changed.")}</p> : null}
        </div> : null}
        <label className="block text-sm font-semibold text-fg" htmlFor={uid + "-prompt"}>{needsSource ? bt("어떻게 바꿀까요?", "What should change?") : bt("무엇을 만들까요?", "What would you like to create?")}</label>
        <textarea id={uid + "-prompt"} value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={locked} maxLength={4000} rows={4}
          placeholder={bt("비 오는 밤, 작은 서점 앞에서 우산을 든 캐릭터", "A character with an umbrella outside a small bookshop on a rainy night")} className={cn(FIELD, "resize-y")} />
        {!needsSource ? <fieldset id={uid + "-references"} tabIndex={-1} disabled={locked} className="min-w-0 space-y-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <legend className="mb-2 text-sm font-semibold text-fg">{bt("참고 이미지", "Visual references")} · {references.length}/16</legend>
          <input ref={referenceInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden data-testid="creative-reference-files" onChange={(event) => {
            const files = Array.from(event.target.files ?? []); event.currentTarget.value = ""; void upload(files, "references");
          }} />
          {references.map((reference, index) => <div key={reference.id} className="grid min-w-0 grid-cols-[3rem_minmax(0,1fr)_2.75rem] items-center gap-2 rounded-xl border border-line p-2">
            <img src={reference.dataUrl} alt={reference.label || bt("참고 이미지 " + (index + 1), "Reference " + (index + 1))} className="size-12 rounded-lg border border-line object-contain" />
            <select aria-label={bt("참고 이미지 " + (index + 1) + " 역할", "Reference " + (index + 1) + " role")} className={FIELD} value={reference.role} onChange={(event) => {
              const role = ROLES.find((item) => item.id === event.target.value)?.id;
              if (role) updateReferences(references.map((item) => item.id === reference.id ? { ...item, role } : item));
            }}>{ROLES.map((item) => <option key={item.id} value={item.id}>{bt(item.ko, item.en)}</option>)}</select>
            <button type="button" className={BUTTON} aria-label={bt("참고 이미지 " + (index + 1) + " 빼기", "Remove reference " + (index + 1))} onClick={() => updateReferences(references.filter((item) => item.id !== reference.id))}><X size={16} aria-hidden="true" /></button>
            <label className="col-span-3 space-y-1 text-xs text-fg-2"><span>{bt("이름", "Name")} · {reference.saved ? bt("보관함", "Library") : bt("파일·로고", "File or logo")}</span>
              <input aria-label={bt("참고 이미지 " + (index + 1) + " 이름", "Reference " + (index + 1) + " name")} className={FIELD} value={reference.label}
                maxLength={STUDIO_AI_IMAGE_REFERENCE_LIMITS.maxLabelLength} onChange={(event) => {
                  const label = event.target.value;
                  if (label.length <= STUDIO_AI_IMAGE_REFERENCE_LIMITS.maxLabelLength) setReferences((previous) => previous.map((item) => item.id === reference.id ? { ...item, label } : item));
                }} /></label>
            <label className="col-span-3 space-y-1 text-xs text-fg-2"><span>{bt("참고 지시", "Guidance")}</span>
              <textarea aria-label={bt("참고 이미지 " + (index + 1) + " 지시", "Reference " + (index + 1) + " guidance")} className={FIELD} value={reference.guidance}
                rows={2} placeholder={bt("어떤 특징을 살릴까요?", "Which features should be kept?")} maxLength={STUDIO_AI_IMAGE_REFERENCE_LIMITS.maxGuidanceLength}
                onChange={(event) => {
                  const guidance = event.target.value;
                  if (guidance.length <= STUDIO_AI_IMAGE_REFERENCE_LIMITS.maxGuidanceLength) setReferences((previous) => previous.map((item) => item.id === reference.id ? { ...item, guidance } : item));
                }} /></label>
          </div>)}
          <label className="block space-y-1 text-sm text-fg"><span>{bt("추가할 참고 이미지 역할", "Role for new references")}</span>
            <select className={FIELD} value={addRole} disabled={referencesFull} onChange={(event) => {
              const role = ROLES.find((item) => item.id === event.target.value)?.id;
              if (role) setAddRole(role);
            }}>{ROLES.map((item) => <option key={item.id} value={item.id}>{bt(item.ko, item.en)}</option>)}</select></label>
          <button type="button" className={cn(BUTTON, "w-full")} disabled={locked || referencesFull} onClick={() => referenceInput.current?.click()}><Plus size={16} aria-hidden="true" />{bt("참고 이미지 넣기", "Add references")}</button>
          <p className="text-xs leading-5 text-fg-2">{bt("역할마다 최대 6장 · PNG·JPEG·WebP · 장당 12MiB, 합계 50MiB 이하. 공급자에 따라 더 적은 수만 지원할 수 있어요.", "Up to 6 per role · PNG, JPEG or WebP · 12 MiB each, 50 MiB total. Your provider may support fewer references.")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={libraryLocked || !canBundle} onClick={exportBundle}>{bt("참고 묶음 내보내기", "Export references")}</button>
            <button type="button" className={BUTTON} disabled={libraryLocked} onClick={() => bundleInput.current?.click()}>{bt("참고 묶음 가져오기", "Import references")}</button>
            <input ref={bundleInput} aria-label={bt("참고 묶음 파일", "Reference bundle file")} type="file" accept="application/json,.json" hidden onChange={(event) => {
              const file = event.target.files?.[0]; event.currentTarget.value = ""; if (file) void importBundle(file);
            }} />
          </div>
          <p className="text-xs leading-5 text-fg-2">{references.length && !canBundle
            ? bt("직접 넣은 파일과 로고를 빼면 보관함 이미지로 묶음을 내보낼 수 있어요.", "Remove uploaded files and logos to export a bundle of library images.")
            : bt("보관함에서 ‘참고 이미지로 추가’를 누르면 이름·역할·지시와 원본 연결을 JSON에 담을 수 있어요. 같은 계정과 작품에 원본이 있어야 다시 쓸 수 있어요.", "Use ‘Add as reference’ on a library result to export names, roles, guidance and links as JSON. Reuse requires the originals in this account and project.")}</p>
        </fieldset> : null}
        <details className="rounded-xl border border-line p-3">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-fg"><Palette size={16} aria-hidden="true" />{bt("브랜드·작품 스타일", "Brand and visual style")}</summary>
          <div className="mt-2 space-y-3">
            {brandError ? <p className="text-xs text-fg-2">{brandError}</p> : null}
            <label htmlFor={uid + "-brand"} className="block text-sm text-fg">{bt("저장한 브랜드 킷", "Saved brand kit")}</label>
            <select id={uid + "-brand"} className={FIELD} value={kitId} disabled={locked} onChange={(event) => setKitId(event.target.value)}>
              <option value="">{bt("적용하지 않음", "None")}</option>{kits.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {kit ? <><div className="flex flex-wrap gap-1.5" aria-label={bt("브랜드 팔레트", "Brand palette")}>{colors.map((color, index) => <span key={color + "-" + index} title={color} aria-label={color} className="size-7 rounded-full border border-line" style={{ backgroundColor: color }} />)}</div>
              <label className="block text-sm text-fg" htmlFor={uid + "-rules"}>{bt("함께 지킬 규칙", "Additional style rules")}</label>
              <textarea id={uid + "-rules"} rows={2} className={FIELD} maxLength={2000} value={rules} disabled={locked} onChange={(event) => setRules(event.target.value)} />
              <p className="text-xs leading-5 text-fg-2">{bt("팔레트와 글꼴을 생성 지시에 포함해요. 결과의 정확한 색과 글자는 확인 후 편집해 주세요.", "Palette and font choices are included in the instructions. Check exact colors and lettering in the result.")}</p>
              {!needsSource && logo ? <button type="button" className={cn(BUTTON, "w-full")} disabled={locked || referencesFull} onClick={() => {
                try {
                  updateReferences([...references, { id: crypto.randomUUID(), role: "prop", dataUrl: logo.dataUrl, label: kit.name.slice(0, 80) + " logo", guidance: "Preserve the logo design." }]);
                } catch (cause) { setError(cause instanceof Error ? cause.message : bt("로고 이미지를 확인해 주세요.", "Check the logo image.")); }
              }}>{bt("로고를 참고 이미지로", "Use logo as a reference")}</button> : null}
            </> : null}
          </div>
        </details>
        <CreativeConceptBoardSection
          prompt={prompt}
          references={references}
          selectedResult={selected?.result ?? null}
          locked={locked}
          onApplyPrompt={setPrompt}
        />
        <div className="grid grid-cols-2 gap-3">
          <label className="min-w-0 space-y-2 text-sm text-fg" htmlFor={uid + "-size"}><span>{bt("요청 비율", "Requested aspect")}</span>
            <select id={uid + "-size"} className={FIELD} value={size} disabled={locked || !requestUsesSize} onChange={(event) => {
              const choice = SIZES.find((item) => item.id === event.target.value); if (choice) { setSize(choice.id); setSizeChosen(true); }
            }}>{SIZES.map((item) => <option key={item.id} value={item.id}>{bt(item.ko, item.en)}</option>)}</select></label>
          <label className="min-w-0 space-y-2 text-sm text-fg" htmlFor={uid + "-count"}><span>{bt("후보 수", "Candidates")}</span>
            <select id={uid + "-count"} className={FIELD} value={batchCount} disabled={locked} onChange={(event) => setBatchCount(Number(event.target.value))}>{[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        </div>
        {!requestUsesSize ? <p className="text-xs leading-5 text-fg-2">{bt("참고 생성과 수정은 공급자가 반환한 실제 크기로 보관해요.", "Reference generations and edits are stored at the actual returned size.")}</p> : null}
        {batchExceedsCapacity && !libraryFull ? <p role="status" className="text-xs leading-5 text-fg-2">{bt("남은 보관 공간에 맞춰 후보 수를 줄여 주세요.", "Reduce the candidate count to fit the remaining library slots.")}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cn(BUTTON, "flex-1 bg-accent text-on-accent hover:bg-accent/90")} disabled={!route || locked || unsaved || batchExceedsCapacity || historyBusy || Boolean(historyError) || !prompt.trim() || (needsSource && (!source || regionMask === ""))} onClick={() => void run()}>
            {busy ? <LoaderCircle className="animate-spin motion-reduce:animate-none" size={17} aria-hidden="true" /> : <Wand2 size={17} aria-hidden="true" />}{bt(busy ? "만드는 중" : "이미지 만들기", busy ? "Creating" : "Create image")}</button>
          {busy ? <button type="button" className={BUTTON} onClick={() => controller.current?.abort()}><Square size={16} aria-hidden="true" />{bt("중단", "Stop")}</button> : null}
        </div>
        <p className="text-xs leading-5 text-fg-2">{bt("선택한 연결의 비용·전송 정책을 따라 요청해요. 후보는 한 장씩 만들고 저장하며, 중단 전에 시작한 요청에는 공급자 비용이 발생할 수 있어요.", "Requests follow the selected connection's cost and data policy. Candidates are generated and saved one at a time; an already started request may incur provider charges.")}</p>
      </div>
      <div className="min-w-0 space-y-4">
        {selected ? <article className="min-w-0 rounded-2xl border border-line bg-card p-4">
          <div className={cn("grid gap-3", source ? "sm:grid-cols-2" : "grid-cols-1")}>
            {source ? <figure><figcaption className="mb-2 text-sm font-semibold text-fg">{bt("원본", "Original")}</figcaption><img src={source.dataUrl} alt={bt("원본 비교", "Original for comparison")} className="aspect-square w-full rounded-xl bg-panel object-contain" /></figure> : null}
            <figure><figcaption className="mb-2 flex flex-wrap justify-between gap-2 text-sm font-semibold text-fg"><span>{bt("선택한 결과", "Selected result")}</span><span>{selected.result.width}×{selected.result.height}</span></figcaption><img src={selected.result.dataUrl} alt={bt("생성된 이미지", "Generated image")} className="aspect-square w-full rounded-xl bg-panel object-contain" /></figure>
          </div>
          <p className="mt-3 text-xs text-fg-2 [overflow-wrap:anywhere]">{bt("요청 모델", "Requested model")}: {selected.result.model} · {selected.saved ? bt("보관함에 저장됨", "Saved to library") : bt("저장 필요", "Not saved yet")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BUTTON} onClick={() => download(selected.result)}><Download size={16} aria-hidden="true" />{bt("이미지 저장", "Download image")}</button>
            {!selected.saved ? <button type="button" className={BUTTON} disabled={locked} onClick={() => void retrySave(selected.result)}><RotateCcw size={16} aria-hidden="true" />{bt("보관함 저장 재시도", "Retry saving")}</button> : null}
            {!needsSource ? <button type="button" className={BUTTON} disabled={libraryLocked || !selected.saved || referencesFull} onClick={addSelectedReference}>
              <Plus size={16} aria-hidden="true" />{bt("참고 이미지로 추가", "Add as reference")}</button> : null}
            <button type="button" className={BUTTON} disabled={locked} onClick={() => {
              setRegionMask(null);
              setSource({ dataUrl: selected.result.dataUrl, name: "image-" + selected.result.id, width: selected.result.width, height: selected.result.height, resultId: selected.result.id });
              setOperation("edit"); setPrompt(""); setNotice(bt("선택한 이미지를 수정 원본으로 가져왔어요.", "The selected image is now your editing source."));
              document.getElementById(uid + "-prompt")?.focus();
            }}>{bt("이 이미지 수정", "Edit this image")}</button>
            <button type="button" className={BUTTON} disabled={locked || !selected.saved} onClick={() => {
              try { onUseForVideo(selected.result); setNotice(bt("영상 만들기 입력으로 보냈어요.", "Sent to video creation.")); }
              catch (cause) { setError(cause instanceof Error ? cause.message : bt("영상 입력으로 보내지 못했어요.", "Could not send to video creation.")); }
            }}>{bt("영상으로 만들기", "Create video")}<ArrowRight size={16} aria-hidden="true" /></button>
            <button type="button" className={BUTTON} disabled={locked} onClick={() => void removeCandidate(selected)}><X size={16} aria-hidden="true" />{bt("보관함에서 지우기", "Remove from library")}</button>
          </div>
          <details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg-2">{bt("생성 지시 보기", "View generation instructions")}</summary><p className="whitespace-pre-wrap break-words text-xs leading-5 text-fg-2 [overflow-wrap:anywhere]">{selected.result.prompt}</p></details>
        </article> : <div role="status" className="grid min-h-64 place-items-center rounded-2xl border border-dashed border-line bg-panel p-8 text-center text-sm leading-6 text-fg-2">
          <div><ImageIcon size={40} className="mx-auto mb-3 text-accent" aria-hidden="true" />{historyBusy ? bt("이미지 보관함을 여는 중이에요.", "Opening your image library.") : bt("만든 이미지를 여기서 비교하고 이어서 수정할 수 있어요.", "Your images will appear here for comparison and further editing.")}</div>
        </div>}
        <section aria-label={bt("이미지 보관함", "Image library")} className="space-y-3">
          <div className="flex flex-wrap items-center gap-3"><h3 className="flex-1 text-sm font-bold text-fg">{bt("이미지 보관함", "Image library")} · {candidates.length}</h3>
            <input aria-label={bt("생성 지시 검색", "Search generation instructions")} className={cn(FIELD, "sm:max-w-56")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={bt("생성 지시 검색", "Search instructions")} /></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {candidates.filter((candidate) => candidate.result.prompt.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).map((candidate, index) => <button type="button" key={candidate.result.id} aria-pressed={candidate.result.id === selected?.result.id}
              aria-label={bt("후보 " + (index + 1) + " 선택", "Select candidate " + (index + 1))} onClick={() => setSelectedId(candidate.result.id)}
              className={cn("min-h-11 min-w-0 rounded-xl border bg-card p-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", candidate.result.id === selected?.result.id ? "border-accent" : "border-line")}>
              <img src={candidate.result.dataUrl} alt="" loading="lazy" className="aspect-square w-full rounded-lg object-contain" />
              <span className="mt-2 block text-xs text-fg-2">{candidate.result.width}×{candidate.result.height} · {candidate.saved ? bt("저장됨", "Saved") : bt("저장 필요", "Unsaved")}</span>
            </button>)}
          </div>
        </section>
        <CreativeShotPlanner ownerId={ownerId} projectId={projectId} selected={selected?.saved ? selected.result : null}
          images={savedImages}
          disabled={locked || historyBusy || Boolean(historyError) || unsaved} onUseForVideo={onUseForVideo}
          {...(onUseBatch ? { onUseBatch } : {})} />
      </div>
    </div>
  </section>;
}
