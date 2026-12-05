import { useEffect, useState } from "react";
import { WORLDVIEW_PERMISSION_LABELS, type OrgWorldviewDetail, type WorldviewPermission } from "@toonstudio/contracts/org-worldview";
import { SHARED_LIBRARY_SCOPE_LABELS, type SharedLibraryItem } from "@toonstudio/contracts/production-shared-library";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  commandOrgWorldview, commandSharedLibrary, createOrgWorldview,
  getOrgWorldview, listOrgWorldviews, listSharedLibrary,
  type OrgWorldviewListItem,
} from "./org-worldview-api";
import {
  ORG_WORLDVIEW_CHANGE_ACTION_LABELS, canApproveWorldview, canEditWorldview,
  changesSinceLink, groupChangesByDay, worldviewPermissionForOrgRole,
} from "./org-worldview-model";
import { getApiErrorMessage } from "@/platform/api";

const PERMISSIONS: readonly WorldviewPermission[] = ["read", "edit", "approve"];
const inputClass = "min-h-10 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-10 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-on-scrim disabled:opacity-50";
const outlineButtonClass = "min-h-10 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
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
  const [linkPermission, setLinkPermission] = useState<WorldviewPermission>("read");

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
      setSharedItems(result.items.filter((item) => item.placement.scope === "organization" && item.placement.organizationId === organizationId));
    }).catch(() => { /* 조직 공유 소재는 없어도 세계관 화면은 열린다 */ });
    return () => { cancelled = true; };
  }, [organizationId, refresh]);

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
      {notice && <p role="status" className="text-sm text-fg-2">{notice}</p>}

      {!selectedId && (
        <>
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
                  <p className="mt-2 text-xs text-fg-3">{bt(`리비전 ${worldview.revision}`, `Revision ${worldview.revision}`)}</p>
                  <button type="button" className={`${outlineButtonClass} mt-3`} onClick={() => setSelectedId(worldview.id)}>{bt("세계관 열기", "Open worldview")}</button>
                </li>
              ))}
            </ul>
          )}
          <section aria-labelledby="org-shared-assets-title" className="rounded-xl border border-line p-4">
            <h3 id="org-shared-assets-title" className="text-base font-bold">{bt("조직 공유 소재", "Organization shared assets")}</h3>
            {sharedItems.length === 0 ? (
              <p className="mt-2 text-sm leading-6 text-fg-2">{bt("아직 조직에 공유된 소재가 없어요. 조직 소유 소재는 조직에 연결된 모든 팀의 작품에서 보여요.", "No assets shared to this organization yet. Organization-owned assets appear in every work of every team linked to it.")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {sharedItems.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <strong className="mr-auto">{item.title}</strong>
                    <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs">{SHARED_LIBRARY_SCOPE_LABELS[item.placement.scope]}</span>
                    <span className="text-xs text-fg-3">{item.kind}</span>
                    {canApproveWorldview(myOrgPermission) && (
                      <button
                        type="button" disabled={busy} className="underline"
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
              <p className="mt-3 text-xs leading-6 text-fg-3">{bt("소재를 조직에 올리는 건 소재함에서 스코프를 '조직 공유'로 바꾸면 돼요. 올리는 건 운영 관리자·매니저까지 할 수 있어요.", "To share an asset to the organization, change its scope to “Organization shared” in the asset library. Owners, admins, and managers can publish.")}</p>
            )}
          </section>
        </>
      )}

      {selectedId && detail && (
        <>
          <button type="button" className="underline" onClick={() => { setSelectedId(null); setDetail(null); }}>{bt("← 세계관 목록으로", "← Back to worldviews")}</button>
          <div className="flex flex-wrap items-start gap-2">
            <h3 className="mr-auto text-lg font-bold">{detail.worldview.title}</h3>
            <PermissionBadge permission={detail.myPermission} />
            <span className="text-xs text-fg-3">{bt(`리비전 ${detail.worldview.revision}`, `Revision ${detail.worldview.revision}`)}</span>
          </div>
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
            <h4 id="org-characters-title" className="text-base font-bold">{bt(`캐릭터 시트 ${detail.characters.length}장`, `${detail.characters.length} character sheets`)}</h4>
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
                    {character.faction && <p className="mt-1 text-sm text-fg-2">{bt(`소속: ${character.faction}`, `Faction: ${character.faction}`)}</p>}
                    {character.description && <p className="mt-2 text-sm leading-6 text-fg-2">{character.description}</p>}
                    {canEditWorldview(detail.myPermission) && (
                      <button
                        type="button" disabled={busy} className="mt-3 underline"
                        onClick={() => void runMutation(
                          () => commandOrgWorldview(organizationId, detail.worldview.id, detail.worldview.revision, { type: "remove-character", characterId: character.id }),
                          bt("캐릭터를 지웠어요.", "Character removed."),
                        )}
                      >{bt("지우기", "Delete")}</button>
                    )}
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
            <h4 id="org-work-links-title" className="text-base font-bold">{bt("연결된 작품 · 작품별 권한", "Linked works · per-work permissions")}</h4>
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
                      {newSinceLink > 0 && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-on-scrim">{bt(`연결 뒤 바뀐 설정 ${newSinceLink}건`, `${newSinceLink} changes since linked`)}</span>}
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
                <label className="flex flex-col gap-1 text-sm font-semibold">{bt("작품 ID", "Work ID")}
                  <input required maxLength={160} className={inputClass} value={linkWorkId} onChange={(event) => setLinkWorkId(event.target.value)} placeholder={bt("연결할 작품의 ID를 넣어 주세요.", "Enter the work ID to link.")} /></label>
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
            <h4 id="org-worldview-changes-title" className="text-base font-bold">{bt("변경 내역", "Change feed")}</h4>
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
                          <p className="mt-1 text-sm leading-6 text-fg-2">{change.summary}</p>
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
