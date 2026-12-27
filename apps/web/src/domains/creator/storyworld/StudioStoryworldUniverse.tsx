/**
 * 공유 세계관(유니버스) 관리 탭.
 *
 * 여러 작품이 한 세계관 묶음에 속하고, 캐릭터·장소·사실·설정 항목을 작품 간 공유 요소로
 * 명시 지정·해제하는 화면. 지정은 참조 기록일 뿐 데이터를 복사하지 않으며,
 * 자동 연결(제목 유사 등)은 제공하지 않는다.
 *
 * 설정 항목(lore)의 로컬 후보는 이 화면이 만들지 않는다: 로어 컬렉션은 기획 영역
 * (세계관 설정 허브)이 소유하므로, 호스트가 loreElements prop으로 {id, label} 후보를
 * 공급할 때만 지정할 수 있다. 공급이 없으면 설정 항목 공유 요소는 정의·행렬 표시까지만
 * 동작하고, 지정 영역에 그 이유를 안내한다(빈 선택지를 조용히 보여 주지 않는다).
 *
 * 경계: 레지스트리는 이 브라우저의 로컬 DB에만 있다. 서버 동기화·협업자 공유는
 * 서버 계약이 필요하고, 다른 작품의 로컬 요소 실재 여부는 그 작품을 열 때만
 * 확정할 수 있어 멤버 표에는 지정 시점 스냅샷으로 표시한다.
 */
