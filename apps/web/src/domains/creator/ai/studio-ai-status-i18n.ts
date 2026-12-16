/**
 * AI 패널 로딩·실패 상태 문구 사전 (A4 트랜치 2).
 *
 * `registerI18nLocaleEntries`로 ko/en 키를 등록한다. UI는 `t(key, fallback)`
 * 형태로 호출하므로 키가 없어도 한국어 폴백 문구가 그대로 노출된다.
 * 정본 패턴은 publishing/quick-publish/publish-schedule-i18n.ts와 동일하다.
 * 3라운드 c11 확장: gen3d 상태 맵·assistHub·복사 상태·episodeProduction 빈 상태·
 * referencePack 빈/한도 상태·provenance 상태 맵·strokeProposal·toonBoard·canon 키와
 * 비컴포넌트 생산자용 `aiStatusText` 헬퍼를 같은 네임스페이스에 이어 붙였다.
 */
import {
  FALLBACK_CHAIN,
  getLang,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
} from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.aiStatus.gen3d.appBudget": "앱 작업 예산 {amount}",
  "studio.aiStatus.gen3d.externalTitle": "Agent 크레딧으로 3D 만들기",
  "studio.aiStatus.gen3d.externalHelp": "Meshy Agent의 생성과 크레딧 사용은 Meshy 사이트에서 진행해요. 완성된 GLB는 3D 배경의 모델 가져오기로 불러오세요.",
  "studio.aiStatus.gen3d.openMeshyAgent": "Meshy Agent 열기",
  "studio.aiStatus.gen3d.importExternalGlb": "GLB 가져오기",
  "studio.aiStatus.gen3d.openBlender": "Blender 연동",
  "studio.aiStatus.gen3d.tripoViewOrder": "정면 → 왼쪽 → 뒷면 → 오른쪽 순서로 2–4장을 선택하세요.",
  "studio.aiStatus.gen3d.providerCredits": "선택한 3D 공급자의 개인 키와 크레딧으로 생성해요. Tripo Developer API 잔액과 Tripo Studio 구독 크레딧은 별도예요.",
  "studio.aiStatus.gen3d.connectProvider": "통합 AI 설정에서 Meshy, Tripo Developer, VARCO 또는 Hyper3D/Rodin 개인 키를 연결하세요.",
  "studio.aiStatus.gen3d.selectedProvider": "{provider} 개인 키로 생성해요.",
  "studio.aiStatus.gen3d.blenderWorkflow": "텍스트나 이미지로 만들고, 완성된 GLB를 장면·소재함·Blender에서 사용하세요.",
  "studio.aiStatus.gen3d.referenceCount": "참조 이미지 2–{max}장",
  "studio.aiStatus.gen3d.tooManyImages": "이 공급자는 참조 이미지를 최대 {max}장까지 받아요. 이미지를 다시 선택해 주세요.",
  "studio.aiStatus.gen3d.textureStyle": "재질 설명이나 참조 이미지 중 한 가지만 입력하세요.",
  "studio.aiStatus.gen3d.tripoTextureNotice": "Tripo의 기존 모델 재질 편집은 Tripo Studio에서 진행하세요.",
  "studio.aiStatus.gen3d.resumePolling": "기존 작업 상태 다시 확인",
  "studio.aiStatus.gen3d.downloadGlb": "GLB 다운로드",
  "studio.aiStatus.gen3d.failureReason": "실패 이유",
  "studio.aiStatus.gen3d.failureRefund": "크레딧이 차감된 작업이면 차감액을 자동으로 돌려줘요. 내 키로 실행한 작업은 크레딧 차감이 없어요. 다시 실행하면 새 작업으로 시작해요.",
  "studio.aiStatus.gen3d.userCancelled": "직접 취소한 작업이에요. 크레딧이 차감된 경우 이미 제출된 작업이라 돌려주지 않아요. 내 키로 실행한 작업은 크레딧 차감이 없어요.",
  "studio.aiStatus.freeImageNotice": "개인 키 없이 무료 이미지 AI로 그려요. 로그인이 필요하고, 1024×1024 정사각형으로 하루 {count}장까지 만들 수 있어요. 한국어 프롬프트는 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요.",
  "studio.aiStatus.freeImageRepairNotice": "개인 편집 키 없이 무료 이미지 AI로 칠한 영역만 다시 그려요. 로그인이 필요하고, 칠한 영역 주변 그림이 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 한국어 지시는 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 칠하지 않은 부분은 그대로 두며, 한 번에 하루 무료 장수({count}장) 중 1장을 써요.",
  "studio.aiStatus.freeImageColorizeNotice": "개인 이미지 키 없이 무료 이미지 AI로 채색해요. 로그인이 필요하고, 선택한 선화가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 한국어 지시는 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 색은 1024×1024 안에서 칠해 원래 크기로 늘린 뒤 선화의 원래 선을 그 위에 다시 얹고(이미 색이 있는 그림은 새로 칠해요), 한 번에 하루 무료 장수({count}장) 중 1장을 써요.",
  "studio.aiStatus.freeImageCharacterNotice": "개인 이미지 키 없이 무료 이미지 AI로 같은 캐릭터를 새 상황에 그려요. 로그인이 필요하고, 기준 캐릭터 이미지가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 한국어 상황 설명은 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 결과는 1024×1024 정사각형이며, 한 번에 하루 무료 장수({count}장) 중 1장을 써요.",
  "studio.aiStatus.freeImageExtendNotice": "마스크 없이 후보를 컷 비율에 맞게 넓혀요. 후보 그림 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송되고, 원래 그림은 그대로 둔 채 모자란 양옆이나 위아래만 이어 그려 새 후보로 추가하며, 하루 무료 장수 1장을 써요.",
  "studio.aiStatus.freeImageDataTerms.training": "무료 이미지 AI 제공자가 보낸 내용을 학습이나 제품 개선에 쓸 수 있어요.",
  "studio.aiStatus.freeImageDataTerms.noTraining": "무료 이미지 AI 제공자는 보낸 내용을 학습에 쓰지 않아요.",
  "studio.aiStatus.freeImageDataTerms.unconfirmed": "무료 이미지 AI 제공자의 데이터 정책은 공식으로 확인되지 않았어요.",
  "studio.aiStatus.freeImageDataTerms.varies": "무료 이미지 AI 제공자마다 데이터 학습 여부가 달라요.",
  "studio.aiStatus.clipboardCopyFailed": "클립보드에 복사하지 못했어요. 텍스트를 직접 선택해 복사해 주세요.",
  "studio.aiStatus.errorCategory": "오류 범주",
  "studio.aiStatus.exporting": "내보내는 중…",
  "studio.aiStatus.generatingProposal": "보정 생성 중…",
  "studio.aiStatus.loadingAssets": "소재 불러오는 중…",
  "studio.aiStatus.loadingProjectAssets": "프로젝트 소재를 불러오는 중이에요.",
  "studio.aiStatus.loadingProjectImageAssets": "프로젝트 이미지 소재를 불러오는 중…",
  "studio.aiStatus.noGeneratedImages": "아직 생성된 이미지가 없어요",
  "studio.aiStatus.noMoreAssetsForRole": "이 역할에 새로 연결할 소재가 없어요.",
  "studio.aiStatus.noMoreScenesToAdd": "추가할 수 있는 장면이 없어요.",
  "studio.aiStatus.noProvenanceMatches": "조건에 맞는 작업이 없어요",
  "studio.aiStatus.noProvenanceRecords": "아직 기록된 AI 작업이 없어요",
  "studio.aiStatus.openingRecipeTools": "AI 웹툰 레시피 도구를 여는 중…",
  "studio.aiStatus.provenanceClearFailed": "AI 작업 이력을 비우지 못했어요. 문서 저장 상태를 확인해 주세요.",
  "studio.aiStatus.provenanceExportFailed": "공개용 요약을 내보내지 못했어요. 잠시 후 다시 시도해 주세요.",
  "studio.aiStatus.referenceReadOnly": "읽기 전용 상태에서는 참조를 변경할 수 없어요.",
  "studio.aiStatus.retryAfterSessionSync": "세션 저장 또는 동기화가 끝난 뒤 다시 시도하세요.",
  "studio.aiStatus.unavailableInCurrentEditState": "현재 편집 상태에서는 사용할 수 없어요.",
  "studio.aiStatus.gen3d.queued": "대기 중",
  "studio.aiStatus.gen3d.uploading": "입력 전송 중",
  "studio.aiStatus.gen3d.generatingGeometry": "형상 생성 중",
  "studio.aiStatus.gen3d.generatingTexture": "재질 생성 중",
  "studio.aiStatus.gen3d.downloading": "결과 수집 중",
  "studio.aiStatus.gen3d.validating": "안전성 검증 중",
  "studio.aiStatus.gen3d.importing": "내부 자산 등록 중",
  "studio.aiStatus.gen3d.ready": "사용 준비 완료",
  "studio.aiStatus.gen3d.failed": "생성 실패",
  "studio.aiStatus.gen3d.cancelled": "취소됨",
  "studio.aiStatus.gen3d.expired": "기한 만료",
  "studio.aiStatus.assistHub.unavailable": "실행 불가",
  "studio.aiStatus.assistHub.failurePolicyLabel": "실패 정책",
  "studio.aiStatus.copy.copied": "복사됨",
  "studio.aiStatus.copy.failed": "복사 실패",
  "studio.aiStatus.episodeProduction.noBlockingIssues": "차단·주의 항목이 없어요. 첫 생성 묶음을 기존 구도 도구로 넘겨 후속 작업을 이어갈 수 있어요.",
  "studio.aiStatus.referencePack.emptyCharacter": "캐릭터 정체성 참조가 없어요.",
  "studio.aiStatus.referencePack.emptyProp": "소품 정체성 참조가 없어요.",
  "studio.aiStatus.referencePack.emptyLocation": "장소·배경 참조가 없어요.",
  "studio.aiStatus.referencePack.emptyMethod": "구도와 연출 참조가 없어요.",
  "studio.aiStatus.referencePack.emptyStyle": "화풍 참조가 없어요.",
  "studio.aiStatus.referencePack.providerLimitReached": "AI 제공자 안전 한도 {max}개에 도달했어요. 기존 참조를 제거한 뒤 추가하세요.",
  "studio.aiStatus.referencePack.roleLimitReached": "{role} 역할은 최대 {max}개까지 연결할 수 있어요.",
  "studio.aiStatus.referencePack.sameImageOtherRoles": "같은 이미지를 다른 역할에도 의도적으로 연결할 수 있어요.",
  "studio.aiStatus.referencePack.readOnlyNotice": "읽기 전용 상태예요. 현재 참조와 지침은 확인할 수 있지만 변경할 수 없어요.",
  "studio.aiStatus.provenance.statusPending": "진행 중",
  "studio.aiStatus.provenance.statusSucceeded": "완료",
  "studio.aiStatus.provenance.statusFailed": "실패",
  "studio.aiStatus.provenance.statusCancelled": "취소됨",
  "studio.aiStatus.provenance.retriableSuffix": " · 다시 시도 가능",
  "studio.aiStatus.provenance.notRetriableSuffix": " · 자동 재시도 안 함",
  "studio.aiStatus.strokeProposal.documentChanged": "문서가 변경되어 이 보정안은 적용할 수 없어요. 다시 생성해 주세요.",
  "studio.aiStatus.toonBoard.reviewApproved": "승인됨",
  "studio.aiStatus.toonBoard.reviewFailed": "오류",
  "studio.aiStatus.toonBoard.reviewStale": "재검토",
  "studio.aiStatus.toonBoard.reviewUnapproved": "검토 필요",
  "studio.aiStatus.toonBoard.reviewNotGenerated": "미생성",
  "studio.aiStatus.canon.imageReadFailed": "이미지를 읽지 못했어요. 다른 파일로 올려 주세요.",
  "studio.aiStatus.canon.imageProcessFailed": "이미지를 처리할 수 없어요.",
});

