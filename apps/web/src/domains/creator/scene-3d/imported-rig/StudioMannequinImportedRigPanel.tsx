import { useCallback, useEffect, useId, useRef, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";

import { STUDIO_MANNEQUIN_JOINT_IDS, type StudioMannequinJointId } from "../studio-mannequin-model";
import type { StudioMannequinFigureId } from "../studio-mannequin-scene-figure";
import type { StudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import type { StudioMannequinImportedLoadOptions } from "./studio-mannequin-imported-loader";
import { importStudioMannequinModelFiles } from "./studio-mannequin-imported-loader-lazy";
import { suggestStudioMannequinImportedJointPaths } from "./studio-mannequin-imported-mapping";
import { parseStudioMannequinImportedJointPaths, type StudioMannequinImportedJointPaths } from "./studio-mannequin-imported-paths";
import type { StudioMannequinImportedSceneApi } from "./studio-mannequin-imported-scene";
import type { StudioMannequinImportedState } from "./studio-mannequin-imported-state";

export interface StudioMannequinImportedRigPanelProps {
  readonly getScene: () => { readonly importedModels?: StudioMannequinImportedSceneApi } | null;
  readonly contextKey: string;
  readonly getRevision: () => number;
  readonly disabled: boolean;
  readonly onModelsChange: (state: StudioMannequinImportedState | undefined, userEdit: boolean) => void;
  readonly onBusyChange?: (busy: boolean) => void;
}

const LABELS: Readonly<Record<StudioMannequinJointId, readonly [string, string]>> = {
  pelvis: ["골반", "Hips"], spine: ["허리", "Spine"], chest: ["가슴", "Chest"], neck: ["목", "Neck"], head: ["머리", "Head"],
  leftShoulder: ["왼쪽 쇄골 (선택)", "Left clavicle (optional)"], rightShoulder: ["오른쪽 쇄골 (선택)", "Right clavicle (optional)"],
  leftUpperArm: ["왼쪽 위팔", "Left upper arm"], leftLowerArm: ["왼쪽 아래팔", "Left forearm"], leftHand: ["왼손", "Left hand"],
  rightUpperArm: ["오른쪽 위팔", "Right upper arm"], rightLowerArm: ["오른쪽 아래팔", "Right forearm"], rightHand: ["오른손", "Right hand"],
  leftUpperLeg: ["왼쪽 허벅지", "Left thigh"], leftLowerLeg: ["왼쪽 종아리", "Left lower leg"], leftFoot: ["왼발", "Left foot"],
  rightUpperLeg: ["오른쪽 허벅지", "Right thigh"], rightLowerLeg: ["오른쪽 종아리", "Right lower leg"], rightFoot: ["오른발", "Right foot"],
};
const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";
// 선택 상자의 글자 칸을 테마의 14px 둥근 모서리 안쪽에 둔다. 전역 화살표 여백은 유지한다.
const SELECT_PADDING = { paddingInlineStart: "1rem" };

/** 직접 선택한 파일만 읽고, 검증된 후보의 명시적 적용 전에는 현재 인물을 바꾸지 않는다. */
export default function StudioMannequinImportedRigPanel(props: StudioMannequinImportedRigPanelProps) {
  const lang = useI18n(state => state.lang), ko = lang.startsWith("ko"), id = useId();
  const text = (korean: string, english: string) => ko ? korean : english;
  const latest = useRef(props); latest.current = props;
  const candidateRef = useRef<StudioMannequinImportedCandidate | null>(null), apiRef = useRef<StudioMannequinImportedSceneApi | null>(null);
  const controller = useRef<AbortController | null>(null), epoch = useRef(0), busyRef = useRef(false);
  const [busy, setBusy] = useState(false), [actor, setActor] = useState<StudioMannequinFigureId>("lead");
  const [rightsContext, setRightsContext] = useState<string | null>(null);
  const rights = rightsContext === props.contextKey;
  const [candidate, setCandidate] = useState<StudioMannequinImportedCandidate | null>(null);
  const [mapping, setMapping] = useState<StudioMannequinImportedJointPaths>({});
  const [stage, setStage] = useState<Parameters<NonNullable<StudioMannequinImportedLoadOptions["onStage"]>>[0] | null>(null);
  const [error, setError] = useState<string | null>(null), [status, setStatus] = useState<string | null>(null);
  const api = props.getScene()?.importedModels, existing = api?.getState()?.[actor];
  const cancel = useCallback((update = true) => {
    epoch.current += 1; controller.current?.abort(); controller.current = null;
    candidateRef.current?.dispose(); candidateRef.current = null; apiRef.current = null;
    busyRef.current = false; latest.current.onBusyChange?.(false);
    if (update) { setBusy(false); setCandidate(null); setStage(null); }
  }, []);
  useEffect(() => {
    cancel();
    setRightsContext(null);
    return () => cancel(false);
  }, [cancel, props.contextKey]);
  useEffect(() => { if (props.disabled) cancel(); }, [cancel, props.disabled]);
  async function choose(files: readonly File[]) {
    if (!files.length || !rights || props.disabled || busyRef.current || !api?.hasFigure(actor)) return;
    cancel(); setError(null); setStatus(null);
    const request = new AbortController(), revision = props.getRevision(), sequence = ++epoch.current, scope = props.contextKey;
    controller.current = request; busyRef.current = true; setBusy(true); props.onBusyChange?.(true);
    const current = () => !request.signal.aborted && sequence === epoch.current && latest.current.contextKey === scope
      && latest.current.getScene()?.importedModels === api && latest.current.getRevision() === revision;
    try {
      const other = actor === "lead" ? "partner" : "lead";
      const result = await importStudioMannequinModelFiles(files, { ...api.loadContext(), signal: request.signal,
        cumulativeUsedBytes: api.getState()?.[other]?.model.byteSize ?? 0, onStage: next => { if (current()) setStage(next); } });
      if (!current()) { result.dispose(); return; }
      candidateRef.current = result; apiRef.current = api; setCandidate(result); setMapping(suggestStudioMannequinImportedJointPaths(result.choices));
    } catch (cause) {
      if (current() && !(cause instanceof DOMException && cause.name === "AbortError")) {
        setError(text("모델을 검증하지 못했어요. GLB/FBX, 연결 텍스처, 실제 스킨과 파일 크기를 확인해 주세요.", "The model could not be verified. Check the GLB/FBX, local textures, skin, and file size."));
      }
    } finally {
      if (sequence === epoch.current) { busyRef.current = false; setBusy(false); setStage(null); props.onBusyChange?.(false); }
    }
  }
  function apply() {
    if (busyRef.current || props.disabled || !rights || !candidate || candidateRef.current !== candidate || !candidate.available
      || apiRef.current !== api || !api?.hasFigure(actor)) return;
    busyRef.current = true; setError(null);
    try {
      api.apply(actor, candidate, mapping);
      candidateRef.current = null; setCandidate(null); props.onModelsChange(api.getState(), true);
      setStatus(text("검증한 모델을 중립 자세로 적용했어요. 관절과 손발 핸들을 움직여 보세요.", "Applied the verified model in a neutral pose. Move its joints or hand and foot handles."));
    } catch {
      setError(text("관절 매핑이나 중립 자세를 보정하지 못했어요. 서로 다른 실제 뼈를 선택하고 사람형 계층과 T/A/팔 내린 자세를 확인해 주세요.", "The joint mapping or rest pose could not be calibrated. Choose distinct bones and check the humanoid hierarchy and T/A/arms-down pose."));
    } finally { busyRef.current = false; }
  }
  function remove() {
    if (busyRef.current || props.disabled || !api?.getState()?.[actor]) return;
    cancel(); setError(null);
    try { api.remove(actor); props.onModelsChange(api.getState(), true); setStatus(text("기본 데생 인형으로 돌아왔어요.", "Restored the default mannequin.")); }
    catch { setError(text("인형을 바꾸지 못했어요. 현재 장면을 확인해 주세요.", "The mannequin could not be replaced. Check the current scene.")); }
  }
  return <section data-testid="studio-mannequin-imported-rig" aria-label={text("외부 사람형 모델", "Imported humanoid model")} aria-busy={busy} className="space-y-3 rounded-xl border border-line p-3">
    <h3 className="text-sm font-semibold text-fg">{text("GLB · FBX 사람형 모델", "GLB · FBX humanoid")}</h3>
    <p id={id + "-help"} className="text-xs text-fg-2">{text("실제 SkinnedMesh와 필수 17개 관절이 있는 모델을 지원해요. 연결 텍스처와 함께 선택하면 검증 후 GLB로 보관합니다. JSON에는 원본 파일 대신 이 기기의 저장 자산을 가리키는 공개 정보와 매핑을 저장해요.", "Supports models with a real SkinnedMesh and 17 required joints. Select local textures with the model; verified assets are stored as GLB. Pose JSON stores the public asset reference and mapping, not the original file.")}</p>
    <label className="block text-sm text-fg" htmlFor={id + "-actor"}>{text("적용할 인물", "Figure")}</label>
    <select id={id + "-actor"} className={BUTTON + " w-full"} style={SELECT_PADDING} value={actor} disabled={busy || props.disabled} onChange={event => { cancel(); setActor(event.target.value === "partner" ? "partner" : "lead"); setError(null); setStatus(null); }}>
      <option value="lead">{text("주인공", "Lead")}</option><option value="partner" disabled={!api?.hasFigure("partner")}>{text("상대 인물", "Partner")}</option>
    </select>
    <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
      <input type="checkbox" checked={rights} disabled={props.disabled} onChange={event => {
        const checked = event.target.checked;
        if (!checked) cancel();
        setRightsContext(checked ? props.contextKey : null);
      }} />
      {text("이 모델을 사용할 권한을 확인했어요", "I have permission to use this model")}
    </label>
    <label className="block text-sm text-fg" htmlFor={id + "-file"}>{text("모델과 연결 파일 선택", "Choose model and local files")}</label>
    <input id={id + "-file"} type="file" multiple accept=".glb,.fbx,.bin,.png,.jpg,.jpeg,.webp" aria-describedby={id + "-help"} className="min-h-11 w-full min-w-0 text-sm text-fg" disabled={busy || props.disabled || !rights || !api} onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void choose(files); }} />
    {stage ? <p role="status" className="text-xs text-fg-2">{text("모델을 변환·저장·검증하고 있어요…", "Converting, storing, and verifying the model…")}</p> : null}
    {candidate ? <fieldset className="space-y-2" disabled={busy || props.disabled}>
      <legend className="text-sm font-semibold text-fg">{text("실제 뼈 연결 확인", "Confirm bone mapping")} · {candidate.model.name}</legend>
      <p className="text-xs text-fg-2">{text("이름으로 제안한 연결을 확인하세요. 적용하면 선택한 인물의 현재 포즈를 중립 자세로 바꿉니다. 상대 모델을 바꾸면 이전 상대 포즈 기록을 초기화합니다.", "Review the suggestions from bone names. Applying replaces this figure's current pose with a neutral pose. Changing the partner model resets its previous pose history.")}</p>
      {STUDIO_MANNEQUIN_JOINT_IDS.map(joint => <label key={joint} className="block text-xs text-fg" htmlFor={id + "-" + joint}>{LABELS[joint][ko ? 0 : 1]}
        <select id={id + "-" + joint} className={BUTTON + " mt-1 w-full"} style={SELECT_PADDING} value={mapping[joint] ?? ""} onChange={event => setMapping(previous => { const next = { ...previous }; if (event.target.value) next[joint] = event.target.value; else delete next[joint]; return next; })}>
          <option value="">{text("연결 안 함", "Unmapped")}</option>{candidate.choices.map(choice => <option key={choice.path} value={choice.path}>{choice.name} · {choice.path}</option>)}
        </select>
      </label>)}
      <button type="button" className={BUTTON} disabled={!rights || !parseStudioMannequinImportedJointPaths(mapping)} onClick={apply}>{text("중립 자세로 모델 적용", "Apply model in neutral pose")}</button>
    </fieldset> : null}
    {busy || candidate ? <button type="button" className={BUTTON} onClick={() => { cancel(); setStatus(text("모델 가져오기를 취소했어요. 현재 인물은 그대로예요.", "Cancelled model import. The current figure is unchanged.")); }}>{text("모델 가져오기 취소", "Cancel model import")}</button> : null}
    {existing ? <><p className="break-words text-xs text-fg-2">{text("현재 모델", "Current model")}: {existing.model.name}</p><button type="button" className={BUTTON} disabled={busy || props.disabled} onClick={remove}>{text("기본 인형으로 돌아가기", "Restore default mannequin")}</button></> : null}
    <p className="text-xs text-fg-2">{text("가져온 모델은 실제 관절·손발 IK·PNG 캡처를 사용해요. 체형·손가락·근육 변형과 기본 인형용 프리셋은 지원하지 않으며, 얼굴 표식이 없는 모델의 OpenPose는 사용할 수 없어요. 비균일 크기·음수 크기·모호한 rest 축은 거절합니다.", "Imported models use actual joints, hand/foot IK, and PNG capture. Body proportions, fingers, muscles, and procedural presets are not mapped. OpenPose is unavailable without verified face landmarks. Nonuniform/negative scale and ambiguous rest axes are rejected.")}</p>
    {error ? <p role="alert" className="text-sm text-bad">{error}</p> : null}{status ? <p role="status" className="text-sm text-fg">{status}</p> : null}
  </section>;
}
