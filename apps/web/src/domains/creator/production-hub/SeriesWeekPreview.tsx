import { ArrowRight, BookOpen, CheckCheck, MessageSquareText } from "lucide-react";
import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { Link } from "react-router-dom";
import { useId, useState } from "react";

import { nightMailScene } from "@/shared/components/site-experience/night-mail-art";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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

/** 실습 화면은 실제 예시 팀의 작업과 일치시킨다. 단계 이름은 관찰할 주제이며 완료 상태를 대신하지 않는다. */
const TEAM_LESSONS = [
  {
    id: "first", episode: "episode-11", icon: CheckCheck,
    ko: ["11화", "공개", "공개 전 점검", "원고와 참여자 이름을 모두 확인했는지 살펴보세요."],
    en: ["Ep 11", "Release", "Final checks", "See how the team checked the pages and credits before release."],
  },
  {
    id: "current", episode: "episode-12", icon: MessageSquareText,
    ko: ["12화", "작화", "돌아온 봉투", "봉투의 문양이 잘 보이나요? 고칠 곳에 핀을 꽂고 의견을 남겨 보세요."],
    en: ["Ep 12", "Art", "The returned envelope", "Can you see the seal? Pin a note to the panel that needs a change."],
  },
  {
    id: "next", episode: "episode-13", icon: BookOpen,
    ko: ["13화", "대본", "보낸 적 없는 편지", "봉투 안쪽에 잉크가 번져요. 다음 화의 첫 장면을 읽어 보세요."],
    en: ["Ep 13", "Script", "The unsent letter", "Ink spreads inside the envelope. Read the opening of the next episode."],
  },
] as const;

type DemoSeries = Pick<ProductionProjectAggregate, "projectId" | "coverImageUrl" | "title" | "episodes">;

/** 소개는 항구 이야기로, 연재 실습은 예시 팀의 회차로 안내한다. 실제 작품을 이곳에 섞지 않는다. */
interface SeriesWeekPreviewProps {
  readonly demo?: DemoSeries;
  readonly sampleEpisode?: string | null;
  readonly onSampleEpisode?: (episode: (typeof TEAM_LESSONS)[number]["episode"]) => void;
}

export function SeriesWeekPreview({ demo, sampleEpisode, onSampleEpisode }: SeriesWeekPreviewProps) {
  const bt = useBilingual("SeriesWeekPreview");
  const team = demo?.projectId === "sample-project" ? demo : null;
  const [page, setPage] = useState<(typeof EPISODES)[number]["id"]>("current");
  // 공개 실습 회차만 주소에서 읽는다. 팀 원고 번호나 다른 게시물의 선택과 섞지 않는다.
  const selected = team && onSampleEpisode
    ? TEAM_LESSONS.find((entry) => entry.episode === sampleEpisode)?.id ?? "current"
    : page;
  const entries = team ? TEAM_LESSONS : EPISODES;
  const active = entries.find((item) => item.id === selected) ?? entries[1];
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const saveData = useSaveData();
  const caption = useId();
  const detail = useId();
  const episodeId = "episode" in active ? active.episode : null;
  const canOpen = team && episodeId && team.episodes.some((item) => item.episodeId === episodeId);
  const scene = team && episodeId ? nightMailScene(episodeId) : undefined;
  const selectedScene = scene && !missing.has(scene.src) ? scene : undefined;
  const image = "art" in active ? `/brand/ink-tide/${active.art}-small.jpg` : selectedScene?.src ?? team?.coverImageUrl;
  const Mark = active.icon;
  const showArt = !saveData && image && !missing.has(image);
  return (
    <figure className="series-week" aria-labelledby={caption} data-week-example={selected} data-week-team={team ? "sample" : undefined}>
      <figcaption id={caption}>
        <strong>{team?.title ?? bt("갈매기가 훔친 원고", "The Gull and the Missing Page")}</strong>
        <span>{team ? bt("연재 예시 · 실습", "Practice series") : bt("연재 예시", "Example series")}</span>
      </figcaption>
      {showArt && image ? (
        <div className="series-week__art">
          <img
            key={image}
            src={image}
            alt=""
            width={selectedScene?.width ?? 768}
            height={selectedScene?.height ?? (team ? 1024 : 512)}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setMissing((before) => new Set(before).add(image))}
          />
        </div>
      ) : null}
      <div className="series-week__issues" role="group" aria-label={bt("회차별 작업 예시", "Sample work by episode")}>
        {entries.map((episode) => (
          <button
            type="button"
            key={episode.id}
            aria-pressed={episode.id === selected}
            aria-controls={detail}
            onClick={() => {
              if (team && onSampleEpisode && "episode" in episode) onSampleEpisode(episode.episode);
              else setPage(episode.id);
            }}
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
      {canOpen && episodeId ? (
        <Link className="series-week__open" to={`/production/projects/sample-project/episodes/${episodeId}`}>
          {formatI18nTemplate(bt("{v0} 열기", "Open {v0}"), { v0: bt(active.ko[0], active.en[0]) })}
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      ) : null}
    </figure>
  );
}
