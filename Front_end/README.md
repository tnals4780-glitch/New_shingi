# frontend

담당 브랜치: `Front_end` / 담당자: (이름을 적어 주세요)

HTML·CSS·JavaScript로 담당자 검수, 교육 콘텐츠, 장비 대시보드 화면을 구성합니다.

## 교육 화면 구성 계획

`pages/`에서 화면을 조합하고 `components/`에서 공용 UI를 관리합니다. 서버 요청은 `services/`를 거쳐 백엔드로 보냅니다.

| 폴더 | 담당 범위 |
| --- | --- |
| [games](games/README.md) | 승인된 게임 데이터를 이용한 순서 맞추기, 위치 찾기, 재시도 |
| [videos](videos/README.md) | 단계별 영상 재생, 음성 해설과 자막 표시 |
| [quizzes](quizzes/README.md) | 문항 표시, 답안 제출, 채점 결과와 해설 조회 |

담당자 미리보기와 작업자용 화면을 구분합니다. 작업자용 화면에는 백엔드에서 게시 승인 여부를 확인한 콘텐츠만 표시합니다.
