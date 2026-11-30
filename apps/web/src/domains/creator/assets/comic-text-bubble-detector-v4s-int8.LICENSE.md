# 말풍선·글자 검출기 모델 자산 고지

- 파일: `comic-text-bubble-detector-v4s-int8.onnx` (11,121,004 bytes)
- SHA-256: `158294491891cf81588912764f05a57c697ec00343b2d2af69101f953790bbdd`
- 모델: 만화·웹툰 그림에서 말풍선과 글자 위치를 찾는 검출기(int8 동적 양자화). 기기 안 만화 글자
  인식의 첫 단계(말풍선·글자 상자 찾기)에 쓴다. 클래스는 0 `bubble`(말풍선), 1 `text_bubble`
  (말풍선 안 글자), 2 `text_free`(말풍선 밖 글자)다.
- 원본(리비전 고정): Hugging Face
  `ogkalu/comic-text-and-bubble-detector@16e8a622f91fabc6b5b65c96d32d1183f8843546`의
  `detector-v4-s_int8.onnx` (11,120,765 bytes, LFS SHA-256
  `5fe9e4f576e49d4e7e8b0e029d6d3cdc252abd4694113e1cae120e62c931ea79`).
  https://huggingface.co/ogkalu/comic-text-and-bubble-detector/tree/16e8a622f91fabc6b5b65c96d32d1183f8843546
  배포자가 2026-05-14~15에 같은 이름으로 바이트가 다른 파일을 여러 번 다시 올렸으므로 `main`이 아니라
  이 리비전과 해시를 기준으로 삼는다. comic-translate(https://github.com/ogkalu2/comic-translate,
  Apache-2.0)도 int8 검출기로 같은 SHA-256의 이 원본 파일을 내려받는다.
- 라이선스 근거: 저장소 카드(`README.md`, 396 bytes)의 머리말(YAML front matter) `license: apache-2.0`이
  유일한 권리 부여 근거다. 저장소에는 LICENSE·NOTICE 파일이 없고, 카드에 저작권 표기 줄도 없다(2026-11-29
  확인). 그래서 이 고지 끝에 **Apache License 2.0** 전문을 싣는다(제4조 a). 원본에 NOTICE 파일이 없어
  함께 옮길 NOTICE 문구는 없다(제4조 d). 비상업(NC)·GPL 조건은 확인되지 않았다.
- 클래스 번호의 근거: 카드와 `config.json`의 `id2label`(0 bubble, 1 text_bubble, 2 text_free)은 같은
  저장소의 r50vd 모델 기준이다. v4-s에 대한 문서는 없으며, 같은 번호라는 판단은 comic-translate 코드의
  사용 방식과 합성 그림 검사로 확인한 추정이다.
- 구조(카드 설명과 다름): 카드의 "RT-DETR-v2 r50vd, 약 1.1만 장(크기 조정, 긴 웹툰은 세로로 나눔)"
  설명은 같은 저장소의 `detector.onnx`·`model.safetensors`(4,290만 파라미터, `config.json`의 r50vd)를
  가리킨다. 이 파일(v4-s)의 그래프는 HGNetv2 계열 백본(`backbone.stem.stem1`~`stem4`, 단계마다
  `lab` 블록)에 D-FINE 계열 디코더(디코더 3층, `lqe_layers.2` 위치 품질 추정 머리, GridSample 9개 =
  3층 × 3단계)를 쓰고, 가중치 원소는 10,315,512개(약 1,030만)다. 이름과 구조로 보아 RT-DETRv4-S로
  추정하지만 배포자는 밝히지 않았다.
- **학습 출처 검토 항목(review)**:
  - v4-s의 학습 데이터와 기반 체크포인트는 공개되지 않았다.
  - RT-DETRv4(arXiv:2510.25257)의 코드는 Apache-2.0이지만, DINOv3 ViT-B/16 교사 모델로 증류 학습하고
    그 교사 가중치는 DINOv3 License를 따른다. 공개된 RT-DETRv4 가중치에는 라이선스 표기가 없다.
  - DINOv3 License 제1.b.i항(파생물에도 계약 조건이 미친다)과 제1.b.v항(ITAR·군사·핵·첩보·무기 용도
    금지)이 증류로 학습한 학생 모델에도 미치는지는 정리되지 않았다.
  - 그래서 `scripts/check-restricted-model-distribution.mjs`의 `REVIEWED_MODEL_FINDINGS`에 **배포하는
    파생본**의 해시(위 SHA-256, 11,121,004 bytes)로 `review`(배포를 막지 않는 출처 검토 대상)로
    등록했다. 이 고지는 학습 데이터·제3자 권리가 모두 해결됐다는 보증이 아니다.
