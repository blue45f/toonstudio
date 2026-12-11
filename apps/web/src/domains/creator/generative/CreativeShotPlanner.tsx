import { ArrowLeft, ArrowRight, Clapperboard, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import type { CreativeImageResult } from "./creative-image-engine";
import type { CreativeImageScope } from "./creative-image-history";
import {
  SHOT_LIMIT, SHOT_PLAN_BYTES, creativeShotRepository, emptyShotPlan, exportShotPlan, importShotPlan,
  makeImageShot, prepareShotForVideo, resolveShotImage,
  type CreativeShot, type CreativeShotPlan, type SavedCreativeShotPlan,
} from "./creative-shot-plan";
import { downloadCreativeFile } from "./creative-workspace/creative-workspace-model";
import { CINEMATIC_CAMERA_MOVES } from "./motion-director-planner";

interface Props extends CreativeImageScope {
  readonly selected: CreativeImageResult | null;
  readonly images: readonly CreativeImageResult[];
  readonly disabled: boolean;
  readonly onUseForVideo: (item: CreativeImageResult) => void;
  readonly onUseBatch?: (items: readonly CreativeImageResult[]) => void;
}

const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const field = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function CreativeShotPlanner(props: Props) {
  return <ScopedShotPlanner key={JSON.stringify([props.ownerId, props.projectId])} {...props} />;
}

function ScopedShotPlanner({ ownerId, projectId, images, selected, disabled, onUseForVideo, onUseBatch }: Props) {
  const bt = useBilingual("CreativeShotPlanner");
  const uid = useId();
  const [opened, setOpened] = useState(false);
  const [saved, setSaved] = useState<SavedCreativeShotPlan | null>(null);
  const [draft, setDraft] = useState<CreativeShotPlan>(emptyShotPlan);
  const [focus, setFocus] = useState("");
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { shots } = draft;
  const dirty = saved !== null && draft !== saved.plan;
  const current = shots.find((shot) => shot.id === focus) ?? shots[0];
  const index = shots.indexOf(current);
  const activeImage = current && resolveShotImage(current, images);
  const canAdd = selected && images.find((item) => item.id === selected.id && item.createdAt === selected.createdAt);
  const missing = shots.some((shot) => !resolveShotImage(shot, images));
  const locked = disabled || busy || playing;
  const canSend = !locked && !dirty && saved?.revision != null;
  const readyForBatch = canSend && !missing && shots.length >= 2 && shots.length <= 8 && shots.every((shot) => shot.action.trim());

  useEffect(() => () => { controller.current?.abort(); }, []);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ""; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (!playing || !current) return;
    const timer = window.setTimeout(() => {
      const next = shots[index + 1];
      if (next) setFocus(next.id);
      else setPlaying(false);
    }, current.seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [current, index, playing, shots]);

  function edit(next: CreativeShotPlan, id = focus) {
    setDraft(next);
    setFocus(id);
    setError("");
  }
  function amend(change: Partial<CreativeShot>) {
    if (current) edit({ ...draft, shots: shots.map((item) => item.id === current.id ? { ...item, ...change } : item) });
  }
  function move(delta: -1 | 1) {
    if (!current || !shots[index + delta]) return;
    const next = [...shots];
    next.splice(index, 1);
    next.splice(index + delta, 0, current);
    edit({ ...draft, shots: next }, current.id);
  }
  function remove() {
    if (!current || !window.confirm(bt("샷 구성에서 이 장면을 뺄까요? 보관함의 원본은 유지돼요.", "Remove this shot? The original remains in the library."))) return;
    const next = shots.filter((shot) => shot.id !== current.id);
    edit({ ...draft, shots: next }, next[index]?.id ?? next[index - 1]?.id ?? "");
  }
  function report(cause: unknown) {
    setError(cause instanceof Error ? cause.message : bt("샷 구성을 확인해 주세요.", "Check the shot plan."));
  }
  async function transfer(mode: "load" | "save" | "import", file?: File) {
    if (controller.current) return;
    if (mode !== "save" && dirty && !window.confirm(bt("저장하지 않은 변경을 버리고 새로 열까요?", "Discard unsaved changes and open this plan?"))) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError("");
    try {
      if (mode === "import") {
        if (!file || file.size > SHOT_PLAN_BYTES) throw new Error(bt("128KiB 이하의 샷 구성 파일을 선택해 주세요.", "Choose a shot plan up to 128 KiB."));
        const imported = importShotPlan(await file.text());
        if (!request.signal.aborted) edit(imported, imported.shots[0]?.id ?? "");
        return;
      }
      const scope = { ownerId, projectId };
      const next = mode === "save" && saved
        ? await creativeShotRepository.save(scope, { plan: draft, revision: saved.revision }, request.signal)
        : await creativeShotRepository.load(scope, request.signal);
      if (request.signal.aborted) return;
      setSaved(next);
      setDraft(next.plan);
      if (mode === "load") setFocus(next.plan.shots[0]?.id ?? "");
    } catch (cause) {
      if (!request.signal.aborted) report(cause);
    } finally {
      if (!request.signal.aborted) { controller.current = null; setBusy(false); }
    }
  }
  function send(all: boolean) {
    if (!canSend || !current) return;
    try {
      if (all) {
        if (!onUseBatch || !readyForBatch) return;
        onUseBatch(shots.map((shot) => prepareShotForVideo(draft, shot.id, images)));
      } else onUseForVideo(prepareShotForVideo(draft, current.id, images));
      setError("");
    } catch (cause) { report(cause); }
  }

  return <details className="min-w-0 rounded-2xl border border-line bg-card p-4 [word-break:keep-all]" onToggle={(event) => {
    if (!event.currentTarget.open) { setPlaying(false); return; }
    if (!opened) { setOpened(true); void transfer("load"); }
  }}>
    <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent">
      <Clapperboard aria-hidden="true" size={18} />{bt("샷 구성", "Shot planner")}
      {saved ? <span className="text-xs font-normal text-fg-2">{shots.length}/{SHOT_LIMIT} · {shots.reduce((sum, shot) => sum + shot.seconds, 0)}{bt("초", "s")}</span> : null}
      {dirty ? <span className="text-xs text-fg-2">{bt("저장 필요", "Unsaved")}</span> : null}
    </summary>
    {opened ? <div className="mt-2 min-w-0 space-y-3 text-sm text-fg">
      {busy ? <p role="status">{bt("샷 구성을 처리하고 있어요.", "Updating your shot plan.")}</p> : null}
      {error ? <p role="alert" className="rounded-xl border border-bad/40 p-3 [overflow-wrap:anywhere]">{error}</p> : null}
      {saved ? <>
        <p className="text-xs leading-5 text-fg-2">{bt("보관함에서 이미지를 골라 장면을 추가하세요. 원본을 지우면 해당 장면에 이미지를 다시 연결해야 해요.", "Choose images from the library. Removing an original requires reconnecting the shot.")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={locked || !canAdd || shots.length >= SHOT_LIMIT} onClick={() => {
            if (!canAdd) return;
            const added = makeImageShot(canAdd);
            edit({ ...draft, shots: [...shots, added] }, added.id);
          }}><Plus aria-hidden="true" size={16} />{bt("선택 이미지로 장면 추가", "Add selected image as a shot")}</button>
          {shots.length > 0 ? <button type="button" className={button} disabled={!playing && (locked || missing)} onClick={() => {
            if (!playing && shots[0]) setFocus(shots[0].id);
            setPlaying(!playing);
          }}>{playing ? bt("미리보기 정지", "Stop preview") : bt("순서대로 미리보기", "Preview sequence")}</button> : null}
        </div>
        {current ? <>
          <div className="grid min-w-0 grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {shots.map((shot, order) => {
              const image = resolveShotImage(shot, images);
              return <button type="button" key={shot.id} aria-pressed={current.id === shot.id}
                className={cn(button, "min-w-0 flex-col gap-1 p-1", shot.id === current.id && "border-accent ring-1 ring-accent")}
                aria-label={bt("장면 " + (order + 1) + " 선택", "Select shot " + (order + 1))}
                disabled={locked} onClick={() => setFocus(shot.id)}>
                {image ? <img src={image.dataUrl} alt="" loading="lazy" className="aspect-video w-full rounded-lg object-contain" /> : <span className="text-xs">{bt("원본 없음", "Missing")}</span>}
                <span className="text-xs tabular-nums">{order + 1} · {shot.seconds}{bt("초", "s")}</span>
              </button>;
            })}
          </div>
          {playing && activeImage ? <figure className="space-y-2">
            <img src={activeImage.dataUrl} alt={bt("장면 미리보기", "Shot preview")} className="aspect-video w-full rounded-lg bg-panel object-contain" />
            <figcaption className="text-sm [overflow-wrap:anywhere]">{index + 1} / {shots.length} · {current.action}</figcaption>
          </figure> : <>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" aria-label={bt("장면 앞으로 이동", "Move shot earlier")} className={button} disabled={locked || index < 1} onClick={() => move(-1)}><ArrowLeft aria-hidden="true" size={16} /></button>
              <button type="button" aria-label={bt("장면 뒤로 이동", "Move shot later")} className={button} disabled={locked || index === shots.length - 1} onClick={() => move(1)}><ArrowRight aria-hidden="true" size={16} /></button>
              <button type="button" aria-label={bt("장면 삭제", "Remove shot")} className={button} disabled={locked} onClick={remove}><Trash2 aria-hidden="true" size={16} /></button>
              <button type="button" className={button} disabled={locked || !canAdd || activeImage === canAdd} onClick={() => {
                if (canAdd) amend({ imageId: canAdd.id, imageCreatedAt: canAdd.createdAt });
              }}>{bt("선택한 이미지 연결", "Link selected image")}</button>
            </div>
            {!activeImage ? <p role="status">{bt("이미지 보관함에서 이 장면에 쓸 원본을 다시 선택해 주세요.", "Link a replacement image from the library.")}</p> : null}
            <label className="block space-y-1" htmlFor={uid + "-action"}><span>{bt("장면 동작", "Shot action")}</span>
              <textarea id={uid + "-action"} className={field} maxLength={800} rows={2} value={current.action} disabled={locked}
                placeholder={bt("문을 열고 옆을 돌아본다", "Opens the door and looks to the side")} onChange={(e) => amend({ action: e.target.value })} />
            </label>
            <label className="block min-w-0 space-y-1" htmlFor={uid + "-camera"}><span>{bt("카메라 움직임", "Camera movement")}</span>
              <select id={uid + "-camera"} className={field} value={current.camera} disabled={locked} onChange={(e) => {
                const chosen = CINEMATIC_CAMERA_MOVES.find((move) => move.id === e.target.value);
                if (chosen) amend({ camera: chosen.id });
              }}>{CINEMATIC_CAMERA_MOVES.map((move) => <option key={move.id} value={move.id}>{bt(move.labelKo, move.directiveEn)}</option>)}</select>
            </label>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="min-w-0 space-y-1" htmlFor={uid + "-intensity"}><span>{bt("동작 강도", "Intensity")} · {current.intensity}%</span>
                <input id={uid + "-intensity"} className="min-h-11 w-full min-w-0 accent-accent" type="range" min={10} max={100} step={5} value={current.intensity} disabled={locked} onChange={(e) => amend({ intensity: Number(e.target.value) })} />
              </label>
              <label className="min-w-0 space-y-1" htmlFor={uid + "-seconds"}><span>{bt("미리보기 시간", "Preview duration")}</span>
                <select id={uid + "-seconds"} className={field} value={current.seconds} disabled={locked} onChange={(e) => amend({ seconds: Number(e.target.value) })}>
                  {Array.from({ length: 15 }, (_, i) => i + 1).map((seconds) => <option key={seconds} value={seconds}>{seconds}{bt("초", "s")}</option>)}
                </select>
              </label>
            </div>
            <label className="block space-y-1" htmlFor={uid + "-continuity"}><span>{bt("공통 연출 지시", "Shared direction")}</span>
              <textarea id={uid + "-continuity"} className={field} maxLength={320} rows={2} disabled={locked} value={draft.continuity}
                placeholder={bt("모든 장면의 시간대와 인물 의상을 유지해 주세요.", "Keep time of day and clothing consistent.")} onChange={(e) => edit({ ...draft, continuity: e.target.value })} />
            </label>
          </>}
        </> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!dirty || locked} onClick={() => void transfer("save")}>{bt("샷 구성 저장", "Save shot plan")}</button>
          {!dirty && saved.revision ? <span role="status" className="self-center text-xs text-fg-2">{bt("저장됨", "Saved")}</span> : null}
          <button type="button" className={button} disabled={locked || !shots.length} onClick={() => {
            try { downloadCreativeFile(new Blob([exportShotPlan(draft)], { type: "application/json" }), "shot-plan.json"); }
            catch (cause) { report(cause); }
          }}>{bt("구성 내보내기", "Export plan")}</button>
          <button type="button" className={button} disabled={locked} onClick={() => input.current?.click()}>{bt("구성 가져오기", "Import plan")}</button>
          <input hidden ref={input} type="file" accept="application/json,.json" onChange={(event) => {
            const file = event.target.files?.[0]; event.currentTarget.value = "";
            if (file && !locked) void transfer("import", file);
          }} />
        </div>
        {current ? <>
          <p className="text-xs leading-5 text-fg-2">{bt("동작을 입력하고 구성을 저장한 뒤 영상 화면으로 보내세요. 영상 길이와 비용은 생성 전에 그곳에서 확인할 수 있어요.", "Enter actions and save the plan before sending it to video. Review duration and cost there before generating.")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={!canSend || !activeImage || !current.action.trim()} onClick={() => send(false)}>{bt("이 장면 영상 준비", "Prepare this shot")}</button>
            {onUseBatch && shots.length >= 2 ? <button type="button" className={button} disabled={!readyForBatch} onClick={() => send(true)}>{bt("전체 영상 준비", "Prepare all shots")}</button> : null}
          </div>
          {onUseBatch && shots.length > 8 ? <p className="text-xs text-fg-2">{bt("전체 영상 준비는 한 번에 최대 8장면까지 지원해요.", "Batch preparation supports up to 8 shots.")}</p> : null}
        </> : null}
      </> : null}
      <button type="button" className={button} disabled={locked} onClick={() => void transfer("load")}>{bt("저장한 구성 다시 열기", "Reload saved plan")}</button>
    </div> : null}
  </details>;
}
