// Creator continuity 지연 진입 리프(repoStatic=0). 정적+동적 분할 래칫을 늘리지 않도록 이 경계로만 동적 로드한다.
export {
  initializeCreatorContinuity,
  recordCreatorDestination,
} from "@/shared/lib/creator-continuity-store";
