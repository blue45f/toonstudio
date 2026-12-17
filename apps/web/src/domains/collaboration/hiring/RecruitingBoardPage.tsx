import { ExternalLink, FileUser, LogIn, Megaphone, Undo2, UsersRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useSearchParams } from "react-router-dom";

import { APPLICATION_STATUS } from "@toonstudio/contracts/collaboration";

import { HiringWorkspacePage } from "./HiringWorkspacePage";
import "./recruiting-board.css";

import type { ApplicationStatus, CollaborationApplication } from "@toonstudio/contracts/collaboration";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { getApiErrorMessage } from "@/platform/api";
import { collaborationClient } from "@/platform/collaboration-client";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { Container } from "@/shared/components/section";
import { TeamAreaNavigation } from "@/shared/components/TeamAreaNavigation";
import { saveCollaborationOnboarding } from "@/shared/lib/collaboration-onboarding";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";

const SCOPE = "domains.collaboration.hiring.RecruitingBoardPage";

/** 칸 순서는 계약의 지원 상태 순서를 따른다. 철회는 지원자만 하므로 보기만 한다. */
export const BOARD_COLUMNS = ["submitted", "shortlisted", "selected", "declined", "withdrawn"] as const satisfies readonly ApplicationStatus[];
type Column = (typeof BOARD_COLUMNS)[number];
type Movable = Exclude<Column, "withdrawn">;
const COLUMN_EN: Record<Column, string> = { submitted: "Applied", shortlisted: "Talking", selected: "Joined", declined: "Not selected", withdrawn: "Withdrawn" };
/** 끌기로 볼 만큼 움직여야 집는다. 그보다 짧으면 누름이다. */
const DRAG_START = 6;
const UNDO_MS = 6000;

export interface BoardCard extends CollaborationApplication { readonly postTitle: string }
interface Drag { readonly id: string; readonly startX: number; readonly startY: number; dx: number; dy: number; lifted: boolean; over: Column | null }
interface Undo { readonly card: BoardCard; readonly from: Movable; readonly to: Movable }

const movable = (column: Column | null): column is Movable => column !== null && column !== "withdrawn";

/** /team/recruiting: 받은 지원 보드. 이력서·제안 같은 예전 칸은 ?panel= 주소로 그대로 열린다. */
export function RecruitingPage() {
  const [params] = useSearchParams();
  return params.has("panel") || params.has("room") ? <HiringWorkspacePage /> : <RecruitingBoardPage />;
}

