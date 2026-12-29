# Unity 6 URP · WebGL 2

**에디터·WebGL 플레이어 미실행.** `prepare.mjs`와 구문 검사 통과는 실제 엔진 컴파일과 별개다.

1. 루트 README의 Blender `master validate` 작업과 `npm ci`를 마치고 루트에서 `node unity-avenboom-webgl/prepare.mjs`를 실행한다. 96개 메시, 15개 내부 셸, 4.2초 타임라인을 확인한다. 최초 실행은 세그멘테이션 모델을 내려받아 해시를 확인한다.
2. Unity Hub에서 **6000.0.40f1 + WebGL Build Support**로 이 폴더를 열고 패키지 복원을 기다린다. Build Profiles에서 Web 플랫폼으로 전환한다. 입력은 Input Manager 또는 Both로 설정한다.
3. **Avenboom → Rebuild scene**을 선택한다. 생성된 `Workshop`에서 Play → Suit up demo로 4.2초 전개, 바이저, 효과음과 내피를 확인한다. 콘솔에서 `NanoCoat`, `CleanPlate`, URP 17의 Full Screen Pass, Timeline 및 IK 바인딩 오류를 확인한다. 카메라 브리지는 WebGL 플레이어 전용이다.
4. 에디터를 닫고 아래 명령을 저장소 루트에서 실행한다. `Unity`는 설치된 실행 파일로 바꾼다. 결과는 `unity-avenboom-webgl/Builds/WebGL/`에 생성된다. Brotli 폴백, 128–768 MB 메모리 증가를 사용한다.

```sh
Unity -batchmode -quit -projectPath "$PWD/unity-avenboom-webgl" -buildTarget WebGL -executeMethod AvenboomBuild.Build -logFile -
```

5. Build and Run 또는 HTTPS에서 Camera → 1.2초간 빈 배경 → 화면 복귀 → 가슴 두 번 누르기로 검사한다. 닫힘 후 추적 손실, 팔꿈치·손끝·머리카락, 재보정, 2.4초 해제까지 확인한다. GitHub Actions에서는 `UNITY_LICENSE`, `UNITY_EMAIL`, `UNITY_PASSWORD` 세 값이 모두 있어야 Unity 빌드가 실행된다. 기존 웹 루트와는 별도로 `/unity/`에만 출력한다.
