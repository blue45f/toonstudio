import * as Dialog from "@radix-ui/react-dialog";
import { Play, Volume2, X } from "lucide-react";
import { useState } from "react";

import { RequestedMedia } from "@/shared/components/RequestedMedia";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./home-film.css";

const FILM = "/brand/ink-tide/films/seagull";

function FilmPlayer() {
  const bt = useBilingual("HomeFilm");
  // 재생 중 화면을 돌려도 다른 영상을 처음부터 받지 않는다.
  const [portrait] = useState(() => window.matchMedia?.("(orientation: portrait) and (max-width: 47.99rem)").matches ?? false);
  const film = portrait ? FILM + "-portrait" : FILM;

  return (
    <Dialog.Content className="home-film" data-portrait={portrait} data-slot="dialog-content">
      <div className="home-film__heading">
        <Dialog.Title className="home-film__title">{bt("종이 밖으로", "Off the Page")}</Dialog.Title>
        <Dialog.Close className="home-film__close" aria-label={bt("단편 닫기", "Close film")}>
          <X size={21} aria-hidden="true" />
        </Dialog.Close>
      </div>
      <RequestedMedia
        kind="video"
        src={film + ".mp4"}
        label={bt("종이 밖으로", "Off the Page")}
        captionsKo={film + ".ko.vtt"}
        captionsEn={film + ".en.vtt"}
      />
      <Dialog.Description className="home-film__description">
        {bt("스케치북에 그린 갈매기가 종이를 벗어나 노을 진 바다로 날아가요.", "A gull lifts off a sketchbook page and flies over the bay at sunset.")}
      </Dialog.Description>
    </Dialog.Content>
  );
}

export function HomeFilm() {
  const bt = useBilingual("HomeFilm");
  return (
    <Dialog.Root>
      <Dialog.Trigger className="home-cover__film">
        <Play size={15} fill="currentColor" aria-hidden="true" />
        {bt("8초 단편 보기", "Watch 8s film")}
        <Volume2 size={16} aria-hidden="true" />
        <span className="sr-only">{bt("소리 포함", "with sound")}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="home-film__backdrop" data-slot="dialog-overlay" />
        <FilmPlayer />
      </Dialog.Portal>
    </Dialog.Root>
  );
}