registerI18nLocaleEntries("en", {
  "studio.aiStatus.gen3d.appBudget": "App job budget {amount}",
  "studio.aiStatus.gen3d.externalTitle": "Create 3D with Agent credits",
  "studio.aiStatus.gen3d.externalHelp": "Generation and Agent credit usage happen on the Meshy website. Download the finished GLB, then import it through the 3D background model importer.",
  "studio.aiStatus.gen3d.openMeshyAgent": "Open Meshy Agent",
  "studio.aiStatus.gen3d.importExternalGlb": "Import GLB",
  "studio.aiStatus.gen3d.openBlender": "Connect Blender",
  "studio.aiStatus.gen3d.tripoViewOrder": "Select 2–4 images in this order: front, left, back, right.",
  "studio.aiStatus.gen3d.providerCredits": "Generate with your selected 3D provider’s personal key and credits. Tripo Developer API balance and Tripo Studio subscription credits are separate.",
  "studio.aiStatus.gen3d.connectProvider": "Connect your Meshy, Tripo Developer, VARCO, or Hyper3D/Rodin key in AI settings.",
  "studio.aiStatus.gen3d.selectedProvider": "Generate with your personal {provider} key.",
  "studio.aiStatus.gen3d.blenderWorkflow": "Generate from text or images and use the finished GLB in scenes, your asset library, or Blender.",
  "studio.aiStatus.gen3d.referenceCount": "2–{max} reference images",
  "studio.aiStatus.gen3d.tooManyImages": "This provider accepts up to {max} reference images. Select your images again.",
  "studio.aiStatus.gen3d.textureStyle": "Use either a texture description or one reference image.",
  "studio.aiStatus.gen3d.tripoTextureNotice": "Use Tripo Studio to edit the textures of an existing Tripo model.",
  "studio.aiStatus.gen3d.resumePolling": "Check existing job again",
  "studio.aiStatus.gen3d.downloadGlb": "Download GLB",
  "studio.aiStatus.gen3d.failureReason": "Failure reason",
  "studio.aiStatus.gen3d.failureRefund": "If credits were charged for this job, the charged amount is refunded automatically. Jobs run with your own key charge no credits. Running again starts a new job.",
  "studio.aiStatus.gen3d.userCancelled": "You cancelled this job. If credits were charged, they are not refunded because the job was already submitted. Jobs run with your own key charge no credits.",
  "studio.aiStatus.freeImageNotice": "Draws with the free image AI, no personal key needed. Sign-in is required, and you can make up to {count} square 1024×1024 images a day. Prompts written in Korean or another non-Latin script are first translated into English through the text route in your AI settings (ToonStudio AI or your own text key), and that text AI's data terms apply to the translation.",
  "studio.aiStatus.freeImageRepairNotice": "Redraws only the painted area with the free image AI, no personal editing key needed. Sign-in is required, and the artwork around the painted area is sent through the ToonStudio server to Cloudflare Workers AI. Instructions written in Korean or another non-Latin script are first translated into English through the text route in your AI settings (ToonStudio AI or your own text key), and that text AI's data terms apply to the translation. Unpainted pixels stay as they are, and each repair uses one of your {count} free images a day.",
  "studio.aiStatus.freeImageColorizeNotice": "Colorizes with the free image AI, no personal image key needed. Sign-in is required, and the selected line art is sent through the ToonStudio server to Cloudflare Workers AI. Instructions written in Korean or another non-Latin script are first translated into English through the text route in your AI settings (ToonStudio AI or your own text key), and that text AI's data terms apply to the translation. Colors are painted within 1024×1024 and scaled to the original size, then the original lines are laid back on top (an image that already has colors is repainted instead); each run uses one of your {count} free images a day.",
  "studio.aiStatus.freeImageCharacterNotice": "Draws the same character in a new situation with the free image AI, no personal image key needed. Sign-in is required, and the reference character image is sent through the ToonStudio server to Cloudflare Workers AI. Situation descriptions written in Korean or another non-Latin script are first translated into English through the text route in your AI settings (ToonStudio AI or your own text key), and that text AI's data terms apply to the translation. The result is a 1024×1024 square, and each run uses one of your {count} free images a day.",
  "studio.aiStatus.freeImageExtendNotice": "Widens the candidate to the cut's aspect ratio, no mask needed. The whole candidate image is sent through the ToonStudio server to Cloudflare Workers AI; the original artwork stays as it is, only the missing sides (or top and bottom) are drawn in, the result is added as a new candidate, and it uses one free image a day.",
  "studio.aiStatus.freeImageDataTerms.training": "The free image AI provider may use what you send for training or product improvement.",
  "studio.aiStatus.freeImageDataTerms.noTraining": "The free image AI provider does not use what you send for training.",
  "studio.aiStatus.freeImageDataTerms.unconfirmed": "The free image AI provider's data policy has not been officially confirmed.",
  "studio.aiStatus.freeImageDataTerms.varies": "Whether your data is used for training varies by free image AI provider.",
  "studio.aiStatus.clipboardCopyFailed": "Could not copy to the clipboard. Select the text and copy it manually.",
  "studio.aiStatus.errorCategory": "Error category",
  "studio.aiStatus.exporting": "Exporting…",
  "studio.aiStatus.generatingProposal": "Generating correction…",
  "studio.aiStatus.loadingAssets": "Loading assets…",
  "studio.aiStatus.loadingProjectAssets": "Loading project assets.",
  "studio.aiStatus.loadingProjectImageAssets": "Loading project image assets…",
  "studio.aiStatus.noGeneratedImages": "No images generated yet",
  "studio.aiStatus.noMoreAssetsForRole": "No more assets to link to this role.",
  "studio.aiStatus.noMoreScenesToAdd": "No more scenes to add.",
  "studio.aiStatus.noProvenanceMatches": "No work matches these filters",
  "studio.aiStatus.noProvenanceRecords": "No AI work recorded yet",
  "studio.aiStatus.openingRecipeTools": "Opening the AI webtoon recipe tools…",
  "studio.aiStatus.provenanceClearFailed": "Could not clear the AI work history. Check the document save state.",
  "studio.aiStatus.provenanceExportFailed": "Could not export the public summary. Please try again shortly.",
  "studio.aiStatus.referenceReadOnly": "References cannot be changed in read-only state.",
  "studio.aiStatus.retryAfterSessionSync": "Try again after the session save or sync finishes.",
  "studio.aiStatus.unavailableInCurrentEditState": "Not available in the current editing state.",
  "studio.aiStatus.gen3d.queued": "Queued",
  "studio.aiStatus.gen3d.uploading": "Sending input",
  "studio.aiStatus.gen3d.generatingGeometry": "Generating geometry",
  "studio.aiStatus.gen3d.generatingTexture": "Generating texture",
  "studio.aiStatus.gen3d.downloading": "Collecting results",
  "studio.aiStatus.gen3d.validating": "Verifying safety",
  "studio.aiStatus.gen3d.importing": "Registering internal asset",
  "studio.aiStatus.gen3d.ready": "Ready to use",
  "studio.aiStatus.gen3d.failed": "Generation failed",
  "studio.aiStatus.gen3d.cancelled": "Cancelled",
  "studio.aiStatus.gen3d.expired": "Expired",
  "studio.aiStatus.assistHub.unavailable": "Unavailable",
  "studio.aiStatus.assistHub.failurePolicyLabel": "Failure policy",
  "studio.aiStatus.copy.copied": "Copied",
  "studio.aiStatus.copy.failed": "Copy failed",
  "studio.aiStatus.episodeProduction.noBlockingIssues": "No blocking or caution items. You can hand the first generation batch to the existing composition tools and continue.",
  "studio.aiStatus.referencePack.emptyCharacter": "No character identity references.",
  "studio.aiStatus.referencePack.emptyProp": "No prop identity references.",
  "studio.aiStatus.referencePack.emptyLocation": "No location or setting references.",
  "studio.aiStatus.referencePack.emptyMethod": "No composition or staging references.",
  "studio.aiStatus.referencePack.emptyStyle": "No art style references.",
  "studio.aiStatus.referencePack.providerLimitReached": "You've reached the AI provider safety limit of {max}. Remove an existing reference before adding another.",
  "studio.aiStatus.referencePack.roleLimitReached": "The {role} role can link up to {max} references.",
  "studio.aiStatus.referencePack.sameImageOtherRoles": "You can intentionally link the same image to other roles too.",
  "studio.aiStatus.referencePack.readOnlyNotice": "This is a read-only state. You can review the current references and guidance, but you can't change them.",
  "studio.aiStatus.provenance.statusPending": "In progress",
  "studio.aiStatus.provenance.statusSucceeded": "Completed",
  "studio.aiStatus.provenance.statusFailed": "Failed",
  "studio.aiStatus.provenance.statusCancelled": "Cancelled",
  "studio.aiStatus.provenance.retriableSuffix": " · Can retry",
  "studio.aiStatus.provenance.notRetriableSuffix": " · No automatic retry",
  "studio.aiStatus.strokeProposal.documentChanged": "The document changed, so this correction can't be applied. Please generate it again.",
  "studio.aiStatus.toonBoard.reviewApproved": "Approved",
  "studio.aiStatus.toonBoard.reviewFailed": "Error",
  "studio.aiStatus.toonBoard.reviewStale": "Re-review",
  "studio.aiStatus.toonBoard.reviewUnapproved": "Review needed",
  "studio.aiStatus.toonBoard.reviewNotGenerated": "Not generated",
  "studio.aiStatus.canon.imageReadFailed": "Could not read the image. Please upload a different file.",
  "studio.aiStatus.canon.imageProcessFailed": "Could not process the image.",
});

