# Avenboom · 엔진 PC용 MCP 연결 가이드

두 설정 파일 중 하나만 사용하세요. 엔진을 실행하는 PC에서 MCP 클라이언트를 여는 구성이 기준입니다. 로컬 주소는 클라이언트가 실행되는 컴퓨터를 가리킵니다. PC에서 연결해도 원격 작업 세션에는 자동으로 전달되지 않습니다. 원격 세션에서는 프로젝트의 연결 탭에서 제공되는 커넥터를 허용한 뒤 세션 도구 목록에 실제로 나타나는지 확인하세요. 지원되지 않으면 PC에서 엔진 자동화 스크립트를 실행하는 방식으로 진행합니다. 에디터 제어 포트는 인터넷에 공개하지 마세요.

## 1. 준비

- Windows 기준: Git, [uv](https://docs.astral.sh/uv/getting-started/installation/), Node.js LTS, Visual Studio 2022의 C++ 게임 개발 구성요소와 Windows SDK를 준비하세요. 터미널에서 `uv --version`, `uvx --version`, `npx --version`으로 확인하세요. Unreal 브리지에는 `uv python install 3.12`를 권장합니다.
- [Blender](https://www.blender.org/download/), [Unity Hub](https://unity.com/download)에서 Unity 6 LTS와 Web Build Support, [Epic Games Launcher](https://www.unrealengine.com/download)에서 Unreal Engine 5.5 이상을 설치하세요. 기존 제작 스크립트의 기준은 Blender 4.3이며 새 버전 호환성은 별도 검증 대상입니다.
- Cursor처럼 `mcpServers`와 HTTP URL을 지원하는 클라이언트: `mcp.json`의 항목을 `.cursor/mcp.json`에 병합하세요. [OpenCode V2](https://opencode.ai/docs/mcp-servers) 사용자는 `opencode.json`의 `mcp.servers`를 로컬 프로젝트 설정에 병합하세요. 개인별 설치 경로는 공유 저장소에 커밋하지 마세요. 사용하지 않는 항목은 제외하세요.

## 2. 에디터 연결

### [Blender MCP](https://github.com/ahujasid/blender-mcp)

Blender를 한 번 실행하고 닫은 뒤 `uvx mcp-for-blender@2.7.0 install-addon`을 실행하세요. Blender를 열고 3D 뷰에서 N → MCP for Blender → Start MCP Server를 확인하세요. 클라이언트가 uvx로 브리지를 실행합니다. 장면 이름과 오브젝트 수가 에디터와 일치해야 합니다.

### [MCP for Unity](https://github.com/CoplayDev/unity-mcp/blob/v10.3.0/website/docs/getting-started/clients.md)

Unity 6 Universal 3D 프로젝트에서 Window → Package Manager → Install package from git URL에 다음 주소를 넣으세요.

`https://github.com/CoplayDev/unity-mcp.git?path=/MCPForUnity#v10.3.0`

Window → MCP for Unity에서 로컬 HTTP를 선택하고 Start Server를 누르세요. 에디터 세션이 연결되어야 합니다. 포트를 바꾼 경우 설정의 `unity-mcp.url`도 변경하고 `/mcp`를 유지하세요. 현재 프로젝트 경로와 활성 씬을 조회하세요. 여러 에디터가 열렸다면 해당 인스턴스를 먼저 선택하세요.

### [Unreal MCP](https://github.com/chongdashu/unreal-mcp)

이 브리지는 실험 버전입니다. `git clone https://github.com/chongdashu/unreal-mcp.git C:/MCP/unreal-mcp`를 실행하세요. 다른 폴더를 쓰면 설정의 `C:/MCP/unreal-mcp/Python`을 그 경로에 맞게 바꾸세요. 호환성 검증을 마친 커밋을 기록하세요.

1. UE C++ 프로젝트를 닫고 브리지의 `MCPGameProject/Plugins/UnrealMCP` 폴더를 프로젝트의 `Plugins/UnrealMCP`로 복사하세요.
2. `.uproject`에서 Visual Studio 프로젝트 파일을 재생성하고 Development Editor / Win64로 빌드하세요. Edit → Plugins에서 UnrealMCP, Python Editor Script Plugin, Editor Scripting Utilities를 활성화한 후 에디터를 다시 여세요.
3. `uv --directory C:/MCP/unreal-mcp/Python sync --python 3.12`로 환경을 준비하세요. 클라이언트가 Python 브리지를 실행합니다. 플러그인 기본 TCP 포트 55557은 MCP HTTP 주소가 아닙니다.
4. 열린 레벨의 액터 목록을 조회하세요. 브리지에 없는 기능은 UE Editor Python과 에디터에서 검증한 템플릿으로 처리합니다. 외부 Python과 UE 내장 Python은 별개입니다.

## 3. 저장소와 브라우저

- [GitHub MCP](https://github.com/github/github-mcp-server): 원격 서버를 선택하고 OAuth로 로그인하세요. `michgajgo/avenboom`의 `main` 최신 커밋 조회로 읽기 권한을 검증하세요. Actions와 Pages 변경 권한, Unity 라이선스는 별도입니다. JSON에 토큰을 입력하지 마세요.
- [Playwright MCP](https://github.com/microsoft/playwright-mcp): 클라이언트가 npx로 실행합니다. Chromium이 없으면 제공되는 브라우저 설치 도구를 사용하세요. https://michgajgo.github.io/avenboom/ 을 열어 제목·스크린샷·콘솔을 확인하세요. 브라우저 실행만으로 웹캠·모바일 합성 품질을 검증할 수는 없습니다.

## 4. 완료 판정

OpenCode V2에서는 `opencode mcp list`로 연결 상태를 확인하세요. 로그인이 필요하면 `/mcps`에서 해당 서비스를 선택하세요. 연결 표시 외에 각 대상의 읽기 호출이 성공해야 합니다. 이후 별도 테스트 장면에서 생성 → 저장 → 재열기까지 확인한 다음 본 제작을 시작하세요. 이 설치 자료는 엔진에서 실행 검증한 결과물이 아닙니다.
