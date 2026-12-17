/**
 * 연재 스튜디오 스위트의 ko/en 문구 사전(대본 초안 칸·예시 계획 표기·뷰어 영문 칸).
 *
 * 스위트의 그림·인물 인식·지갑·정산 칸은 예시 계획을 계산할 뿐이고, 대본 초안만 실제 AI(무료 우선 서버 텍스트 경로)를
 * 부른다. 이 사전은 그 사실을 화면에 적는 문구와 대본 초안 칸의 상태 문구를 `registerI18nLocaleEntries`로 등록한다
 * (ai/studio-ai-queue-route-i18n.ts와 같은 지연 등록 패턴). 화면은 `t(key, 한국어 기본 문구)`로 부르므로 기본 문구는
 * 아래 ko 값과 같아야 한다. 이 문구를 그리는 화면(대본 초안 칸·스위트 패널·플랫폼 하위 패널)이 이 모듈을 side-effect
 * import 해서, 스위트 청크가 평가될 때 동기로 등록된다(스튜디오 진입 그래프에는 들어가지 않는다).
 *
 * 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다(REA 7~11과 같은 이유). 자리표시는 `{이름}`이다. 키 짝·자리표시·실제
 * 참조·기본 문구 일치는 studio-serial-suite-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.serialSuite.notice.samplePlans": "그림·인물 인식·지갑·정산 칸은 예시 계획이에요. 이미지를 만들거나 결제하지 않아요. 대본 초안만 실제 AI(무료 우선)로 만들어요.",
  "studio.serialSuite.samplePlan.badge": "예시 계획",
  "studio.serialSuite.samplePlan.run": "예시 계획 보기",
  "studio.serialSuite.samplePlan.slots": "예시 계획: 후보 {count}장 자리예요. 이미지는 만들지 않아요.",
  "studio.serialSuite.samplePlan.characters": "그림체 설명의 낱말로 고른 예시 인물 {count}명이에요.",
  "studio.serialSuite.samplePlan.fileRules": "파일 이름과 글자 수 규칙만 확인해요. 파일을 읽지는 않아요.",
  "studio.serialSuite.draft.title": "줄거리로 대본 초안 만들기 (무료 우선 AI)",
  "studio.serialSuite.draft.privacy": "누르면 줄거리를 AI 서비스로 보내요. 전화번호·이메일·계좌번호처럼 보이는 내용은 가린 뒤 보내요.",
  "studio.serialSuite.draft.koreanOutput": "초안은 한국어로 만들어요.",
  "studio.serialSuite.draft.plotLabel": "줄거리",
  "studio.serialSuite.draft.plotPlaceholder": "예: 회귀한 황녀가 북부 대공과 계약 결혼을 하고 제국의 음모를 밝혀요.",
  "studio.serialSuite.draft.generate": "AI로 대본 초안 만들기",
  "studio.serialSuite.draft.running": "대본 초안을 만드는 중이에요…",
  "studio.serialSuite.draft.stop": "만들기 멈추기",
  "studio.serialSuite.draft.stopped": "만들기를 멈췄어요. 대본은 그대로예요.",
  "studio.serialSuite.draft.ready": "초안 {count}줄을 만들었어요. 아직 대본에는 넣지 않았어요.",
  "studio.serialSuite.draft.previewLabel": "대본 초안 미리보기",
  "studio.serialSuite.draft.source": "만든 곳: {provider} · {model}",
  "studio.serialSuite.draft.ownKey": "내 API 키",
  "studio.serialSuite.draft.append": "대본 끝에 붙이기",
  "studio.serialSuite.draft.appended": "대본 끝에 {count}줄을 붙였어요.",
  "studio.serialSuite.draft.notAppended": "대본에 붙이지 못했어요. 대본은 그대로예요. 붙이기 버튼을 다시 눌러 주세요.",
  "studio.serialSuite.draft.changed": "붙인 뒤 대본이 바뀌어서 초안 빼기는 쓸 수 없어요. 대본에서 직접 고쳐 주세요.",
  "studio.serialSuite.draft.remove": "붙인 초안 빼기",
  "studio.serialSuite.draft.removed": "붙였던 초안을 뺐어요. 대본이 붙이기 전으로 돌아왔어요.",
  "studio.serialSuite.draft.notRemoved": "초안을 빼지 못했어요. 대본에 초안이 그대로 있어요. 빼기 버튼을 다시 눌러 주세요.",
  "studio.serialSuite.draft.noHost": "이 화면에서는 대본에 붙일 수 없어요. 초안을 직접 복사해서 쓰세요.",
  "studio.serialSuite.draft.emptyPlot": "줄거리를 한 줄 이상 적어 주세요.",
  "studio.serialSuite.draft.failed": "대본 초안을 만들지 못했어요. 대본은 그대로예요. 아래 안내를 확인해 주세요.",
  "studio.serialSuite.draft.parseError": "AI 답을 대본 줄로 읽지 못했어요. 대본은 그대로예요. 다시 시도해 주세요.",
  "studio.serialSuite.draft.networkError": "AI에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
  "studio.serialSuite.viewer.englishToggle": "영문 칸 보기 (번역하지 않아요)",
  "studio.serialSuite.viewer.originalToggle": "원문 보기",
  "studio.serialSuite.viewer.englishEmpty": "영문 원고가 아직 없어요.",
});

registerI18nLocaleEntries("en", {
  "studio.serialSuite.notice.samplePlans": "The image, character detection, wallet, and settlement areas are sample plans. No images are made and nothing is charged. Only the script draft uses a real AI (free first).",
  "studio.serialSuite.samplePlan.badge": "Sample plan",
  "studio.serialSuite.samplePlan.run": "Show sample plan",
  "studio.serialSuite.samplePlan.slots": "Sample plan with candidate slots: {count}. No images are made.",
  "studio.serialSuite.samplePlan.characters": "Sample characters picked from words in the style description: {count}.",
  "studio.serialSuite.samplePlan.fileRules": "Only the file name and length rules are checked. No file is read.",
  "studio.serialSuite.draft.title": "Draft a script from a plot (free-first AI)",
  "studio.serialSuite.draft.privacy": "Pressing the button sends your plot to an AI service. Anything that looks like a phone number, email, or account number is masked first.",
  "studio.serialSuite.draft.koreanOutput": "The draft is written in Korean.",
  "studio.serialSuite.draft.plotLabel": "Plot",
  "studio.serialSuite.draft.plotPlaceholder": "e.g. A princess who returned to the past makes a contract marriage with the northern duke and exposes a plot against the empire.",
  "studio.serialSuite.draft.generate": "Draft the script with AI",
  "studio.serialSuite.draft.running": "Drafting the script…",
  "studio.serialSuite.draft.stop": "Stop drafting",
  "studio.serialSuite.draft.stopped": "Drafting stopped. Your script is unchanged.",
  "studio.serialSuite.draft.ready": "Lines drafted: {count}. Nothing has been added to your script yet.",
  "studio.serialSuite.draft.previewLabel": "Script draft preview",
  "studio.serialSuite.draft.source": "Made by: {provider} · {model}",
  "studio.serialSuite.draft.ownKey": "Your API key",
  "studio.serialSuite.draft.append": "Append to the end of the script",
  "studio.serialSuite.draft.appended": "Lines appended to the end of the script: {count}.",
  "studio.serialSuite.draft.notAppended": "Could not append to the script. Your script is unchanged. Press the append button again.",
  "studio.serialSuite.draft.changed": "The script changed after appending, so the draft can no longer be removed. Edit the script directly.",
  "studio.serialSuite.draft.remove": "Remove the appended draft",
  "studio.serialSuite.draft.removed": "Removed the appended draft. The script is back to how it was.",
  "studio.serialSuite.draft.notRemoved": "Could not remove the draft. It is still in your script. Press the remove button again.",
  "studio.serialSuite.draft.noHost": "This screen cannot add to a script. Copy the draft yourself instead.",
  "studio.serialSuite.draft.emptyPlot": "Write at least one line of plot.",
  "studio.serialSuite.draft.failed": "Could not draft the script. Your script is unchanged. Check the notice below.",
  "studio.serialSuite.draft.parseError": "The AI reply could not be read as script lines. Your script is unchanged. Please try again.",
  "studio.serialSuite.draft.networkError": "Could not reach the AI. Check your internet connection and try again.",
  "studio.serialSuite.viewer.englishToggle": "Show English field (no translation)",
  "studio.serialSuite.viewer.originalToggle": "Show original",
  "studio.serialSuite.viewer.englishEmpty": "No English text yet.",
});
