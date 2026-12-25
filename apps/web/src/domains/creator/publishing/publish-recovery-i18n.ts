/** 공개한 작품을 비공개로 돌릴 때 묻는 말과 오류. */
import { defineStudioTexts } from "../status-i18n/studio-text-dictionary";

export const { textNow: publishRecoveryText } = defineStudioTexts("studio.publishRecovery.", {
  notOwner: "작품 소유자만 게시를 취소하거나 비공개로 바꿀 수 있어요.",
  noRevision: "작품의 최신 revision을 확인하지 못했어요. 작품을 다시 불러와 주세요.",
  untitled: "이 작품",
  "scheduled.title": "게시 예약 취소",
  "public.title": "작품 비공개 전환",
  "scheduled.intro": "“{title}”의 예약 공개를 취소하고 비공개 초안으로 돌려요.",
  "public.intro": "공개 화면과 탐색 결과에서 “{title}” 작품을 내리고 비공개 초안으로 돌려요.",
  "scheduled.loss": "설정한 예약 공개 시각",
  "public.loss": "현재 공개 페이지와 탐색 노출",
  gain: "소유자만 열 수 있는 비공개 초안",
  note: "원고와 revision은 그대로 남고, 게시 설정에서 다시 공개할 수 있어요.",
  "scheduled.confirm": "예약 취소하고 비공개로",
  "public.confirm": "비공개로 전환",
  noWork: "비공개로 바꿀 작품 ID가 없어요.",
}, {
  notOwner: "Only the owner of the work can cancel publishing or make it private.",
  noRevision: "The latest revision of the work could not be checked. Reload the work.",
  untitled: "Untitled work",
  "scheduled.title": "Cancel the scheduled release",
  "public.title": "Make the work private",
  "scheduled.intro": "The scheduled release of “{title}” is canceled, and it goes back to a private draft.",
  "public.intro": "“{title}” is taken down from its public page and from browsing, and goes back to a private draft.",
  "scheduled.loss": "The release time you set",
  "public.loss": "The public page and its place in browsing",
  gain: "A private draft only the owner can open",
  note: "The manuscript and its revisions stay, and you can publish it again in the publishing settings.",
  "scheduled.confirm": "Cancel release and make private",
  "public.confirm": "Make private",
  noWork: "There is no work to make private.",
});
