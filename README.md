# avenboom

[카메라로 슈트 착용하기](https://michgajgo.github.io/avenboom/) · [프로젝트 모아 보기](https://michgajgo.github.io/avenboom/all/)

전신 모델 **Iron Man**(Grant Riley)과 헬멧 모델 **Iron Man Helmet**(Ashwani-Tyagi)을 조합한 비공식 비영리 팬 프로젝트입니다. 두 모델과 가공한 파일에는 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)이 적용됩니다. [출처와 변경 내역](public/licenses/NOTICE.txt)에서 자세한 내용을 확인할 수 있습니다.

## 사용법

1. Chrome이나 Safari에서 카메라를 허용하고 상체를 화면에 넣으세요. 빈 배경을 따로 촬영할 필요가 없습니다.
2. 정면을 보고 **같은 손으로 가슴의 역삼각형 리액터 중앙을 두 번** 두드리세요. 한 번 닿은 손을 살짝 들어 다시 닿게 합니다. 두 번의 간격은 0.9초 이내입니다. 카메라는 손끝 위치와 손목 깊이로 접촉을 추정합니다. 화면 속 리액터 중앙을 두 번 탭해도 됩니다.
3. **4.2초** 동안 착용이 끝나면 같은 동작으로 벗을 수 있습니다. 해제에는 **2.4초**가 걸립니다. 인식이 끊기면 마지막 자세가 유지되며 화면 하단에서 종료할 수 있습니다.
4. **음성 켜기**를 눌러 마이크를 허용하세요. 처음 사용할 때 영어 음성 모델 약 40 MB를 내려받습니다. 착용 완료 후 **“open mask”**라고 말하면 바이저가 열리고 **“close mask”**라고 말하면 닫힙니다. 바이저 버튼도 그대로 사용할 수 있습니다.
5. **전체화면**을 누르거나 착용을 마치면 상단 버튼이 잠시 후 사라집니다. 화면을 탭하면 다시 나타납니다.

| 손동작 | 화면 효과 |
| --- | --- |
| 손바닥 펴기 | 손바닥 레이저 |
| 양손바닥 펴고 유지 | 양손 레이저와 가슴 빔 |
| 손등 보이게 펴기 | 방패 |
| 주먹 쥐기 | 에너지탄 |
| 검지 펴기 | 블레이드 |
| 검지와 중지 펴기 | 연속 발사 |
| 검지와 새끼손가락 펴기 | 해머 |
| 엄지와 검지를 붙이고 나머지 세 손가락 펴기 | 다중 빔 |

## 움직임과 카메라

- 카메라 영상과 관절 좌표는 기기에서만 처리합니다. 음성 기능을 직접 켠 경우에만 마이크를 요청합니다. 음성은 착용 후 기기에서 Vosk로 인식하고, 영상과 음성을 서버로 전송하지 않습니다. 음성을 끄거나 페이지를 숨기면 마이크를 해제합니다. 착용자 영역은 이전 프레임의 배경과 주변 색을 이용해 복원합니다. 보인 적 없는 배경은 추정하므로 윤곽이 흐려질 수 있습니다.
- MediaPipe로 한 명의 몸 33개 지점, 얼굴 최대 478개 지점, 양손 각각 21개 지점을 추정합니다. 손가락 관절 30개를 포함해 55개의 부품이 각자 고정된 회전축을 사용합니다. 관절이 잠깐 가려져도 부품 길이는 유지됩니다. 옆모습에서는 몸통 길이와 어깨의 깊이 차이로 크기와 방향을 추정합니다.
- 카메라를 켠 뒤 처음 선명하게 잡힌 사람을 따라갑니다. 사람이 겹치거나 구분이 어려우면 마지막 자세를 유지하고 손 효과와 바이저의 얼굴 합성을 멈춥니다. 같은 사람이 다시 확인되면 이어집니다. 계속 잡히지 않으면 착용을 종료한 뒤 **카메라 다시 시작**을 누르세요. 비슷한 옷과 체형을 구분하는 데는 한계가 있습니다.
- 손 효과는 어깨 가까이 올린 손이 서로 다른 카메라 프레임에서 같은 동작으로 인식될 때 켜집니다. 손을 내리거나 가슴을 두드릴 때는 효과를 멈춥니다.
- 카메라 하나로 보이지 않는 관절의 위치를 정확히 알 수는 없습니다. 빠르게 돌거나 팔과 다리가 겹치면 방향이나 손동작 인식이 늦어질 수 있습니다. 손동작은 밝은 곳에서 손가락이 선명하게 보일 때 가장 잘 인식됩니다.
- 공개 페이지는 Three.js와 WebGL 2를 사용합니다. 자동 화질은 기기명, GPU, 메모리와 최대 텍스처 크기를 참고해 S26 Ultra 등에서 Ultra를 선택합니다. 느린 프레임이 이어지면 한 단계씩 낮추고 회복되면 처음 선택한 단계까지 올립니다.
- 카메라 없는 모의 추적에서 밀폐·추적 손실 시 합성 영상의 픽셀을 검사했지만, 실제 옷·머리카락에 대한 모든 환경의 1px 무노출이나 0% 떨림을 보장하는 검사는 아닙니다. 관절이 가려지거나 처음부터 프레임 밖이면 추정만 가능합니다.

