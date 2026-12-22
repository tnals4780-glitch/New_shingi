# database

담당 브랜치: `database` / 담당자: (이름을 적어 주세요)

| 폴더 | 내용 |
| --- | --- |
| `db/` | DB 연결, 트랜잭션, 조회·저장 (`training.py`) |
| `db/directory/` | PostgreSQL 사원·부서·계정, 기업별 사원 CSV·JSON 반입 (CLI) |
| `migrations/` | SQLite 교육 DB 변경 이력 (`001`~`005`) |
| `migrations/postgresql/` | PostgreSQL 사원 디렉터리 변경 이력과 권한 SQL |
| `requirements.txt` | PostgreSQL 연결(`psycopg`)과 비밀번호 해시(`argon2-cffi`) |

교육 화면 저장소는 SQLite(`training.sqlite`)를 사용합니다. 사원 디렉터리만 PostgreSQL(`wisync` 스키마)을 쓰며 발급 계정은 CLI로 동기화합니다. 실행 방법과 보존·복구 기준은 [사원 디렉터리 문서](../PM/docs/EMPLOYEE_DIRECTORY.md)를 참고하세요.

DB 구조를 바꿀 때는 기존 데이터 보존과 복구 방법을 확인합니다.

## 교육 계정 동기화

서버와 동기화 작업을 멈추고 WISYNC_DATA_DIR 전체(training.sqlite, WAL, 미디어 포함)를 보호된 별도 경로에 백업합니다. 교육 서버 첫 기동 시 006이 users에 고유 directory_account_id, enabled, session_version을 추가합니다. 기존 행은 각각 NULL, 1, 0으로 보존됩니다. 복구할 때는 두 작업을 중지하고 현재 폴더를 따로 보존한 뒤 백업 전체와 이전 코드를 함께 복원합니다. 백업 이후 변경분은 별도 대조하세요. 이전 코드로 006 DB를 열면 차단이 적용되지 않습니다.

두 requirements.txt 의존성을 설치하고 서버와 같은 WISYNC_DATA_DIR 및 해당 사업장 DATABASE_URL로 저장소 루트에서 실행합니다.

```powershell
python -m database.db.directory.sync_training sync
python -m database.db.directory.sync_training init-password
```

sync는 5분마다 예약하고 퇴사·비활성화·권한 변경 직후 즉시 실행하세요. 자동 일정은 포함되지 않습니다. 다음 성공한 동기화까지 기존 접근과 권한이 유지됩니다. init-password는 운영자가 본인 확인 후 신뢰할 수 있는 터미널에서 활성 사원의 사번과 최초 교육 암호를 입력할 때만 실행합니다. PG 암호와 별도로 문자와 숫자를 포함한 12~180자를 설정합니다.
