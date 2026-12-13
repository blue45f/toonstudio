import { BookOpen, CheckCheck, MessageSquareText } from "lucide-react";
import { useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSaveData } from "@/shared/lib/use-save-data";

import "./series-week-preview.css";

const EPISODES = [
  {
    id: "first", art: "sunset", icon: CheckCheck,
    ko: ["1화", "검수 완료", "공개 전", "휴대폰에서 마지막 컷까지 읽어 보고 원고를 내보내요."],
    en: ["Ep 1", "Reviewed", "Before release", "Read to the last panel on a phone, then export the episode."],
  },
  {
    id: "current", art: "chase", icon: MessageSquareText,
    ko: ["2화", "수정 중", "금요일 마감", "갈매기가 물고 간 원고가 잘 보이도록 마지막 컷을 키워요."],
    en: ["Ep 2", "Revising", "Due Friday", "Enlarge the last panel so readers can see the page in the gull’s beak."],
  },
  {
    id: "next", art: "storyboard", icon: BookOpen,
    ko: ["3화", "콘티", "다음 주", "갈매기에게 손을 뻗는 순간을 몇 컷으로 나눌지 정해요."],
    en: ["Ep 3", "Storyboard", "Next week", "Decide how many panels to give the moment she reaches for the gull."],
  },
] as const;

/** 소개용 연재 예시. 작품 목록과 별개로 두고 방문자의 선택을 저장하거나 서버에 보내지 않는다. */
export function SeriesWeekPreview() {
  const bt = useBilingual("SeriesWeekPreview");
  const [active, setActive] = useState<(typeof EPISODES)[number]>(EPISODES[1]);
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const saveData = useSaveData();
  const caption = useId();
  const detail = useId();
  const selected = active.id;
  const Mark = active.icon;
  const showArt = !saveData && !missing.has(selected);
  return (
    <figure className="series-week" aria-labelledby={caption} data-week-example={selected}>
      <figcaption id={caption}>
        <strong>{bt("갈매기가 훔친 원고", "The Gull and the Missing Page")}</strong>
        <span>{bt("연재 예시", "Example series")}</span>
      </figcaption>
      {showArt ? (
        <div className="series-week__art">
          <img
            key={active.art}
            src={`/brand/ink-tide/${active.art}-small.jpg`}
            alt=""
            width={768}
            height={512}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setMissing((before) => new Set(before).add(selected))}
          />
        </div>
      ) : null}
      <div className="series-week__issues" role="group" aria-label={bt("회차별 작업 예시", "Sample work by episode")}>
        {EPISODES.map((episode) => (
          <button
            type="button"
            key={episode.id}
            aria-pressed={episode === active}
            aria-controls={detail}
            onClick={() => setActive(episode)}
          >
            <strong>{bt(episode.ko[0], episode.en[0])}</strong>
            <span>{bt(episode.ko[1], episode.en[1])}</span>
          </button>
        ))}
      </div>
      <div id={detail} className="series-week__note" role="status" aria-atomic="true">
        <strong><Mark size={18} aria-hidden="true" />{bt(active.ko[2], active.en[2])}</strong>
        <p>{bt(active.ko[3], active.en[3])}</p>
      </div>
    </figure>
  );
}
