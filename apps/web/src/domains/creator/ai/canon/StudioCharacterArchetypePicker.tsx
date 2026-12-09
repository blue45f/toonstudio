import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CanonWritingGuide } from "@toonstudio/contracts/studio-character-canon";

import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { filterCharacterArchetypes, parseCharacterArchetypes } from "./studio-character-archetype";
import { StudioCharacterWritingGuide } from "./StudioCharacterWritingGuide";

interface AuthScope { readonly userId: string | null; readonly generation: number; readonly token: string | null }
interface PickerState {
  readonly scope: AuthScope;
  readonly status: "loading" | "ready" | "error";
  readonly items: readonly CanonWritingGuide[];
  readonly query: string;
  readonly selectedId: string;
}
const initial = (scope: AuthScope): PickerState => ({ scope, status: "loading", items: [], query: "", selectedId: "" });
const isCurrent = (scope: AuthScope) => {
  const current = useApp.getState();
  return current.userId === scope.userId && current.authGeneration === scope.generation && current.sessionToken === scope.token;
};
const fieldClass = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold text-fg hover:bg-raised disabled:opacity-50";

export function StudioCharacterArchetypePicker({ onChoose, onCancel }: {
  readonly onChoose: (guide: CanonWritingGuide) => void;
  readonly onCancel: () => void;
}) {
  const bt = useBilingual("canon.archetype");
  const userId = useApp((state) => state.userId);
  const generation = useApp((state) => state.authGeneration);
  const token = useApp((state) => state.sessionToken);
  const scope = useMemo(() => ({ userId, generation, token }), [userId, generation, token]);
  const [view, setView] = useState(() => initial(scope));
  const [attempt, setAttempt] = useState(0);
  const choosing = useRef(false);
  const searchId = useId();
  const selectId = useId();
  const state = view.scope === scope ? view : initial(scope);

  useEffect(() => {
    const controller = new AbortController();
    choosing.current = false;
    setView(initial(scope));
    void (async () => {
      try {
        const { getStudioAiStarterPackCatalog } = await import("../studio-ai-starter-pack-catalog");
        if (controller.signal.aborted || !isCurrent(scope)) return;
        const items = parseCharacterArchetypes(await getStudioAiStarterPackCatalog().loadCharacterArchetypes({ signal: controller.signal }));
        if (controller.signal.aborted || !isCurrent(scope)) return;
        setView({ ...initial(scope), status: "ready", items });
      } catch {
        if (!controller.signal.aborted && isCurrent(scope)) setView({ ...initial(scope), status: "error" });
      }
    })();
    return () => controller.abort();
  }, [scope, attempt]);

  const filtered = filterCharacterArchetypes(state.items, state.query);
  const selected = state.items.find((item) => item.sourceId === state.selectedId);
  const choose = () => {
    if (!selected || choosing.current || !isCurrent(scope)) return;
    choosing.current = true;
    onChoose(selected);
  };

  return (
    <div className="min-w-0 space-y-4 [word-break:keep-all]">
      <div className="space-y-1">
        <h3 className="text-base font-bold text-fg">{bt("캐릭터 유형에서 시작", "Start from a character archetype")}</h3>
        <p className="text-sm leading-relaxed text-fg-2">{bt(
          "유형의 말투와 연출을 확인하고 새 캐릭터 초안으로 가져오세요. 등록 전까지 자료실은 바뀌지 않아요.",
          "Preview an archetype’s speech and direction, then start a new character draft. Your library stays unchanged until you register it.",
        )}</p>
      </div>
      {state.status === "loading" ? <p role="status" className="text-sm text-fg-2">{bt("캐릭터 유형을 불러오는 중이에요.", "Loading character archetypes…")}</p> : null}
      {state.status === "error" ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-fg">{bt("유형 목록을 불러오거나 확인하지 못했어요. 입력한 캐릭터와 저장된 자료는 그대로예요.", "Could not load or validate the archetypes. Your character drafts and saved library are unchanged.")}</p>
          <button type="button" className={buttonClass} onClick={() => setAttempt((value) => value + 1)}>{bt("다시 불러오기", "Retry loading")}</button>
        </div>
      ) : null}
      {state.status === "ready" ? (
        <>
          <label htmlFor={searchId} className="block space-y-1 text-sm font-semibold text-fg">
            <span>{bt("유형·말투 검색", "Search archetypes and speech")}</span>
            <input id={searchId} type="search" className={fieldClass} value={state.query} onChange={(event) => setView({ ...state, query: event.target.value })} />
          </label>
          <label htmlFor={selectId} className="block space-y-1 text-sm font-semibold text-fg">
            <span>{bt("캐릭터 유형 선택", "Choose an archetype")}</span>
            <select id={selectId} className={fieldClass} value={filtered.some((item) => item.sourceId === state.selectedId) ? state.selectedId : ""} onChange={(event) => setView({ ...state, selectedId: event.target.value })}>
              <option value="">{bt("유형을 선택해 주세요", "Select an archetype")}</option>
              {filtered.map((guide) => <option key={guide.sourceId} value={guide.sourceId}>{guide.label}</option>)}
            </select>
          </label>
          <p role="status" className="text-xs text-fg-2">{bt("유형 목록", "Archetypes")}: {filtered.length} / {state.items.length}</p>
          {filtered.length === 0 ? <p className="text-sm text-fg-2">{state.items.length === 0 ? bt("아직 사용할 수 있는 유형이 없어요.", "No archetypes are available yet.") : bt("검색 결과가 없어요. 다른 이름이나 말투로 검색해 주세요.", "No matches. Try another name or speech pattern.")}</p> : null}
          {selected ? <StudioCharacterWritingGuide guide={selected} /> : null}
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 min-w-11 flex-1 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-on-accent hover:bg-accent/90 disabled:opacity-50" disabled={!selected || state.status !== "ready"} onClick={choose}>{bt("이 유형으로 새 캐릭터 작성", "Start a new character with this archetype")}</button>
        <button type="button" className={buttonClass} onClick={onCancel}>{bt("취소", "Cancel")}</button>
      </div>
    </div>
  );
}
