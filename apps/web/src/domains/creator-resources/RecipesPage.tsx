import { Download, FileDown, Link2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { exerciseSvg, recipeById, RECIPES } from "./recipes";
import { buildRecipesProgressCsv, parseRecipeAmountParam } from "./recipes-progress-csv";
import { LocalSaveNotice } from "./ResourceLayout";
import { downloadText, useCreatorWorkspace } from "./workspace";

import type { Recipe } from "./recipes";

import {
  NOTEBOOKLM_ATLAS_COMICS_4,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/container";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

/** 문이 열리는 순간을 세 컷으로 그린 실물 일러스트 — 슬라이더 변화를 그림 위에서 바로 확인한다. */
const RECIPE_SCENES: readonly { src: string; alt: string }[] = [
  { src: "/brand/recipe-scenes-20261008/door-closed.webp", alt: "닫힌 문 앞에 선 인물" },
  { src: "/brand/recipe-scenes-20261008/door-opening.webp", alt: "문이 열리며 빛이 새어 나오는 장면" },
  { src: "/brand/recipe-scenes-20261008/door-reunion.webp", alt: "문 앞의 두 인물이 서로를 마주한 장면" },
];

/** 실습별 1줄 핵심 목표(<= 36자) — 상세 설명과 팁은 <details>로 접어 시선을 프리뷰에 모은다. */
const RECIPE_MICRO_GOALS: Readonly<Record<string, string>> = {
  scroll: "반응 컷 앞 여백을 늘려 긴장 속도를 비교해요.",
  dialogue: "한 줄 글자 수를 조절해 말풍선 호흡을 맞춰요.",
  camera: "인물 확대 비율에 따른 배경·감정 비중을 봐요.",
  values: "배경 밝기를 바꿔 주인공 실루엣 분리를 확인해요.",
  motion: "효과선 수를 조절해 동작 방향과 가독성을 맞춰요.",
  beats: "마지막 반응 컷 높이로 여운과 다음 질문을 만들어요.",
};

/** 실습별 아트 배정 — 연출 주제의 무드 신호일 뿐 실습 데이터가 아니다. */
const RECIPE_SCENE: Readonly<Record<string, SceneId>> = {
  scroll: "scroll", dialogue: "balloon", camera: "zoom",
  values: "tone", motion: "speed", beats: "panel",
};

function RecipePreview({ recipe, amount }: { recipe: Recipe; amount: number }) {
  const captions = ["문이 열렸다.", "그런데…", "이곳에 네가 왜?"];
  const [failedScenes, setFailedScenes] = useState<ReadonlySet<number>>(() => new Set());
  return (
    <div>
      <div className="mx-auto max-w-md" role="group" aria-label="실습 예시">
        {captions.map((caption, index) => (
          <div
            key={caption}
            className="relative overflow-hidden rounded-xl border border-line bg-raised"
            style={{ marginTop: index ? (recipe.id === "scroll" ? amount : 20) : 0, height: index === 2 && recipe.id === "beats" ? amount : 220 }}
          >
            {!failedScenes.has(index) && (
              <img
                src={RECIPE_SCENES[index].src}
                alt={RECIPE_SCENES[index].alt}
                loading="lazy"
                decoding="async"
                onError={() => setFailedScenes((prev) => new Set(prev).add(index))}
                className="absolute inset-0 h-full w-full object-cover"
                style={{
                  transform: recipe.id === "camera" ? `scale(${amount / 100})` : undefined,
                  filter: recipe.id === "values" ? `brightness(${amount + 25}%)` : undefined,
                }}
              />
            )}
            {/* eslint-disable shadcn/no-raw-colors -- 효과선은 실물 장면 위에 얹는 연출 데이터라 고정 흰색(#fff)을 쓴다. 장면 명도가 컷마다 달라 테마 토큰으로 바꾸면 어두운 컷에서 선이 묻힌다. 예외 원장: docs/SHADCN_RAW_COLORS_EXCEPTIONS.md */}
            {recipe.id === "motion" && (
              <svg className="absolute inset-0 h-full w-full" viewBox="0 0 320 220" preserveAspectRatio="none" aria-hidden="true" style={{ filter: "drop-shadow(0 0 2px rgba(0,0,0,.45))" }}>
                {Array.from({ length: amount }, (_, line) => <line key={`motion-${line}`} x1="15" x2={95 + (line % 3) * 20} y1={12 + line * 11} y2={12 + line * 11} stroke="#ffffff" strokeOpacity="0.9" strokeWidth="2" />)}
              </svg>
            )}
            {/* eslint-enable shadcn/no-raw-colors */}
            <p className="relative m-3 inline-block rounded-2xl border border-line bg-card px-3 py-2 text-sm text-fg shadow-sm [word-break:keep-all]" style={{ maxWidth: recipe.id === "dialogue" ? `${amount}ch` : "24ch" }}>
              {recipe.id === "dialogue" ? "문이 열렸어. 우리가 기다리던 사람이 돌아온 걸까?" : caption}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

type RecipeWorkspace = ReturnType<typeof useCreatorWorkspace>;

function RecipeLesson({ recipe, amount, checkedSet, store, onAmountChange }: {
  recipe: Recipe;
  amount: number;
  checkedSet: ReadonlySet<string>;
  store: RecipeWorkspace;
  onAmountChange: (nextAmount: number) => void;
}) {
  const bt = useBilingual("RecipeLesson");
  const { update, error, ready, saving, writable } = store;
  const completeCount = recipe.steps.filter((_, index) => checkedSet.has(`recipe-${recipe.id}-${index}`)).length;

  return (
    <section aria-labelledby="recipe-lesson-title" className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.85fr)]">
      <div className="grid content-start gap-4">
        <h2 id="recipe-lesson-title" className="m-0 text-xl font-bold [text-wrap:balance] [word-break:keep-all] sm:text-2xl">{recipe.title} <span className="whitespace-nowrap text-sm font-semibold text-fg-2">{bt(`${recipe.minutes}분`, `${recipe.minutes} min`)}</span></h2>
        <div>
          <label htmlFor="recipe-amount" className="block text-sm font-bold text-fg tabular-nums [word-break:keep-all]">{recipe.control}: {amount}</label>
          <input id="recipe-amount" type="range" min={recipe.min} max={recipe.max} value={amount} onChange={(event) => onAmountChange(Number(event.target.value))} className="min-h-11 w-full cursor-pointer accent-current" />
        </div>
        <RecipePreview recipe={recipe} amount={amount} />
      </div>

      <div className="grid content-start gap-4">
        <div className="flex items-center gap-1.5" role="img" aria-label={bt(`실습 체크 · ${completeCount}/${recipe.steps.length}`, `Steps done · ${completeCount}/${recipe.steps.length}`)}>
          {recipe.steps.map((step, index) => (
            <span key={step} className={`h-1.5 flex-1 rounded-full ${checkedSet.has(`recipe-${recipe.id}-${index}`) ? "bg-accent" : "bg-raised"}`} />
          ))}
        </div>
        <SiteDisclosure title={bt("따라 하기", "Follow along")} badge={`${completeCount}/${recipe.steps.length}`}>
          <div className="grid gap-1">
            {recipe.steps.map((step, index) => {
              const id = `recipe-${recipe.id}-${index}`;
              return (
                <label key={id} htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg py-2.5 text-sm leading-6 hover:text-accent [word-break:keep-all]">
                  <input
                    id={id}
                    type="checkbox"
                    className="mt-0.5 size-5 shrink-0"
                    checked={checkedSet.has(id)}
                    disabled={!ready || !writable || saving}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      void update((value) => ({ ...value, checks: checked ? [...new Set([...value.checks, id])] : value.checks.filter((key) => key !== id) }));
                    }}
                  />
                  <span>{index + 1}. {step}</span>
                </label>
              );
            })}
          </div>
        </SiteDisclosure>
        <SiteDisclosure title={bt("연출 팁", "Directing tips")} badge={3}>
          <div className="grid gap-2.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            <p className="m-0">{recipe.intro}</p>
            <p className="m-0 text-fg">{recipe.tip}</p>
            <p className="m-0">SVG는 빈 컷 프레임이며 여백·반응 컷 높이만 반영해요. 스튜디오 프로젝트를 자동 생성하지 않아요.</p>
          </div>
        </SiteDisclosure>
        <LocalSaveNotice error={error} writable={writable} saving={saving} />
      </div>
    </section>
  );
}

/** 실습 목차 — 그림 타일을 누르면 아래 실습이 바뀐다. 선택은 ?lesson= 딥링크가 소유한다. */
function RecipeIndex({ current, onSelect }: { current: Recipe; onSelect: (id: string) => void }) {
  const bt = useBilingual("RecipeIndex");
  return (
    <section aria-label={bt("실습 고르기", "Pick an exercise")}>
      <PictureGrid flow="row" min="7.5rem">
        {RECIPES.map((item) => (
          <PictureTile
            key={item.id}
            label={item.tag}
            description={`${item.title} · ${bt(`${item.minutes}분`, `${item.minutes} min`)}`}
            selected={item.id === current.id}
            onSelect={() => onSelect(item.id)}
            scene={RECIPE_SCENE[item.id] ?? "panel"}
          />
        ))}
      </PictureGrid>
    </section>
  );
}

export function RecipesPage() {
  const bt = useBilingual("RecipesPage");
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const recipesHero = resolveAtelierUltraHeroLocale("atelier-craft-recipes", ko ? "ko" : "en");
  const [params, setParams] = useSearchParams();
  const store = useCreatorWorkspace();
  const checks = store.workspace.checks;
  const checkedSet = useMemo(() => new Set(checks), [checks]);
  const recipe = recipeById(params.get("lesson"));
  const amount = parseRecipeAmountParam(params.get("amount"), recipe);
  const minutes = RECIPES.map((item) => item.minutes);

  const selectLesson = (id: string) => setParams({ lesson: id });
  const updateAmount = (nextAmount: number) => {
    const clamped = parseRecipeAmountParam(String(nextAmount), recipe);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (clamped === recipe.initial) next.delete("amount");
      else next.set("amount", String(clamped));
      return next;
    }, { replace: true });
  };
  const copyLessonLink = async () => {
    const suffix = params.toString();
    const ok = await copyText(`${window.location.origin}/learn/recipes${suffix ? `?${suffix}` : ""}`);
    if (ok) toast(bt("실습 링크를 복사했어요.", "Exercise link copied."), { tone: "success" });
    else toast(bt("주소창에서 복사해 주세요.", "Copy it from the address bar."), { tone: "error" });
  };
  const exportProgressCsv = () => {
    downloadText("toonstudio-webtoon-recipes-progress.csv", buildRecipesProgressCsv(RECIPES, checkedSet, { id: recipe.id, amount }), "text/csv;charset=utf-8");
  };
  const exportSheet = () => downloadText(`${recipe.id}-exercise.svg`, exerciseSvg(recipe, amount), "image/svg+xml;charset=utf-8");

  return (
    <Container size="wide" className="py-4 sm:py-6">
      <CampusObjectSource objects={RECIPES.map((item) => ({ id: item.id, title: item.title, href: `/learn/recipes?${new URLSearchParams({ lesson: item.id })}`, kind: "recipe", exposure: "public" }))} />
      <div className="grid gap-4 sm:gap-5">
        <SceneHead
          scene="potter"
          size="strip"
          title={bt("연출 실습", "Try it")}
          action={{ label: bt("실습 시트 받기", "Get the sheet"), icon: FileDown, onSelect: exportSheet }}
          moreLabel={bt("더보기", "More")}
          more={[
            { id: "link", label: bt("실습 링크 복사", "Copy exercise link"), icon: Link2, onSelect: () => void copyLessonLink() },
            { id: "csv", label: bt("실습 체크 CSV", "Progress CSV"), icon: Download, onSelect: exportProgressCsv },
          ]}
        />
        <PageExtra>
          <p className="m-0 text-sm leading-6 text-fg-2">
            {bt("값을 바꾸어 차이를 확인하세요.", "Change a value and see the difference.")}{" "}
            {bt(`실습 ${RECIPES.length}종 · 각 ${Math.min(...minutes)}~${Math.max(...minutes)}분`, `${RECIPES.length} exercises · ${Math.min(...minutes)}–${Math.max(...minutes)} min each`)}
            {" · "}{RECIPE_MICRO_GOALS[recipe.id] ?? recipe.intro}
          </p>
        </PageExtra>
        <AtelierPageVisualHero
          {...recipesHero}
          testId="recipes-visual-hero"
          actions={
            <AtelierDockedMediaDeck
              ko={ko}
              heroPreview={{ src: recipesHero.imageSrc, alt: recipesHero.imageAlt }}
              overviewVideo={NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4[3]}
              visualCard={NOTEBOOKLM_ATLAS_COMICS_4[3]}
              testIdPrefix="recipes-media"
            />
          }
        />
        <RecipeIndex current={recipe} onSelect={selectLesson} />
        <RecipeLesson key={recipe.id} recipe={recipe} amount={amount} checkedSet={checkedSet} store={store} onAmountChange={updateAmount} />
      </div>
    </Container>
  );
}