/**
 * 비컴포넌트 생산자용 생산 시점 로케일 해석 헬퍼 (studio-panel-primary-status-i18n의
 * `panelStatusText` 선례). 키가 사전에 없으면 koFallback을 그대로 돌려준다.
 * `{token}` 보간은 useT 리졸버와 같은 규약으로 한 번만 치환한다.
 */
export function aiStatusText(key: string, koFallback: string): string;
export function aiStatusText(
  key: string,
  params: Readonly<Record<string, string | number>>,
  koFallback: string,
): string;
export function aiStatusText(
  key: string,
  paramsOrFallback: Readonly<Record<string, string | number>> | string,
  koFallback?: string,
): string {
  const params = typeof paramsOrFallback === "string" ? undefined : paramsOrFallback;
  const fallback = typeof paramsOrFallback === "string" ? paramsOrFallback : koFallback ?? "";
  const text = resolveTranslationForDisplay(getLang(), key, FALLBACK_CHAIN, fallback);
  if (!params) return text;
  return text.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
    Object.hasOwn(params, token) ? String(params[token]) : placeholder,
  );
}

/** 서버가 알려 준 무료 이미지 제공자의 데이터 학습 정책 분류. */
export type StudioFreeImageDataUsage = "training" | "no-training" | "unconfirmed" | "varies";

