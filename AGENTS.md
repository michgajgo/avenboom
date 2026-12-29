## 이 앱
- 미리보기(inspection/)는 Blender 렌더 검수 화면이에요. 예전 웹 앱은 `npm run dev:legacy`.
- 저장하는 데이터는 없어요.
- 사용자 결정: 실제 Blender·Unity·Unreal을 써야 하고 Three.js/캔버스 대체는 금지. 다시 묻지 말고 진행.
- Blender 에셋은 생성·재수입 검증 완료. Unity·UE5 코드는 엔진에서 실행한 적 없음(완료라고 말하지 않기).
- 공개 Pages 루트의 기존 사이트는 검증된 Unity 빌드 전까지 바꾸지 않음. 검수 화면은 /review/, Unity 빌드는 /unity/.
- Unity 빌드는 저장소에 UNITY_LICENSE, UNITY_EMAIL, UNITY_PASSWORD 시크릿이 있어야 GitHub Actions에서 돎.
- Unity 실행용 C#은 Unity 6 참조 라이브러리로 형식 검사만 통과(패키지는 대체 선언). 에디터 코드·셰이더는 미검사.
- 사용자 요청: 올리는 곳은 GitHub만.
- 통합 주소는 /all/ (gh-pages의 안내 페이지): 기존 착용 앱, 렌더, 릴리스, 저장소 링크.
