import { useEffect, useMemo, useRef, useState } from "react";

import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { listStudioComicWorldProjects, readStudioComicWorldProjectSource,
  type StudioComicWorldProjectChoice, type StudioComicWorldProjectSource } from "./studio-comic-world-project-source";

interface Props {
  readonly disabled?: boolean;
  readonly onChoose: (source: StudioComicWorldProjectSource) => void;
}
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function StudioComicWorldProjectPicker(props: Props) {
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const identity = useMemo(() => ({ userId, authGeneration, sessionToken, key: createSecureRandomUuid() }), [userId, authGeneration, sessionToken]);
  return <ProjectPickerContent key={identity.key} {...props} />;
}

function ProjectPickerContent({ disabled, onChoose }: Props) {
  const bt = useBilingual("StudioComicWorldProjectPicker");
  const [projects, setProjects] = useState<readonly StudioComicWorldProjectChoice[] | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  async function run(action: (current: () => boolean) => Promise<void>) {
    if (disabled || pending.current) return;
    const scope = captureStudioComicAuthScope();
    const current = () => mounted.current && studioComicAuthScopeIsCurrent(scope);
    pending.current = true; setBusy(true); setError(null);
    try { await action(current); }
    catch (cause) { if (current()) setError(cause instanceof Error ? cause.message : bt("기획 프로젝트를 읽지 못했어요. 다시 시도해 주세요.", "Could not read the planning project. Please retry.")); }
    finally { pending.current = false; if (current()) setBusy(false); }
  }

  const load = () => run(async current => {
    const next = await listStudioComicWorldProjects(window.localStorage);
    if (!current()) return;
    setProjects(next); setSelected(value => next.some(project => project.id === value) ? value : "");
  });
  const preview = () => run(async current => {
    const next = await readStudioComicWorldProjectSource(window.localStorage, selected);
    if (current()) onChoose(next);
  });

  return <div className="space-y-2 [word-break:keep-all]">
    <button type="button" className={BUTTON} disabled={disabled || busy} onClick={() => void load()}>
      {projects === null ? bt("이 기기의 기획 프로젝트에서 가져오기", "Import from a planning project on this device") : bt("프로젝트 목록 다시 불러오기", "Reload the project list")}
    </button>
    {projects && <>
      <p className="text-xs text-fg-2">{bt("이 기기에 저장된 프로젝트예요. 세계관을 미리 보고 고른 항목만 현재 자료실에 복사해요.", "These projects are stored on this device. Preview a world's details and copy only the items you choose to the current library.")}</p>
      {projects.length === 0 ? <p className="text-sm text-fg-2">{bt("이 기기에 가져올 기획 프로젝트가 없어요. 프로젝트에서 장소와 규칙을 저장한 뒤 다시 불러와 주세요.", "No planning projects are available on this device. Save places and rules in a project, then reload.")}</p> : <>
        <label className="block text-sm">{bt("기획 프로젝트 선택", "Choose a planning project")}
          <select className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2" value={selected} disabled={disabled || busy} onChange={event => setSelected(event.target.value)}>
            <option value="">{bt("프로젝트를 선택해 주세요", "Select a project")}</option>
            {projects.map(project => <option key={project.id} value={project.id}>{project.title}{project.status === "archived" ? ` · ${bt("보관됨", "Archived")}` : ""}</option>)}
          </select>
        </label>
        <button type="button" className={BUTTON} disabled={disabled || busy || !selected} onClick={() => void preview()}>{bt("선택한 프로젝트의 세계관 미리보기", "Preview the selected project's world")}</button>
      </>}
    </>}
    {busy && <p role="status" className="text-sm text-fg-2">{bt("기획 프로젝트 확인 중…", "Checking the planning project…")}</p>}
    {error && <p role="alert" className="break-words text-sm text-bad">{error}</p>}
  </div>;
}
