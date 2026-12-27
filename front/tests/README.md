# tests

백엔드·AI·장비 통신을 단위·통합·SIL 수준에서 검증할 자리를 마련합니다.

## 전체 테스트 재현 조건

저장소 루트에서 `python -m pytest front/tests`로 실행합니다. 영상·음성 테스트까지 건너뛰지 않으려면 아래가 필요합니다.

- `WISYNC_ENABLE_VOICE=1`: 없으면 `test_video_export`의 녹음 음성 검사가 `silent`로 실패합니다.
- ffmpeg·ffprobe가 **PATH에** 있어야 합니다. `WISYNC_FFMPEG`만 지정하면 `test_training`의 영상 테스트 2건이 `shutil.which('ffmpeg')` 검사로 건너뜁니다. 예: Dev4 ffmpeg 폴더를 PATH 앞에 넣고 `WISYNC_FFMPEG`도 같은 `ffmpeg.exe`로 지정합니다.
- PostgreSQL 테스트는 `WISYNC_TEST_POSTGRES_URL`에 격리된 임시 클러스터 관리자 주소를 넣을 때만 실행합니다. 운영·개발 DB 주소를 넣지 마세요.
- 로컬 Ollama가 없으면 3건은 건너뜁니다.

2026-12-22 기준(db 키 칼럼 이름 변경 후) 위 조건에서 결과는 실패 0, Ollama 3건 건너뜀입니다.
