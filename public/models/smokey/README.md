# 스모키 기본 모델

사용자가 보관한 `Smokey-basic.zip`의 원본 모델·텍스처를 그대로 사용한다.
원본 위치: `Documents/Codex/2026-12-07/https-github-com-fexli-arknightsresource-https/outputs/`.
캐릭터: 백야극광 / TourDog Studio, Proxima Beta. 모델 ID `1601121`, Spine 3.8.94.

기존 정상 재생 뷰어의 Spine 3.8 런타임을 `/vendor/spine/spine-webgl-3.8.js`로
복사했고 라이선스는 `/vendor/spine/LICENSE-3.8`에 보존했다. 레이블의 4.1 런타임과
충돌하지 않도록 별도 iframe에서 동작하며 `idle`을 반복한다.
앱은 고정된 HTML 셸을 `srcDoc`으로 넣고 `/models/smokey/viewer.js`에서 재생한다.
Vercel에서 `viewer.html`이 `/models/smokey/viewer/`로 제공되어 생기는 404를
피하기 위한 방식이다. 런타임·모델·레이어 설정·텍스처는 모두 루트 기준 경로로
읽으므로 iframe 주소와 끝 슬래시에 영향을 받지 않는다. `viewer.html`은 독립
미리보기용이며 같은 `viewer.js`를 사용한다. 프레임 메시지의 origin은 `srcDoc`에서도
부모와 일치하도록 문서의 기준 URL에서 얻는다.
`character-layers.json`에 분리 설정을 저장한다. 하늘·먼 건물·뒤쪽 벽과 장식용 환경
효과만 숨긴다. 앉는 자세의 받침인 드럼통(`cam`), 바닥 철망(`line`)과 그림자
(`line_shadow`), 바닥에 닿는 머리카락(`big_hair_floor`, `_1`, `_2`)은 원본대로 유지한다.
매 프레임 애니메이션 적용 후 시각 파트만 숨기며, `cam_line` 같은 경로·클리핑 데이터는
건드리지 않는다. 원본 스켈레톤과 텍스처 파일은 변경하지 않는다.
배경을 숨긴 설정 포즈로 표시 범위를 잡아 캐릭터에 맞춰 크기와 위치를 계산한다.

캐릭터 선택 시에만 로드하며 최대 30fps, 화면 밖·숨겨진 탭에서는 일시정지한다.
동작 줄이기 설정에서는 첫 프레임만 표시한다. 캐릭터 off 또는 다른 캐릭터로 바꾸면
iframe을 제거한다. 공통 말풍선은 상위 앱에서 동작한다.

2026-12-12에 [l2d.su](https://l2d.su/)에서 원본 ZIP을 열고 파트를 개별로 숨겨 비교했다.
해당 뷰어의 내보내기는 PNG / WebM / GIF이므로 앱에는 변환 이미지를 넣지 않고,
확인한 파트 선택을 위 설정 파일로 재현해 원본 해상도와 Spine 애니메이션을 유지한다.
