# avenboom

[카메라로 슈트 착용하기](https://michgajgo.github.io/avenboom/) · [프로젝트 모아 보기](https://michgajgo.github.io/avenboom/all/)

전신 모델 **Iron Man**(Grant Riley)과 헬멧 모델 **Iron Man Helmet**(Ashwani-Tyagi)을 조합한 비공식 비영리 팬 프로젝트입니다. 두 모델과 가공한 파일에는 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)이 적용됩니다. [출처와 변경 내역](public/licenses/NOTICE.txt)에서 자세한 내용을 확인할 수 있습니다.

## 사용법

1. Chrome이나 Safari에서 사이트를 열고 카메라를 허용하세요. 휴대폰을 움직이지 않게 고정하고 화면 밖으로 나가면 빈 배경이 자동 촬영됩니다. 멀리 걸어가야 한다면 5초 타이머를 쓰세요.
2. 화면으로 돌아와 가슴의 **원형 리액터를 두 번** 누르세요. 가슴에 손을 두 번 대거나 키보드 스페이스를 빠르게 두 번 눌러도 됩니다. 가슴에서 팔·다리를 거쳐 바이저까지 **4.2초**에 걸쳐 나노 아머가 닫힙니다.
3. 착용 후 **바이저 열기**로 얼굴만 보여 줄 수 있습니다. 아래 손동작은 화면 속 그래픽 효과입니다.
4. 리액터를 다시 두 번 누르면 **2.4초**에 걸쳐 해제됩니다. 인식이 끊겨도 빈 배경 위에 마지막 자세를 유지하고, 화면 하단에서 직접 종료할 수 있습니다.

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

- 카메라 영상과 관절 좌표는 기기에서만 처리합니다. 마이크를 켜거나 영상을 서버로 보내지 않습니다. 닫힌 상태에서는 실시간 영상 대신 메모리에 캡처한 빈 배경을 그립니다. 전개·해제 중의 합성과 바이저를 연 상태는 의도적으로 실시간 영상을 사용합니다. 배경에 사람이 없는지 확인하고 촬영하세요. 카메라를 옮겼다면 화면 밖으로 나가 배경을 다시 찍으세요.
- MediaPipe로 한 명의 몸 33개 지점, 얼굴 최대 478개 지점, 양손 각각 21개 지점을 추정합니다. 손가락 관절 30개를 포함해 55개의 부품이 각자 고정된 회전축을 사용합니다. 관절이 잠깐 가려져도 부품 길이는 유지됩니다. 옆모습에서는 몸통 길이와 어깨의 깊이 차이로 크기와 방향을 추정합니다.
- 카메라 하나로 보이지 않는 관절의 위치를 정확히 알 수는 없습니다. 빠르게 돌거나 팔과 다리가 겹치면 방향이나 손동작 인식이 늦어질 수 있습니다. 손동작은 밝은 곳에서 손가락이 선명하게 보일 때 가장 잘 인식됩니다.
- 공개 페이지는 기존 Three.js/WebGL 2와 제작된 GLB를 사용합니다. Android에서 메모리 보고값 ≥8 GB, 텍스처 한도 ≥4096이면 자동 Ultra를 시작합니다. 반복해서 28 ms를 넘으면 그리기 해상도와 입자를 단계적으로 낮춥니다. Ultra는 Full 포즈 모델을 시도하며 로딩 실패 시 Lite를 사용합니다. 브라우저의 메모리 보고가 없으면 보수적으로 선택합니다. S26 Ultra 실기기의 지속 60fps는 검증하지 않았습니다.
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

Blender 출력: `blender/source/Avenboom.blend`, `blender/exports/`의 FBX·GLB·USD·매니페스트와 `blender/textures/`의 2048² PNG/WebP 재질 타일. 틈새와 +5% 여유 검사는 실제 피부 영상이 아닌, 기준 체형의 15개 캡슐과 정지 상태 소켓에 대해 수행합니다. 웹 카메라용 라이선스 모델은 계속 `public/armor/`를 사용하며 스튜디오용 `Web.glb`로 자동 교체하지 않습니다.

**미실행:** [Unity 6 URP WebGL 실행 방법](unity-avenboom-webgl/README.md) · [UE 5.5 4K EXR/MP4 실행 방법](ue5-avenboom-cinematic/README.md). C# 문법 및 HLSL 본문 정적 검사는 `tools/check_engine.py`를 참고하세요.

일반 웹 빌드는 `public/armor/`의 완성된 GLB와 텍스처를 사용합니다. 원본 모델은 저장소에 포함하지 않습니다. 같은 원본에서 재생성할 때는 Blender 4.3과 Python의 NumPy, SciPy, Pillow를 준비한 뒤 실행하세요.

```sh
python tools/panels.py /path/to/iron_man.glb /path/to/iron_man_helmet.glb
npm run kit
```

`tools/helmet.py`는 Blender에서 헬멧과 안면부를 분리하고 `tools/panels.py`는 원본 전신 장갑에 맞춘 관절 좌표와 텍스처를 내보냅니다. `npm run kit`는 착용 전 리액터와 손동작용 부품을 만듭니다. 기존 모델 재생성 명령은 `npm run model`입니다.
