import { Heart, RotateCcw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

import { apiFetch } from "@/platform/api";
import { CoverCard } from "@/shared/components/cover-card";
import { withCsrfProtection } from "@/shared/lib/csrf";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import type { Title } from "@/shared/lib/types";
import Link from "@/shared/navigation/router-link";

import "./recommend-swipe-deck.css";

const DECK_SIZE = 5;
/** 이만큼 밀거나 이 빠르기로 튕기면 카드가 날아간다. */
const THROW_PX = 96;
const THROW_SPEED = 0.55;
const FLY_MS = 280;

interface RecommendDeckPayload {
  readonly pickedRecs?: readonly Title[];
  readonly tasteRecs?: readonly { readonly title: Title }[];
  readonly popular?: readonly Title[];
}

type Verdict = "like" | "skip";

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 서버가 고른 추천을 다섯 장씩 넘겨 본다. 좋다는 오른쪽, 넘기기는 왼쪽. */
export function RecommendSwipeDeck({ genres, round }: { readonly genres: readonly string[]; readonly round: number }) {
  const bt = useBilingual("RecommendSwipeDeck");
  const ratings = useApp((state) => state.ratings);
  const reads = useApp((state) => state.reads);
  const [pool, setPool] = useState<readonly Title[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [verdicts, setVerdicts] = useState<readonly { id: string; verdict: Verdict }[]>([]);
  const [drag, setDrag] = useState({ x: 0, y: 0, active: false });
  const [flying, setFlying] = useState<Verdict | null>(null);
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const genreKey = genres.join(",");

  useEffect(() => {
    const controller = new AbortController();
    setPool(null);
    setFailed(false);
    apiFetch("/api/recommend", withCsrfProtection({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ picked: genreKey ? genreKey.split(",") : [], seedId: null, ratings, reads }),
      signal: controller.signal,
    }))
      .then((response) => {
        if (!response.ok) throw new Error("recommend failed");
        return response.json() as Promise<RecommendDeckPayload>;
      })
      .then((payload) => {
        const seen = new Set<string>();
        const merged = [...(payload.pickedRecs ?? []), ...(payload.tasteRecs ?? []).map((entry) => entry.title), ...(payload.popular ?? [])]
          .filter((title) => (seen.has(title.id) ? false : (seen.add(title.id), true)));
        setPool(merged);
      })
      .catch((error: unknown) => {
        if ((error as Error)?.name !== "AbortError") setFailed(true);
      });
    return () => controller.abort();
    // 평가가 바뀔 때마다 다시 받지 않는다. 장르와 뽑기 차례만 본다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genreKey]);

  useEffect(() => {
    setIndex(0);
    setVerdicts([]);
  }, [round, genreKey]);

  const deck = pool ? Array.from({ length: Math.min(DECK_SIZE, pool.length) }, (_, slot) => pool[(round * DECK_SIZE + slot) % pool.length]!) : [];
  const current = deck[index];
  const liked = deck.filter((title) => verdicts.some((entry) => entry.id === title.id && entry.verdict === "like"));

  const decide = (verdict: Verdict) => {
    if (!current || flying) return;
    const finish = () => {
      setVerdicts((prev) => [...prev, { id: current.id, verdict }]);
      setIndex((value) => value + 1);
      setFlying(null);
      setDrag({ x: 0, y: 0, active: false });
    };
    if (reducedMotion()) return finish();
    setFlying(verdict);
    window.setTimeout(finish, FLY_MS);
  };
  const undo = () => {
    if (index === 0 || flying) return;
    setVerdicts((prev) => prev.slice(0, -1));
    setIndex((value) => value - 1);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (flying) return;
    start.current = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDrag({ x: 0, y: 0, active: true });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    setDrag({ x: event.clientX - start.current.x, y: (event.clientY - start.current.y) * 0.4, active: true });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = event.clientX - from.x;
    const speed = Math.abs(dx) / Math.max(16, event.timeStamp - from.t);
    if (Math.abs(dx) > THROW_PX || (Math.abs(dx) > 24 && speed > THROW_SPEED)) decide(dx > 0 ? "like" : "skip");
    else setDrag({ x: 0, y: 0, active: false });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") { event.preventDefault(); decide("like"); }
    if (event.key === "ArrowLeft") { event.preventDefault(); decide("skip"); }
    if ((event.key === "Backspace" || event.key === "z") && index > 0) { event.preventDefault(); undo(); }
  };

  if (failed) return <p role="alert" className="py-8 text-center text-sm text-fg-2">{bt("추천을 못 불러왔어요", "Couldn't load picks")}</p>;
  if (!pool) return <div className="swipe-deck" aria-busy="true"><div className="swipe-deck__card skeleton" /></div>;
  if (deck.length === 0) return <p role="status" className="py-8 text-center text-sm text-fg-2">{bt("아직 추천이 없어요", "No picks yet")}</p>;

  const lean = flying === "like" ? 1 : flying === "skip" ? -1 : Math.max(-1, Math.min(1, drag.x / THROW_PX));
  const topStyle = {
    "--drag-x": flying ? `${lean * 140}vw` : `${drag.x}px`,
    "--drag-y": `${drag.y}px`,
    "--tilt": flying ? `${lean * 28}deg` : `${drag.x / 14}deg`,
  } as CSSProperties;

  return (
    <div className="swipe-deck-wrap">
      {current ? (
        <div
          className="swipe-deck"
          role="group"
          tabIndex={0}
          aria-roledescription={bt("카드 더미", "card stack")}
          aria-label={bt(`${index + 1}/${deck.length} ${current.title}. 오른쪽 화살표 좋다, 왼쪽 넘기기`, `${index + 1}/${deck.length} ${current.title}. Right arrow like, left skip`)}
          onKeyDown={onKeyDown}
        >
          {deck.slice(index + 1, index + 3).reverse().map((title, back) => (
            <div key={title.id} className="swipe-deck__card is-under" data-depth={deck.slice(index + 1, index + 3).length - back} aria-hidden="true">
              <CoverCard title={title} size="md" as="div" titleAs="div" hideOverlayText className="w-full" />
            </div>
          ))}
          <div
            key={current.id}
            className="swipe-deck__card is-top"
            data-dragging={drag.active && !flying}
            data-flying={flying ?? undefined}
            style={topStyle}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <CoverCard title={current} size="md" as="div" titleAs="div" className="w-full" priority />
            <span className="swipe-deck__stamp" data-kind="like" style={{ opacity: Math.max(0, lean) }} aria-hidden="true">{bt("좋다", "Like")}</span>
            <span className="swipe-deck__stamp" data-kind="skip" style={{ opacity: Math.max(0, -lean) }} aria-hidden="true">{bt("넘김", "Skip")}</span>
          </div>
        </div>
      ) : (
        <div className="swipe-deck__done" role="status">
          {liked.length > 0 ? (
            <ul className="swipe-deck__liked" aria-label={bt("좋다고 한 작품", "Liked")}>
              {liked.map((title) => (
                <li key={title.id}>
                  <Link href={`/title/${title.slug}`} className="block" aria-label={title.title}>
                    <CoverCard title={title} size="sm" as="div" titleAs="div" hideOverlayText className="w-full" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-fg-2">{bt("다 넘겼어요", "All skipped")}</p>}
        </div>
      )}
      <div className="swipe-deck__controls">
        <button type="button" className="swipe-deck__btn" data-kind="skip" onClick={() => decide("skip")} disabled={!current} aria-label={bt("넘기기", "Skip")}>
          <X size={26} strokeWidth={2.6} aria-hidden="true" />
        </button>
        <span className="swipe-deck__count numeral" aria-hidden="true">{Math.min(index + 1, deck.length)}/{deck.length}</span>
        <button type="button" className="swipe-deck__btn" data-kind="like" onClick={() => decide("like")} disabled={!current} aria-label={bt("좋다", "Like")}>
          <Heart size={24} strokeWidth={2.6} aria-hidden="true" />
        </button>
        <button type="button" className="swipe-deck__btn is-small" onClick={undo} disabled={index === 0} aria-label={bt("되돌리기", "Undo")}>
          <RotateCcw size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
