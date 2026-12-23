import { BookOpen, Globe, History, Link2, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { WorldviewHierarchyDiagram } from "./ProductionVisualCharts";
import { WORLDVIEW_PERMISSION_LABELS, type OrgWorldviewDetail, type WorldviewPermission } from "@toonstudio/contracts/org-worldview";
import {
  SHARED_LIBRARY_SCOPE_LABELS,
  type SharedLibraryItem,
  type SharedLibraryItemKind,
  type SharedLibraryScope,
} from "@toonstudio/contracts/production-shared-library";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import type { TeamWorkspaceSummary } from "@toonstudio/contracts/production-workspace";
import { formatI18nTemplate, getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  commandOrgWorldview, commandSharedLibrary, createOrgWorldview,
  createSharedLibraryPlacement, getOrgWorldview, listOrgWorldviews, listSharedLibrary,
  type OrgWorldviewListItem,
} from "./org-worldview-api";
import { listProductionProjects, type ProductionProjectSummary } from "./production-dashboard-api";
import { listTeamWorkspaces } from "./team-workspace-api";
import {
  ORG_WORLDVIEW_CHANGE_ACTION_LABELS, canApproveWorldview, canEditWorldview,
  changesSinceLink, groupChangesByDay, worldviewPermissionForOrgRole,
} from "./org-worldview-model";
import { getApiErrorMessage } from "@/platform/api";

const PERMISSIONS: readonly WorldviewPermission[] = ["read", "edit", "approve"];
const inputClass = "min-h-10 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-10 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-on-accent disabled:opacity-50";
const outlineButtonClass = "min-h-10 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(getCurrentUiLocale(), { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function PermissionBadge({ permission }: { permission: WorldviewPermission }) {
  const bt = useBilingual("OrgWorldviewPanel");
  return (
    <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-bold">
      {bt(WORLDVIEW_PERMISSION_LABELS[permission].ko, WORLDVIEW_PERMISSION_LABELS[permission].en)}
    </span>
  );
}

