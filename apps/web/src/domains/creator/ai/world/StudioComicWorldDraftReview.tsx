import { useContext, useRef, useState } from "react";
import type { StudioComicWorldPlace } from "@toonstudio/contracts/studio-comic-world";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { useStudioComicWorldLibrary, type StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";
import { StudioComicWorldPlaceEditor } from "./StudioComicWorldPlaceEditor";
import { createStudioComicWorldDraft, studioComicWorldDraftContent, type StudioComicWorldDraftSource } from "./studio-comic-world-draft";
import { StudioComicWorldLibraryContext } from "./studio-comic-world-library-context";

interface Props {
  readonly source: StudioComicWorldDraftSource;
  readonly authScope: ReturnType<typeof captureStudioComicAuthScope>;
  readonly disabled?: boolean;
  readonly isCurrent: () => boolean;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

export function StudioComicWorldDraftReview(props: Props) {
  const shared = useContext(StudioComicWorldLibraryContext);
  return shared ? <StudioComicWorldDraftReviewContent {...props} library={shared} /> : <IndependentWorldDraftReview {...props} />;
}

function IndependentWorldDraftReview(props: Props) {
  const library = useStudioComicWorldLibrary();
  return <StudioComicWorldDraftReviewContent {...props} library={library} />;
}

/** 별도 저장 실패도 같은 초안 ID로 재시도하여 사본이 중복으로 생기지 않게 한다. */
export function StudioComicWorldDraftReviewContent({ source, authScope, disabled, isCurrent, onClose, onSaved, library }: Props & {
  readonly library: StudioComicWorldLibraryController;
}) {
  const bt = useBilingual("StudioComicWorldDraftReview");
  const [place] = useState(() => createStudioComicWorldDraft(source));
  const latest = useRef({ library, isCurrent, disabled }); latest.current = { library, isCurrent, disabled };
  const submitted = useRef<StudioComicWorldPlace | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const blocked = disabled || !library.state.ready || library.state.status === "loading" || library.state.status === "saving" || Boolean(library.state.conflict || library.state.deviceConflict);
  async function save(next: StudioComicWorldPlace) {
    const current = latest.current;
    if (current.disabled || !current.isCurrent() || !studioComicAuthScopeIsCurrent(authScope) || current.library.state.ownerId !== authScope.userId) {
      throw new Error(bt("계정이나 가져온 결과가 바뀌었어요. 현재 결과에서 다시 검토해 주세요.", "The account or source result changed. Review the current result again."));
    }
    if (!current.library.state.ready || current.library.state.conflict || current.library.state.deviceConflict) throw new Error(bt("자료실 저장 상태를 먼저 확인해 주세요. 입력은 유지했어요.", "Check the library save state first. Your input is preserved."));
    const existing = current.library.state.document.places.find(item => item.id === next.id);
    if (existing && (!submitted.current || studioComicWorldDraftContent(existing) !== studioComicWorldDraftContent(submitted.current))) {
      throw new Error(bt("이 장소가 다른 화면에서 바뀌었어요. 자료실을 확인해 주세요.", "This place changed in another view. Check the library."));
    }
    const saved = { ...next, ...(existing ? { instanceId: existing.instanceId, revision: existing.revision + 1, createdAt: existing.createdAt } : {}), updatedAt: new Date().toISOString() };
    submitted.current = saved;
    await current.library.saveDocument({ ...current.library.state.document,
      places: existing ? current.library.state.document.places.map(item => item.id === saved.id ? saved : item) : [...current.library.state.document.places, saved] }, current.library.state.localRevision);
    if (authScope.userId !== null) await current.library.sync();
    if (studioComicAuthScopeIsCurrent(authScope) && latest.current.isCurrent()) onSaved();
  }
  return <section aria-label={bt("가져온 장소 초안 검토", "Review imported place draft")} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3">
    <h3 className="text-sm font-bold">{bt("장소 초안 검토", "Review place draft")}</h3>
    <p className="text-sm text-fg-2">{bt("원본 그림과 원고를 보존하고 새 장소 사본을 만들어요. 이름·공간 배치·참조 사용 권한을 확인한 뒤 저장하세요. 이 동작은 AI를 다시 호출하지 않아요.", "Create a new place copy while keeping the original artwork and script. Review its name, layout and reference permissions before saving. This does not call AI again.")}</p>
    <details><summary className="min-h-11 cursor-pointer py-3 text-sm">{bt("가져온 원문 확인", "Review the source text")}</summary>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-sm">{source.originalText ?? source.description}</pre></details>
    {!library.state.ready && <p role="status" className="text-sm">{bt("장소 자료실을 불러오는 중…", "Loading the place library…")}</p>}
    {(library.state.error || library.state.localError || library.state.conflict || library.state.deviceConflict) && <div className="space-y-2">
      <p role="alert" className="text-sm text-warn">{library.state.error ?? bt("자료실의 저장본을 확인해야 해요. 코믹 대본의 장소 자료실에서 저장 충돌을 해결할 수 있어요.", "The library needs review. Resolve saved-version conflicts in the comic's place library.")}</p>
      <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm" onClick={() => {
        if (!studioComicAuthScopeIsCurrent(authScope)) return;
        void library.retry().catch(cause => setRetryError(cause instanceof Error ? cause.message : bt("다시 불러오지 못했어요.", "Could not reload.")));
      }}>{bt("자료실 다시 불러오기", "Reload library")}</button>
    </div>}
    {retryError && <p role="alert" className="text-sm text-warn">{retryError}</p>}
    <StudioComicWorldPlaceEditor place={place} disabled={blocked} onSave={save} onClose={onClose} />
  </section>;
}
