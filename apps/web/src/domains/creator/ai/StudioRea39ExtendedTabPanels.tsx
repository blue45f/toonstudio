import { BookOpen, Clapperboard, Cpu, Film, Globe, Music, Palette, Compass, Store, Video, Wrench } from "lucide-react";

import type {
  CotransVroidSkyboxWorldLocalizerReport,
  KreaSplineLumiereRealtimeShaderReport,
  LtxBoordsCascadeurRiveAnimaticReport,
  MixamoMarvelousCoolorsNoonnuBlambotToonboomEagleReport,
  NijiPixaiCivitaiLoraSrefDirectorReport,
  RunwayLumaPikaViggleLive2dSpineMotionReport,
  SketchupBlenderPetalicaMagmaRecraftStudioReport,
  StoryboarderDreamsKritaArtbreederDirectorReport,
  TapasTappytoonRidiPostypeSudowriteNovelcrafterReport,
  TootoonGentoonTooningKrSuiteReport,
  TripoMeshyHeroforgeSunoElevenlabsOsmuReport,
} from "./assist/assist-rea15-webtoon-ecosystem-suite";
import type { Rea15WorkbenchTabId } from "./assist/assist-rea39-extended-engines";

export interface StudioRea39ExtendedTabPanelsProps {
  readonly activeTab: Rea15WorkbenchTabId;
  readonly currentKrSuite: TootoonGentoonTooningKrSuiteReport;
  readonly currentRealtimeShader: KreaSplineLumiereRealtimeShaderReport;
  readonly currentAnimatic: LtxBoordsCascadeurRiveAnimaticReport;
  readonly currentWorldLocalizer: CotransVroidSkyboxWorldLocalizerReport;
  readonly currentDreamsKritaDirector: StoryboarderDreamsKritaArtbreederDirectorReport;
  readonly currentLoraSrefDirector: NijiPixaiCivitaiLoraSrefDirectorReport;
  readonly currentTripoSunoOsmu: TripoMeshyHeroforgeSunoElevenlabsOsmuReport;
  readonly currentRunwayMotion: RunwayLumaPikaViggleLive2dSpineMotionReport;
  readonly currentSketchupStudio: SketchupBlenderPetalicaMagmaRecraftStudioReport;
  readonly currentTapasCodex: TapasTappytoonRidiPostypeSudowriteNovelcrafterReport;
  readonly currentMixamoToonboom: MixamoMarvelousCoolorsNoonnuBlambotToonboomEagleReport;
}

