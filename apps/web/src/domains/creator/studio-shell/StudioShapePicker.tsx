import { FileUp, LayoutTemplate, Play, SlidersHorizontal, Undo2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { sceneMedia } from "@/shared/components/scene/scene-media";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { STUDIO_START_GATEWAY_HREF } from "../workspace/start-entry";
import { useStudioHistoryEntrySessionKey } from "./studio-mode-project-create-session";
import { launchStudioShape, STUDIO_SHAPE_FORMATS, type StudioShapeFormat } from "./studio-shape-launch";
import { STUDIO_QUICK_START_UNSAVED_HREF } from "./use-studio-quick-start-link";
import "./studio-shape-picker.css";

/** 지금의 세 단계 양식(이름·크기·장르를 미리 정하는 길). */
export const STUDIO_SHAPE_CUSTOM_HREF = "/studio/new?mode=custom";

const SHAPE_LABELS: Readonly<Record<StudioShapeFormat, { readonly ko: string; readonly en: string; readonly sizeKo: string; readonly sizeEn: string }>> = {
  "vertical-webtoon": { ko: "세로 웹툰", en: "Vertical", sizeKo: "긴 세로 원고 1080×8000px", sizeEn: "Long scroll 1080×8000px" },
  cuttoon: { ko: "컷툰", en: "Cards", sizeKo: "정사각 카드 4장 1080×1080px", sizeEn: "Four square cards 1080×1080px" },
  "page-comic": { ko: "페이지 만화", en: "Pages", sizeKo: "좌우 두 쪽 1600×2400px", sizeEn: "Two-page spread 1600×2400px" },
  "motion-toon": { ko: "모션툰", en: "Motion", sizeKo: "세로 영상 1080×1920px", sizeEn: "Vertical video 1080×1920px" },
  illustration: { ko: "일러스트", en: "Single", sizeKo: "한 장 2048×2560px", sizeEn: "One sheet 2048×2560px" },
};

type PanelArt = readonly [SceneId, string];

/** 컷 하나에 장면의 한 부분을 잘라 넣는다. 영상이 들어와도 장면 이름만 쓴다. */
function Panel({ art: [scene, focus] }: { readonly art: PanelArt }) {
  const picture = sceneMedia(scene).wide;
  return (
    <i>
      <img src={picture.small ?? picture.src} alt="" loading="lazy" decoding="async" style={{ objectPosition: focus }} />
    </i>
  );
}

const VERTICAL_PANELS: readonly PanelArt[] = [["chase", "14% 55%"], ["chase", "46% 38%"], ["chase", "86% 30%"], ["sunset", "62% 60%"]];
const CARD_PANELS: readonly PanelArt[] = [["courier", "62% 30%"], ["draw", "60% 45%"], ["story", "55% 35%"], ["sunset", "60% 60%"]];
const PAGE_PANELS: readonly (readonly PanelArt[])[] = [
  [["story", "10% 20%"], ["story", "55% 40%"], ["story", "85% 80%"]],
  [["courier", "62% 28%"], ["courier", "20% 70%"]],
];

/** 형식마다 실제 비율의 종이. 글 대신 모양과 그림이 형식을 말한다. */
function ShapePaper({ format }: { readonly format: StudioShapeFormat }) {
  if (format === "vertical-webtoon") {
    return (
      <span className="studio-shape-paper" data-paper="vertical">
        {VERTICAL_PANELS.map((art) => <Panel key={art.join()} art={art} />)}
      </span>
    );
  }
  if (format === "cuttoon") {
    return (
      <span className="studio-shape-cards" data-paper="cards">
        {CARD_PANELS.map((art) => <span key={art.join()} className="studio-shape-paper" data-paper="card"><Panel art={art} /></span>)}
      </span>
    );
  }
  if (format === "page-comic") {
    return (
      <span className="studio-shape-spread" data-paper="spread">
        {PAGE_PANELS.map((page) => (
          <span key={page[0]?.join()} className="studio-shape-paper" data-paper="page">
            {page.map((art) => <Panel key={art.join()} art={art} />)}
          </span>
        ))}
      </span>
    );
  }
  if (format === "motion-toon") {
    return (
      <span className="studio-shape-paper" data-paper="motion">
        <Panel art={["chase", "86% 30%"]} />
        <span className="studio-shape-play"><Play size={18} fill="currentColor" aria-hidden="true" /></span>
        <span className="studio-shape-timeline"><b /></span>
      </span>
    );
  }
  return (
    <span className="studio-shape-paper" data-paper="sheet">
      <Panel art={["draw", "58% 45%"]} />
    </span>
  );
}

/**
 * 새 작품(/studio/new). 다섯 형식을 실제 비율의 종이로 세워 두고, 누르면 곧바로 편집기가 열린다.
 * 이름·크기·장르는 기본값으로 정하고 편집기에서 바꾼다. 미리 정하려면 ⋯ '직접 정하기'.
 */
export function StudioShapePicker() {
  const bt = useBilingual("StudioShapePicker");
  const locale = useI18n((state) => state.lang) === "ko" ? "ko" : "en";
  const navigate = useNavigate();
  const sessionKey = useStudioHistoryEntrySessionKey();
  const errorId = useId();
  const starting = useRef(false);
  const [busy, setBusy] = useState<StudioShapeFormat | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (busy === null || typeof window === "undefined") return;
    const reset = () => { starting.current = false; setBusy(null); };
    window.addEventListener("pageshow", reset);
    window.addEventListener("popstate", reset);
    return () => {
      window.removeEventListener("pageshow", reset);
      window.removeEventListener("popstate", reset);
    };
  }, [busy]);

  function open(format: StudioShapeFormat) {
    if (starting.current) return;
    starting.current = true;
    setBusy(format);
    setFailed(false);
    try {
      navigate(launchStudioShape({ format, locale, sessionKey }));
    } catch {
      starting.current = false;
      setBusy(null);
      setFailed(true);
    }
  }

  return (
    <div className="studio-shape-page" data-route-ready="studio-new" data-studio-shape-picker="true">
      <header className="studio-shape-head">
        <h1>{bt("어떤 형식으로 그릴까요?", "Which format will you draw?")}</h1>
        <MoreMenu
          // 머리줄의 사이트 ⋯('더보기')와 헷갈리지 않게 이 메뉴가 하는 일로 부른다.
          label={bt("다른 시작", "Other starts")}
          items={[
            { label: bt("직접 정하기", "Set it up"), icon: SlidersHorizontal, to: STUDIO_SHAPE_CUSTOM_HREF },
            { label: bt("파일 열기", "Open file"), icon: FileUp, to: "/studio/import" },
            { label: bt("템플릿", "Templates"), icon: LayoutTemplate, to: "/studio/templates" },
            { label: bt("시작 방법", "Ways to start"), icon: Undo2, to: STUDIO_START_GATEWAY_HREF },
          ]}
        />
      </header>
      <div className="studio-shape-stage" role="group" aria-label={bt("형식", "Format")}
        aria-describedby={failed ? errorId : undefined}>
        {STUDIO_SHAPE_FORMATS.map((format) => {
          const label = SHAPE_LABELS[format];
          return (
            <button
              key={format}
              type="button"
              className="studio-shape"
              data-shape={format}
              data-busy={busy === format ? "true" : undefined}
              disabled={busy !== null && busy !== format}
              aria-busy={busy === format ? true : undefined}
              aria-label={`${bt(label.ko, label.en)} · ${bt(label.sizeKo, label.sizeEn)}`}
              onClick={() => open(format)}
            >
              <span className="studio-shape__stand"><ShapePaper format={format} /></span>
              <span className="studio-shape__label">{bt(label.ko, label.en)}</span>
            </button>
          );
        })}
      </div>
      {failed ? (
        <p id={errorId} role="alert" className="studio-shape-error">
          {bt("이 브라우저에 저장하지 못했어요. 저장 공간을 확인해 주세요.", "This browser couldn't save. Check your storage.")}{" "}
          <Link href={STUDIO_QUICK_START_UNSAVED_HREF}>{bt("저장 없이 그리기", "Draw without saving")}</Link>
        </p>
      ) : null}
    </div>
  );
}