import type { OrgWorldviewCharacter, OrgWorldviewDetail } from "@toonstudio/contracts/org-worldview";
import { Globe2, Link2, Link2Off, Plus, Save, Trash2, UserMinus, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { translateNow, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { listWorkOrgWorldviews } from "../production-hub/org-worldview-api";
import "./storyworld-status-i18n";

import type { StoryworldProject } from "./studio-storyworld-causality";
import {
  addStoryworldSharedElement,
  buildStoryworldUniverseMatrix,
  createStoryworldUniverse,
  deleteStoryworldUniverse,
  designateStoryworldLoreUsage,
  designateStoryworldSharedUsage,
  joinStoryworldUniverse,
  leaveStoryworldUniverse,
  removeStoryworldSharedElement,
  revokeStoryworldLoreUsage,
  revokeStoryworldSharedUsage,
  updateStoryworldSharedElement,
  updateStoryworldUniverse,
  type StoryworldSharedElement,
  type StoryworldSharedElementKind,
  type StoryworldUniverse,
  type StoryworldUniverseRegistry,
} from "./studio-storyworld-universe";
import {
  addStoryworldCharacter,
  parseStoryworldTagInput,
  updateStoryworldCharacter,
} from "./studio-storyworld-editing";
import { loadStoryworldUniverseRegistry, saveStoryworldUniverseRegistry } from "./universe-store";

const SHARED_KIND_LABELS: Readonly<Record<StoryworldSharedElementKind, string>> = {
  character: "캐릭터",
  location: "장소",
  fact: "사실",
  lore: "설정 항목",
};

/** 이 작품에서 지정할 수 있는 로컬 요소 후보 — 설정 항목은 호스트가 공급하는 loreElements가 출처다. */
export interface StoryworldLocalElementOption {
  readonly id: string;
  readonly label: string;
}

function localElements(
  project: StoryworldProject,
  kind: StoryworldSharedElementKind,
  loreElements: readonly StoryworldLocalElementOption[] = [],
): readonly StoryworldLocalElementOption[] {
  if (kind === "lore") return loreElements;
  if (kind === "character") return project.characters.map((character) => ({ id: character.id, label: character.name }));
  if (kind === "fact") return project.facts.map((fact) => ({ id: fact.id, label: fact.label }));
  const locations = new Map<string, string>();
  for (const scene of project.scenes) {
    if (scene.locationId && !locations.has(scene.locationId)) locations.set(scene.locationId, scene.locationId);
  }
  return [...locations.entries()].map(([id, label]) => ({ id, label }));
}

function SharedElementCard({ registry, universe, element, project, scopeKey, loreElements, onCommit }: {
  readonly registry: StoryworldUniverseRegistry;
  readonly universe: StoryworldUniverse;
  readonly element: StoryworldSharedElement;
  readonly project: StoryworldProject;
  readonly scopeKey: string;
  readonly loreElements?: readonly StoryworldLocalElementOption[];
  readonly onCommit: (registry: StoryworldUniverseRegistry) => void;
}) {
  const t = useT();
  const [name, setName] = useState(element.name);
  const [description, setDescription] = useState(element.description ?? "");
  const [tags, setTags] = useState((element.tags ?? []).join(", "));
  const [localId, setLocalId] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const options = localElements(project, element.kind, loreElements ?? []);
  const myUsage = element.usages.find((usage) => usage.scopeKey === scopeKey) ?? null;
  const myLocalAlive = myUsage ? options.some((option) => option.id === myUsage.elementId) : null;
  const matrix = buildStoryworldUniverseMatrix(universe).find((row) => row.element.id === element.id);

  const apply = (registry: StoryworldUniverseRegistry) => onCommit(registry);

  return (
    <article className="storyworld-universe-element">
      <div className="storyworld-universe-element__topline">
        <span className="storyworld-board-card__badge">{SHARED_KIND_LABELS[element.kind]}</span>
        <strong>{element.name}</strong>
        <code>{element.id}</code>
      </div>
      {element.description ? <p className="storyworld-settings-hint">{element.description}</p> : null}
      {element.tags && element.tags.length > 0 ? (
        <div className="storyworld-board-card__tags">
          {element.tags.map((tag) => <span key={tag}>{tag}</span>)}
        </div>
      ) : null}

      <div className="storyworld-universe-usage">
        <h4>작품별 사용 현황</h4>
        {universe.members.length === 0 ? <p className="storyworld-settings-hint">{t("studio.storyworldStatus.universe.noMemberWorks", "멤버 작품이 없어요.")}</p> : null}
        <ul>
          {matrix?.cells.map((cell) => (
            <li key={cell.scopeKey}>
              <span>{cell.memberTitle}</span>
              {cell.usage
                ? <span>사용 중 · <code>{cell.usage.elementId}</code> ({cell.usage.elementLabel})
                    {cell.scopeKey === scopeKey && myLocalAlive === false ? " · 로컬 요소가 삭제됨" : ""}
                  </span>
                : <span className="storyworld-settings-hint">미사용</span>}
            </li>
          ))}
        </ul>
      </div>

      <div className="storyworld-universe-designate">
        {element.kind === "lore" && options.length === 0 ? (
          <p className="storyworld-settings-hint">
            이 작품에서 지정할 설정 항목이 아직 연결되지 않았어요. 세계관 설정 허브에 설정을 등록하고
            이 화면에 연결되면, 그 설정을 아래에서 골라 공유 요소로 지정할 수 있어요.
          </p>
        ) : null}
        <label>
          <span>이 작품의 {SHARED_KIND_LABELS[element.kind]} 요소</span>
          <select onChange={(event) => setLocalId(event.target.value)} value={localId}>
            <option value="">선택…</option>
            {options.map((option) => <option key={option.id} value={option.id}>{option.label} ({option.id})</option>)}
          </select>
        </label>
        <button
          className="storyworld-button"
          disabled={localId === ""}
          onClick={() => {
            const option = options.find((item) => item.id === localId);
            if (!option) return;
            const usage = { scopeKey, elementId: option.id, elementLabel: option.label, designatedAtIso: new Date().toISOString() };
            apply(element.kind === "lore"
              ? designateStoryworldLoreUsage(registry, universe.id, element.id, usage, new Date().toISOString())
              : designateStoryworldSharedUsage(registry, universe.id, element.id, usage, new Date().toISOString()));
            setLocalId("");
          }}
          type="button"
        >
          <Link2 aria-hidden size={15} /> 공유 요소로 지정
        </button>
        {myUsage ? (
          <button
            className="storyworld-button"
            onClick={() => apply(element.kind === "lore"
              ? revokeStoryworldLoreUsage(registry, universe.id, element.id, scopeKey, myUsage.elementId, new Date().toISOString())
              : revokeStoryworldSharedUsage(
                registry,
                universe.id,
                element.id,
                scopeKey,
                myUsage.elementId,
                new Date().toISOString(),
              ))}
            type="button"
          >
            <Link2Off aria-hidden size={15} /> 내 지정 해제 ({myUsage.elementLabel})
          </button>
        ) : null}
      </div>

      <details className="storyworld-universe-edit">
        <summary>공유 요소 설정 편집</summary>
        <label className="storyworld-settings-field">
          <span>이름</span>
          <input onChange={(event) => setName(event.target.value)} value={name} />
        </label>
        <label className="storyworld-settings-field">
          <span>설명</span>
          <textarea onChange={(event) => setDescription(event.target.value)} rows={2} value={description} />
        </label>
        <label className="storyworld-settings-field">
          <span>태그 (쉼표로 구분)</span>
          <input onChange={(event) => setTags(event.target.value)} value={tags} />
        </label>
        <div className="storyworld-settings-actions">
          <button
            className="storyworld-button storyworld-button--primary"
            onClick={() => apply(updateStoryworldSharedElement(
              registry,
              universe.id,
              element.id,
              { name, description, tags: parseStoryworldTagInput(tags) },
              new Date().toISOString(),
            ))}
            type="button"
          >
            <Save aria-hidden size={15} /> 공유 요소 저장
          </button>
          <button
            className="storyworld-button storyworld-button--danger"
            onClick={() => {
              if (!confirmDelete) { setConfirmDelete(true); return; }
              apply(removeStoryworldSharedElement(
                registry,
                universe.id,
                element.id,
                new Date().toISOString(),
              ));
            }}
            type="button"
          >
            <Trash2 aria-hidden size={15} /> {confirmDelete ? "정말 삭제: 지정 기록도 함께 지워져요" : "공유 요소 삭제"}
          </button>
        </div>
      </details>
    </article>
  );
}

export function StudioStoryworldUniverse({ project, scopeKey, loreElements, workId = null, onProjectChange }: {
  readonly project: StoryworldProject;
  readonly scopeKey: string;
  /** 이 작품의 세계관 설정 항목 후보(세계관 설정 허브 소유). 없으면 설정 항목 지정만 비활성 안내가 된다. */
  readonly loreElements?: readonly StoryworldLocalElementOption[];
  readonly workId?: string | null;
  readonly onProjectChange?: (next: StoryworldProject) => void;
}) {
  const t = useT();
  const bt = useBilingual("StudioStoryworldUniverse");
  const userId = useApp((state) => state.userId);
  const [registry, setRegistry] = useState<StoryworldUniverseRegistry | null>(null);
  const [orgWorldviews, setOrgWorldviews] = useState<readonly OrgWorldviewDetail[]>([]);
  const [orgNotice, setOrgNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newUniverseName, setNewUniverseName] = useState("");
  const [newElementName, setNewElementName] = useState("");
  const [newElementKind, setNewElementKind] = useState<StoryworldSharedElementKind>("character");
  const [universeName, setUniverseName] = useState("");
  const [universeDescription, setUniverseDescription] = useState("");
  const [confirmDeleteUniverse, setConfirmDeleteUniverse] = useState(false);

  useEffect(() => {
    let active = true;
    setRegistry(null);
    setLoadError(null);
    void loadStoryworldUniverseRegistry().then((loaded) => {
      if (active) setRegistry(loaded);
    }).catch((caught: unknown) => {
      if (active) setLoadError(caught instanceof Error ? caught.message : translateNow("studio.storyworldStatus.universe.loadFailed", "공유 세계관을 열 수 없어요."));
    });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    setOrgWorldviews([]);
    setOrgNotice(null);
    if (!workId || !userId) return;
    let active = true;
    void listWorkOrgWorldviews(workId)
      .then((response) => {
        if (active) setOrgWorldviews(response.worldviews);
      })
      .catch(() => {
        if (active) setOrgWorldviews([]);
      });
    return () => { active = false; };
  }, [workId, userId]);

  const importOrgCharacter = (character: OrgWorldviewCharacter) => {
    if (!onProjectChange) {
      setOrgNotice(bt("이 화면에서는 로컬 캐릭터 복사를 연결할 수 없어요.", "Local character import is unavailable in this view."));
      return;
    }
    const added = addStoryworldCharacter(project, character.name);
    const description = [character.roleTitle, character.faction, character.description].filter(Boolean).join(" · ");
    const updated = updateStoryworldCharacter(added.project, added.id, {
      ...(description ? { description } : {}),
      ...(character.faction.trim() ? { tags: [character.faction.trim()] } : {}),
    });
    onProjectChange(updated);
    setOrgNotice(`${character.name} · ${bt("로컬 설정에 복사했어요.", "imported into local settings.")}`);
  };

  const universe = useMemo(() => {
    if (!registry) return null;
    return registry.universes.find((item) => item.id === selectedId) ?? registry.universes[0] ?? null;
  }, [registry, selectedId]);

  useEffect(() => {
    setUniverseName(universe?.name ?? "");
    setUniverseDescription(universe?.description ?? "");
    setConfirmDeleteUniverse(false);
  }, [universe?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next: StoryworldUniverseRegistry) => {
    setRegistry(next);
    setSaveError(null);
    void saveStoryworldUniverseRegistry(next).catch(() => {
      setSaveError(t("studio.storyworldStatus.universe.saveFailed", "공유 세계관을 저장하지 못했어요. 변경은 이 탭에만 남아 있어요."));
    });
  };

  if (loadError !== null) {
    return (
      <div className="storyworld-tab-stack">
        <section className="storyworld-panel">
          <h2>{t("studio.storyworldStatus.universe.loadFailedTitle", "공유 세계관을 열 수 없어요")}</h2>
          <p role="alert">{loadError} 저장된 원본은 변경하지 않았어요.</p>
          <button className="storyworld-button" onClick={() => setAttempt((value) => value + 1)} type="button">다시 열기</button>
        </section>
      </div>
    );
  }
  if (registry === null) {
    return (
      <div className="storyworld-tab-stack">
        <section className="storyworld-panel">
          <p role="status">{t("studio.storyworldStatus.universe.loadingRegistry", "공유 세계관 레지스트리를 여는 중이에요.")}</p>
        </section>
      </div>
    );
  }

  const now = () => new Date().toISOString();
  const isMember = universe?.members.some((member) => member.scopeKey === scopeKey) ?? false;

  return (
    <div className="storyworld-tab-stack">
      {workId && orgWorldviews.length > 0 ? (
        <section className="storyworld-panel" aria-label={bt("연결된 조직 정본 세계관", "Linked organization canon worldviews")}>
          <div className="storyworld-panel__heading">
            <div>
              <h2><Globe2 aria-hidden size={18} /> {bt("연결된 조직 정본 세계관 (읽기 전용)", "Linked organization canon worldviews (read-only)")}</h2>
              <p className="storyworld-settings-hint">
                {bt("조직 정본은 자동으로 복사되지 않아요. 필요한 캐릭터만 아래 버튼으로 이 작품의 로컬 설정에 복사해 주세요.", "Organization canon is never copied automatically. Import individual characters into this work's local settings explicitly.")}
              </p>
            </div>
          </div>
          {orgNotice ? <p role="status" className="storyworld-settings-hint">{orgNotice}</p> : null}
          <div className="space-y-3 [word-break:keep-all]">
            {orgWorldviews.map((detail) => (
              <article key={detail.worldview.id} className="rounded-xl border border-line bg-card p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="storyworld-board-card__badge">{bt("조직 정본 · 읽기 전용", "Org canon · read-only")}</span>
                  <strong className="text-sm text-fg">{detail.worldview.title}</strong>
                  <span className="text-xs tabular-nums text-fg-3">v{detail.worldview.revision}</span>
                </div>
                {detail.worldview.summary ? <p className="mt-1.5 text-xs leading-relaxed text-fg-2">{detail.worldview.summary}</p> : null}
                {detail.characters.length > 0 ? (
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {detail.characters.map((character) => (
                      <li key={character.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-line bg-panel p-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-fg">{character.name}</p>
                          {(character.roleTitle || character.faction) ? (
                            <p className="text-[11px] text-fg-3">{[character.roleTitle, character.faction].filter(Boolean).join(" · ")}</p>
                          ) : null}
                          {character.description ? <p className="mt-1 line-clamp-2 text-xs text-fg-2">{character.description}</p> : null}
                        </div>
                        <button
                          type="button"
                          className="storyworld-button min-h-11 shrink-0"
                          onClick={() => importOrgCharacter(character)}
                        >
                          <Plus aria-hidden size={14} /> {bt("로컬로 복사", "Import locally")}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 storyworld-settings-hint">{bt("등록된 조직 캐릭터가 없어요.", "No organization characters registered yet.")}</p>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null}
      <section className="storyworld-panel">
        <div className="storyworld-panel__heading">
          <div>
            <h2><Globe2 aria-hidden size={18} /> 공유 세계관</h2>
            <p>
              여러 작품이 한 세계관을 공유하도록 묶고, 캐릭터, 장소, 사실, 설정 항목을 작품 간 공유 요소로 명시 지정해요.
              공유는 복사가 아니라 참조 기록이며, 자동 연결은 하지 않아요.
            </p>
          </div>
        </div>
        <p className="storyworld-settings-hint">
          경계: 이 레지스트리는 이 브라우저의 로컬 저장소 범위에서만 관리돼요. 서버 동기화, 협업자 공유, 다른 기기 전파는
          서버 계약이 필요해요. 다른 작품의 요소 실재 여부는 그 작품의 스토리월드 랩을 열 때 현재 작품 기준으로만 확정돼요.
        </p>
        {saveError ? <p className="storyworld-inline-error" role="alert">{saveError}</p> : null}

        <div className="storyworld-universe-create">
          <label>
            <span className="sr-only">새 공유 세계관 이름</span>
            <input onChange={(event) => setNewUniverseName(event.target.value)} placeholder="새 공유 세계관 이름" value={newUniverseName} />
          </label>
          <button
            className="storyworld-button"
            onClick={() => {
              const created = createStoryworldUniverse(registry, newUniverseName, now());
              commit(created.registry);
              setSelectedId(created.id);
              setNewUniverseName("");
            }}
            type="button"
          >
            <Plus aria-hidden size={16} /> 공유 세계관 만들기
          </button>
          {registry.universes.length > 0 ? (
            <label>
              <span className="sr-only">공유 세계관 선택</span>
              <select onChange={(event) => setSelectedId(event.target.value)} value={universe?.id ?? ""}>
                {registry.universes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          ) : null}
        </div>

        {universe === null ? (
          <p className="storyworld-settings-hint">{t("studio.storyworldStatus.universe.emptyUniverses", "아직 공유 세계관이 없어요. 위에서 만들면 이 작품을 멤버로 넣을 수 있어요.")}</p>
        ) : (
          <>
            <div className="storyworld-universe-meta">
              <label className="storyworld-settings-field">
                <span>세계관 이름</span>
                <input onChange={(event) => setUniverseName(event.target.value)} value={universeName} />
              </label>
              <label className="storyworld-settings-field">
                <span>세계관 설명</span>
                <input onChange={(event) => setUniverseDescription(event.target.value)} value={universeDescription} />
              </label>
              <button
                className="storyworld-button"
                onClick={() => commit(updateStoryworldUniverse(registry, universe.id, { name: universeName, description: universeDescription }, now()))}
                type="button"
              >
                <Save aria-hidden size={15} /> 세계관 정보 저장
              </button>
              <button
                className="storyworld-button storyworld-button--danger"
                onClick={() => {
                  if (!confirmDeleteUniverse) { setConfirmDeleteUniverse(true); return; }
                  commit(deleteStoryworldUniverse(registry, universe.id));
                  setSelectedId(null);
                }}
                type="button"
              >
                <Trash2 aria-hidden size={15} /> {confirmDeleteUniverse ? "정말 삭제" : "세계관 삭제"}
              </button>
            </div>

            <div className="storyworld-universe-members">
              <h3>멤버 작품 ({universe.members.length})</h3>
              <p className="storyworld-settings-hint">
                현재 작품: {project.title} <code>{scopeKey}</code> — {isMember ? "멤버예요." : "아직 멤버가 아니에요."}
              </p>
              {isMember ? (
                <button
                  className="storyworld-button"
                  onClick={() => commit(leaveStoryworldUniverse(registry, universe.id, scopeKey, now()))}
                  type="button"
                >
                  <UserMinus aria-hidden size={15} /> 이 작품을 멤버에서 빼기 (사용 지정도 함께 해제)
                </button>
              ) : (
                <button
                  className="storyworld-button storyworld-button--primary"
                  onClick={() => commit(joinStoryworldUniverse(registry, universe.id, {
                    scopeKey,
                    projectId: project.id,
                    title: project.title,
                    joinedAtIso: now(),
                  }, now()))}
                  type="button"
                >
                  <UserPlus aria-hidden size={15} /> 이 작품을 멤버로 추가
                </button>
              )}
              <ul>
                {universe.members.map((member) => (
                  <li key={member.scopeKey}>
                    <strong>{member.title}</strong>
                    <code>{member.scopeKey}</code>
                    <span>공유 요소 사용 {universe.sharedElements.filter((element) => element.usages.some((usage) => usage.scopeKey === member.scopeKey)).length}개</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="storyworld-universe-add">
              <label>
                <span className="sr-only">공유 요소 종류</span>
                <select onChange={(event) => setNewElementKind(event.target.value as StoryworldSharedElementKind)} value={newElementKind}>
                  {(Object.keys(SHARED_KIND_LABELS) as StoryworldSharedElementKind[]).map((value) => (
                    <option key={value} value={value}>{SHARED_KIND_LABELS[value]}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">새 공유 요소 이름</span>
                <input onChange={(event) => setNewElementName(event.target.value)} placeholder="새 공유 요소 이름" value={newElementName} />
              </label>
              <button
                className="storyworld-button"
                onClick={() => {
                  const added = addStoryworldSharedElement(registry, universe.id, newElementKind, newElementName, now());
                  if (added.id !== null) {
                    commit(added.registry);
                    setNewElementName("");
                  }
                }}
                type="button"
              >
                <Plus aria-hidden size={16} /> 공유 요소 추가
              </button>
            </div>

            <div className="storyworld-universe-elements">
              {universe.sharedElements.length === 0 ? (
                <p className="storyworld-settings-hint">{t("studio.storyworldStatus.universe.emptySharedElements", "아직 공유 요소가 없어요. 공유할 캐릭터, 장소, 사실, 설정 항목을 정하고, 각 작품에서 자기 요소를 지정해 연결하세요.")}</p>
              ) : null}
              {universe.sharedElements.map((element) => (
                <SharedElementCard
                  element={element}
                  key={element.id}
                  loreElements={loreElements}
                  onCommit={commit}
                  project={project}
                  registry={registry}
                  scopeKey={scopeKey}
                  universe={universe}
                />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
