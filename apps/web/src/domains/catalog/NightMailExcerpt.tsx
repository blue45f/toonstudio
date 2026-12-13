import { ArrowRight, ChevronDown, ChevronUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { NIGHT_MAIL_PANELS } from "@/shared/components/site-experience/night-mail-art";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSaveData } from "@/shared/lib/use-save-data";
import Link from "@/shared/navigation/router-link";

import "./night-mail-excerpt.css";

const captions = {
  11: ["자정, 마지막 편지를 배달했다.", "At midnight, I delivered the last letter."],
  12: ["받는 사람도, 보낸 사람도… 나?", "To me… from me?"],
  13: ["편지를 펼치자, 푸른 잉크 속에 내일 밤의 서울이 보였다.", "I unfolded the letter. There in the blue ink was Seoul, one night from now."],
} as const;

/** 봉투와 초승달은 11화의 봉인과 13화에서 뜯어진 편지를 잇는 표식이다. */
function Envelope() {
  return (
    <svg className="night-mail__seal" width="60" height="48" viewBox="0 0 60 48" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 21 26 6Q29 4 32 6L53 21V43H5Z" className="night-mail__back" />
      <g className="night-mail__letter">
        <path d="M13 33V12H45V33Z" />
        <path d="M19 18H35M19 22H28" />
      </g>
      <path d="M5 21 29 33 53 21V43H5Z" className="night-mail__front" />
      <path d="m5 43 17-13m31 13L36 30" />
      <circle cx="29" cy="32" r="6.5" className="night-mail__wax" />
      <path d="M29 28a4 4 0 1 0 4 5 4 4 0 0 1-4-5Z" className="night-mail__moon" stroke="none" />
      <path d="M51 3v8m-4-4h8m-50 3v4m-2-2h4" />
    </svg>
  );
}

function ThreePanels() {
  const bt = useBilingual("NightMailExcerpt");
  const saveData = useSaveData();
  const [failed, setFailed] = useState<ReadonlySet<number>>(() => new Set());
  return (
    <div className="night-mail__strip">
      {NIGHT_MAIL_PANELS.map((panel) => {
        const caption = captions[panel.episode];
        const withArt = !saveData && !failed.has(panel.episode);
        const description = bt(panel.alt[0], panel.alt[1]);
        return (
          <figure key={panel.episode} data-panel={panel.episode} data-with-art={withArt}>
            {withArt ? (
              <img
                src={panel.src}
                width={panel.width}
                height={panel.height}
                alt={description}
                loading="lazy"
                decoding="async"
                onError={() => setFailed((before) => new Set(before).add(panel.episode))}
              />
            ) : <p className="night-mail__description">{description}</p>}
            <figcaption>{bt(caption[0], caption[1])}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

/** 추천 데이터와 독립된 연재 실습의 예고편. 읽기 전에는 이미지나 개인 원고를 열지 않는다. */
export function NightMailExcerpt() {
  const bt = useBilingual("NightMailExcerpt");
  const book = useRef<HTMLDetailsElement>(null);
  const handle = useRef<HTMLElement>(null);
  const [reading, setReading] = useState(false);

  const close = useCallback(() => {
    if (book.current) book.current.open = false;
    handle.current?.focus();
  }, []);

  useEffect(() => {
    const panel = book.current;
    if (!reading || !panel) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.stopPropagation();
      close();
    };
    panel.addEventListener("keydown", escape);
    return () => panel.removeEventListener("keydown", escape);
  }, [close, reading]);

  return (
    <details
      ref={book}
      className="night-mail"
      aria-label={bt("예시 웹툰 미리보기", "Preview the sample webtoon")}
      onToggle={(event) => setReading(event.currentTarget.open)}
    >
      <summary ref={handle}>
        <Envelope />
        <span>
          <span className="night-mail__byline">{bt("예시 웹툰", "Sample webtoon")}</span>
          <strong>{bt("밤의 우편배달부", "The Midnight Postman")}</strong>
        </span>
        <span className="night-mail__toggle">
          {reading ? bt("접기", "Close") : bt("세 컷 읽기", "Read 3 panels")}
          <ChevronDown size={17} aria-hidden="true" />
        </span>
      </summary>
      {reading && (
        <>
          <ThreePanels />
          <div className="night-mail__end">
            <p>{bt("해온의 표정을 가리지 않으려면 말풍선을 어디에 둘까요?", "Where would you place the balloon to keep Haeon’s expression clear?")}</p>
            <Link href="/production/projects/sample-project/episodes/episode-12">
              {bt("12화 검수 연습하기", "Practice reviewing episode 12")}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <button type="button" onClick={close}>
              {bt("접기", "Close")} <ChevronUp size={16} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </details>
  );
}
