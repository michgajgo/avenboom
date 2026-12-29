# UE5 시네마틱 트랙

**아직 Unreal 편집기에서 실행해 보지 않은 코드입니다.** 첫 실행에서 오류가 날 수 있습니다.

1. GitHub Actions의 `avenboom-assets` 결과물(또는 Avenboom_Stage.zip)에서 `Workshop.fbx`, `assembly.json`을 `SourceArt/`에 넣습니다.
2. UE 5.5로 `AvenboomCinematic.uproject`를 엽니다.
3. Tools > Execute Python Script에서 `Content/Python/build_cinematic.py`를 실행합니다.
4. 화면을 확인한 뒤 `render_cinematic.py`를 실행하면 `Saved/Renders/`에 1920×1080 PNG가 나옵니다.

포함: 파츠 가져오기, 클리어코트 재질, 14초 착용 시퀀스, 카메라 이동, 조명.
미포함: Control Rig, 나이아가라 효과, 사운드, 갠트리 팔 애니메이션.