## 개발

Node.js 22.18 이상에서 실행합니다. 카메라에는 localhost 또는 HTTPS가 필요합니다.

```sh
npm ci
npm run dev:legacy
npm test
npm run build
npm start
```

`npm run dev`는 별도의 Blender 렌더 검수 화면을 엽니다. `Avenboom build` 작업은 `main`의 테스트·웹 빌드 후 결과를 `gh-pages` 루트에 덮어 씁니다. `/all/`을 보존하고 `/review/`는 새 검수 이미지로 갱신합니다. `/unity/`는 별개의 엔진 빌드가 통과할 때만 갱신합니다.

### 실제 엔진 파이프라인

```sh
uv run --no-project --python 3.11 --with bpy==4.3.0 --with 'numpy<2' --with 'mcp>=1.12,<2' --with pillow python blender/scripts/bridge.py master validate render
```

Blender 출력: `blender/source/Avenboom.blend`, `blender/exports/`의 FBX·GLB·USD·매니페스트와 `blender/textures/`의 4096² PNG/WebP 재질 타일. 틈새와 +5% 여유 검사는 실제 피부 영상이 아닌, 기준 체형의 15개 캡슐과 정지 상태 소켓에 대해 수행합니다. 웹 카메라용 라이선스 모델은 계속 `public/armor/`를 사용하며 스튜디오용 `Web.glb`로 자동 교체하지 않습니다.

**미실행:** [Unity 6 URP WebGL 실행 방법](unity-avenboom-webgl/README.md) · [UE 5.5 4K EXR/MP4 실행 방법](ue5-avenboom-cinematic/README.md). C# 문법 및 HLSL 본문 정적 검사는 `tools/check_engine.py`를 참고하세요.

일반 웹 빌드는 `public/armor/`의 완성된 GLB와 텍스처를 사용합니다. 원본 모델은 저장소에 포함하지 않습니다. 같은 원본에서 재생성할 때는 Blender 4.3과 Python의 NumPy, SciPy, Pillow를 준비한 뒤 실행하세요.

```sh
python tools/panels.py /path/to/iron_man.glb /path/to/iron_man_helmet.glb
npm run kit
blender -b --factory-startup --python-exit-code 1 -P tools/forge.py -- --mark50
```

`tools/helmet.py`는 Blender에서 헬멧과 안면부를 분리하고 `tools/panels.py`는 원본 전신 장갑에 맞춘 관절 좌표와 텍스처를 내보냅니다. `npm run kit`는 착용 전 리액터와 손동작용 부품을 만듭니다. 기존 모델 재생성 명령은 `npm run model`입니다.

### 웹 검수

Python Playwright와 Chromium 환경에서 `npm run dev:legacy`를 실행한 뒤 아래 명령을 사용하세요. 마지막 명령에는 한 사람이 정면으로 보이는 Y4M 영상을 지정하세요. 결과는 `.qa/mark50/`에 저장됩니다.

```sh
python tests/normals50.py
python tests/inspect50.py /path/to/person.y4m
```

`tools/mark50.py`가 경질 바디 플레이트를 생성하고 웹 렌더러가 손과 헬멧을 조합합니다. 4K 타일은 Blender에서 절차적으로 생성하며 웹에서는 외장 노멀 타일과 장갑·헬멧의 원본 기반 텍스처를 사용합니다. 시스템 Blender에 USD 내보내기가 없으면 Python 환경에 `usd-core`가 필요합니다.
