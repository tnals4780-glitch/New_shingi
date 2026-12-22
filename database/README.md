# database

담당 브랜치: `database` / 담당자: (이름을 적어 주세요)

| 폴더 | 내용 |
| --- | --- |
| `db/` | DB 연결, 트랜잭션, 조회·저장 (`training.py`) |
| `db/directory/` | PostgreSQL 사원·부서·계정, 기업별 사원 CSV·JSON 반입 (CLI) |
| `migrations/` | SQLite 교육 DB 변경 이력 (`001`~`008`) |
| `migrations/postgresql/` | PostgreSQL 사원 디렉터리 변경 이력과 권한 SQL |
| `requirements.txt` | PostgreSQL 연결(`psycopg`)과 비밀번호 해시(`argon2-cffi`) |

교육 화면 저장소는 SQLite(`training.sqlite`)를 사용합니다. 사원 디렉터리만 PostgreSQL(`wisync` 스키마)을 쓰며 발급 계정은 CLI로 동기화합니다. 실행 방법과 보존·복구 기준은 [사원 디렉터리 문서](../PM/docs/EMPLOYEE_DIRECTORY.md)를 참고하세요.

DB 구조를 바꿀 때는 기존 데이터 보존과 복구 방법을 확인합니다.

## 교육 계정 동기화

서버와 동기화 작업을 멈추고 WISYNC_DATA_DIR 전체(training.sqlite, WAL, 미디어 포함)를 보호된 별도 경로에 백업합니다. 교육 서버 첫 기동 시 006이 users에 고유 directory_account_id, enabled, session_version을 추가합니다. 기존 행은 각각 NULL, 1, 0으로 보존됩니다. 복구할 때는 두 작업을 중지하고 현재 폴더를 따로 보존한 뒤 백업 전체와 이전 코드를 함께 복원합니다. 백업 이후 변경분은 별도 대조하세요. 이전 코드로 새 DB를 열면 차단이 적용되지 않습니다.

두 requirements.txt 의존성을 설치하고 서버와 같은 WISYNC_DATA_DIR 및 해당 사업장 DATABASE_URL로 저장소 루트에서 실행합니다.

```powershell
python -m database.db.directory.sync_training sync
python -m database.db.directory.sync_training init-password
```

sync는 5분마다 예약하고 퇴사·비활성화·권한 변경 직후 즉시 실행하세요. 자동 일정은 포함되지 않습니다. 다음 성공한 동기화까지 기존 접근과 권한이 유지됩니다. init-password는 운영자가 본인 확인 후 신뢰할 수 있는 터미널에서 활성 사원의 사번과 최초 교육 암호를 입력할 때만 실행합니다. PG 암호와 별도로 문자와 숫자를 포함한 12~180자를 설정합니다.

### 008 적용과 메일 미등록 사원 복구

위 백업 후 서버를 먼저 기동하세요. 008은 users.must_change와 사원 삭제 방지 트리거를 추가합니다. 기존 로컬 사용자의 암호와 교육 기록은 유지합니다. 이미 연결한 사원도 적용 후 한 번 암호를 변경합니다. 이전 버전으로 복구할 때는 위의 전체 백업 복원 절차를 따릅니다.

- 운영자는 본인 확인 후 sync로 재직 상태를 갱신합니다. 메일을 등록하지 않았거나 임시 암호를 잃어버린 활성 사원은 서버의 SQLite 쓰기 권한이 있는 운영자가 `python -m database.db.directory.sync_training reset-password`를 실행합니다. 사번을 입력하고 새 임시 암호를 두 번 입력한 후 본인에게만 안전하게 전달합니다.
- init-password와 reset-password는 기존 세션과 재설정 링크를 무효화합니다. 사원은 로그인 화면에서 사번과 임시 암호를 입력한 후 다른 새 암호를 두 번 입력합니다. 변경이 완료되어야 세션이 발급됩니다. 재설정 후에도 첫 로그인 변경 규칙이 적용됩니다.
- 사원은 자가 탈퇴할 수 없습니다. 디렉터리 CLI로 계정을 비활성화하거나 퇴사 처리한 후 즉시 sync를 실행합니다. 같은 사람이 쓰던 별도 로컬 계정은 자동 차단되지 않으므로 별도로 점검합니다.
- 동기화 작업은 겹치지 않게 예약합니다. PG 조회가 완료된 뒤 SQLite에 반영하므로 오래된 조회 결과가 나중에 적용되지 않도록 합니다. 전용 PG 계정에는 wisync 스키마 USAGE와 user_accounts(id, employee_id, status), employees(id, employee_number, employment_status), account_roles(account_id, role_code) 열의 SELECT만 필요합니다. PG 암호 해시는 조회하지 않습니다.
