/**
 * 모집 탭: 목록 → 상세 한 단계, 그리고 작성 폼. 고르기·넣기는 내 모집에서만(남의 모집은 '내 직군과 맞아요' + 말 걸기).
 * 서버에 삭제·생성 시각이 없으니 순서와 '내 모집'의 범위를 글로 밝힌다.
 */

import { MapPin } from "lucide-react";
import { createElement, useId, useState } from "react";
import { useShallow } from "zustand/react/shallow";

import { requestAuthModalOpen } from "@/shared/lib/auth-modal-intent";

import { PlazaPostComposer } from "./PlazaPostComposer";
import { PlazaPostDetail } from "./PlazaPostDetail";
import { usePlazaCopy } from "./plaza-copy";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_ORDER, PLAZA_ZONE_PIGMENT, zoneOfRole } from "./plaza-guild-icons";
import { plazaPrimaryProps } from "./plaza-primary-action";
import { PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
import { usePlazaStore } from "./plaza-store";
import type { PlazaActor, PlazaData, PlazaLiveness, PlazaPerson, PlazaPost, PlazaPrimaryId, PlazaSelf, PlazaZoneId, PostFilter, ProgressStep } from "./plaza-types";

export interface PlazaPostsTabProps {
  readonly posts: readonly PlazaPost[];
  readonly people: readonly PlazaPerson[];
  readonly actor: PlazaActor;
  readonly self: PlazaSelf;
  readonly liveness: PlazaLiveness;
  readonly primaryId: PlazaPrimaryId | null;
  readonly assignedToMe: PlazaData["assignedToMe"];
  readonly onPost: PlazaData["postOpening"];
  readonly onRetry: PlazaData["retryPost"];
  readonly onDiscard: PlazaData["discardPost"];
  readonly onHide: PlazaData["hidePost"];
  readonly onTalkAboutPost: (postId: string, slotId: string) => void;
  readonly onCurrentStepChange: (step: ProgressStep | null) => void;
}

const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const smallButton = `min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm text-fg-2 hover:text-fg ${FOCUS_RING}`;
const zonePillBase = `inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS_RING}`;

function postPrimaryZone(post: PlazaPost): PlazaZoneId {
  return post.slots[0] ? zoneOfRole(post.slots[0].roleCode) : "production-ip";
}

/** 바닥 좌표는 대표 분야에 두되, 모집 검색에는 모든 직군의 분야를 포함한다. */
function postRecruitmentZones(post: PlazaPost): ReadonlySet<PlazaZoneId> {
  const zones = new Set(post.slots.map((slot) => zoneOfRole(slot.roleCode)));
  if (zones.size === 0) zones.add(postPrimaryZone(post));
  return zones;
}

function PostRow(props: {
  readonly post: PlazaPost;
  readonly actor: PlazaActor;
  readonly onOpen: () => void;
  readonly onShowOnFloor: () => void;
  readonly onRetry: PlazaData["retryPost"];
  readonly onDiscard: PlazaData["discardPost"];
  readonly onHide: () => void;
}) {
  const { post } = props;
  const { pc, roleShort } = usePlazaCopy();
  const titleId = useId();
  const walkLabelId = useId();
  const primaryZone = postPrimaryZone(post);
  const roomArt = PLAZA_ZONE_ROOM_ART[primaryZone];
  const pigment = PLAZA_ZONE_PIGMENT[primaryZone];
  const GuildIcon = PLAZA_GUILD_ICONS[primaryZone];
  const urgent = post.slots.some((slot) => slot.urgent);
  const guestDraft = post.provenance === "local" && !props.actor.userId;
  const totalSeats = post.slots.reduce((sum, slot) => sum + Math.max(0, slot.requiredCount), 0);
  const filledSeats = post.slots.reduce((sum, slot) => sum + Math.min(slot.filledIds.length, Math.max(0, slot.requiredCount)), 0);
  const pipCount = Math.min(totalSeats, 8);
  const filledPips = totalSeats > 8 ? Math.round((filledSeats / totalSeats) * pipCount) : Math.min(filledSeats, pipCount);
  const retry = () => {
    void props.onRetry(post.postId).catch((error: unknown) => console.warn("[plaza] 다시 보내기 실패", error));
  };
  let syncText: string | null = null;
  if (guestDraft) syncText = pc("sync.draft");
  else if (post.sync === "pending") syncText = pc("sync.pending");
  else if (post.sync === "slow") syncText = pc("sync.slow");
  else if (post.sync === "failed") syncText = pc("sync.failed");

  return (
    <li className="flex flex-col border-b border-line" data-provenance={post.provenance} data-plaza-post-row={post.postId}>
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={props.onOpen}
          className="relative flex min-h-16 min-w-0 flex-1 items-start gap-2.5 overflow-hidden px-3 py-2.5 pl-3.5 text-left transition-colors duration-150 hover:bg-card motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <span aria-hidden="true" className="absolute inset-y-2 left-1 w-0.5 rounded-full" style={{ backgroundColor: pigment }} />
          <span
            aria-hidden="true"
            data-plaza-post-room-thumb={primaryZone}
            className="mt-0.5 h-9 w-12 shrink-0 rounded-md border border-line bg-panel bg-cover bg-center [forced-colors:hidden]"
            style={{ backgroundImage: `url('${roomArt.src}')` }}
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex w-full items-start gap-1.5">
              {urgent ? <span aria-hidden="true" className="mt-2 h-0.5 w-3 shrink-0 bg-fg" /> : null}
              <GuildIcon size={13} strokeWidth={1.6} aria-hidden="true" className="mt-0.5 shrink-0 text-fg-2" />
              <span id={titleId} className="min-w-0 flex-1 text-sm font-medium text-fg" data-user-content>{post.title}</span>
              {post.provenance === "example" ? <span className="shrink-0 rounded-md border border-dashed border-line-strong px-1.5 text-xs text-fg-3">{pc("ex.tag")}</span> : null}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm tabular-nums text-fg-2">
              {post.studioName ? <span data-user-content>{post.studioName}</span> : null}
              {post.slots.map((slot) => (
                <span key={slot.slotId}>{pc("posts.slotSummary", { role: roleShort(slot.roleCode), filled: slot.filledIds.length, total: slot.requiredCount })}</span>
              ))}
              {pipCount > 0 ? (
                <span aria-hidden="true" data-plaza-post-pips="" className="inline-flex items-center gap-1">
                  {Array.from({ length: pipCount }, (_, index) => (
                    <span
                      key={index}
                      className={
                        index < filledPips
                          ? "size-1.5 rounded-full bg-good"
                          : "size-1.5 rounded-full border border-dashed border-line-strong bg-transparent"
                      }
                    />
                  ))}
                </span>
              ) : null}
              {urgent ? <span className="font-medium text-fg">{pc("posts.urgent")}</span> : null}
            </span>
            {syncText ? <span className="text-sm text-fg-2" data-plaza-sync={guestDraft ? "draft" : post.sync}>{syncText}</span> : null}
          </span>
        </button>
        <button
          type="button"
          data-testid={`plaza-post-walk-${post.postId}`}
          aria-labelledby={`${titleId} ${walkLabelId}`}
          title={pc("people.showOnFloor")}
          onClick={() => props.onShowOnFloor()}
          className={`mr-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center self-center rounded-lg border border-line bg-canvas text-fg-2 transition-colors duration-150 hover:border-line-strong hover:bg-card hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
        >
          <MapPin className="size-4" strokeWidth={1.6} aria-hidden="true" />
          <span id={walkLabelId} className="sr-only">{pc("people.showOnFloor")}</span>
        </button>
      </div>
      {guestDraft || post.sync === "failed" || post.mine ? (
        <div className="flex flex-wrap gap-2 px-3 pb-2.5">
          {guestDraft ? (
            <button type="button" className={smallButton} onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "plaza-post" })}>{pc("sync.loginPost")}</button>
          ) : null}
          {!guestDraft && post.provenance === "local" && post.sync !== "pending" && post.sync !== "slow" && post.sync !== "failed" ? (
            <button type="button" className={smallButton} onClick={retry}>{pc("posts.open")}</button>
          ) : null}
          {post.sync === "failed" && !guestDraft ? <button type="button" className={smallButton} onClick={retry}>{pc("sync.resend")}</button> : null}
          {post.sync === "failed" || guestDraft ? <button type="button" className={smallButton} onClick={() => props.onDiscard(post.postId)}>{pc("sync.discard")}</button> : null}
          {post.mine && post.provenance === "server" ? <button type="button" className={smallButton} onClick={props.onHide}>{pc("posts.hide")}</button> : null}
        </div>
      ) : null}
    </li>
  );
}

export function PlazaPostsTab(props: PlazaPostsTabProps) {
  const { posts, liveness } = props;
  const { pc, zoneLabel } = usePlazaCopy();
  const view = usePlazaStore(useShallow((s) => ({ postView: s.postView, postFilter: s.postFilter, selectedPostId: s.selectedPostId })));
  const { openPostDetail, openComposer, backToPostList, setPostFilter, requestWalkTo, announce } = usePlazaStore(
    useShallow((s) => ({ openPostDetail: s.openPostDetail, openComposer: s.openComposer, backToPostList: s.backToPostList, setPostFilter: s.setPostFilter, requestWalkTo: s.requestWalkTo, announce: s.announce })),
  );
  const [hiddenHere, setHiddenHere] = useState<readonly { id: string; title: string }[]>([]);
  const [zoneFilter, setZoneFilter] = useState<PlazaZoneId | null>(null);

  if (view.postView === "compose") {
    return (
      <PlazaPostComposer
        liveness={liveness}
        primaryId={props.primaryId}
        onSubmit={props.onPost}
        onDone={() => {
          announce(pc("sync.posted"));
          backToPostList();
        }}
        onCancel={backToPostList}
      />
    );
  }

  const selected = view.postView === "detail" ? posts.find((post) => post.postId === view.selectedPostId) : undefined;
  if (selected) {
    return (
      <PlazaPostDetail
        post={selected}
        people={props.people}
        actor={props.actor}
        self={props.self}
        primaryId={props.primaryId}
        assignedToMe={props.assignedToMe}
        onBack={backToPostList}
        onTalkAboutPost={props.onTalkAboutPost}
        onCurrentStepChange={props.onCurrentStepChange}
      />
    );
  }

  const baseVisible = view.postFilter === "mine" ? posts.filter((post) => post.mine) : posts;
  const zoneCounts = new Map<PlazaZoneId, number>();
  for (const post of baseVisible) {
    for (const zone of postRecruitmentZones(post)) {
      zoneCounts.set(zone, (zoneCounts.get(zone) ?? 0) + 1);
    }
  }
  const presentZones = PLAZA_ZONE_ORDER.filter((zoneId) => (zoneCounts.get(zoneId) ?? 0) > 0);
  const effectiveZoneFilter =
    presentZones.length >= 2 && zoneFilter !== null && (zoneCounts.get(zoneFilter) ?? 0) > 0
      ? zoneFilter
      : null;
  if (zoneFilter !== null && effectiveZoneFilter === null) {
    setZoneFilter(null);
  }
  const visible = effectiveZoneFilter ? baseVisible.filter((post) => postRecruitmentZones(post).has(effectiveZoneFilter)) : baseVisible;
  const showEmptyCopy = visible.length === 0 && liveness !== "loading" && liveness !== "down";
  const showQuickCompose = visible.length === 0;
  const open = plazaPrimaryProps(props.primaryId, "post-open");
  const filters: readonly PostFilter[] = ["all", "mine"];
  const selectPostFilter = (next: PostFilter) => {
    setPostFilter(next);
    setZoneFilter(null);
  };

  return (
    <div className="flex min-h-full flex-col [word-break:keep-all]" data-testid="plaza-posts-tab">
      <div className="flex flex-col gap-2 px-3 pt-3">
        <div role="radiogroup" aria-label={pc("tab.posts")} className="inline-flex self-start rounded-lg border border-line p-0.5">
          {filters.map((filter) => {
            const checked = view.postFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                onClick={() => selectPostFilter(filter)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                    event.preventDefault();
                    selectPostFilter(filter === "all" ? "mine" : "all");
                  }
                }}
                className={`min-h-11 min-w-11 rounded-md px-3 text-sm ${FOCUS_RING} ${checked ? "bg-card font-medium text-fg" : "text-fg-2 hover:text-fg"}`}
              >
                {pc(filter === "all" ? "posts.all" : "posts.mine")}
              </button>
            );
          })}
        </div>
        {presentZones.length >= 2 ? (
          <div
            role="group"
            aria-label={pc("posts.zoneFilterGroup")}
            data-testid="plaza-posts-zone-filter"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              data-testid="plaza-posts-zone-all"
              aria-pressed={effectiveZoneFilter === null}
              onClick={() => setZoneFilter(null)}
              className={`${zonePillBase} ${
                effectiveZoneFilter === null
                  ? "border-accent bg-accent-soft font-semibold text-fg"
                  : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
              }`}
            >
              <span>{pc("posts.allZones")}</span>
              <span className="text-[11px] text-fg-3 tabular-nums">{baseVisible.length}</span>
            </button>
            {presentZones.map((zoneId) => {
              const selectedZone = effectiveZoneFilter === zoneId;
              const count = zoneCounts.get(zoneId) ?? 0;
              return (
                <button
                  key={zoneId}
                  type="button"
                  data-testid={`plaza-posts-zone-${zoneId}`}
                  aria-pressed={selectedZone}
                  onClick={() => setZoneFilter(selectedZone ? null : zoneId)}
                  className={`${zonePillBase} ${
                    selectedZone
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: PLAZA_ZONE_PIGMENT[zoneId] }}
                  />
                  <span>{zoneLabel(zoneId)}</span>
                  <span className="text-[11px] text-fg-3 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <p className="text-sm text-fg-3">{view.postFilter === "mine" ? pc("posts.mineNote") : pc("posts.order")}</p>
      </div>
      <ul className="mt-2 flex flex-col border-t border-line">
        {visible.map((post) => (
          <PostRow
            key={post.postId}
            post={post}
            actor={props.actor}
            onOpen={() => openPostDetail(post.postId)}
            onShowOnFloor={() => requestWalkTo({ postId: post.postId })}
            onRetry={props.onRetry}
            onDiscard={props.onDiscard}
            onHide={() => {
              setHiddenHere((list) => [...list, { id: post.postId, title: post.title }]);
              props.onHide(post.postId);
            }}
          />
        ))}
        {hiddenHere
          .filter((item) => !visible.some((post) => post.postId === item.id))
          .map((item) => (
            <li key={`hidden-${item.id}`} className="border-b border-line px-3 py-2.5 text-sm text-fg-2" data-plaza-hidden-note>
              <span className="block text-fg-3" data-user-content>{item.title}</span>
              {pc("posts.hidden")}
            </li>
          ))}
      </ul>
      {showQuickCompose ? (
        <div className="flex flex-col gap-3 px-3 py-4" data-testid="plaza-posts-empty-atelier">
          <div className="flex flex-col gap-1">
            {showEmptyCopy ? <p className="text-sm font-medium text-fg">{pc("posts.empty")}</p> : null}
            <p className="text-xs text-fg-2">{pc("posts.quickAreas")}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {PLAZA_ZONE_ORDER.map((zoneId) => {
              const roomArt = PLAZA_ZONE_ROOM_ART[zoneId];
              const pigment = PLAZA_ZONE_PIGMENT[zoneId];
              return (
                <button
                  key={zoneId}
                  type="button"
                  data-testid={`plaza-empty-compose-zone-${zoneId}`}
                  onClick={() => openComposer(zoneId)}
                  className="group flex min-h-11 flex-col overflow-hidden rounded-lg border border-line bg-card text-left transition-colors duration-150 hover:border-accent motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
                >
                  <div className="w-full overflow-hidden border-b border-line bg-panel [forced-colors:hidden]">
                    <img
                      src={roomArt.src}
                      alt=""
                      width={320}
                      height={180}
                      loading="lazy"
                      decoding="async"
                      className="aspect-video w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 px-2 py-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                      <span aria-hidden="true" className="h-3 w-1 shrink-0 rounded-full" style={{ backgroundColor: pigment }} />
                      {createElement(PLAZA_GUILD_ICONS[zoneId], {
                        size: 13,
                        strokeWidth: 1.6,
                        "aria-hidden": true,
                        className: "shrink-0 text-fg-2",
                      })}
                      <span className="truncate">{zoneLabel(zoneId)}</span>
                    </span>
                    <span className="truncate text-xs text-fg-2">{pc(roomArt.craftSummaryKey)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div className="sticky bottom-[calc(var(--site-bottom-tabs-height,0px)+8px)] mt-auto bg-canvas p-3 lg:bottom-0 lg:bg-panel">
        <button
          type="button"
          onClick={() => openComposer(null)}
          data-plaza-primary={open["data-plaza-primary"]}
          className={`min-h-11 w-full rounded-lg px-4 text-sm font-medium transition-opacity duration-150 ${FOCUS_RING} ${open.className}`}
        >
          {pc("posts.open")}
        </button>
      </div>
    </div>
  );
}
