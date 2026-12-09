import { Share2 } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";

import { ShareDialog } from "@/shared/components/share-dialog";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { directionLessonLink, directionMode } from "./direction-lab-registry";
import { directionReadingPercent } from "./direction-reading-progress";
import "./direction-learning.css";

export function DirectionReadingTools({ articleRef, lessonId, title, contentKey }: {
  articleRef: RefObject<HTMLElement | null>; lessonId: string; title: string; contentKey: string;
}) {
  const t = useBilingual("learn.direction.readingTools");
  const [percent, setPercent] = useState(0);
  const mode = directionMode(lessonId);
  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = article.getBoundingClientRect();
      setPercent(directionReadingPercent(rect.top, rect.height, window.innerHeight));
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(measure); };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(article);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [articleRef, contentKey]);

  if (!mode) return null;
  return <div className="direction-reading-tools">
    <label><span>{t("화면 읽기 위치", "Reading position")} {percent}%</span><progress value={percent} max={100} /></label>
    <ShareDialog payload={{ title: `${title} · ToonStudio`, url: directionLessonLink(mode, true) }} trigger={
      <button type="button" className="learn-secondary"><Share2 size={16} aria-hidden="true" />{t("강좌 공유", "Share lesson")}</button>
    } />
  </div>;
}
