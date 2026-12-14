# 최종 수정 시안 · 원화와 프롬프트

## 팔이 삼각형처럼 접히는 문제 수정

기존 원화의 팔꿈치 안쪽각은 약 36도였고, 기존 경로는 던질 때조차 약 71도까지만 열렸다. 손을 전완에 고정한 계산과 팔꿈치 중심의 회전 혼합이 좁은 V 실루엣 및 피부 부채꼴 변형을 만들었다.

내장 image_gen 편집으로 `selected/arm-extended-source.png`를 추가했다. 앱에서는 `public/models/smokey/motion-arm-extended.png`를 사용한다. 접은 팔과 뻗은 팔을 각각 가까운 자세에서 사용하며 손목을 분리하고, 최대 전개 후 아래쪽 복귀 호를 사용한다. 원화와 운동의 품질은 전체 실루엣과 확대 정지 화면으로 함께 확인한다.

새 원화 프롬프트:

```text
Use case: precise-object-edit.
Asset: transparent 2D game sprite, the SAME character arm in a new throw follow-through pose.
Input 1 is the arm edit target. Input 2 is the original character lighting/style reference. Make ONE isolated continuous shoulder-to-fingertip arm, no character/background/props.
Change the pose: shoulder at RIGHT, elbow at CENTER, hand at LEFT, almost horizontally extended with a gently bent elbow, inside elbow angle about 140 degrees. The upper arm slopes gently down-left to elbow; the forearm slopes gently up-left to wrist; hand continues outward LEFT. No sharp V or folded triangular silhouette. Natural slender female arm, smooth continuous elbow anatomy.
Preserve EXACT illustration style of original character: muted warm rose/tan skin, sparse broad flat color planes, clean narrow ivory rim on upward-facing edges under upper-left light, warm brown shadow underside, understated drawn contours. No photorealism, no airbrushing, no muscle definition, no gray gradients, no shiny fingers.
Proportions: upper arm and forearm about equal length; wrist to tip only about 40% of forearm length, fingers nevertheless long, slender, tapered, simple graphic shapes like original character. Two leading fingers gently separated following release, remaining fingers relaxed loosely below. Do not add detailed knuckles, tendons or nail outlines. No X gesture. Avoid thick masculine hand.
Frame the entire arm with clear transparent margin, shoulder cap at right and long slender fingers at left. True alpha background. Finished game illustration, no text or extra elements.
```

생성 도구: 내장 image_gen. 현재 원화: `selected/arm-grip-source.png`, `selected/arm-release-source.png`. 앱용 텍스처: `public/models/smokey/motion-arm-grip.png`, `public/models/smokey/motion-arm-release.png`. 비교 영상: `selected/smokey-glasses-toss.webm`.


## 최종 손가락 형태 수정

원본처럼 길고 날렵한 단순 윤곽을 우선하여 짧고 사실적인 손 버전을 교체했다. 현재 팔 추출 범위는 (150,390), 710×485이다. 앞선 620×435 범위와 in-context 이미지는 제작 과정의 참고 자료다.

```text
Use case: precise-object-edit. Target image 1 is the current extracted bent arm. References 2 and 3 are ORIGINAL Smokey artwork and define the correct stylized hand shape, color and lighting.
Change ONLY the hand above the wrist. The current target hand is WRONG because its fingers are short, tightly curled and overdescribed with knuckle/nail lines. Replace it with Smokey's original very LONG, THIN, TAPERED, SHARP/ELEGANT stylized fingers. Retain the original stylization, not average realistic human finger proportions. Index and middle extend almost straight in a close, elegant diagonal, with only a small bend at their ends to catch the thin sunglasses temple. Thumb supports from below. Ring/little fingers follow in a simple narrow tucked silhouette, minimally described. Exactly five coherent digits, no extra stubs or X. Elongated fingers with smooth uninterrupted contours and no swollen joints. The pinch is light and poised rather than a clenched claw.
Use only 2-3 broad subtle color planes to describe the hand. Remove the fingernail ellipses, knuckle contour rings, wrinkles, tendons, palm crease web and realistic anatomy detail. The original references are spare and silhouette-led. Keep the existing arm, elbow, wrist placement and skin colors/light absolutely unchanged. Keep the thin bright warm-ivory edge light and muted peach/rose underside exactly like the original. No extra broad highlight, no grayscale or glossy shading.
Keep the original 1798x875 transparent full canvas, complete arm, same shoulder/elbow/wrist positions. Do not draw glasses. Allow fingertips to extend farther to the right than the old short hand; preserve a clear light pinch gap near their end.
```

