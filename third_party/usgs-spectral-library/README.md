# 미국 지질조사국 분광 라이브러리 7판 — 안료 반사율 발췌

물감 혼합기(`toonstudio-paint-pigment-v1`)가 쓰는 실측 안료 반사율이다. 원본에서 필요한 표본 세 개만 뽑아
다시 표본화한 표 `pigment-reflectance.csv`와 이 설명만 둔다. 원본 파일은 저장소에 넣지 않는다.

## 출처와 이용 조건

- 자료: USGS Spectral Library Version 7
- 인용: Kokaly, R.F., Clark, R.N., Swayze, G.A., Livo, K.E., Hoefen, T.M., Pearson, N.C., Wise, R.A.,
  Benzel, W.M., Lowers, H.A., Driscoll, R.L., and Klein, A.J., 2017, USGS Spectral Library Version 7 Data:
  U.S. Geological Survey data release, https://doi.org/10.5066/F7RR1WDJ
- 이용 조건: 미국 연방정부 저작물, U.S. public domain. 자료 목록이 가리키는 표시 주소는
  http://www.usa.gov/publicdomain/label/1.0/ 이다.
- 배포처의 요청: 자료를 고치면 어떻게 고쳤는지 설명하고, 미국 지질조사국에 감사를 표하며, 고친 내용을 그 기관이
  승인하거나 보증한 것처럼 말하지 않는다. 아래 두 절이 그 설명이다.

감사: 실측 반사율은 U.S. Geological Survey의 분광 라이브러리에서 왔다. 이 저장소가 값을 고친 방법과 그 결과는
U.S. Geological Survey가 검토하거나 승인하거나 보증하지 않았다.

## 쓴 표본

원본 묶음 `ASCIIdata_splib07a.zip`의 `ChapterA_ArtificialMaterials/` 안에 있는 파일이다. 모두 ASD 분광계로 잰
절대 반사율(AREF)이며 350~2500nm를 1nm 간격 2151채널로 담는다.

| CSV 열 | 표본 | 기록 번호 | 원본 파일 |
| --- | --- | --- | --- |
| `titanium_dioxide_gds798` | 이산화티타늄 GDS798 | 20178 | `splib07a_Titanium_dioxide_GDS798_TiO2_ASDFRa_AREF.txt` |
| `hansa_yellow_gds785` | 한자 옐로 GDS785 | 18386 | `splib07a_Brilliant(Hansa)yellowGDS785_ASDFRa_AREF.txt` |
| `phthalocyanine_blue_gds799` | 프탈로시아닌 블루 GDS799 | 19545 | `splib07a_Phthalocyaninie_blue_GDS799_ASDFRa_AREF.txt` |

파장은 `splib07a_Wavelengths_ASD_0.35-2.5_microns_2151_ch.txt`(기록 번호 23)를 따른다.

## CSV를 만든 방법

- 380~740nm를 10nm 간격 37줄로 줄였다. 각 값은 그 파장에서 ±5nm 안에 있는 1nm 채널 11개의 산술 평균이다.
- 소수점 아래 여섯 자리로 반올림했다.
- 그 밖의 보정은 하지 않았다. 원본의 절대 수준을 그대로 두었으므로 흰 표본도 0.60쯤에서 평평해진다.

## 모델이 값을 고쳐 쓰는 방법

계산은 모두 `scripts/generate-paint-pigment-model.mts`에 있고, 아래 숫자도 그 파일의 설계 상수다. 반사율 R은
Kubelka–Munk 식 K/S = (1 − R)²/(2R)로 바꿔 쓴다.

| 물감 | 실측에서 온 부분 | 고치거나 지어낸 부분 |
| --- | --- | --- |
| 흰색 | 400~700nm 전체 | 없음. 다만 모든 물감의 색을 흰 물감의 반사율로 나누고 흰 물감의 선형 휘도를 0.915로 맞춰, 표본의 낮은 절대 수준과 청자색 흡수가 색에 남지 않게 한다. |
| 노랑 | 곡선 모양 | 30nm 짧은 파장 쪽으로 옮기고(레몬 옐로) 0.3배 한 뒤 모든 파장에 0.25를 더했다. |
| 파랑 | 520nm 미만 | 0.09배 했다. 506nm 부근에서 합성 띠로 부드럽게 넘어가며 520nm부터는 전부 합성이다. |
| 자홍 | 없음 | 전부 합성이다. |

- 파랑의 합성 띠는 504·537·629·689nm에 있다. α형 구리 프탈로시아닌 박막의 흡수 띠로 보고된 에너지
  2.46·2.31·1.97·1.80 eV(Popielarski 외, 2022, 표 2, https://doi.org/10.3390/ijms231911055)를 파장으로 바꾼 값이다.
  띠의 폭과 세기는 설계값이다. 실측을 쓰지 않은 까닭은 표본의 반사율이 530~730nm에서 0.01에도 못 미쳐 표면 반사와
  측정 바닥만 남기 때문이다. 그 값을 그대로 쓰면 파랑에 흰색을 섞을수록 보라로 간다.
- 자홍의 합성 띠는 491·531·562nm에 있고 600nm 앞에서 급히 투명해진다. 위치·폭·세기가 모두 설계값이며 어떤
  퀴나크리돈 물감을 잰 값도 아니다. 문헌에서는 모양의 방향만 빌렸다. 퀴나크리돈은 용액에서 2.43 eV(약 510nm)를
  흡수하고(Savi 외, 2025, https://doi.org/10.1021/acs.jctc.5c01022), 고체에서는 분자 사이 수소 결합 때문에 흡수가 더
  긴 파장으로 옮겨 간다(Mizuguchi·Senju, 2006, The Journal of Physical Chemistry B). 세 띠의 세기는 옅은 자홍이
  sRGB 안에 머물도록 골랐다.
- 산란의 파장 의존성은 실측이 없어 네 물감 모두 설계값이다.
- 색 물감의 세기는 흰색과 1:1로 섞은 OKLab 명도가 두 끝의 한가운데가 되도록 정했다. 안료의 실제 착색력이 아니다.

그래서 이 모델은 실제 물감의 재현이 아니라, 실측에서 출발해 화면 색역에 맞춘 대용 물감이다.

## 다시 만들거나 확인하기

CSV나 설계 상수를 바꾸면 저장소 루트에서 생성 파일을 다시 만든다.

```sh
./node_modules/.bin/tsx scripts/generate-paint-pigment-model.mts           # 다시 만들기
./node_modules/.bin/tsx scripts/generate-paint-pigment-model.mts --check   # 최신인지 확인
./node_modules/.bin/tsx scripts/generate-paint-pigment-model.mts --report  # 색 기준표 보기
```
