/**
 * 사람 탭 — 지도의 동등한 대안. 지도에서 하는 일(고르기 · 말 걸기 · 자리에 넣기 · 위치 보기)을
 * 키보드와 화면 낭독만으로 여기서 전부 할 수 있다.
 * 머리: 기준 줄("{직군} 자리 기준 · 맞는 순서") + 분야 거르기 칩 + 모양 범례. 서버 사람이 위, 예시는 아래.
 */

import { MapPin, X } from "lucide-react";
import { createElement } from "react";

import { PlazaCandidateRow } from "./PlazaCandidateRow";
import { PlazaPersonGlyph } from "./PlazaPersonGlyph";
import { normalizeSpeakerKey } from "./avatar/plaza-avatar-catalog";
import type { PlazaLiveStageState } from "./avatar/use-plaza-live-stage";
import { legendCopyKey, usePlazaCopy } from "./plaza-copy";
import { sortPeopleByFit } from "./plaza-fit";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_ORDER, PLAZA_ZONE_PIGMENT } from "./plaza-guild-icons";
import { PLAZA_LANDMARK_ART_URLS, PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
import { usePlazaStore } from "./plaza-store";
import type {
  FitAxis,
  InviteGate,
  PlazaActor,
  PlazaAvailability,
  PlazaFit,
  PlazaLiveness,
  PlazaPerson,
  PlazaPost,
  PlazaPrimaryId,
} from "./plaza-types";

export interface PlazaPeopleTabProps {
  readonly people: readonly PlazaPerson[];
  readonly posts: readonly PlazaPost[];
  readonly selectedPostId: string | null;
  readonly selectedSlotId: string | null;
  readonly hiddenStaleCount: number;
  readonly liveness: PlazaLiveness;
  readonly actor: PlazaActor;
  readonly primaryId: PlazaPrimaryId | null;
  readonly fitFor: (personId: string) => PlazaFit | undefined;
  /** 셸이 `visibleAxes()`로 정한 미터 축. */
  readonly visibleAxes: readonly FitAxis[];
  readonly inviteGate: (personId: string) => InviteGate;
  readonly onTalk: (personId: string) => void;
  /** 확인 줄 [넣기] 뒤에만 불린다. 실패 시 PlazaWriteError를 담아 throw. */
  readonly onAssign: (personId: string) => Promise<void>;
  readonly liveStage?: PlazaLiveStageState;
}

const LEGEND: readonly PlazaAvailability[] = ["now", "with-notice", "on-deadline"];

const LINK_BTN =
  "inline-flex min-h-11 items-center rounded-lg px-2 text-sm text-fg-2 underline-offset-4 hover:text-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PlazaPeopleTab({
  people,
  posts,
  selectedPostId,
  selectedSlotId,
  hiddenStaleCount,
  liveness,
  primaryId,
  fitFor,
  visibleAxes,
  inviteGate,
  onTalk,
  onAssign,
  liveStage,
}: PlazaPeopleTabProps) {
  const { pc, pair, roleShort, zoneLabel } = usePlazaCopy();
  const bt = (ko: string, en: string) => pair({ ko, en });
  const peopleZone = usePlazaStore((s) => s.peopleZone);
  const expandedPersonId = usePlazaStore((s) => s.expandedPersonId);
  const togglePerson = usePlazaStore((s) => s.togglePerson);
  const filterPeopleByZone = usePlazaStore((s) => s.filterPeopleByZone);
  const openPostDetail = usePlazaStore((s) => s.openPostDetail);
  const selectSlot = usePlazaStore((s) => s.selectSlot);
  const requestWalkTo = usePlazaStore((s) => s.requestWalkTo);

  const post = selectedPostId ? posts.find((p) => p.postId === selectedPostId) : undefined;
  const slot = post && selectedSlotId ? post.slots.find((s) => s.slotId === selectedSlotId) : undefined;
  const target = post && slot ? { postId: post.postId, slotId: slot.slotId } : null;

  const inZone = peopleZone ? people.filter((p) => p.zone === peopleZone) : people;
  const sorted = sortPeopleByFit(inZone, fitFor);
  const ordered = [...sorted.filter((p) => p.provenance === "server"), ...sorted.filter((p) => p.provenance === "example")];
  const axes = slot ? visibleAxes : [];

  const showOnFloor = (personId: string) => requestWalkTo({ personId });

  return (
    <div data-testid="plaza-people-tab" className="flex flex-col gap-3 px-3 py-3">
      <div className="flex flex-col gap-2 border-b border-line pb-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm text-fg [word-break:keep-all]" data-plaza-people-basis="">
            {slot ? pc("people.basis", { role: roleShort(slot.roleCode) }) : pc("people.noBasis")}
          </p>
          {post ? (
            <button type="button" onClick={() => openPostDetail(post.postId)} className={LINK_BTN}>
              {pc("people.changeBasis")}
            </button>
          ) : null}
          {post && slot ? (
            <button type="button" onClick={() => selectSlot(post.postId, null)} className={LINK_BTN}>
              {bt("기준 풀기", "Clear spot")}
            </button>
          ) : null}
        </div>
        <div
          role="group"
          aria-label={bt("분야별 사람 보기", "Filter people by area")}
          data-testid="plaza-people-zone-filters"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            data-testid="plaza-people-filter-all"
            aria-pressed={peopleZone === null}
            onClick={() => filterPeopleByZone(null)}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              peopleZone === null
                ? "border-accent bg-accent-soft font-semibold text-fg"
                : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:text-fg"
            }`}
          >
            {bt("전체", "All")}
          </button>
          {PLAZA_ZONE_ORDER.map((zoneId) => {
            const active = peopleZone === zoneId;
            return (
              <button
                key={zoneId}
                type="button"
                data-testid={`plaza-people-filter-${zoneId}`}
                aria-pressed={active}
                onClick={() => filterPeopleByZone(active ? null : zoneId)}
                className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  active
                    ? "border-accent bg-accent-soft font-semibold text-fg"
                    : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                <span aria-hidden="true" className="h-3 w-1 shrink-0 rounded-full" style={{ backgroundColor: PLAZA_ZONE_PIGMENT[zoneId] }} />
                {createElement(PLAZA_GUILD_ICONS[zoneId], { size: 13, strokeWidth: 1.6, "aria-hidden": true, className: "shrink-0 text-fg-2" })}
                <span>{zoneLabel(zoneId)}</span>
              </button>
            );
          })}
        </div>
        {peopleZone ? (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-1 text-sm text-fg"
              data-plaza-people-zone={peopleZone}
            >
              {createElement(PLAZA_GUILD_ICONS[peopleZone], { size: 14, strokeWidth: 1.5, "aria-hidden": true })}
              <span>{zoneLabel(peopleZone)}</span>
              <span
                data-plaza-people-zone-count={inZone.length}
                className="rounded-md bg-panel px-1.5 py-0.5 text-xs font-semibold text-fg-2 tabular-nums"
              >
                {bt(`${inZone.length}명`, `${inZone.length} ${inZone.length === 1 ? "person" : "people"}`)}
              </span>
            </span>
            <button
              type="button"
              data-testid="plaza-people-zone-walk"
              aria-label={pc("minimap.jump", { zone: zoneLabel(peopleZone) })}
              onClick={() => requestWalkTo({ zoneId: peopleZone })}
              className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
            >
              <MapPin size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
              <span>{pc("ticker.go")}</span>
            </button>
            <button
              type="button"
              aria-label={pc("people.clearZone")}
              onClick={() => filterPeopleByZone(null)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ) : null}
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label={bt("모양 뜻", "What the shapes mean")} data-plaza-legend="">
          {LEGEND.map((av) => (
            <li key={av} className="inline-flex items-center gap-1.5 text-xs text-fg-2">
              <PlazaPersonGlyph roleCode={null} availability={av} size={16} />
              {pc(legendCopyKey(av))}
            </li>
          ))}
        </ul>
      </div>

      {ordered.length === 0 ? (
        liveness === "loading" && people.length === 0 ? (
          <p className="text-sm text-fg-2 [word-break:keep-all]" data-plaza-people-empty="">
            {pc("live.loading")}
          </p>
        ) : (
          <div data-testid="plaza-people-empty-card" className="overflow-hidden rounded-xl border border-line bg-card">
            <span
              aria-hidden="true"
              className="block h-20 w-full bg-panel bg-cover bg-center [forced-colors:hidden]"
              style={{
                backgroundImage: `url('${peopleZone ? PLAZA_ZONE_ROOM_ART[peopleZone].src : PLAZA_LANDMARK_ART_URLS["inspiration-fountain"]}')`,
              }}
            />
            <p className="p-3 text-sm text-fg-2 [word-break:keep-all]" data-plaza-people-empty="">
              {peopleZone && people.length > 0
                ? bt(`${zoneLabel(peopleZone)}에는 지금 사람이 없어요.`, `No one in ${zoneLabel(peopleZone)} right now.`)
                : pc("people.empty")}
            </p>
          </div>
        )
      ) : (
        <ul aria-label={pc("tab.people")} className="flex flex-col">
          {ordered.map((person) => {
            const speakerKey = normalizeSpeakerKey(person.name);
            const bubbleText = liveStage?.speechBySpeaker.get(person.id)?.text ?? liveStage?.speechBySpeaker.get(speakerKey)?.text ?? null;
            const emoteId = liveStage?.emotesBySpeaker.get(person.id)?.emoteId ?? liveStage?.emotesBySpeaker.get(speakerKey)?.emoteId ?? null;
            return (
              <PlazaCandidateRow
                key={person.id}
                person={person}
                fit={fitFor(person.id)}
                axes={axes}
                gate={inviteGate(person.id)}
                target={target}
                expanded={expandedPersonId === person.id}
                primaryId={primaryId}
                visualMode={liveStage?.visualMode ?? "studio"}
                bubbleText={bubbleText}
                emoteId={emoteId}
                onToggle={togglePerson}
                onTalk={onTalk}
                onShowOnFloor={showOnFloor}
                onAssign={onAssign}
              />
            );
          })}
        </ul>
      )}

      <div className="flex flex-col gap-1 border-t border-line pt-3 text-xs text-fg-3 [word-break:keep-all]">
        <p>{pc("people.where")}</p>
        {hiddenStaleCount > 0 ? <p>{pc("people.hiddenStale", { k: hiddenStaleCount })}</p> : null}
      </div>
    </div>
  );
}