## 최종 잡기 자세

```text
Use case: precise-object-edit. This is Smokey's correctly stylized long, thin, simple hand. Preserve this EXACT silhouette language, long tapered fingers, sparse flat warm-peach shading and narrow white edge light. Do not add knuckle/nail/palm details. Change ONLY the last quarter of the two long leading fingers: bring them a little closer together so they lightly trap an imagined thin eyeglass temple between them near their ends. Keep a tiny clear gap, no crossing, no fused digit, no bent claw. Their length and slimness must stay the same. One small supporting thumb shape may remain mostly occluded below the palm; do not splay extra fingers. Keep the rest of the complete connected arm pixel-identical in position and paint, same 1798x875 full canvas, transparent background. Do not draw glasses. This is a minimal adjacent grip drawing from the same original game sprite.
```

## 모션 타이밍 참고

서사시의 `public/models/label/c582_00.skel` 원본 action 키를 직접 읽었다. 참고 데이터는 `selected/label-timing-reference.json`이다. 몸의 주요 자세는 약 0.233초, 머리 약 0.333초, 머리카락의 뒤따름은 약 0.5초에 나타나며 유지·반동 구간이 따로 있다. 스모키는 이 구조를 참고해 3.4초로 재설계했으며 원본 각도나 그림은 복사하지 않았다.


## 펼친 팔의 빛 보정

최종 선택은 `selected/arm-extended-light-source.png`다. 넓은 흰색 광택 면을 원본처럼 얇은 밝은 테두리로 줄였다. 2172×724 전체 좌표와 자세는 유지했다. 내장 image_gen 편집으로 생성했다.

최종 방출 시점은 반응 시작 후 1.17초다. 이때 팔꿈치 내각은 약 86도로, 접힌 원화를 90도 이상 억지로 펴기 전에 펼친 원화로 전환한다. 최대 전개는 약 135~139도이며, 손목은 전완과 별도로 움직인다. 최종 비교 영상은 `selected/smokey-glasses-toss.webm`(1440×800, 30fps)이다. 실제 알파 영역을 포함한 7개 회귀 검사·ESLint·프로덕션 빌드가 통과했다. 자연스러움은 수치 검사와 별도로 전신 정지 자세와 비교 영상에서 검토했다.

```text
Use case: precise-object-edit. Image 1 is the extended arm edit target. Image 2 is the exact ORIGINAL game art lighting/color reference.
Change ONLY the lighting/color treatment of the target arm, preserving EVERY silhouette, pose, finger shape, elbow, wrist and shoulder position exactly on the same 2172x724 transparent canvas.
The current wide white bands make it look like a different glossy painting. In the original the light is a VERY THIN, crisp warm-ivory rim along the upper silhouette, while the arm surface stays muted warm peach/rose. Reduce the broad almost-white highlight bands to a narrow edge highlight, no more than roughly 1-3% of local arm thickness. Fill the former broad white areas with the same muted peach/rose base as the adjacent skin. Keep sparse warm brown/rose shadow planes underneath and the original clean drawn outlines. Keep slender long simple tapered fingers, no knuckle or nail details.
Strictly keep anatomy and all geometry positions unchanged. No photorealism, no 3D gloss, no cool gray shadow, no gradient-heavy shading. Transparent background, one isolated arm.
```
