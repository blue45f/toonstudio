/**
 * 창작자 오디오 브리핑·연출 영상 스터디 덱의 도메인 간 공개 경계.
 *
 * 출판 준비실(creator-resources 도메인) 등 다른 도메인이 learn 내부 파일을
 * 직접 import하지 않고 이 모듈만 참조한다(아키텍처 경계 검증의 public 경계 규칙).
 */
export { CreatorAudioGuideDeck, type CreatorAudioGuideDeckProps } from "../CreatorAudioGuideDeck";
