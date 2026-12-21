import { ArrowRight, RefreshCw } from "lucide-react";
import { useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./beginner-instant-wizard.css";

type BeginnerMoodId = "daily" | "romance" | "comedy" | "fantasy";
type BiText = readonly [ko: string, en: string];

interface FourPanelTemplate {
  readonly id: string;
  readonly title: BiText;
  readonly lines: readonly [BiText, BiText, BiText, BiText];
}

interface BeginnerMoodPreset {
  readonly id: BeginnerMoodId;
  readonly label: BiText;
  readonly hint: BiText;
  readonly templates: readonly [FourPanelTemplate, FourPanelTemplate];
}

const PANEL_BEATS: readonly [BiText, BiText, BiText, BiText] = [
  ["도입", "Setup"],
  ["전개", "Build"],
  ["반전", "Twist"],
  ["여운", "Beat"],
];

interface BeginnerVisualStep {
  readonly id: string;
  readonly num: string;
  readonly label: BiText;
  readonly iconSrc: string;
}

const BEGINNER_VISUAL_STEPS: readonly BeginnerVisualStep[] = [
  {
    id: "story",
    num: "01",
    label: ["이야기 정하기", "Story"],
    iconSrc: "/assets/studio/vibrant-sprites/beginner-1-story.webp",
  },
  {
    id: "pose",
    num: "02",
    label: ["인물·구도 잡기", "Pose"],
    iconSrc: "/assets/studio/vibrant-sprites/beginner-2-pose.webp",
  },
  {
    id: "brush",
    num: "03",
    label: ["선화·채색하기", "Brush"],
    iconSrc: "/assets/studio/vibrant-sprites/beginner-3-brush.webp",
  },
  {
    id: "publish",
    num: "04",
    label: ["4컷 완성·공유", "Publish"],
    iconSrc: "/assets/studio/vibrant-sprites/beginner-4-publish.webp",
  },
];

const BEGINNER_MOOD_PRESETS: readonly BeginnerMoodPreset[] = [
  {
    id: "daily",
    label: ["일상 공감툰", "Everyday Slice of Life"],
    hint: ["출근·카페·하루의 소소한 공감", "Coffee runs & relatable daily life"],
    templates: [
      {
        id: "daily-coffee",
        title: ["월요일 카페 첫 모금", "First Monday Sip"],
        lines: [
          ["오늘만큼은 여유롭게 출근해야지!", "Today I am starting the morning calm and early!"],
          ["아이스 커피 한 잔 들고 당당히 출발.", "Grabbed my iced coffee and stepped out strong."],
          ["어... 잠깐, 나 슬리퍼 신고 나왔네?", "Wait... why am I still wearing house slippers?"],
          ["일단 커피가 맛있으니 오늘은 이긴 걸로.", "Coffee tastes great, so today still counts as a win."],
        ],
      },
      {
        id: "daily-nap",
        title: ["퇴근 후 5분만 눕기", "Just Five Minutes to Rest"],
        lines: [
          ["집 도착! 옷 갈아입고 바로 운동 가야지.", "Home at last! Quick change, then straight to exercise."],
          ["가기 전에 딱 5분만 침대에 기대 볼까?", "Maybe I will rest my eyes for five tiny minutes."],
          ["눈 떠 보니 창밖이 벌써 새벽 2시...", "Blink once and suddenly it is 2 AM outside..."],
          ["숨쉬기 운동도 전신 운동이니까 괜찮아.", "Deep breathing counts as cardio, right?"],
        ],
      },
    ],
  },
  {
    id: "romance",
    label: ["설렘 로맨스", "Heart-Flutter Romance"],
    hint: ["우산·눈빛·두근거리는 첫 만남", "Shared umbrellas & quiet heartbeats"],
    templates: [
      {
        id: "romance-rain",
        title: ["갑작스런 소나기와 우산", "Sudden Rain, One Umbrella"],
        lines: [
          ["일기예보엔 맑음이라더니 갑자기 소나기라니.", "The forecast promised sun, yet rain poured down."],
          ["뛰어가려는데 머리 위로 툭, 우산이 씌워졌다.", "Right as I ran, an umbrella tilted over my head."],
          ["돌아보니 평소엔 말도 없던 옆자리 선배.", "I turned around—it was the quiet senior next door."],
          ["역까지 5분 거리가 유난히 길게 느껴졌다.", "A five-minute walk to the station felt so warm."],
        ],
      },
      {
        id: "romance-note",
        title: ["도서관 책상 위 쪽지", "A Note on the Library Desk"],
        lines: [
          ["졸린 오후, 늘 앉던 창가 자리에서 책을 폈다.", "Sleepy afternoon—I opened my sketchbook by the window."],
          ["책장 사이에서 접힌 노란 쪽지가 툭 떨어졌다.", "A folded yellow note slipped out between the pages."],
          ["'항상 멋진 그림 잘 보고 있어요!' 짧은 한 줄.", "'Always love seeing your sketches!' one bright line."],
          ["글씨체만 봐도 누군지 알 것 같아 웃음이 났다.", "I knew the handwriting at once and could not stop smiling."],
        ],
      },
    ],
  },
  {
    id: "comedy",
    label: ["유쾌한 개그 짤툰", "Playful Gag Comic"],
    hint: ["예상 밖 반전으로 빵 터지는 4컷", "Punchy timing & wild plot twists"],
    templates: [
      {
        id: "comedy-diet",
        title: ["다이어트 첫날의 결심", "Day One of My New Diet"],
        lines: [
          ["오늘부터 야식 끊는다! 샐러드만 먹을 거야.", "No more midnight snacks! Only salads from today."],
          ["냉장고를 열었는데 샐러드가 유난히 평화롭다.", "Opened the fridge to a suspiciously peaceful salad."],
          ["딩동—'어제 예약하신 치킨 도착했습니다!'", "Ding-dong—'Your pre-ordered fried chicken is here!'"],
          ["과거의 나에게 감사하며 내일부터 다시 1일차.", "Thanking past-me now. Day one resumes tomorrow."],
        ],
      },
      {
        id: "comedy-cat",
        title: ["고양이의 완벽한 협조", "My Cat's Co-Author Assist"],
        lines: [
          ["드디어 첫 4컷 웹툰에 집중해 볼까!", "Time to focus completely on my first 4-panel comic!"],
          ["펜을 들자마자 우리 집 고양이가 다가왔다.", "The second I lifted the pen, my cat strolled over."],
          ["키보드 위에 털썩 앉아 단축키를 꾹 눌렀다.", "Plopped onto the keyboard and hit every key at once."],
          ["이 선은 공동 작가님 서명으로 그대로 두기로.", "Keeping that stroke as my cat's official signature."],
        ],
      },
    ],
  },
  {
    id: "fantasy",
    label: ["판타지 첫 장면", "Fantasy First Scene"],
    hint: ["평범한 방에서 열리는 마법 세계", "A portal opening in an ordinary room"],
    templates: [
      {
        id: "fantasy-subway",
        title: ["막차 역의 숨겨진 문", "Hidden Door on the Last Train"],
        lines: [
          ["밤 11시 59분, 늘 지나던 지하철 4번 출구 앞.", "11:59 PM at my usual quiet subway exit."],
          ["벽돌 벽에 못 보던 황동 손잡이가 빛난다.", "An unfamiliar brass handle glowed on the brick wall."],
          ["살짝 돌리자 구름 위 별빛 항구가 펼쳐졌다.", "One turn opened onto a starlit harbor in the clouds."],
          ["주머니 속 교통카드가 마법 탑승권으로 변했다.", "My transit pass had turned into a golden ticket."],
        ],
      },
      {
        id: "fantasy-bird",
        title: ["낡은 스케치북의 비밀", "Secret of the Old Sketchbook"],
        lines: [
          ["헌책방 구석에서 오래된 스케치북을 주웠다.", "Found a worn sketchbook in a quiet corner bookshop."],
          ["첫 장에 작은 종이새 한 마리를 쓱쓱 그렸다.", "Sketched a tiny paper bird on the opening page."],
          ["잉크가 마르자 종이새가 펄럭이며 날아올랐다!", "As the ink dried, the paper bird lifted off the page!"],
          ["평범한 오후는 아무래도 여기서 끝난 모양이다.", "Looks like my ordinary afternoon just ended right here."],
        ],
      },
    ],
  },
];

/**
 * 4컷 만화 시작 도우미. 분위기를 고르면 예시 대사가 바뀌고, 제목만 새 작품 이름으로 넘어간다.
 * 예시 대사는 참고용이라 새 작품에 들어가지 않는다 — 화면 문구도 그렇게 말한다.
 * 링크는 4컷(cuttoon) 규격의 생성 화면(/studio/new)으로 간다.
 */
export function BeginnerInstantComicWizard() {
  const bt = useBilingual("BeginnerInstantComicWizard");
  const baseId = useId();
  const [moodId, setMoodId] = useState<BeginnerMoodId>("daily");
  const [templateIndex, setTemplateIndex] = useState<0 | 1>(0);
  const [titleOverride, setTitleOverride] = useState<string | null>(null);

  const activeMood = BEGINNER_MOOD_PRESETS.find((item) => item.id === moodId) ?? BEGINNER_MOOD_PRESETS[0];
  const activeTemplate = activeMood.templates[templateIndex];
  const effectiveTitle = titleOverride ?? bt(activeTemplate.title[0], activeTemplate.title[1]);

  const handleSelectMood = (nextMoodId: BeginnerMoodId) => {
    setMoodId(nextMoodId);
    setTemplateIndex(0);
    setTitleOverride(null);
  };

  const handleCycleTemplate = () => {
    setTemplateIndex((prev) => (prev === 0 ? 1 : 0));
    setTitleOverride(null);
  };

  const launchParams = new URLSearchParams({ lane: "blank", preset: "instatoon-square" });
  if (effectiveTitle.trim().length > 0) launchParams.set("title", effectiveTitle.trim());
  const launchHref = `/studio/new?${launchParams.toString()}`;

  const titleInputId = `${baseId}-title`;
  const headingId = `${baseId}-heading`;

  return (
    <section aria-labelledby={headingId} data-testid="beginner-instant-comic-wizard" data-mood={activeMood.id} className="biw-shell">
      <header className="biw-header">
        <h2 id={headingId} className="biw-title">{bt("4컷 만화로 시작", "Start with a 4-panel comic")}</h2>
        <p className="biw-subtitle">
          {bt("분위기를 고르면 예시 대사가 바뀌어요. 예시는 참고용이고, 제목만 새 작품 이름으로 들어가요.", "Pick a mood to change the sample lines. The samples are for ideas only; just the title becomes your new work's name.")}
        </p>
      </header>

      <ol
        data-testid="biw-step-rail"
        aria-label={bt("4컷 제작 흐름", "4-panel creation flow")}
        className="m-0 grid list-none grid-cols-2 gap-2.5 border-y border-line px-0 py-3 sm:grid-cols-4"
      >
        {BEGINNER_VISUAL_STEPS.map((step) => (
          <li key={step.id} data-testid={`biw-step-${step.id}`} className="flex min-w-0 items-center gap-2.5">
            <img
              src={step.iconSrc}
              alt=""
              aria-hidden="true"
              width={44}
              height={44}
              loading="lazy"
              decoding="async"
              className="w-11 h-11 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <span className="block text-[11px] font-semibold tabular-nums text-fg-3">{step.num}</span>
              <span className="block text-xs font-semibold leading-snug text-fg [word-break:keep-all]">
                {bt(step.label[0], step.label[1])}
              </span>
            </div>
          </li>
        ))}
      </ol>

      <div className="biw-mood-grid" role="group" aria-label={bt("분위기", "Mood")}>
        {BEGINNER_MOOD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={preset.id === activeMood.id}
            data-testid={`biw-mood-${preset.id}`}
            onClick={() => handleSelectMood(preset.id)}
            className="biw-mood-btn"
          >
            <strong className="biw-mood-name">{bt(preset.label[0], preset.label[1])}</strong>
            <span className="biw-mood-desc">{bt(preset.hint[0], preset.hint[1])}</span>
          </button>
        ))}
      </div>

      <ol className="biw-preview-grid" data-testid="biw-preview-board" aria-label={bt("예시 대사", "Sample lines")}>
        {activeTemplate.lines.map((line, index) => {
          const beat = PANEL_BEATS[index];
          return (
            <li key={`${activeTemplate.id}-${index}`} className="biw-panel-card" data-testid={`biw-panel-${index + 1}`}>
              <span className="biw-panel-beat">
                <span className="biw-panel-num">{index + 1}</span>
                <span>{bt(beat[0], beat[1])}</span>
              </span>
              <p className="biw-panel-line">{bt(line[0], line[1])}</p>
            </li>
          );
        })}
      </ol>

      <div className="biw-footer">
        <label htmlFor={titleInputId} className="biw-title-field">
          <span>{bt("제목", "Title")}</span>
          <input id={titleInputId} type="text" value={effectiveTitle} maxLength={60} onChange={(e) => setTitleOverride(e.target.value)} className="biw-text-input" />
        </label>
        <div className="biw-actions">
          <button type="button" data-testid="biw-cycle-template" onClick={handleCycleTemplate} className="biw-action-btn">
            <RefreshCw size={16} strokeWidth={1.7} aria-hidden="true" />
            <span>{bt("다른 예시 보기", "Another sample")}</span>
          </button>
          <Link href={launchHref} data-testid="biw-launch-cta" className="biw-action-btn biw-launch-cta">
            <span>{bt("4컷 작품 만들기", "Create a 4-panel work")}</span>
            <ArrowRight size={16} strokeWidth={1.7} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