- **변경 고지(Apache-2.0 제4조 b)**: 이 파일은 위 원본을 ToonStudio가 고친 파생본이다(2026-11-29).
  바꾼 것은 두 가지뿐이다.
  1. 그래프 입력 `orig_target_sizes`의 형식을 int64에서 int32로 바꾸고, 그 입력을 int64로 되돌리는
     `Cast` 노드 `toonstudio_orig_target_sizes_int32_to_int64`(출력
     `toonstudio_orig_target_sizes_int64`)를 그래프 맨 앞에 더했다.
  2. 원래 int64였던 출력 `labels`를 내부 이름 `toonstudio_labels_int64`로 바꾸고, 그래프 맨 끝에
     int32로 바꾸는 `Cast` 노드 `toonstudio_labels_int64_to_int32`를 더해 같은 이름 `labels`(int32)로
     내보낸다.

  가중치(초기값 827개)와 나머지 노드 1,633개는 원본과 같다(두 이름 바꾸기를 되돌리면 직렬화 결과가
  같다). `onnx.checker`를 통과했고, 같은 입력에서 원본과 출력이 같음(labels 동일, boxes·scores 최대
  절대 차 0)을 onnxruntime 1.29(CPU)로 합성 입력 2개와 합성 그림 1장에서 확인했다. 이유: 이 저장소의
  ONNX 실행 틀은 int64 텐서를 받지 않는다.
- 텐서 계약: 입력 `images` float32 `[1,3,640,640]` (검출 조각을 비율을 무시하고 640×640으로 늘이거나
  줄인 RGB를 255로 나눈 값, 평균·표준편차 정규화 없음), `orig_target_sizes` int32 `[1,2]` (조각의 원래
  [너비, 높이]). 출력 `labels` int32 `[1,300]`, `boxes` float32 `[1,300,4]` (조각 원래 픽셀의
  x1,y1,x2,y2), `scores` float32 `[1,300]`. 그래프의 입력 배치 차원은 가변(`N`)이지만 1로 고정해 쓴다.
- 함께 옮긴 규칙: 검출 조각 나누기·병합 기준과 검출기 전처리·점수 문턱·클래스 구분
  (`../onnx-comic-ocr/studio-comic-ocr-detect.ts`)은 comic-translate(Apache-2.0, 커밋 8977b91a)의
  `modules/detection/utils/slicer.py`·`modules/detection/utils/geometry.py`·`modules/detection/rtdetr_v2_onnx.py`를
  따르며, 바꾼 점(제4조 b)은 해당 소스 머리말에 적었다. 소스 주석은 압축 빌드에서 빠지므로 같은 출처와
  바꾼 점의 요약을 앱의 라이선스 표(`apps/web/src/domains/legal/technology/engineering-license-model-assets.ts`,
  검출기 행)에도 싣는다.
- 런타임: onnxruntime-web (MIT License, Microsoft), WASM 실행 경로. onnxruntime-web 1.31.1 WASM에서
  합성 그림의 검출 5개가 네이티브 결과와 1px 이내로 같았다(2026-11-29 검토). 원본 픽셀은 기기를
  떠나지 않는다.
- 같은 기능의 다른 자산: `korean-ppocrv5-mobile-rec.LICENSE.md`(인식기),
  `korean-ppocrv5-mobile-rec-dict.LICENSE.md`(인식기 사전). 두 고지는 아래 전문을 참조한다.

## Apache License 2.0 전문

아래는 Apache Software Foundation이 배포하는 원문(https://www.apache.org/licenses/LICENSE-2.0.txt,
11,358 bytes, SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`)을 그대로
옮긴 것이다.

```text

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```
