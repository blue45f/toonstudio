import { useEffect, useId, useState } from "react";
import { translateBilingualPair, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { loadPlotrDocument, STUDIO_PLOTR_UPDATED_EVENT } from "../planning/story-beats/story-beat-device-store";
import { readStudioProjectLibrary } from "../project/project-library-reader";
import { generatedVideoStorySources, type GeneratedVideoStorySource } from "./generated-video-batch";
import { GENERATED_VIDEO_BATCH_LIMIT } from "./generated-video-provider";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
interface SourceState { readonly key: string; readonly title: string; readonly sources: readonly GeneratedVideoStorySource[]; readonly error: string; readonly loading: boolean }

export function GeneratedVideoStorySources({ ownerId, projectId, disabled, onSelection, onProjectChange }: {
  readonly ownerId: string; readonly projectId: string; readonly disabled: boolean;
  readonly onSelection: (sources: readonly GeneratedVideoStorySource[]) => void;
  readonly onProjectChange?: (projectId: string) => void;
}) {
  const t = useBilingual("studio.generative.videoStorySources"); const id = useId(); const scope = JSON.stringify([ownerId, projectId]);
  const [attempt, setAttempt] = useState(0); const [selected, setSelected] = useState<readonly string[]>([]);
  const [state, setState] = useState<SourceState>({ key: scope, title: "", sources: [], error: "", loading: true });
  const [projects, setProjects] = useState<readonly { id: string; title: string }[]>([]);
  useEffect(() => {
    let current = true;
    setState({ key: scope, title: "", sources: [], error: "", loading: true }); setSelected([]); onSelection([]);
    try { setProjects(readStudioProjectLibrary(window.localStorage).projects.filter((project) => project.status !== "trashed")); }
    catch { setProjects([]); }
    void loadPlotrDocument(projectId).then((document) => {
      if (!current) return;
      setState({ key: scope, title: document.title, sources: generatedVideoStorySources(document), error: "", loading: false });
    }).catch((cause: unknown) => {
      if (current) setState({ key: scope, title: "", sources: [], error: cause instanceof Error ? cause.message : translateBilingualPair("studio.generative.videoStorySources", "작품 원고를 읽지 못했어요.", "Could not read this project's storyboard."), loading: false });
    });
    const changed = (event: Event) => {
      if (event instanceof CustomEvent && event.detail && typeof event.detail === "object" && "projectId" in event.detail && event.detail.projectId === projectId) {
        onSelection([]); setSelected([]); setAttempt((value) => value + 1);
      }
    };
    window.addEventListener(STUDIO_PLOTR_UPDATED_EVENT, changed);
    return () => { current = false; window.removeEventListener(STUDIO_PLOTR_UPDATED_EVENT, changed); };
  }, [scope, projectId, attempt, onSelection]);
  const current = state.key === scope ? state : { ...state, title: "", sources: [], error: "", loading: true };
  const toggle = (source: GeneratedVideoStorySource) => {
    const next = selected.includes(source.selectionKey) ? selected.filter((key) => key !== source.selectionKey) : [...selected, source.selectionKey];
    if (next.length > GENERATED_VIDEO_BATCH_LIMIT) return;
    setSelected(next); onSelection(current.sources.filter((item) => next.includes(item.selectionKey)));
  };
  return <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-2xl border border-line p-3" data-testid="generated-video-story-sources">
    <legend className="px-1 text-base font-semibold">{t("원고의 여러 컷 선택", "Select storyboard cuts")}</legend>
    {onProjectChange && <label htmlFor={`${id}-project`} className="block min-w-0 space-y-1 text-sm"><span>{t("기기에 저장된 작품", "Projects saved on this device")}</span><select id={`${id}-project`} className={FIELD} value={projectId} onChange={(event) => { onSelection([]); onProjectChange(event.target.value); }}>
      {!projects.some((project) => project.id === projectId) && <option value={projectId}>{current.title || t("현재 작품", "Current project")} · {projectId}</option>}
      {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
    </select></label>}
    <p className="text-sm leading-6 text-fg-2">{t("현재 작품의 생성 이미지 원본만 사용합니다. 최대8컷을 원고 순서로 고르고, 컷 연출문에 아래 공통 지시를 더합니다. 선택한 원본·설정은 보관되며 원고가 나중에 바뀌어도 이미 접수한 입력은 바꾸지 않습니다.", "Use generated originals from the current project. Select up to 8 cuts in storyboard order; the shared instruction below is added to each cut's direction. Captured originals and settings are preserved, even if the storyboard changes later.")}</p>
    {current.loading && <p role="status" className="text-sm">{t("작품의 생성 원본을 읽고 있어요.", "Reading generated originals.")}</p>}
    {current.error && <p role="alert" className="break-words text-sm">{current.error}</p>}
    {!current.loading && !current.error && !current.sources.length && <p className="text-sm text-fg-2">{t("이 작품에 생성한 컷 이미지가 없어요. 콘티에서 이미지를 생성·저장한 다음 다시 읽어 주세요.", "This project has no generated cut images. Generate and save them in the storyboard, then reload.")}</p>}
    <button type="button" className={BUTTON} disabled={disabled || current.loading} onClick={() => { onSelection([]); setAttempt((value) => value + 1); }}>{t("원고 다시 읽기", "Reload storyboard")}</button>
    <ul className="grid min-w-0 gap-3 sm:grid-cols-2">{current.sources.map((source) => {
      const checked = selected.includes(source.selectionKey); const limit = !checked && selected.length >= GENERATED_VIDEO_BATCH_LIMIT;
      return <li key={source.selectionKey} className="min-w-0 rounded-xl border border-line bg-card p-3">
        <label className="flex min-h-11 min-w-0 cursor-pointer items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={checked} disabled={disabled || limit || Boolean(source.unavailable)} onChange={() => toggle(source)} />
          <span className="min-w-0 flex-1 space-y-2"><span className="block break-words font-semibold">{source.label}</span>
            {!source.unavailable && <img src={source.image} alt={t("선택할 컷 원본", "Original cut to select")} className="h-28 w-full rounded-lg object-contain" loading="lazy" />}
            {source.unavailable && <span className="block break-words text-fg-2">{source.unavailable}</span>}
          </span>
        </label>
      </li>;
    })}</ul>
    <p role="status" className="text-sm text-fg-2">{t(`선택 ${selected.length} / ${GENERATED_VIDEO_BATCH_LIMIT}컷`, `Selected ${selected.length} / ${GENERATED_VIDEO_BATCH_LIMIT} cuts`)}</p>
  </fieldset>;
}
