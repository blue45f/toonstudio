/**
 * 수업용 합평 보드 시트: 학원·학과가 수업 보드를 만들고 서버가 준 참여 코드를 받는다.
 * 서버 시드 수업(acad-seed-01)은 그리지 않는다. 만들지 못하면 그렇게 말한다 — 참여 코드를 지어내지 않는다.
 */

import { Check, Copy, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import type { AcademyClassroomView } from "@/platform/studio-ecosystem-client";

import { usePlazaCopy } from "./plaza-copy";
import { PLAZA_ZONE_PIGMENT } from "./plaza-guild-icons";
import { isSeedClassroomId } from "./plaza-provenance";
import { PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
import type { PlazaActor } from "./plaza-types";
import { copyText } from "./steps/plaza-step-ui";

export interface PlazaClassBoardSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly actor: PlazaActor;
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const FIELD = `min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-3 text-sm text-fg placeholder:text-fg-3 ${FOCUS}`;

type ListState = { kind: "loading" } | { kind: "ready"; items: readonly AcademyClassroomView[] } | { kind: "error" };

export function PlazaClassBoardSheet({ open, onClose, actor }: PlazaClassBoardSheetProps) {
  const { pc, isKo } = usePlazaCopy();
  const L = (ko: string, en: string) => (isKo ? ko : en);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [institution, setInstitution] = useState("");
  const [course, setCourse] = useState("");
  const [cohort, setCohort] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: "made"; room: AcademyClassroomView } | { kind: "fail" } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopyCode = async (code: string) => {
    const ok = await copyText(code);
    if (ok) {
      setCopiedCode(code);
      window.setTimeout(() => {
        setCopiedCode((current) => (current === code ? null : current));
      }, 2000);
    }
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    setList({ kind: "loading" });
    studioEcosystemClient.listAcademyClassrooms().then(
      (res) => {
        if (active) setList({ kind: "ready", items: (Array.isArray(res.items) ? res.items : []).filter((room) => !isSeedClassroomId(room.classroomId)) });
      },
      () => {
        if (active) setList({ kind: "error" });
      },
    );
    return () => {
      active = false;
    };
  }, [open, reloadKey]);

  const handleDialogKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = panelRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input, select, [href]");
    if (!focusables || focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (event: KeyboardEvent) => handleDialogKey(event);
    panel.addEventListener("keydown", onKeyDown);
    panel.querySelector<HTMLElement>("input, button")?.focus();
    return () => {
      panel.removeEventListener("keydown", onKeyDown);
      opener?.focus();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const valid = institution.trim().length >= 2 && course.trim().length >= 2 && cohort >= 1;

  const create = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setResult(null);
    const instructor = actor.displayName?.trim() || pc("self.fallbackName", { id: actor.userId ? actor.userId.slice(0, 4) : "" });
    try {
      const room = await studioEcosystemClient.createAcademyClassroom({ institutionName: institution.trim(), courseTitle: course.trim(), instructorName: instructor, cohortSize: cohort });
      setResult({ kind: "made", room });
      setList((prev) => (prev.kind === "ready" ? { kind: "ready", items: [room, ...prev.items] } : prev));
      setInstitution("");
      setCourse("");
      setCohort(0);
    } catch {
      setResult({ kind: "fail" });
    } finally {
      setBusy(false);
    }
  };

  // 라우트의 격리된 쌓임 맥락을 벗어나 전역 내비게이션까지 모달 배경으로 덮는다.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--color-overlay)] md:items-center" data-testid="plaza-class-board-sheet">
      <button type="button" tabIndex={-1} aria-label={L("닫기", "Close")} className="absolute inset-0" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[85dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-raised p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-[var(--elevation-2)] md:rounded-2xl md:pb-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id={titleId} className="text-base font-medium text-fg">
              {pc("class.title")}
            </h2>
            <p className="text-xs text-fg-2 [word-break:keep-all]">
              {L("학원·학과 수업에서 원고를 함께 보는 보드예요. 만든 보드는 광장을 보는 사람 모두에게 보여요.", "A board for reviewing pages together in a class. Boards you make are visible to everyone on the plaza.")}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={L("닫기", "Close")} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-2 hover:text-fg ${FOCUS}`}>
            <X className="size-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div
          data-testid="plaza-class-room-banner"
          className="relative overflow-hidden rounded-xl border border-line bg-canvas [forced-colors:hidden]"
        >
          <span
            aria-hidden="true"
            className="block h-16 w-full bg-card bg-cover bg-center"
            style={{ backgroundImage: `url('${PLAZA_ZONE_ROOM_ART["story-directing"].src}')` }}
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1"
            style={{ backgroundColor: PLAZA_ZONE_PIGMENT["story-directing"] }}
          />
        </div>

        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-fg-2 sm:col-span-2">
            {L("학원·학과", "School or department")}
            <input className={FIELD} value={institution} placeholder={L("예: ○○대 만화창작과", "e.g. City College, Comics")} data-user-content onChange={(e) => setInstitution(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-fg-2">
            {L("수업 이름", "Class name")}
            <input className={FIELD} value={course} placeholder={L("예: 2학기 창작실습", "e.g. Fall studio")} data-user-content onChange={(e) => setCourse(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-fg-2">
            {L("수강 인원", "Students")}
            <input className={`${FIELD} tabular-nums`} type="number" min={1} max={200} inputMode="numeric" value={cohort > 0 ? cohort : ""} onChange={(e) => setCohort(Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))))} />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={!valid || busy} data-testid="create-academy-classroom-btn" className={`inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-panel px-4 text-sm text-fg hover:bg-card disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}>
              {busy ? L("만드는 중", "Creating") : L("보드 만들기", "Create board")}
            </button>
          </div>
        </form>

        {result ? (
          <div role="status" className={`flex flex-wrap items-center justify-between gap-2 text-sm ${result.kind === "fail" ? "text-bad" : "text-fg"}`} data-plaza-class-result={result.kind}>
            {result.kind === "fail" ? (
              <span>{pc("class.fail")}</span>
            ) : (
              <>
                <span>
                  {L("보드를 만들었어요 · 참여 코드 ", "Board created · join code ")}
                  <span className="font-mono tabular-nums">{result.room.inviteCode}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode(result.room.inviteCode)}
                  className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg hover:border-accent hover:text-accent ${FOCUS}`}
                >
                  {copiedCode === result.room.inviteCode ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                  <span>{copiedCode === result.room.inviteCode ? L("복사됨", "Copied") : L("코드 복사", "Copy code")}</span>
                </button>
              </>
            )}
          </div>
        ) : null}

        <section className="flex flex-col gap-2" aria-label={L("만든 보드", "Boards")}>
          {list.kind === "loading" ? <p className="text-sm text-fg-2">{L("불러오는 중", "Loading")}</p> : null}
          {list.kind === "error" ? (
            <p className="flex flex-wrap items-center gap-2 text-sm text-fg-2" role="alert">
              {L("보드 목록을 불러오지 못했어요", "Couldn't load the boards")}
              <button type="button" onClick={() => setReloadKey((n) => n + 1)} className={`min-h-11 rounded-lg border border-line px-3 text-sm text-fg hover:bg-card ${FOCUS}`}>
                {pc("act.retry")}
              </button>
            </p>
          ) : null}
          {list.kind === "ready" && list.items.length === 0 ? <p className="text-sm text-fg-2">{L("아직 만든 보드가 없어요", "No boards yet")}</p> : null}
          {list.kind === "ready" && list.items.length > 0 ? (
            <ul className="flex flex-col divide-y divide-line">
              {list.items.map((room) => (
                <li key={room.classroomId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0 [word-break:keep-all]">
                    <span className="font-medium text-fg" data-user-content>
                      {room.institutionName}
                    </span>
                    <span className="text-fg-2" data-user-content>
                      {" · "}
                      {room.courseTitle}
                    </span>
                    <span className="text-fg-3 tabular-nums">{L(` · ${room.cohortSize}명`, ` · ${room.cohortSize} students`)}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs tabular-nums text-fg-2">{room.inviteCode}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(room.inviteCode)}
                      aria-label={L(`${room.inviteCode} 참여 코드 복사`, `Copy join code ${room.inviteCode}`)}
                      className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-canvas px-2 text-xs text-fg-2 hover:border-accent hover:text-accent ${FOCUS}`}
                    >
                      {copiedCode === room.inviteCode ? <Check className="size-3.5 text-good" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>,
    document.body,
  );
}
