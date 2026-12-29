# UE 5.5 · Avenboom 나노 전개

**에디터 미실행.** Python 문법과 에셋 준비만 별도로 검사한다. 이 트랙은 데스크톱 시네마틱용이며 UE 5.5는 WebGL 빌드를 지원하지 않는다.

1. Windows PC 또는 GPU 클라우드 데스크톱에서 UE 5.5, DX12/SM6 드라이버, FFmpeg를 준비한다. Lumen용 메시 거리장과 셰이더 생성이 끝날 때까지 기다린다. PNG + EXR 252장에 충분한 디스크를 확보한다.
2. 루트 README의 Blender 명령으로 생성한 `blender/exports/Workshop.fbx`, `assembly.json`을 그대로 사용한다. 프로젝트만 복사한 경우 두 파일을 `ue5-avenboom-cinematic/SourceArt/`에 둔다. `Workshop.usdc`는 별도 USD 검수용이다. 구형 14초 매니페스트와 섞지 않는다.
3. `AvenboomCinematic.uproject`를 열고 Python Editor Script, Editor Scripting Utilities, Sequencer Scripting, Movie Render Queue, Niagara 플러그인을 확인한다. 기존 편집본이 있으면 먼저 복사한다. 생성 전용 `/Game/Avenboom`의 동명 재질·시퀀스는 재생성된다. FBX 이름이 달라질 경우 콘솔에서 `Interchange.FeatureFlags.Import.FBX 0`으로 기존 FBX 임포터를 사용한 새 프로젝트 사본에서 다시 실행한다.
4. **Tools → Execute Python Script**에서 `Content/Python/build_cinematic.py`를 실행한다. Output Log에서 96개 메시, `L_Workshop`, `LS_SuitUp`을 확인한다. Sequencer를 60fps로 열어 0–21 점화, 21–105 몸통·팔, 87–177 다리, 168–231 목·카울, 231–252 바이저를 확인한다. 끝 프레임은 배타적이다. `MPC_Nano`의 Age/Power/Eyes가 `M_ClearCoat`의 마스크·WPO·Fresnel 발광과 연결된다. 탄소 내피는 별도 `M_Carbon` 서브서피스 모델이다. PostProcessVolume의 Lumen, Bloom, 노출과 채도를 확인한다.
5. **Niagara는 스텁**이다. 선택 사항으로 `/Game/Avenboom/NS_Nano`에 Niagara System을 만들고 GPU Sprite 에미터와 0–4.2초 수명 트랙을 추가한다. 리액터에서 방출해 전개 위치로 끌리는 힘을 설정한다. 다시 빌드하면 시스템이 리액터 위치에 배치된다. 직접 만든 시스템이 없으면 경고만 남는다.
6. 기존 Movie Render Queue 작업을 저장하고 목록을 비운 다음 `Content/Python/render_cinematic.py`를 같은 메뉴에서 실행한다. PIE 렌더가 끝나면 `Saved/Renders/Nano_0000.exr`부터 `Nano_0251.exr` 및 같은 이름의 PNG를 확인한다. EXR은 후반 작업용이고 아래 MP4는 톤 매핑된 PNG로 만든 무음 영상이다. 프로젝트 폴더에서 실행한다.

```sh
ffmpeg -framerate 60 -start_number 0 -i Saved/Renders/Nano_%04d.png -frames:v 252 -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart Saved/Avenboom_4K.mp4
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,avg_frame_rate,nb_frames,duration Saved/Avenboom_4K.mp4
```

기대값은 3840×2160, 60/1, 252프레임, 4.2초다. 엔진에서 머티리얼 컴파일, Sequencer 키 시간, 카메라 방향, Lumen 성능, 출력 파일을 직접 확인해야 한다.