const FREE_IMAGE_DATA_TERMS: Readonly<Record<StudioFreeImageDataUsage, readonly [key: string, ko: string]>> = {
  training: ["studio.aiStatus.freeImageDataTerms.training", "무료 이미지 AI 제공자가 보낸 내용을 학습이나 제품 개선에 쓸 수 있어요."],
  "no-training": ["studio.aiStatus.freeImageDataTerms.noTraining", "무료 이미지 AI 제공자는 보낸 내용을 학습에 쓰지 않아요."],
  unconfirmed: ["studio.aiStatus.freeImageDataTerms.unconfirmed", "무료 이미지 AI 제공자의 데이터 정책은 공식으로 확인되지 않았어요."],
  varies: ["studio.aiStatus.freeImageDataTerms.varies", "무료 이미지 AI 제공자마다 데이터 학습 여부가 달라요."],
};

/**
 * 무료 이미지 안내 끝에 붙일 데이터 약관 문구(앞에 공백 하나, 없으면 빈 문자열). 서버의 제공자별 문구는 한국어뿐이라
 * 한국어 화면에서만 그대로 쓰고, 다른 언어 화면에서는 학습 정책 분류를 그 언어로 옮긴 문구를 쓴다.
 */
export function freeImageDataTermsSuffix(
  status: { readonly dataUsage?: StudioFreeImageDataUsage; readonly dataTermsLabel?: string } | null | undefined,
): string {
  if (!status) return "";
  const label = getLang() === "ko" ? status.dataTermsLabel : undefined;
  const terms = status.dataUsage ? FREE_IMAGE_DATA_TERMS[status.dataUsage] : undefined;
  const text = label ?? (terms ? aiStatusText(terms[0], terms[1]) : "");
  return text ? ` ${text}` : "";
}