export function OrgWorldviewPanel({ organizationId, myRole }: { organizationId: string; myRole: OrganizationRole }) {
  const bt = useBilingual("OrgWorldviewPanel");
  const myOrgPermission = worldviewPermissionForOrgRole(myRole);
  const [worldviews, setWorldviews] = useState<readonly OrgWorldviewListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrgWorldviewDetail | null>(null);
  const [sharedItems, setSharedItems] = useState<readonly SharedLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sourceError, setSourceError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [newTitle, setNewTitle] = useState("");
  const [newSummary, setNewSummary] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [charName, setCharName] = useState("");
  const [charRole, setCharRole] = useState("");
  const [charFaction, setCharFaction] = useState("");
  const [charDescription, setCharDescription] = useState("");
  const [linkWorkId, setLinkWorkId] = useState("");
  const [linkManualMode, setLinkManualMode] = useState(false);
  const [linkPermission, setLinkPermission] = useState<WorldviewPermission>("read");
  const [availableProjects, setAvailableProjects] = useState<readonly ProductionProjectSummary[]>([]);
  const [availableWorkspaces, setAvailableWorkspaces] = useState<readonly TeamWorkspaceSummary[]>([]);
  const [assetTitle, setAssetTitle] = useState("");
  const [assetKind, setAssetKind] = useState<SharedLibraryItemKind>("asset");
  const [assetScope, setAssetScope] = useState<"organization" | "team" | "work">("organization");
  const [assetWorkspaceId, setAssetWorkspaceId] = useState("");
  const [assetWorkId, setAssetWorkId] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    listOrgWorldviews(organizationId).then((result) => {
      if (!active) return;
      setWorldviews(result.worldviews);
    }).catch(async (caught: unknown) => {
      if (!active) return;
      setError(await getApiErrorMessage(caught, "세계관 목록을 불러오지 못했어요."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [organizationId, refresh]);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      Promise.resolve().then(() => listProductionProjects()),
      Promise.resolve().then(() => listTeamWorkspaces()),
    ]).then(([projectsResult, workspacesResult]) => {
      if (cancelled) return;
      if (projectsResult.status === "fulfilled" && projectsResult.value?.projects) {
        setAvailableProjects(projectsResult.value.projects);
        setAssetWorkId((prev) => prev || projectsResult.value?.projects[0]?.workId || "");
      }
      if (workspacesResult.status === "fulfilled" && workspacesResult.value?.workspaces) {
        setAvailableWorkspaces(workspacesResult.value.workspaces);
        setAssetWorkspaceId((prev) => prev || workspacesResult.value?.workspaces[0]?.id || "");
      }
      // 선택지가 비어 보이는 이유가 "없음"인지 "못 불러옴"인지 구분한다.
      setSourceError(projectsResult.status === "rejected" || workspacesResult.status === "rejected"
        ? bt("연결할 작품·팀 목록을 일부 불러오지 못했어요. 선택지가 비어 보여도 실제로는 있을 수 있어요. 다시 시도해 주세요.", "Some project/team lists could not be loaded, so empty choices may not mean none exist. Try again.")
        : "");
    });
    return () => { cancelled = true; };
  }, [organizationId, refresh, bt]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let active = true;
    getOrgWorldview(organizationId, selectedId).then((result) => {
      if (!active) return;
      setDetail(result);
      setEditTitle(result.worldview.title);
      setEditSummary(result.worldview.summary);
    }).catch(async (caught: unknown) => {
      if (!active) return;
      setError(await getApiErrorMessage(caught, "세계관을 불러오지 못했어요."));
    });
    return () => { active = false; };
  }, [organizationId, selectedId, refresh]);
  useEffect(() => {
    let cancelled = false;
    listSharedLibrary({}).then((result) => {
      if (cancelled) return;
      setSharedItems(result.items.filter((item) =>
        (item.placement.scope === "organization" && item.placement.organizationId === organizationId)
        || item.placement.scope === "team"
        || item.placement.scope === "work"
      ));
    }).catch(() => { if (!cancelled) setSourceError(bt("공유 소재 목록을 불러오지 못했어요. 소재가 없어서가 아닐 수 있어요. 다시 시도해 주세요.", "The shared library could not be loaded; that may not mean it is empty. Try again.")); });
    return () => { cancelled = true; };
  }, [organizationId, refresh, bt]);

  async function runMutation(task: () => Promise<unknown>, doneMessage: string, reset?: () => void): Promise<void> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
      setNotice(doneMessage);
      reset?.();
      setRefresh((value) => value + 1);
    } catch (caught) {
      setError(await getApiErrorMessage(caught, "저장하지 못했어요. 다시 시도해 주세요."));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-sm text-fg-2">{bt("세계관을 불러오는 중이에요…", "Loading worldviews…")}</p>;

  return (
    <div className="space-y-5">
      {error && (
        <div role="alert" className="rounded-xl border border-bad p-4 text-sm">
          {error}
          <button type="button" className="ml-3 underline" onClick={() => setRefresh((value) => value + 1)}>{bt("다시 시도", "Retry")}</button>
        </div>
      )}
      {sourceError && (
        <div role="alert" className="rounded-xl border border-bad p-4 text-sm">
          {sourceError}
          <button type="button" className="ml-3 underline" onClick={() => setRefresh((value) => value + 1)}>{bt("다시 시도", "Retry")}</button>
        </div>
      )}
      {notice && <p role="status" className="text-sm text-fg-2">{notice}</p>}

      {!selectedId && (
        <>
          <WorldviewHierarchyDiagram worldviewCount={worldviews.length} sharedItemCount={sharedItems.length} linkedWorkCount={0} />
          <p className="text-sm leading-6 text-fg-2">
            {bt("세계관과 캐릭터 시트를 조직 소유로 서버에 두고, 작품마다 읽기·편집·승인 권한을 따로 정해요. 설정이 바뀌면 연결된 작품에 변경 내역으로 알려요.",
              "Keep worldviews and character sheets owned by the organization on the server, with per-work read, edit, and approve permissions. Changes are announced to linked works as a change feed.")}
          </p>
          {canEditWorldview(myOrgPermission) && (
            <form
              className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[1fr_2fr_auto]"
              onSubmit={(event) => {
                event.preventDefault();
                if (!newTitle.trim()) return;
                void runMutation(
                  () => createOrgWorldview(organizationId, { title: newTitle.trim(), summary: newSummary.trim() }),
                  bt("세계관을 만들었어요.", "Worldview created."),
                  () => { setNewTitle(""); setNewSummary(""); },
                );
              }}
            >
              <label className="flex flex-col gap-1 text-sm font-semibold">{bt("세계관 이름", "Worldview name")}
                <input required maxLength={60} className={inputClass} value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder={bt("예: 본편 세계관", "e.g. Main worldview")} /></label>
              <label className="flex flex-col gap-1 text-sm font-semibold">{bt("한 줄 설명", "Summary")}
                <input maxLength={1000} className={inputClass} value={newSummary} onChange={(event) => setNewSummary(event.target.value)} placeholder={bt("어떤 세계관인지 짧게 적어 주세요.", "A short line about this worldview.")} /></label>
              <button type="submit" disabled={busy || !newTitle.trim()} className={`${buttonClass} self-end`}>{bt("세계관 만들기", "Create worldview")}</button>
            </form>
          )}
          {worldviews.length === 0 ? (
            <p className="text-sm leading-6 text-fg-2">{bt("아직 조직 세계관이 없어요. 위에서 첫 세계관을 만들어 보세요.", "No organization worldviews yet. Create the first one above.")}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {worldviews.map((worldview) => (
                <li key={worldview.id} className="rounded-xl border border-line p-4">
                  <div className="flex flex-wrap items-start gap-2">
                    <strong className="mr-auto text-base">{worldview.title}</strong>
                    <PermissionBadge permission={worldview.myPermission} />
                  </div>
                  {worldview.summary && <p className="mt-2 text-sm leading-6 text-fg-2">{worldview.summary}</p>}
                  <p className="mt-2 text-xs text-fg-3">{formatI18nTemplate(bt("리비전 {v0}", "Revision {v0}"), { v0: worldview.revision })}</p>
                  <button type="button" className={`${outlineButtonClass} mt-3`} onClick={() => setSelectedId(worldview.id)}>{bt("세계관 열기", "Open worldview")}</button>
                </li>
              ))}
            </ul>
          )}
          <section aria-labelledby="org-shared-assets-title" className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="org-shared-assets-title" className="inline-flex items-center gap-1.5 text-base font-bold"><BookOpen className="size-4 text-cool" aria-hidden="true" />{bt("조직·팀·작품 공유 라이브러리", "Org, team & work shared library")}</h3>
              <span className="text-xs text-fg-3">{bt("조직(회사) · 팀(스튜디오) · 작품별 에셋/브러시/템플릿 관리", "Shared assets, brushes & templates")}</span>
            </div>
            {sharedItems.length === 0 ? (
              <p className="mt-2 text-sm leading-6 text-fg-2">{bt("아직 조직·팀에 공유된 소재가 없어요. 조직 소유 소재와 브러시는 연결된 모든 팀과 회차 작업실에 바로 나타나요.", "No assets shared yet. Organization-owned assets and brushes sync across linked teams and episodes.")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {sharedItems.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/60 px-3 py-2 text-sm">
                    <strong className="mr-auto">{item.title}</strong>
                    <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs">{SHARED_LIBRARY_SCOPE_LABELS[item.placement.scope]}</span>
                    <span className="text-xs text-fg-3">
                      {item.kind === "asset" ? bt("소재 · 3D", "Asset · 3D") : item.kind === "brush" ? bt("브러시 · 화풍", "Brush · Style") : bt("템플릿 · 컷", "Template · Layout")}
                    </span>
                    {canApproveWorldview(myOrgPermission) && (
                      <button
                        type="button" disabled={busy} className="min-h-11 px-2 underline"
                        onClick={() => void runMutation(
                          () => commandSharedLibrary({ type: "remove", itemId: item.id }),
                          bt("공유 소재를 내렸어요.", "Shared asset removed."),
                        )}
                      >{bt("내리기", "Remove")}</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canApproveWorldview(myOrgPermission) && (
              <form
                className="mt-4 grid gap-3 rounded-lg border border-line bg-card/60 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.5fr_1fr_auto]"
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmedTitle = assetTitle.trim();
                  if (!trimmedTitle) return;
                  const placement: { scope: SharedLibraryScope; organizationId: string | null; workspaceId: string | null; workId: string | null } =
                    assetScope === "organization"
                      ? { scope: "organization", organizationId, workspaceId: null, workId: null }
                      : assetScope === "team"
                        ? { scope: "team", organizationId: null, workspaceId: assetWorkspaceId.trim() || availableWorkspaces[0]?.id || null, workId: null }
                        : { scope: "work", organizationId: null, workspaceId: null, workId: assetWorkId.trim() || availableProjects[0]?.workId || null };
                  if ((assetScope === "team" && !placement.workspaceId) || (assetScope === "work" && !placement.workId)) return;
                  void runMutation(
                    () => createSharedLibraryPlacement({ kind: assetKind, title: trimmedTitle, placement }),
                    bt("공유 라이브러리에 등록했어요.", "Published to shared library."),
                    () => { setAssetTitle(""); },
                  );
                }}
              >
                <label className="flex flex-col gap-1 text-xs font-semibold">{bt("분류", "Kind")}
                  <select className={inputClass} value={assetKind} onChange={(event) => setAssetKind(event.target.value as SharedLibraryItemKind)}>
                    <option value="asset">{bt("소재 · 3D/배경", "Asset · 3D")}</option>
                    <option value="brush">{bt("브러시 · 개인 화풍", "Brush · Style")}</option>
                    <option value="template">{bt("템플릿 · 컷 연출", "Template · Panel")}</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold">{bt("공유 항목 이름", "Asset title")}
                  <input
                    required
                    maxLength={80}
                    className={inputClass}
                    value={assetTitle}
                    onChange={(event) => setAssetTitle(event.target.value)}
                    placeholder={bt("예: 아카데미 교복 3D · 전용 선화 브러시", "e.g. Academy uniform 3D · Line brush")}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold">{bt("공유 범위", "Scope")}
                  <select className={inputClass} value={assetScope} onChange={(event) => setAssetScope(event.target.value as "organization" | "team" | "work")}>
                    <option value="organization">{bt("조직(회사) 전체", "Organization")}</option>
                    <option value="team" disabled={availableWorkspaces.length === 0}>{bt("팀(스튜디오) 스코프", "Team scope")}</option>
                    <option value="work" disabled={availableProjects.length === 0}>{bt("특정 작품 스코프", "Work scope")}</option>
                  </select>
                </label>
                {assetScope === "team" && availableWorkspaces.length > 0 && (
                  <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2 lg:col-span-1">{bt("대상 팀", "Target team")}
                    <select className={inputClass} value={assetWorkspaceId} onChange={(event) => setAssetWorkspaceId(event.target.value)}>
                      {availableWorkspaces.map((ws) => (
                        <option key={ws.id} value={ws.id}>{ws.name}</option>
                      ))}
                    </select>
                  </label>
                )}
                {assetScope === "work" && availableProjects.length > 0 && (
                  <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2 lg:col-span-1">{bt("대상 작품", "Target work")}
                    <select className={inputClass} value={assetWorkId} onChange={(event) => setAssetWorkId(event.target.value)}>
                      {availableProjects.map((project) => (
                        <option key={project.projectId} value={project.workId}>{project.title}</option>
                      ))}
                    </select>
                  </label>
                )}
                <button type="submit" disabled={busy || !assetTitle.trim()} className={`${buttonClass} min-h-11 self-end`}>
                  {bt("라이브러리 등록", "Publish asset")}
                </button>
              </form>
            )}
          </section>
        </>
      )}

      {selectedId && detail && (
        <>
          <button type="button" className="underline" onClick={() => { setSelectedId(null); setDetail(null); }}>{bt("← 세계관 목록으로", "← Back to worldviews")}</button>
          <div className="flex flex-wrap items-start gap-2">
            <h3 className="mr-auto inline-flex items-center gap-1.5 text-lg font-bold"><Globe className="size-4 text-accent" aria-hidden="true" />{detail.worldview.title}</h3>
            <PermissionBadge permission={detail.myPermission} />
            <span className="text-xs text-fg-3">{formatI18nTemplate(bt("리비전 {v0}", "Revision {v0}"), { v0: detail.worldview.revision })}</span>
          </div>
          <WorldviewHierarchyDiagram worldviewCount={worldviews.length} sharedItemCount={sharedItems.length} linkedWorkCount={detail.links.length} activeTitle={detail.worldview.title} />
          {detail.worldview.summary && <p className="text-sm leading-6 text-fg-2">{detail.worldview.summary}</p>}
          {canEditWorldview(detail.myPermission) && (
            <form
              className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[1fr_2fr_auto]"
              onSubmit={(event) => {
                event.preventDefault();
                if (!editTitle.trim()) return;
                void runMutation(
                  () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision, { type: "update-worldview", title: editTitle.trim(), summary: editSummary.trim() }),
                  bt("세계관을 고쳤어요.", "Worldview updated."),
                );
              }}
            >
              <label className="flex flex-col gap-1 text-sm font-semibold">{bt("세계관 이름", "Worldview name")}
                <input required maxLength={60} className={inputClass} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></label>
              <label className="flex flex-col gap-1 text-sm font-semibold">{bt("한 줄 설명", "Summary")}
                <input maxLength={1000} className={inputClass} value={editSummary} onChange={(event) => setEditSummary(event.target.value)} /></label>
              <button type="submit" disabled={busy || !editTitle.trim()} className={`${buttonClass} self-end`}>{bt("저장", "Save")}</button>
            </form>
          )}

          <section aria-labelledby="org-characters-title">
            <h4 id="org-characters-title" className="inline-flex items-center gap-1.5 text-base font-bold"><Users className="size-4 text-accent" aria-hidden="true" />{formatI18nTemplate(bt("캐릭터 시트 {v0}장", "{v0} character sheets"), { v0: detail.characters.length })}</h4>
            {detail.characters.length === 0 ? (
              <p className="mt-2 text-sm text-fg-2">{bt("아직 캐릭터 시트가 없어요.", "No character sheets yet.")}</p>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {detail.characters.map((character) => (
                  <li key={character.id} className="rounded-xl border border-line p-4">
                    <div className="flex flex-wrap items-start gap-2">
                      <strong className="mr-auto">{character.name}</strong>
                      {character.roleTitle && <span className="text-sm text-fg-2">{character.roleTitle}</span>}
                    </div>
                    {character.faction && <p className="mt-1 text-sm text-fg-2">{formatI18nTemplate(bt("소속: {v0}", "Faction: {v0}"), { v0: String(character.faction) })}</p>}
                    {character.description && <p className="mt-2 text-sm leading-6 text-fg-2">{character.description}</p>}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <a
                        href={`/studio/poser?character=${encodeURIComponent(character.id)}`}
                        className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 font-semibold text-fg hover:bg-raised"
                      >
                        {bt("3D 포저 열기", "Open 3D poser")}
                      </a>
                      <a
                        href={`/studio/storyworld?character=${encodeURIComponent(character.name)}`}
                        className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 font-semibold text-fg hover:bg-raised"
                      >
                        {bt("스토리 · 개연성", "Storyworld")}
                      </a>
                      {canEditWorldview(detail.myPermission) && (
                        <button
                          type="button" disabled={busy} className="ml-auto min-h-11 px-2 underline"
                          onClick={() => void runMutation(
                            () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision, { type: "remove-character", characterId: character.id }),
                            bt("캐릭터를 지웠어요.", "Character removed."),
                          )}
                        >{bt("지우기", "Delete")}</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {canEditWorldview(detail.myPermission) && (
              <form
                className="mt-3 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!charName.trim()) return;
                  void runMutation(
                    () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision,
                      { type: "add-character", name: charName.trim(), roleTitle: charRole.trim(), faction: charFaction.trim(), description: charDescription.trim() }),
                    bt("캐릭터를 추가했어요.", "Character added."),
                    () => { setCharName(""); setCharRole(""); setCharFaction(""); setCharDescription(""); },
                  );
                }}
              >
                <label className="flex flex-col gap-1 text-sm font-semibold">{bt("이름", "Name")}
                  <input required maxLength={60} className={inputClass} value={charName} onChange={(event) => setCharName(event.target.value)} /></label>
                <label className="flex flex-col gap-1 text-sm font-semibold">{bt("역할", "Role")}
                  <input maxLength={60} className={inputClass} value={charRole} onChange={(event) => setCharRole(event.target.value)} /></label>
                <label className="flex flex-col gap-1 text-sm font-semibold">{bt("소속", "Faction")}
                  <input maxLength={60} className={inputClass} value={charFaction} onChange={(event) => setCharFaction(event.target.value)} /></label>
                <label className="flex flex-col gap-1 text-sm font-semibold">{bt("설명", "Description")}
                  <textarea maxLength={2000} rows={2} className={inputClass} value={charDescription} onChange={(event) => setCharDescription(event.target.value)} /></label>
                <button type="submit" disabled={busy || !charName.trim()} className={`${buttonClass} sm:col-span-2 justify-self-start`}>{bt("캐릭터 추가", "Add character")}</button>
              </form>
            )}
          </section>

          <section aria-labelledby="org-work-links-title">
            <h4 id="org-work-links-title" className="inline-flex items-center gap-1.5 text-base font-bold"><Link2 className="size-4 text-good" aria-hidden="true" />{bt("연결된 작품 · 작품별 권한", "Linked works · per-work permissions")}</h4>
            {detail.links.length === 0 ? (
              <p className="mt-2 text-sm text-fg-2">{bt("아직 연결된 작품이 없어요. 작품을 연결하면 그 작품에서 이 세계관을 함께 써요.", "No linked works yet. Link a work to share this worldview with it.")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {detail.links.map((link) => {
                  const newSinceLink = changesSinceLink(detail.changes, link.linkedAt).length;
                  return (
                    <li key={link.workId} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
                      <strong className="mr-auto">{link.workTitle}</strong>
                      <PermissionBadge permission={link.permission} />
                      {newSinceLink > 0 && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-on-accent">{formatI18nTemplate(bt("연결 뒤 바뀐 설정 {v0}건", "{v0} change(s) since linked"), { v0: String(newSinceLink) })}</span>}
                      {canApproveWorldview(detail.myPermission) && (
                        <>
                          <label className="sr-only" htmlFor={`org-worldview-permission-${link.workId}`}>{bt("작품 권한", "Work permission")}</label>
                          <select
                            id={`org-worldview-permission-${link.workId}`}
                            className="min-h-9 rounded-lg border border-line bg-canvas px-2 text-sm text-fg"
                            value={link.permission}
                            disabled={busy}
                            onChange={(event) => void runMutation(
                              () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision,
                                { type: "set-work-permission", workId: link.workId, permission: event.target.value as WorldviewPermission }),
                              bt("작품 권한을 바꿨어요.", "Work permission updated."),
                            )}
                          >
                            {PERMISSIONS.map((permission) => (
                              <option key={permission} value={permission}>{bt(WORLDVIEW_PERMISSION_LABELS[permission].ko, WORLDVIEW_PERMISSION_LABELS[permission].en)}</option>
                            ))}
                          </select>
                          <button
                            type="button" disabled={busy} className="underline"
                            onClick={() => void runMutation(
                              () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision, { type: "unlink-work", workId: link.workId }),
                              bt("작품 연결을 해제했어요.", "Work unlinked."),
                            )}
                          >{bt("연결 해제", "Unlink")}</button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {canApproveWorldview(detail.myPermission) && (
              <form
                className="mt-3 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[2fr_1fr_auto]"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!linkWorkId.trim()) return;
                  void runMutation(
                    () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision,
                      { type: "link-work", workId: linkWorkId.trim(), permission: linkPermission }),
                    bt("작품을 연결했어요.", "Work linked."),
                    () => { setLinkWorkId(""); },
                  );
                }}
              >
                <div className="flex flex-col gap-1 text-sm font-semibold">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="org-worldview-link-work">{bt("연결할 작품", "Work to link")}</label>
                    {availableProjects.length > 0 && (
                      <button
                        type="button"
                        className="text-xs font-normal underline text-fg-3"
                        onClick={() => setLinkManualMode((prev) => !prev)}
                      >
                        {linkManualMode ? bt("목록에서 고르기", "Pick from list") : bt("ID 직접 입력", "Enter ID manually")}
                      </button>
                    )}
                  </div>
                  {availableProjects.length > 0 && !linkManualMode ? (
                    <select
                      id="org-worldview-link-work"
                      required
                      className={inputClass}
                      value={linkWorkId}
                      onChange={(event) => setLinkWorkId(event.target.value)}
                    >
                      <option value="">{bt("작품을 선택하세요…", "Select a work…")}</option>
                      {availableProjects.map((project) => (
                        <option key={project.projectId} value={project.workId}>
                          {project.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="org-worldview-link-work"
                      required
                      maxLength={160}
                      className={inputClass}
                      value={linkWorkId}
                      onChange={(event) => setLinkWorkId(event.target.value)}
                      placeholder={bt("연결할 작품의 ID를 넣어 주세요.", "Enter the work ID to link.")}
                    />
                  )}
                </div>
                <label className="flex flex-col gap-1 text-sm font-semibold">{bt("권한", "Permission")}
                  <select className={inputClass} value={linkPermission} onChange={(event) => setLinkPermission(event.target.value as WorldviewPermission)}>
                    {PERMISSIONS.map((permission) => (
                      <option key={permission} value={permission}>{bt(WORLDVIEW_PERMISSION_LABELS[permission].ko, WORLDVIEW_PERMISSION_LABELS[permission].en)}</option>
                    ))}
                  </select></label>
                <button type="submit" disabled={busy || !linkWorkId.trim()} className={`${buttonClass} self-end`}>{bt("작품 연결", "Link work")}</button>
              </form>
            )}
          </section>

          <section aria-labelledby="org-worldview-changes-title">
            <h4 id="org-worldview-changes-title" className="inline-flex items-center gap-1.5 text-base font-bold"><History className="size-4 text-fg-2" aria-hidden="true" />{bt("변경 내역", "Change feed")}</h4>
            <p className="mt-1 text-xs leading-6 text-fg-3">{bt("설정이 바뀔 때마다 여기에 남겨요. 연결된 작품은 이 내역으로 무엇이 바뀌었는지 확인해요.", "Every change is recorded here so linked works can see what changed.")}</p>
            {detail.changes.length === 0 ? (
              <p className="mt-2 text-sm text-fg-2">{bt("아직 변경 내역이 없어요.", "No changes yet.")}</p>
            ) : (
              <div className="mt-3 space-y-4">
                {groupChangesByDay(detail.changes).map((group) => (
                  <div key={group.day}>
                    <p className="text-xs font-bold text-fg-3">{group.day}</p>
                    <ul className="mt-2 space-y-2 border-l-2 border-line pl-4">
                      {group.changes.map((change) => (
                        <li key={change.id} className="rounded-lg border border-line p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <strong className="text-sm">{bt(ORG_WORLDVIEW_CHANGE_ACTION_LABELS[change.action].ko, ORG_WORLDVIEW_CHANGE_ACTION_LABELS[change.action].en)}</strong>
                            {change.approvedAt
                              ? <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs">{bt("승인됨", "Approved")}</span>
                              : canApproveWorldview(detail.myPermission) && (
                                <button
                                  type="button" disabled={busy} className="underline"
                                  onClick={() => void runMutation(
                                    () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision, { type: "approve-change", changeId: change.id }),
                                    bt("변경 내용을 승인했어요.", "Change approved."),
                                  )}
                                >{bt("승인", "Approve")}</button>
                              )}
                            <span className="ml-auto text-xs text-fg-3">{change.actorName} · {formatTime(change.createdAt)}</span>
                          </div>
                          <p className="mt-1 text-sm leading-6 text-fg-2">{resolveJosa(change.summary)}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