export function StudioRea39ExtendedTabPanels({
  activeTab,
  currentKrSuite,
  currentRealtimeShader,
  currentAnimatic,
  currentWorldLocalizer,
  currentDreamsKritaDirector,
  currentLoraSrefDirector,
  currentTripoSunoOsmu,
  currentRunwayMotion,
  currentSketchupStudio,
  currentTapasCodex,
  currentMixamoToonboom,
}: StudioRea39ExtendedTabPanelsProps) {
  return (
    <>
      {/* 탭 6: 작품 기획 · 독자 뷰어/굿즈 · 6부위 캐릭터 조합 빌더 */}
      {activeTab === "tootoon-gentoon-tooning-kr" ? (
        <div
          data-testid="rea15-panel-tootoon-gentoon-tooning-kr"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="대본 집필·캐릭터 시트·콘티·채색·3D 소재 5단계 작업실과 6부위 캐릭터 조합 설정이에요."
              data-tooltip="대본 집필·캐릭터 시트·콘티·채색·3D 소재 5단계 작업실과 6부위 캐릭터 조합 설정이에요."
            >
              <Store className="size-3 text-accent" aria-hidden="true" />
              작품 기획 5단계 · 독자 뷰어/굿즈 · 6부위 캐릭터 조합 빌더
            </span>
            <span className="text-accent">
              스크롤 {currentKrSuite.gentoonReaderAndCommerce.readingDirection} · 용지{" "}
              {currentKrSuite.gentoonReaderAndCommerce.paperHex}
            </span>
          </div>
          <p className="text-fg-2">{currentKrSuite.suiteSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1 sm:grid-cols-5">
            {currentKrSuite.tootoonFiveStudios.map((mod) => (
              <div
                key={mod.moduleId}
                className="rounded border border-line bg-card p-1.5 text-xs"
              >
                <div className="font-bold text-accent">{mod.routePath}</div>
                <div className="font-semibold text-fg">{mod.stageTitleKo}</div>
                <div className="text-fg-2">{mod.deliverableSummaryKo}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
            {currentKrSuite.tooningSixPartCharacterRecipe.map((part) => (
              <div
                key={part.partRoute}
                className="flex items-center justify-between rounded border border-line bg-card px-2 py-1 text-xs"
              >
                <div>
                  <div className="font-bold text-fg">
                    {part.partLabelKo} <span className="text-fg-3">({part.partRoute})</span>
                  </div>
                  <div className="text-fg-2">{part.selectedPresetSummaryKo}</div>
                </div>
                <span className="font-bold text-accent">{part.consistencyLockScorePct}%</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 탭 7: 실시간 화풍 디렉터 · 3D 스타일 전이 · 실시간 셰이더 필터 */}
      {activeTab === "krea-spline-lumiere-shader" ? (
        <div
          data-testid="rea15-panel-krea-spline-lumiere-shader"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="스케치를 실시간으로 보정하고, 3D 카메라 구도와 질감을 웹툰 화면에 입히는 기능이에요."
              data-tooltip="스케치를 실시간으로 보정하고, 3D 카메라 구도와 질감을 웹툰 화면에 입히는 기능이에요."
            >
              <Cpu className="size-3 text-accent" aria-hidden="true" />
              실시간 화풍 디렉터 · 3D 스타일 전이 · 실시간 셰이더 필터
            </span>
            <span className="text-accent">
              실시간 경로 {currentRealtimeShader.kreaRealtimeDirector.activeRoute} · 보정 강도{" "}
              {currentRealtimeShader.kreaRealtimeDirector.i2iDenoiseStrength}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentRealtimeShader.realtimePipelineSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div
                className="font-bold text-fg [word-break:keep-all]"
                title="기본 도형과 스케치 흐름을 바탕으로 실시간 구도와 선화를 다듬어 줘요."
              >
                실시간 AI 구도 디렉터
              </div>
              <div className="text-fg-2">
                {currentRealtimeShader.kreaRealtimeDirector.directorCoachingKo}
              </div>
              <div className="text-fg-3">
                도형 블로킹 {currentRealtimeShader.kreaRealtimeDirector.blockingPrimitiveCount}개 ·
                해상도 확대 {currentRealtimeShader.kreaRealtimeDirector.enhanceUpscaleFactor}x
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div
                className="font-bold text-fg [word-break:keep-all]"
                title="3D 카메라 각도와 인터랙티브 스타일 프리셋을 웹툰 컷에 적용해요."
              >
                3D 구도 & 스타일 전이 ({currentRealtimeShader.spline3dAndHanaBridge.activeRoute})
              </div>
              <div className="text-fg-2">
                {currentRealtimeShader.spline3dAndHanaBridge.styleTransferPresetKo}
              </div>
              <div className="text-fg-3">
                궤도 {currentRealtimeShader.spline3dAndHanaBridge.cameraOrbitAzimuthDeg}° /{" "}
                {currentRealtimeShader.spline3dAndHanaBridge.cameraOrbitElevationDeg}° ·{" "}
                {currentRealtimeShader.spline3dAndHanaBridge.interactiveStateTriggerKo}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div
                className="font-bold text-fg [word-break:keep-all]"
                title="유화 붓터치(Kuwahara), 역광 글로우, 절차적 노드 필터 및 프레임 루프 효과를 적용해요."
              >
                유화·빛 번짐 · 노드 필터 · 루프
              </div>
              <div className="text-fg-2">
                붓터치 반경 {currentRealtimeShader.lumiereAndNodeGraphShaders.kuwaharaPaintRadiusPx}px ·
                필름 빛번짐 {currentRealtimeShader.lumiereAndNodeGraphShaders.filmHalationIntensityPct}% ·
                빛줄기 {currentRealtimeShader.lumiereAndNodeGraphShaders.anamorphicGlareStreakPct}%
              </div>
              <div className="text-fg-3">
                절차적 필터 노드{" "}
                {currentRealtimeShader.lumiereAndNodeGraphShaders.graphiteProceduralNodeCount}개 ·
                반복 애니메이션{" "}
                {currentRealtimeShader.lumiereAndNodeGraphShaders.pixiEditorFrameLoopCount}프레임
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 8: 영상 콘티(애니매틱) · 물리 자동 포징 · 반응형 모션 상태 */}
      {activeTab === "ltx-boords-cascadeur-rive" ? (
        <div
          data-testid="rea15-panel-ltx-boords-cascadeur-rive"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="컷 전환 타이밍을 영상 콘티로 미리 보고, 무게중심을 맞춘 관절 포징과 반응형 모션을 구성해요."
              data-tooltip="컷 전환 타이밍을 영상 콘티로 미리 보고, 무게중심을 맞춘 관절 포징과 반응형 모션을 구성해요."
            >
              <Film className="size-3 text-accent" aria-hidden="true" />
              영상 콘티(애니매틱) · 물리 자동 포징 · 반응형 모션 상태
            </span>
            <span className="text-accent">
              자동 포징 {currentAnimatic.cascadeurPhysicsRig.autoPosingConfidencePct}% · 무게중심{" "}
              {currentAnimatic.cascadeurPhysicsRig.centerOfMassHeightCm}cm · 회전력{" "}
              {currentAnimatic.cascadeurPhysicsRig.angularMomentumTorqueNm}N·m
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentAnimatic.animaticExecutiveSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
            {currentAnimatic.ltxAndBoordsAnimaticShots.map((shot) => (
              <div
                key={shot.shotNumber}
                className="rounded border border-line bg-card px-2 py-1 text-xs"
              >
                <div className="flex items-center justify-between font-bold text-fg">
                  <span>
                    샷 #{shot.shotNumber} · {shot.cameraMove}
                  </span>
                  <span className="text-accent">{shot.durationMs}ms</span>
                </div>
                <div className="text-fg-2">{shot.voiceoverBeatKo}</div>
                <div className="text-fg-3">{shot.visualTransitionKo}</div>
              </div>
            ))}
          </div>

          <div
            className="rounded border border-line bg-card px-2 py-1 text-xs text-fg-2 [word-break:keep-all]"
            title="독자 스크롤 위치에 따라 전환되는 인터랙티브 모션 상태 목록이에요."
          >
            <strong>
              반응형 모션 상태 ({currentAnimatic.riveAndJitterStateMachine.stateMachineName},
              스크롤 시작 {currentAnimatic.riveAndJitterStateMachine.scrollTriggerThresholdPct}%):
            </strong>{" "}
            {currentAnimatic.riveAndJitterStateMachine.states
              .map((s) => `${s.stateName}(${s.loopFps}fps: ${s.meshDeformationSummaryKo})`)
              .join(" → ")}
          </div>
        </div>
      ) : null}

      {/* 탭 9: 말풍선 식자 번역·복원 · 3D 아바타 · 360° 배경 환경 */}
      {activeTab === "cotrans-vroid-skybox-localizer" ? (
        <div
          data-testid="rea15-panel-cotrans-vroid-skybox-localizer"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="말풍선 글자를 지우고 번역 문구를 채우며, 3D 캐릭터 표정과 360° 배경 환경을 함께 설정해요."
              data-tooltip="말풍선 글자를 지우고 번역 문구를 채우며, 3D 캐릭터 표정과 360° 배경 환경을 함께 설정해요."
            >
              <Globe className="size-3 text-accent" aria-hidden="true" />
              말풍선 식자 번역·복원 · 3D 캐릭터 아바타 · 360° 배경 환경
            </span>
            <span className="text-accent">
              {currentWorldLocalizer.cotransLetteringAndInpaint.inpaintingModel} ·{" "}
              {currentWorldLocalizer.vroidParametricAvatar.vrmSpecVersion} ·{" "}
              {currentWorldLocalizer.skybox360Environment.equirectangularResolution}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentWorldLocalizer.worldLocalizerSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div
                className="font-bold text-fg [word-break:keep-all]"
                title="말풍선 글자 위치를 찾아 지운 뒤 자연스럽게 배경을 메우고 번역 대사를 채워요."
              >
                말풍선 글자 인식 & 배경 복원
              </div>
              <div className="text-fg-2">
                검출 {currentWorldLocalizer.cotransLetteringAndInpaint.ocrDetectorModel} · 마스크 확장{" "}
                {currentWorldLocalizer.cotransLetteringAndInpaint.balloonMaskDilatePx}px
              </div>
              <div className="text-fg-3">
                {currentWorldLocalizer.cotransLetteringAndInpaint.localizedRegions
                  .map((r) => `${r.regionId}: ${r.translatedEnText}`)
                  .join(" | ")}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div
                className="font-bold text-fg [word-break:keep-all]"
                title="3D 캐릭터(VRM)의 표정과 만화 외곽선 두께, 머리카락 흔들림 강도를 조절해요."
              >
                3D 캐릭터 VRM 표정·외곽선
              </div>
              <div className="text-fg-2">
                {currentWorldLocalizer.vroidParametricAvatar.expressionBlendshapePresetKo}
              </div>
              <div className="text-fg-3">
                역광 음영 {currentWorldLocalizer.vroidParametricAvatar.rimShadeWidthPct}% · 외곽선{" "}
                {currentWorldLocalizer.vroidParametricAvatar.outlineWidthMm}mm · 머리카락 탄성{" "}
                {currentWorldLocalizer.vroidParametricAvatar.hairSpringBoneStiffness}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div
                className="font-bold text-fg [word-break:keep-all]"
                title="360° 파노라마 하늘과 깊이감, 장면 전체 환경 조명을 설정해요."
              >
                360° 파노라마 배경 & 환경광
              </div>
              <div className="text-fg-2">
                {currentWorldLocalizer.skybox360Environment.skyboxStylePresetKo}
              </div>
              <div className="text-fg-3">
                깊이 입체감 {currentWorldLocalizer.skybox360Environment.depthMapParallaxStrengthPct}% ·
                수평선 기울기 {currentWorldLocalizer.skybox360Environment.horizonPitchOffsetDeg}° · 환경광{" "}
                {currentWorldLocalizer.skybox360Environment.ambientIblTintHex}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 10: 3D 카메라 콘티 · 실시간 모션 녹화 · AI 채색/화풍 조합 */}
      {activeTab === "storyboarder-dreams-krita-artbreeder" ? (
        <div
          data-testid="rea15-panel-storyboarder-dreams-krita-artbreeder"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="카메라 렌즈 기반 컷 배치, 실시간 모션 입력 녹화, 스타일 혼합 가중치를 함께 다뤄요."
              data-tooltip="카메라 렌즈 기반 컷 배치, 실시간 모션 입력 녹화, 스타일 혼합 가중치를 함께 다뤄요."
            >
              <Clapperboard className="size-3 text-accent" aria-hidden="true" />
              3D 카메라 콘티 · 실시간 모션 녹화 · AI 채색/화풍 조합
            </span>
            <span className="text-accent">
              렌즈 {currentDreamsKritaDirector.shotGeneratorAndComicFactory.lensMm}mm · 모션 기록{" "}
              {currentDreamsKritaDirector.procreateDreamsPerformingTrack.performingRecordSamplingHz}Hz ·
              응답 지연 {currentDreamsKritaDirector.kritaLiveDiffusionAndArtbreederGenes.livePaintingLatencyMs}ms
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentDreamsKritaDirector.directorExecutiveSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">3D 카메라 콘티 & 컷 배치</div>
              <div className="text-fg-2">
                {currentDreamsKritaDirector.shotGeneratorAndComicFactory.comicGridTemplateKo}
              </div>
              <div className="text-fg-3">
                카메라 높이 {currentDreamsKritaDirector.shotGeneratorAndComicFactory.cameraHeightCm}cm ·
                선화 정밀도 {currentDreamsKritaDirector.shotGeneratorAndComicFactory.inkLineCleanlinessPct}%
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">실시간 모션 녹화 트랙</div>
              <div className="text-fg-2">
                {currentDreamsKritaDirector.procreateDreamsPerformingTrack.liveMotionGestureSummaryKo}
              </div>
              <div className="text-fg-3">
                변형 격자 {currentDreamsKritaDirector.procreateDreamsPerformingTrack.warpMeshGridSubdivisions}분할 ·
                잔상 {currentDreamsKritaDirector.procreateDreamsPerformingTrack.flipbookOnionSkinFrames}프레임
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">실시간 채색 제어 & 화풍 비율</div>
              <div className="text-fg-2">
                보조 가이드:{" "}
                {currentDreamsKritaDirector.kritaLiveDiffusionAndArtbreederGenes.kritaControlNetStack.join(
                  " + ",
                )}
              </div>
              <div className="text-fg-3">
                {currentDreamsKritaDirector.kritaLiveDiffusionAndArtbreederGenes.artbreederGeneSliders
                  .map((g) => `${g.geneNameKo}(${g.weightNormalized})`)
                  .join(" · ")}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 11: 화풍·캐릭터 고정 시드 · 보조 모델 스택 · 파츠 조합 */}
      {activeTab === "niji-pixai-civitai-lora-sref" ? (
        <div
          data-testid="rea15-panel-niji-pixai-civitai-lora-sref"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="그림체와 캐릭터 외형을 일정하게 고정한 채 보조 화풍과 부위별 파츠를 조합해요."
              data-tooltip="그림체와 캐릭터 외형을 일정하게 고정한 채 보조 화풍과 부위별 파츠를 조합해요."
            >
              <Compass className="size-3 text-accent" aria-hidden="true" />
              화풍·캐릭터 고정 시드 · 보조 모델 스택 · 파츠 조합
            </span>
            <span className="text-accent">
              {currentLoraSrefDirector.nijiJourneyV6Spec.nijiStyleMode} ·{" "}
              {currentLoraSrefDirector.nijiJourneyV6Spec.srefCode} · 캐릭터 비중{" "}
              {currentLoraSrefDirector.nijiJourneyV6Spec.characterWeightCw}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentLoraSrefDirector.loraAndSrefSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">화풍 · 캐릭터 외형 고정</div>
              <div className="text-fg-2">
                {currentLoraSrefDirector.nijiJourneyV6Spec.compiledNijiPrompt}
              </div>
              <div className="text-fg-3">
                화풍 가중치 {currentLoraSrefDirector.nijiJourneyV6Spec.styleWeightSw} · 캐릭터 가중치{" "}
                {currentLoraSrefDirector.nijiJourneyV6Spec.characterWeightCw}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">보조 스타일 가중치 조합</div>
              <div className="text-fg-2">
                {currentLoraSrefDirector.civitaiPixaiTensorLoraStack.loraAdapters
                  .map((l) => `${l.loraNameKo}(${l.weight})`)
                  .join(" + ")}
              </div>
              <div className="text-fg-3">
                {currentLoraSrefDirector.civitaiPixaiTensorLoraStack.baseCheckpointModel} ·{" "}
                {currentLoraSrefDirector.civitaiPixaiTensorLoraStack.controlNetPreprocessor}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">모듈형 캐릭터 파츠 조합</div>
              <div className="text-fg-2">
                {currentLoraSrefDirector.waifuLabsPicrewCharatModularParts.waifuLabs4StepSeedGridKo}
              </div>
              <div className="text-fg-3">
                색상 락{" "}
                {currentLoraSrefDirector.waifuLabsPicrewCharatModularParts.paletteSwapHexList.join(" / ")}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 12: 3D 소품 제작 · 배경 음악(OST) · 음성 더빙 · 글로벌 연재 */}
      {activeTab === "tripo-meshy-heroforge-suno-osmu" ? (
        <div
          data-testid="rea15-panel-tripo-meshy-heroforge-suno-osmu"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="원본 사운드트랙(OST)과 더빙, 3D 소품 제작, 글로벌 멀티미디어 연재를 함께 준비해요."
              data-tooltip="원본 사운드트랙(OST)과 더빙, 3D 소품 제작, 글로벌 멀티미디어 연재를 함께 준비해요."
            >
              <Music className="size-3 text-accent" aria-hidden="true" />
              3D 소품 제작 · 배경 음악(OST) · 음성 더빙 · 글로벌 연재
            </span>
            <span className="text-accent">
              3D {currentTripoSunoOsmu.tripoMeshyHeroforge3dPropSpec.tripoQuadPolyCount}면 ·{" "}
              {currentTripoSunoOsmu.sunoAndElevenLabsAudioScore.sunoGenreAndBpmTags} ·{" "}
              {currentTripoSunoOsmu.mangaPlusCreatorsGlobalRelease.readingMode}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentTripoSunoOsmu.osmuExecutiveSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">3D 소품 · 갑옷·장비 생성</div>
              <div className="text-fg-2">
                {currentTripoSunoOsmu.tripoMeshyHeroforge3dPropSpec.targetPropAndArmorNameKo}
              </div>
              <div className="text-fg-3">
                {currentTripoSunoOsmu.tripoMeshyHeroforge3dPropSpec.meshyTextureStyle} · 외곽선{" "}
                {currentTripoSunoOsmu.tripoMeshyHeroforge3dPropSpec.toonOutlineThicknessMm}mm
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">배경 음악(OST) & 다국어 더빙</div>
              <div className="text-fg-2">
                {currentTripoSunoOsmu.sunoAndElevenLabsAudioScore.sunoV6TrackTitleKo}
              </div>
              <div className="text-fg-3">
                파트 분리 {currentTripoSunoOsmu.sunoAndElevenLabsAudioScore.stemSeparationChannels.join("/")} ·{" "}
                {currentTripoSunoOsmu.sunoAndElevenLabsAudioScore.foleySfxPromptKo}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">글로벌 다국어 연재·현지화</div>
              <div className="text-fg-2">
                {currentTripoSunoOsmu.mangaPlusCreatorsGlobalRelease.globalPromoHookKo}
              </div>
              <div className="text-fg-3">
                언어 {currentTripoSunoOsmu.mangaPlusCreatorsGlobalRelease.localizedLanguages.join("/")} ·
                목표 점수 {currentTripoSunoOsmu.mangaPlusCreatorsGlobalRelease.shueishaMonthlyAwardTargetScore}점
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 13: 모션 브러시 · 키프레임 영상화 · 2D 관절 무빙툰 */}
      {activeTab === "runway-luma-pika-viggle-live2d-spine" ? (
        <div
          data-testid="rea15-panel-runway-luma-pika-viggle-live2d-spine"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="부분 움직임 방향을 칠하고 시작·끝 컷을 자연스럽게 잇는 무빙툰 뼈대 리깅 패널이에요."
              data-tooltip="부분 움직임 방향을 칠하고 시작·끝 컷을 자연스럽게 잇는 무빙툰 뼈대 리깅 패널이에요."
            >
              <Video className="size-3 text-accent" aria-hidden="true" />
              부분 모션 브러시 · 키프레임 영상화 · 2D 관절 무빙툰
            </span>
            <span className="text-accent">
              모션 모드 {currentRunwayMotion.motionBrushAndCameraRig.viggleJst2MotionTransfer.commandMode} ·
              2D 메쉬 {currentRunwayMotion.live2dAndSpine2dRig.live2dArtMeshVertexCount}점 · 효과{" "}
              {currentRunwayMotion.motionBrushAndCameraRig.pikaffectsAndPhysics.effectPreset}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentRunwayMotion.movingToonExecutiveSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">모션 브러시 & 시작·끝 컷 연결</div>
              <div className="text-fg-2">
                {currentRunwayMotion.motionBrushAndCameraRig.lumaStartEndKeyframeLock.cameraOrbitAndDollyKo}
              </div>
              <div className="text-fg-3">
                {currentRunwayMotion.motionBrushAndCameraRig.runwayMotionBrushVectors
                  .map((v) => `${v.regionNameKo}(X:${v.horizontalX},Y:${v.verticalY})`)
                  .join(" · ")}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">물리 효과 & 동작 모션 전이</div>
              <div className="text-fg-2">
                {currentRunwayMotion.motionBrushAndCameraRig.viggleJst2MotionTransfer.drivingMotionSourceKo}
              </div>
              <div className="text-fg-3">
                립싱크 {currentRunwayMotion.motionBrushAndCameraRig.pikaffectsAndPhysics.lipSyncPhonemeFps}fps ·
                배경 {currentRunwayMotion.motionBrushAndCameraRig.viggleJst2MotionTransfer.backgroundPlateMode}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">2D 캐릭터 관절 · 물리 리깅</div>
              <div className="text-fg-2">{currentRunwayMotion.live2dAndSpine2dRig.warpDeformerGrid}</div>
              <div className="text-fg-3">
                관절 제한 {currentRunwayMotion.live2dAndSpine2dRig.spine2dIkConstraints.join(" / ")} · 흔들림{" "}
                {currentRunwayMotion.live2dAndSpine2dRig.hairAndCapePhysicsDamping}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 14: 공간 모델러 · 3D 펜 드로잉 · 자동 채색 · 실시간 협업 · 벡터 · 작품 보호 */}
      {activeTab === "sketchup-blender-petalica-magma-recraft" ? (
        <div
          data-testid="rea15-panel-sketchup-blender-petalica-magma-recraft"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="공간 모델러 배경 배치, 3D 펜 선화, 힌트 자동 채색, 다인 실시간 협업 및 저작물 보호 필터를 설정해요."
              data-tooltip="공간 모델러 배경 배치, 3D 펜 선화, 힌트 자동 채색, 다인 실시간 협업 및 저작물 보호 필터를 설정해요."
            >
              <Wrench className="size-3 text-accent" aria-hidden="true" />
              공간 모델러 · 3D 드로잉 · 힌트 자동 채색 · 다인 협업 · SVG 벡터 · 작품 보호
            </span>
            <span className="text-accent">
              채색 스타일 {currentSketchupStudio.petalicaAndOpenArtColorStudio.petalicaModelStyle} ·
              일관성 {currentSketchupStudio.petalicaAndOpenArtColorStudio.openArtDirectorConsistencyScorePct}% ·
              보호 강도 {currentSketchupStudio.magmaRecraftCaraProduction.caraGlazeProtectionStrength}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentSketchupStudio.hybridStudioExecutiveSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">공간 모델러 & 3D 펜 드로잉</div>
              <div className="text-fg-2">
                {currentSketchupStudio.sketchupAndGreasePencil3d.warehouseDynamicComponentKo}
              </div>
              <div className="text-fg-3">
                {currentSketchupStudio.sketchupAndGreasePencil3d.hiddenLineStyleAndShadowTime}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">AI 힌트 채색 & 혼합 캔버스</div>
              <div className="text-fg-2">
                {currentSketchupStudio.petalicaAndOpenArtColorStudio.playgroundMixedCanvasStickerSpecKo}
              </div>
              <div className="text-fg-3">
                색상 힌트 {currentSketchupStudio.petalicaAndOpenArtColorStudio.colorHintStrokeCount}개 ·
                선 단순화 Lv.{currentSketchupStudio.petalicaAndOpenArtColorStudio.lineSimplifyLevel}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">다인 협업 · SVG 로고 · AI 학습 보호</div>
              <div className="text-fg-2">
                {currentSketchupStudio.magmaRecraftCaraProduction.recraftCanvaskitSvgEmblemKo}
              </div>
              <div className="text-fg-3">
                {currentSketchupStudio.magmaRecraftCaraProduction.magmaCollaboratorRoles.join(" · ")}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 15: 국내·글로벌 웹툰 연재 모델 & 원작 소설 설정 사전 */}
      {activeTab === "tapas-tappytoon-ridi-postype-sudowrite-novelcrafter" ? (
        <div
          data-testid="rea15-panel-tapas-tappytoon-ridi-postype-sudowrite-novelcrafter"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="연재 플랫폼별 대여·유료 정책과 원작 소설 설정 사전을 연결해요."
              data-tooltip="연재 플랫폼별 대여·유료 정책과 원작 소설 설정 사전을 연결해요."
            >
              <BookOpen className="size-3 text-accent" aria-hidden="true" />
              국내·글로벌 연재 수익 모델 & 원작 소설 설정 사전
            </span>
            <span className="text-accent">
              무료 대여 {currentTapasCodex.globalPublishingEconomics.tapasWaitUntilFreeHours}시간 (회차당{" "}
              {currentTapasCodex.globalPublishingEconomics.tapasInkPerEpisode}코인) · 멤버십 ₩
              {currentTapasCodex.globalPublishingEconomics.postypeMembershipMonthlyKrw.toLocaleString()}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentTapasCodex.publishingAndCodexSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">글로벌 · 국내 연재 플랫폼 모델</div>
              <div className="text-fg-2">
                {currentTapasCodex.globalPublishingEconomics.tappytoonClubPointBundleKo}
              </div>
              <div className="text-fg-3">
                {currentTapasCodex.globalPublishingEconomics.ridiWaitFreeAndNoblesseTierKo}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">원작 소설 → 웹툰 설정 사전</div>
              <div className="text-fg-2">
                {currentTapasCodex.novelToWebtoonStoryCodex.sudowriteStoryEngineBeatKo}
              </div>
              <div className="text-fg-3">
                {currentTapasCodex.novelToWebtoonStoryCodex.novelcrafterCodexEntries.join(" · ")}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">스토리 타임라인 & 무드보드</div>
              <div className="text-fg-2">
                {currentTapasCodex.novelToWebtoonStoryCodex.campfireTimelineArcKo}
              </div>
              <div className="text-fg-3">
                {currentTapasCodex.novelToWebtoonStoryCodex.milanoteAndPurerefMoodboardSpecKo}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 16: 3D 동작·의상 주름 · 배색·폰트 · 컷 애니메이션 · 자료 라이브러리 */}
      {activeTab === "mixamo-marvelous-coolors-noonnu-blambot-toonboom-eagle" ? (
        <div
          data-testid="rea15-panel-mixamo-marvelous-coolors-noonnu-blambot-toonboom-eagle"
          className="flex flex-col gap-1.5 rounded border border-line bg-raised p-2"
        >
          <div className="flex items-center justify-between font-bold text-fg">
            <span
              className="inline-flex items-center gap-1 [word-break:keep-all]"
              title="3D 캐릭터 동작과 의상 주름, 읽기 좋은 배색과 말풍선 폰트, 애니메이션·자료 라이브러리를 관리해요."
              data-tooltip="3D 캐릭터 동작과 의상 주름, 읽기 좋은 배색과 말풍선 폰트, 애니메이션·자료 라이브러리를 관리해요."
            >
              <Palette className="size-3 text-accent" aria-hidden="true" />
              3D 동작·의상 주름 · 배색·말풍선 폰트 · 프레임 채색 · 자료 분류
            </span>
            <span className="text-accent">
              글자 대비 {currentMixamoToonboom.colorHarmonyAndWebtoonTypography.wcagContrastRatio}:1 ·{" "}
              {currentMixamoToonboom.colorHarmonyAndWebtoonTypography.blambotEnglishLetteringFont}
            </span>
          </div>
          <p className="text-fg-2 [word-break:keep-all]">{currentMixamoToonboom.productionPipelineSummaryKo}</p>

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">3D 동작 · 의상 주름 · 재질</div>
              <div className="text-fg-2">
                {currentMixamoToonboom.mixamoMarvelousSubstance3dRig.mixamoMocapFbxClipKo}
              </div>
              <div className="text-fg-3">
                {currentMixamoToonboom.mixamoMarvelousSubstance3dRig.marvelousClothPatternWeftWarpKo} ·{" "}
                {currentMixamoToonboom.mixamoMarvelousSubstance3dRig.substanceStylizedToonMaterialKo}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">장면 배색 · 한글·영문 식자 폰트</div>
              <div className="text-fg-2">
                팔레트 {currentMixamoToonboom.colorHarmonyAndWebtoonTypography.coolorsAndAdobeColorMoodHexes.join(" / ")}
              </div>
              <div className="text-fg-3">
                {currentMixamoToonboom.colorHarmonyAndWebtoonTypography.noonnuDialogueAndSfxFontsKo.join(" · ")}
              </div>
            </div>
            <div className="rounded border border-line bg-card p-1.5 text-xs">
              <div className="font-bold text-fg [word-break:keep-all]">노드 합성 · 프레임 채색 · 자료 태그</div>
              <div className="text-fg-2">
                {currentMixamoToonboom.toonBoomTvpaintMohoAndEagleHub.toonBoomHarmonyNodeCompositeKo}
              </div>
              <div className="text-fg-3">
                {currentMixamoToonboom.toonBoomTvpaintMohoAndEagleHub.tvpaintCtgColorAndMohoSmartBoneKo} ·{" "}
                {currentMixamoToonboom.toonBoomTvpaintMohoAndEagleHub.eagleSmartFolderColorTags.join(" / ")}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
