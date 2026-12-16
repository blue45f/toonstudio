import { useEffect, useRef, useState } from "react";

import type { ProjectBrief } from "@toonstudio/contracts/production";

import type { ProductionCommandExecutor } from "./production-command-execution";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface BriefDraft {
  readonly source: ProjectBrief;
  readonly expectedRevision: number;
  readonly genres: string;
  readonly audience: string;
}

function lines(value: string): string[] {
  return [...new Set(value.split(/\r?\n/u).map((entry) => entry.trim()).filter(Boolean))];
}

export function ProductionBriefAudienceSettings({
  brief, projectId, revision, execute, canEdit,
}: {
  readonly brief: ProjectBrief;
  readonly projectId: string;
  readonly revision: number;
  readonly execute: ProductionCommandExecutor;
  readonly canEdit: boolean;
}) {
  const bt = useBilingual("ProductionBriefAudienceSettings");
  const [draft, setDraft] = useState<BriefDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false);
  const epoch = useRef(0);
  useEffect(() => {
    epoch.current += 1;
    setDraft(null);
    setError(null);
    setSaving(false);
    savingNow.current = false;
    return () => { epoch.current += 1; };
  }, [projectId, canEdit]);

  const terminal = brief.status === "archived" || brief.status === "superseded";
  const editable = canEdit && !terminal && brief.projectId === projectId;
  const stale = draft !== null && (draft.source.id !== brief.id || draft.source.revision !== brief.revision);
  const genres = draft ? lines(draft.genres) : brief.genreKeys;
  const audience = draft ? lines(draft.audience) : brief.audience;
  const dirty = draft !== null && (
    JSON.stringify(genres) !== JSON.stringify(draft.source.genreKeys)
    || JSON.stringify(audience) !== JSON.stringify(draft.source.audience)
  );

  const edit = () => {
    if (!editable || savingNow.current) return;
    setDraft({ source: brief, expectedRevision: revision, genres: brief.genreKeys.join("\n"), audience: brief.audience.join("\n") });
    setError(null);
  };
  const save = async () => {
    if (!editable || !draft || stale || !dirty || savingNow.current) return;
    if (genres.length > 100 || audience.length > 100 || genres.some((entry) => entry.length > 120) || audience.some((entry) => entry.length > 240)) {
      setError(bt("각 목록은 100개까지, 장르는 항목당 120자, 대상 독자는 240자까지 입력해 주세요.", "Use up to 100 items per list, 120 characters per genre and 240 per audience item."));
      return;
    }
    if (draft.source.revision >= 2_147_483_647) {
      setError(bt("기획서 버전 한도에 도달했어요.", "The brief has reached its revision limit."));
      return;
    }
    const source = draft.source;
    const fork = source.status === "approved" || source.status === "locked";
    const value: ProjectBrief = {
      ...source,
      id: fork ? `brief-${crypto.randomUUID()}` : source.id,
      revision: source.revision + 1,
      status: fork ? "draft" : source.status,
      genreKeys: genres,
      audience,
      approvedByAssignmentIds: fork ? [] : source.approvedByAssignmentIds,
      createdAt: new Date().toISOString(),
    };
    const operation = ++epoch.current;
    savingNow.current = true;
    setSaving(true);
    setError(null);
    try {
      await execute(
        { type: "upsert-planning-record", record: { kind: "project-brief", value } },
        fork
          ? bt("장르와 대상 독자를 새 기획 초안에 저장했어요.", "Saved genres and audience in a new brief draft.")
          : bt("장르와 대상 독자를 저장했어요.", "Genres and audience saved."),
        { expectedRevision: draft.expectedRevision },
      );
      if (operation === epoch.current) setDraft(null);
    } catch {
      if (operation === epoch.current) setError(bt("저장하지 못했어요. 프로젝트의 최신 상태를 확인하고 다시 시도해 주세요.", "Could not save. Check the latest project state and try again."));
    } finally {
      if (operation === epoch.current) { savingNow.current = false; setSaving(false); }
    }
  };

  return (
    <div className="rounded-xl border border-line bg-panel p-3" aria-busy={saving}>
      <p className="text-xs font-bold text-fg">{bt("독자·장르", "Audience and genres")}</p>
      {draft && editable ? (
        <div className="mt-2 space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-fg-2">{bt("장르", "Genres")}</span>
            <textarea rows={3} maxLength={12_099} value={draft.genres} disabled={saving || stale}
              className="w-full rounded-lg border border-line bg-card p-2 text-sm text-fg"
              onChange={(event) => { setDraft({ ...draft, genres: event.target.value }); setError(null); }} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-fg-2">{bt("대상 독자", "Target audience")}</span>
            <textarea rows={3} maxLength={24_099} value={draft.audience} disabled={saving || stale}
              className="w-full rounded-lg border border-line bg-card p-2 text-sm text-fg"
              onChange={(event) => { setDraft({ ...draft, audience: event.target.value }); setError(null); }} />
          </label>
          <p className="text-xs leading-5 text-fg-3">{bt("항목마다 줄을 바꿔 입력하세요. 승인·잠금된 개요를 바꾸면 기존 버전은 유지하고 새 초안을 만들어요.", "Enter one item per line. Editing an approved or locked brief keeps that version and creates a new draft.")}</p>
          {stale ? <p role="alert" className="text-xs text-bad">{bt("기획서가 변경됐어요. 최신 내용으로 다시 편집해 주세요.", "The brief changed. Start editing again from the latest version.")}</p> : null}
          {error ? <p role="alert" className="text-xs text-bad">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}
              disabled={!dirty || saving || stale} onClick={() => void save()}>{bt("장르·독자 저장", "Save genres and audience")}</button>
            {stale ? <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              disabled={saving} onClick={edit}>{bt("최신 내용으로 편집", "Edit latest version")}</button> : null}
            <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              disabled={saving} onClick={() => { setDraft(null); setError(null); }}>{bt("취소", "Cancel")}</button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 text-xs leading-5 text-fg-2">{[...brief.audience, ...brief.genreKeys].join(" · ") || bt("아직 입력하지 않았어요.", "Not set yet.")}</p>
          {editable ? <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "mt-2 min-h-11" })}
            onClick={edit}>{bt("장르·독자 편집", "Edit genres and audience")}</button> : null}
        </>
      )}
    </div>
  );
}
