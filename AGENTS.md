# 에이전트 안내

이 저장소에서 일하는 에이전트는 시작하기 전에 아래 두 파일을 읽는다.

1. `CLAUDE.md` — 프로젝트 구조, 실험실 명령(`node tools/lab.mjs`), 함정.
2. `CONTRIBUTING.md` — 여러 명이 서버 한 대를 같이 쓰는 규칙. 특히 1절(꼭 지킬 다섯 가지)과 8절(에이전트에게).

요약:

- 서버에 올리기(`node tools/sync.mjs`) 전에 `git pull --rebase origin main`.
- 서버 재시작(`--restart`)은 사용자가 이번 것을 허락했을 때만.
- 웹(`web/`)과 Unity(`unity/`)는 같은 기능의 두 구현이다. 한쪽만 고쳤으면 `unity/PARITY.md`에 적는다.
- `tools/remote.json`의 토큰을 출력하거나 커밋하지 않는다.
- 실험실에 놓은 시험용 물체는 치우고, 남의 것은 건드리지 않는다.
