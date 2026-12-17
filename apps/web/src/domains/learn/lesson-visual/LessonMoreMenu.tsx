import { BookOpen, Check, Copy, Download, NotebookPen, Search } from "lucide-react";
import { useLocation } from "react-router-dom";

import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { useLearnShareActions } from "../use-learn-share-actions";

export interface LessonMoreMenuProps {
  readonly onReference: () => void;
  readonly notesHash: string;
}

/** 수업 화면의 둘째 줄 조작: 참고 자료·메모·자료 찾기·주소 복사·학습 목차 CSV. */
export function LessonMoreMenu({ onReference, notesHash }: LessonMoreMenuProps) {
  const bt = useBilingual("LessonMoreMenu");
  const share = useLearnShareActions();
  const { pathname, search } = useLocation();
  const items: MoreItem[] = [
    { label: bt("개념·용어·출처", "Concepts & sources"), icon: BookOpen, onSelect: onReference },
    { label: bt("실습 메모", "Practice notes"), icon: NotebookPen, to: `${pathname}${search}${notesHash}` },
    { label: bt("자료 찾기", "Find references"), icon: Search, to: "/research" },
    { label: share.copied ? bt("주소 복사됨", "Link copied") : bt("주소 복사", "Copy link"), icon: share.copied ? Check : Copy, onSelect: () => void share.copy() },
    { label: bt("학습 목차 CSV", "Curriculum CSV"), icon: Download, onSelect: share.downloadCsv },
  ];
  return <MoreMenu label={bt("더보기", "More")} items={items} className="learn-lesson-bar__more" />;
}