export function RecruitingBoardPage() {
  const bt = useBilingual(SCOPE);
  const actor = useApp((state) => state.userId);
  const more: MoreItem[] = [
    { label: bt("공개 구인", "Open gigs"), icon: UsersRound, to: "/collaborate" },
    { label: bt("이력서·제안", "Resumes · offers"), icon: FileUser, to: "/team/recruiting?panel=resumes" },
  ];
  return (
    <Container size="wide" className="py-6 sm:py-8">
      <TeamAreaNavigation />
      {actor ? (
        <>
          <SceneHead scene="pinboard" size="strip" className="my-4" title={bt("구인 관리", "Recruiting")} titleId="recruiting-board-title"
            action={{ label: bt("올리기", "Post"), icon: Megaphone, to: "/collaborate/new" }} more={more} moreLabel={bt("더보기", "More")} />
          <Board key={actor} />
        </>
      ) : (
        <SceneHead scene="pinboard" className="my-4" title={bt("구인 관리", "Recruiting")} titleId="recruiting-board-title"
          action={{ label: bt("로그인", "Log in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "team-recruiting", mode: "login" }) }} />
      )}
    </Container>
  );
}

function Board() {
  const bt = useBilingual(SCOPE);
  const [cards, setCards] = useState<BoardCard[] | null>(null);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [held, setHeld] = useState<{ id: string; target: Movable } | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [said, setSaid] = useState("");
  const label = (column: Column) => bt(APPLICATION_STATUS[column], COLUMN_EN[column]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const list = await collaborationClient.list({ view: "mine" }, controller.signal);
        const groups = await Promise.all(list.items.map((post) =>
          collaborationClient.applications(post.id, controller.signal)
            .then((items) => items.map((item) => ({ ...item, postTitle: post.title })))
            .catch(() => [] as BoardCard[])));
        if (!controller.signal.aborted) setCards(groups.flat());
      } catch (cause) {
        const message = await getApiErrorMessage(cause, bt("지원서를 불러오지 못했어요.", "Couldn't load applications."));
        if (!controller.signal.aborted) setError(message);
      }
    })();
    return () => controller.abort();
  }, [bt]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undo]);

  function place(id: string, status: Column) {
    setCards((current) => current?.map((card) => (card.id === id ? { ...card, status } : card)) ?? current);
    setSettled(id);
    window.setTimeout(() => setSettled((value) => (value === id ? null : value)), 260);
  }

  async function move(card: BoardCard, to: Movable, remember = true) {
    const from = card.status;
    if (from === to || from === "withdrawn") return;
    place(card.id, to);
    setUndo(remember ? { card, from, to } : null);
    setSaid(bt(`${card.applicantName || "지원자"} → ${APPLICATION_STATUS[to]}`, `${card.applicantName || "Applicant"} → ${COLUMN_EN[to]}`));
    try {
      await collaborationClient.applicationStatus(card.postId, card.id, to);
      if (to === "selected") {
        try {
          saveCollaborationOnboarding(sessionStorage, { postId: card.postId, applicationId: card.id, candidateUserId: card.userId, candidateName: card.applicantName || "창작자", candidateContact: card.contact });
        } catch { /* 상태는 이미 저장됐다. 온보딩은 사람 화면에서 다시 이어진다. */ }
      }
    } catch (cause) {
      place(card.id, from);
      setUndo(null);
      setError(await getApiErrorMessage(cause, bt("옮기지 못했어요.", "Couldn't move it.")));
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>, card: BoardCard) {
    if (card.status === "withdrawn" || event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = { id: card.id, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0, lifted: false, over: card.status };
  }
  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = dragRef.current;
    if (!current) return;
    current.dx = event.clientX - current.startX;
    current.dy = event.clientY - current.startY;
    if (!current.lifted && Math.hypot(current.dx, current.dy) < DRAG_START) return;
    current.lifted = true;
    const self = event.currentTarget.closest("[data-board-card]");
    const hit = (document.elementsFromPoint?.(event.clientX, event.clientY) ?? [])
      .find((element) => !self?.contains(element) && element.closest("[data-board-column]"));
    current.over = (hit?.closest("[data-board-column]")?.getAttribute("data-board-column") as Column | null) ?? null;
    setDrag({ ...current });
  }
  function onPointerUp(card: BoardCard) {
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (current?.lifted && movable(current.over)) void move(card, current.over);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, card: BoardCard) {
    if (card.status === "withdrawn") return;
    const targets = BOARD_COLUMNS.filter(movable);
    if (event.key === " ") {
      event.preventDefault();
      if (held?.id === card.id) {
        setHeld(null);
        void move(card, held.target);
      } else {
        const start = movable(card.status) ? card.status : "submitted";
        setHeld({ id: card.id, target: start });
        setSaid(bt(`집음: ${card.applicantName || "지원자"}. ←→로 칸 고르고 Space로 놓기`, `Picked ${card.applicantName || "applicant"}. ←→ to choose, Space to drop`));
      }
    } else if (held?.id === card.id && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
      event.preventDefault();
      const index = targets.indexOf(held.target) + (event.key === "ArrowRight" ? 1 : -1);
      const target = targets[Math.max(0, Math.min(targets.length - 1, index))] ?? held.target;
      setHeld({ id: card.id, target });
      setSaid(label(target));
    } else if (held?.id === card.id && event.key === "Escape") {
      event.preventDefault();
      setHeld(null);
      setSaid(bt("취소", "Cancelled"));
    }
  }

  const over = drag?.lifted ? drag.over : held ? held.target : null;
  const activeId = drag?.lifted ? drag.id : held?.id ?? null;

  if (error && !cards) return <p role="alert" className="recruit-board__note">{error}</p>;
  if (!cards) return <div role="status" aria-label={bt("불러오는 중", "Loading")} className="recruit-board__columns" aria-busy="true">{BOARD_COLUMNS.map((column) => <div key={column} className="recruit-board__column skeleton" />)}</div>;
  if (cards.length === 0) {
    return (
      <figure className="recruit-board__empty">
        <ScenePanel scene="pinboard" ratio="wide" decorative />
        <figcaption>{bt("아직 받은 지원이 없어요", "No applications yet")}</figcaption>
      </figure>
    );
  }

  return (
    <section aria-labelledby="recruiting-board-title" className="recruit-board">
      {error ? <p role="alert" className="recruit-board__note">{error}</p> : null}
      <p className="sr-only" aria-live="assertive">{said}</p>
      <div className="recruit-board__columns">
        {BOARD_COLUMNS.map((column) => {
          const items = cards.filter((card) => card.status === column);
          const isOver = over === column && activeId !== null;
          return (
            <section key={column} data-board-column={column} aria-label={label(column)}
              className={cn("recruit-board__column", isOver && movable(column) && "is-over", column === "withdrawn" && "is-locked")}>
              <h2 className="recruit-board__head"><span>{label(column)}</span><span className="recruit-board__count">{items.length}</span></h2>
              <ul className="recruit-board__list">
                {items.map((card) => {
                  const lifted = drag?.lifted && drag.id === card.id;
                  const isHeld = held?.id === card.id;
                  const name = card.applicantName || bt("창작자", "Creator");
                  const menu: MoreItem[] = [
                    ...BOARD_COLUMNS.filter((target): target is Movable => movable(target) && target !== card.status)
                      .map((target) => ({ id: target, label: `→ ${label(target)}`, onSelect: () => { void move(card, target); } })),
                    { label: bt("공고 보기", "Open post"), icon: ExternalLink, to: `/collaborate/${card.postId}` },
                    ...(card.status === "selected" ? [{ label: bt("팀 연결", "Connect team"), icon: UsersRound, to: `/team/people?onboard=${encodeURIComponent(card.id)}` }] : []),
                  ];
                  return (
                    <li key={card.id} data-board-card={card.id}
                      className={cn("recruit-card", lifted && "is-lifted", isHeld && "is-held", settled === card.id && "is-settled", card.status === "withdrawn" && "is-locked")}
                      style={lifted ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(-3deg) scale(1.04)` } : undefined}>
                      <button type="button" className="recruit-card__grip" aria-roledescription={bt("옮길 수 있는 카드", "Movable card")}
                        aria-pressed={card.status === "withdrawn" ? undefined : isHeld}
                        aria-label={`${name} · ${card.postTitle} · ${label(card.status)}`}
                        onPointerDown={(event) => onPointerDown(event, card)} onPointerMove={onPointerMove}
                        onPointerUp={() => onPointerUp(card)} onPointerCancel={() => { dragRef.current = null; setDrag(null); }}
                        onKeyDown={(event) => onKeyDown(event, card)} onBlur={() => { if (isHeld) setHeld(null); }}>
                        <span className="recruit-card__face" aria-hidden="true">{name.slice(0, 1)}</span>
                        <span className="recruit-card__text"><strong>{name}</strong><small>{card.postTitle}</small></span>
                      </button>
                      {card.status === "withdrawn" ? null : <MoreMenu label={bt(`${name} 옮기기`, `Move ${name}`)} items={menu} className="recruit-card__more" />}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {undo ? (
        <div role="status" className="recruit-board__undo">
          <span>{bt(`${undo.card.applicantName || "지원자"} → ${APPLICATION_STATUS[undo.to]}`, `${undo.card.applicantName || "Applicant"} → ${COLUMN_EN[undo.to]}`)}</span>
          <button type="button" onClick={() => { const back = undo; setUndo(null); void move({ ...back.card, status: back.to }, back.from, false); }}>
            <Undo2 size={18} aria-hidden="true" />{bt("되돌리기", "Undo")}
          </button>
        </div>
      ) : null}
    </section>
  );
}
