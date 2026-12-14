# 스모키 모션 선정 원화와 생성 지침

최종 손가락 형태와 리듬 수정은 [FINAL-REVISION.md](FINAL-REVISION.md)를 따른다. 아래는 그 이전까지의 제작 과정이다.

내장 `image_gen` 도구 사용. 기준은 사용자가 첨부한 원본 게임 화면이다. 자연스러운 동작과 원본 그림체·명암·빛·색을 함께 만족해야 하며 파츠 재사용은 그 다음이다.

현재 사용: `selected/grip-in-context.png`, `selected/arm-grip-source.png`, `selected/arm-release-source.png`, `selected/eyes-source.png`. 배포 텍스처는 `public/models/smokey/motion-arm-{grip,release}.png`와 `eyes-without-glasses.png`다.

팔 그림은 같은 프레임의 (150,440)부터 620×435로 추출했다. 분리 과정의 투명 영역 잔점과 비정상 빨강/노랑 픽셀을 제거했으며 피부의 채색은 유지했다. 눈은 새 그림 전체를 199×73으로 축소했고 이전 눈의 RGB 윤곽을 혼합하지 않았다.

앞선 분절 팔, 과장된 X 손가락, 사실적인 손등·넓은 하이라이트를 가진 버전은 탈락했으며 앱에서 사용하지 않는다. `v3/` 영상도 이전 비교본이다. 원본 얼굴 안경 흔적 보완용 `face-base-source.png`는 이전 작업에서 생성한 보조 그림이다.

## 원본 화면 안의 집기 자세

```text
Use case: precise-object-edit. Edit the supplied Smokey screenshot IN CONTEXT. It is the exact authority for character, art style, colors, shadows and sunlight. Keep the face, sunglasses lenses, hair, costume, body, background, camera crop and all other pixels visually unchanged. Change ONLY the raised bare arm's forearm/hand from the salute into a delicate natural grasp of the sunglasses' outer temple on the viewer-left side. Keep the original shoulder and elbow at the same positions. Lower the wrist slightly toward the glasses. Thumb and index gently pinch the outer temple beside the left lens; the other three fingers curl softly and compactly. Five coherent slim fingers. No forced X gesture. The hand must be small and delicate like this character, with slim wrists and smooth knuckles, not a masculine, muscular or realistic hand.
Paint the changed area as the original artist would: EXACT muted warm peach/rose skin palette sampled from the original arm; narrow bright ivory sunlight along the upper-left arm edge; compact angular warm shadow planes on the underside; same edge softness and sparse detail. Maintain the original distinction between lit skin and shaded skin. No broad whitewashed highlight, glossy skin, bony knuckles, nail outlines, veins, airbrushed volume, gray shadows, added glow or photoreal rendering. Preserve the existing upper arm art and its highlight, repaint only where needed to make the forearm-wrist-hand anatomy continuous. This is an adjacent frame from the SAME original game illustration, NOT a restyled illustration.
Keep original landscape framing and original opaque background.
```

## 연속 팔 추출

```text
Use case: background-extraction. Extract ONLY the raised bare arm and its delicate hand from the supplied approved-in-context pose: continuous shoulder at lower center, upper arm extending to left elbow, forearm extending right/up to hand pinching the sunglasses temple. Preserve EXACT arm position, hand anatomy, colors, narrow sunlight highlight and original game paint, pixel-for-pixel wherever visible. Remove the sunglasses including temple, all hair, face, costume, body and background. Fill the small arm areas occluded by hair/clothing with a continuation of the SAME simple peach/rose planes, no new shading style. End the shoulder with a small natural rounded cap close to the visible shoulder, do not add a large bulbous deltoid. Keep the thumb and index in the identical pinch pose after removing the temple. Five fingers, identical small delicate proportions. Do not redraw or enhance visible skin, do not enlarge the hand, do not add fingernails, linework, wrinkles, veins or glow.
Keep original full 1797x875 landscape canvas and all arm/hand positions unchanged for alignment. Everything outside the arm must be fully transparent, no halo or drop shadow.
```

## 놓기 자세

```text
Use case: precise-object-edit. Keep this extracted original-style game arm EXACTLY unchanged except the index fingertip and thumb contact. It is the next animation drawing immediately after letting go: lift the index fingertip about 8 pixels away from the thumb (in this 1797x875 canvas), maintaining its natural curled knuckle chain. Middle follows only a few pixels; ring and little fingers remain gently curled. The hand remains small, delicate and coherent with exactly five fingers. Keep the same palm, wrist, forearm, elbow, upper arm, shoulder, all colors and thin sunlight highlight. Absolutely no new detail, nail outlines, larger knuckles, broad highlights, pink whitening or gray shading. Same fixed full canvas and positions. Transparent background, no sunglasses, no new object.
```

## 단일 눈 윤곽

```text
Use case: precise-object-edit. The edit target is the original pair of eyes on transparency, not a face. Recolor only, keep precisely the same half-lidded sleepy eye expression, eye spacing, eye widths and lid contours. Each eye has ONE iris and ONE pupil. Preserve original pupil locations exactly. Remove no lids and add no new contours. Lift the existing dull gray-violet iris and gray-pink sclera very modestly so they read naturally without sunglasses. Keep low contrast and muted pale gray-lavender irises, matte appearance and subdued gray-ivory sclera. No circular cartoon eyes, no new highlights, no sparkling pupils, no additional black lines, no duplicate iris edges. The original top eyelids and brow creases must remain thin and painterly. Match original aspect ratio, crop and transparent silhouette; do not move or resize the eyes. Transparent background. This is a restrained color correction of the EXISTING anatomy, never a new pair layered over it.
```

