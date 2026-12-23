import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ArrowRight, BookOpen, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { TitleCard } from "@/shared/components/title-card";
import { TitlePoster } from "@/shared/components/title-poster";
import type { Title } from "@/shared/lib/types";
import Link from "@/shared/navigation/router-link";

import { useCollectionText } from "./public-collection-i18n";
import { canPreviewWork, previewWorkId } from "./public-collection-view";

/** 처음 보여 줄 표지 수. 나머지는 "더 보기"로 편다. */
const FIRST_WORKS = 12;

export function PublicCollectionWorks({ titles }: { titles: readonly Title[] }) {
  const text = useCollectionText();
  const location = useLocation();
  const navigate = useNavigate();
  const origin = useId();
  const opener = useRef<HTMLButtonElement | null>(null);
  const closing = useRef(false);
  const [visible, setVisible] = useState(FIRST_WORKS);
  const grid = useRef<HTMLUListElement>(null);
  const firstAdded = useRef<number | null>(null);
  const available = useMemo(() => titles.filter(canPreviewWork), [titles]);
  const id = previewWorkId(location.state, origin);
  const index = available.findIndex((title) => title.id === id);
  const current = available[index];

  useEffect(() => {
    if (firstAdded.current == null) return;
    grid.current?.children[firstAdded.current]?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    firstAdded.current = null;
  }, [visible]);

  function inspect(title: Title, button?: HTMLButtonElement) {
    if (button) {
      opener.current = button;
      closing.current = false;
    }
    const { pathname, search, hash } = location;
    // 처음에만 방문 기록을 쌓는다. 작품을 여럿 넘겨도 뒤로 한 번에 원래 목록으로 돌아간다.
    void navigate({ pathname, search, hash }, {
      state: { collectionOrigin: origin, collectionWork: title.id },
      replace: !button,
      preventScrollReset: true,
    });
  }

  function advance(step: number) {
    if (available.length < 2) return;
    inspect(available[(index + step + available.length) % available.length]);
  }

  return (
    <section className="collection-works" aria-label={text("works")}>
      <h2 className="sr-only">{text("works")}</h2>
      <ul ref={grid} className="collection-works-grid">
        {titles.slice(0, visible).map((title, position) => (
          <li key={title.id}>
            <TitleCard title={title} size="sm" index={position} />
            {canPreviewWork(title) && (
              <button type="button" className="collection-works-inspect" aria-haspopup="dialog"
                aria-label={text("previewTitle", { title: title.title })}
                onClick={(event) => inspect(title, event.currentTarget)}>
                <BookOpen size={18} aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
      {titles.length > visible ? (
        <button type="button" className="collection-works-more" onClick={() => {
          firstAdded.current = visible;
          setVisible((count) => count + FIRST_WORKS);
        }}>
          {text("more", { count: titles.length - visible })}
        </button>
      ) : null}
      <Dialog.Root open={Boolean(current)} onOpenChange={(open) => {
        if (!open && current && !closing.current) {
          closing.current = true;
          void navigate(-1);
        }
      }}>
        {current && (
          <Dialog.Portal>
            <Dialog.Overlay data-slot="dialog-overlay" className="collection-peek-shade" />
            <Dialog.Content
              data-slot="dialog-content"
              className="collection-peek"
              onOpenAutoFocus={() => { closing.current = false; }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
              }}
              onKeyDown={(event) => {
                if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || available.length < 2) return;
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const step = event.key === "ArrowLeft" ? -1 : 1;
                advance(document.documentElement.dir === "rtl" ? -step : step);
              }}
            >
              <header className="collection-peek-bar">
                <span>{text("preview")} <bdi>{index + 1} / {available.length}</bdi></span>
                <Dialog.Close type="button" data-slot="dialog-close" aria-label={text("close")}>
                  <X size={21} aria-hidden />
                </Dialog.Close>
              </header>
              <div className="collection-peek-body" key={current.id}>
                <div className="collection-peek-art">
                  <TitlePoster title={current} size="md" titleAs="div" hideOverlayText />
                </div>
                <div className="collection-peek-info">
                  <div className="collection-peek-meta">
                    <span>{current.ageRating === "all" ? text("allAges") : text("age", { age: current.ageRating })}</span>
                    {current.releaseYear > 0 && <span>{current.releaseYear}</span>}
                    {current.totalEpisodes != null && current.totalEpisodes > 0 && (
                      <span>{text(current.totalEpisodes === 1 ? "oneEpisode" : "episodes", { count: current.totalEpisodes })}</span>
                    )}
                  </div>
                  <Dialog.Title data-slot="dialog-title" aria-live="polite">{current.title}</Dialog.Title>
                  <p>
                    {current.artist && current.artist !== current.author
                      ? text("byline", { author: current.author, artist: current.artist })
                      : current.author}
                  </p>
                  {current.genres?.length > 0 && <p>{current.genres.join(" · ")}</p>}
                </div>
                <Dialog.Description data-slot="dialog-description" className="collection-peek-story">
                  {current.synopsis || text("untitled")}
                </Dialog.Description>
              </div>
              <footer className="collection-peek-bar">
                {available.length > 1 && (
                  <div className="collection-peek-steps">
                    <button type="button" onClick={() => advance(-1)} aria-label={text("previous")} aria-keyshortcuts="ArrowLeft">
                      <ArrowLeft size={20} aria-hidden />
                    </button>
                    <button type="button" onClick={() => advance(1)} aria-label={text("next")} aria-keyshortcuts="ArrowRight">
                      <ArrowRight size={20} aria-hidden />
                    </button>
                  </div>
                )}
                <Link href={"/title/" + encodeURIComponent(current.slug)} replace
                  data-route-return-focus={"catalog-title:" + current.id} className="collection-primary">
                  {text("detail")} <ArrowRight size={17} aria-hidden />
                </Link>
              </footer>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </section>
  );
}
