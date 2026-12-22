# 사원 디렉터리와 기업별 사원 파일 반입

PostgreSQL에 사원·부서·계정을 두고, 기업마다 다른 인사 시스템 파일(CSV·JSON)을 하나의 표준 형식으로 바꿔 반입합니다. WI-sync 저장소 통합 작업본(2026-12-21, 미커밋)의 사원 모듈을 New_shingi 구조에 맞게 옮긴 것입니다.

## 현재 범위와 제한

- **CLI로만 동작합니다.** 교육 화면 로그인은 아직 SQLite `users` 테이블을 씁니다. 사원 계정으로 교육 화면에 로그인하려면 교육 저장소를 PostgreSQL로 옮기는 별도 작업이 필요합니다(아래 "보류한 항목").
- 인사 원본이 사번·이름·부서 배치를 관리합니다. 반입 파일은 계정 발급, 권한 변경, 퇴사 처리를 하지 않습니다.
- 합성 데이터로만 검증했습니다. 실제 고객 인사 시스템, 사내 로그인·폴더 권한(ACL)은 시험하지 않았습니다.

## 파일 위치

| 경로 | 내용 |
| --- | --- |
| `database/db/directory/postgres.py` | 접속, 마이그레이션 적용(SHA-256 고정) |
| `database/db/directory/roster.py` | 표준 CSV 미리보기 → 승인 → 반영 |
| `database/db/directory/exchange.py` | 기업별(A·B) CSV·JSON 변환과 반입, 재반입 차단 |
| `database/db/directory/accounts.py` | 계정 발급·활성화(Argon2id)·세션·권한·비활성화·퇴사 |
| `database/db/directory/cli.py` | 운영 명령 |
| `database/migrations/postgresql/` | `001_employee_directory.sql`, `002_directory_exchange.sql`, `grants/` |
| `database/requirements.txt` | `psycopg`, `argon2-cffi` |
| `tests/fixtures/exchange/` | A사·B사·표준 합성 예시 |

## DB 구조와 데이터 보존

모든 객체는 새 스키마 `wisync`에만 만듭니다. 기존 SQLite 교육 DB(`training.sqlite`)와 그 마이그레이션(`database/migrations/*.sql`)은 바뀌지 않습니다.

| 테이블 | 용도 |
| --- | --- |
| `departments`, `employees` | 부서 코드, 사번(문자열, 앞자리 0 보존), 이름, 재직 상태 |
| `user_accounts`, `roles`, `account_roles` | 로그인 아이디, Argon2id 해시, `admin`·`educator`·`learner` 역할 |
| `account_activation_tokens`, `account_sessions` | 토큰은 SHA-256만 저장 |
| `employee_import_batches` | 반입 이력(파일 SHA-256, 건수, 적용·거절) |
| `exchange_installation` | 설치(DB) 하나에 인사 원본 하나. 기업, 프로필, 수신 폴더, 사번·부서 코드 길이 |
| `exchange_identity` | 기업·원본 시스템·원본 ID ↔ 사원 대응표 |
| `exchange_receipt` | 완료 배치와 파일 SHA-256. 같은 배치나 같은 파일은 다시 반영하지 않음 |

- 마이그레이션은 앞으로만 진행합니다. 적용한 파일을 고치면 `migrate`가 중단합니다. 그래서 `.gitattributes`에서 이 폴더의 `.sql`은 줄바꿈 변환을 끕니다.
- 반영은 배치 전체를 한 트랜잭션으로 처리합니다. 중간에 실패하면 모두 취소되고, 오류가 한 행이라도 있으면 아무 행도 반영하지 않습니다.
- 복구: 이 스키마에는 신규 객체만 있으므로 `DROP SCHEMA wisync CASCADE`로 이전 상태로 돌아갑니다. 운영 중 잘못 반영한 경우에는 자동으로 되돌리지 않습니다. 정정 배치를 만들거나 백업(`pg_dump -n wisync`)을 격리된 DB에 복원해 대조합니다.
- 원본 WI-sync에서는 같은 파일이 `003_directory_exchange.sql`이었습니다. New_shingi에서는 교육 테이블(원본 002)을 옮기지 않아 `002`로 번호를 바꿨습니다. 원본 번호로 이미 적용한 DB에는 이 폴더를 그대로 적용하지 마세요.

## 기업별 파일 형식 (교환 버전 1)

| A사 | B사 | 표준 | 규칙 |
| --- | --- | --- | --- |
| `EMP_NO` | `사번` | `employee_number` | 필수, 1~64자 문자열 |
| `DEPT_CD` | `부서코드` | `department_code` | 필수, 등록된 활성 부서 |
| `EMP_NM` | `성명` | `name` | 필수, 1~120자 |
| `LOGIN_ID` | `로그인ID` | `login_id` | 선택, 로그인 아이디 규칙 적용 |

- UTF-8(BOM 허용), 최대 5,000,000바이트·10,000행. CSV는 첫 행이 머리글, JSON은 객체 배열입니다.
- 거절: 중복 키·열, 정의되지 않은 열(비밀번호 등), 다른 기업 양식, NULL, 숫자형 값, 제어 문자·줄바꿈, 양끝 공백. 앞자리 0을 복구하거나 숫자로 바꾸지 않습니다.
- 같은 사번이라도 대응표(`exchange_identity`)가 없는 기존 사원과 자동 연결하지 않습니다. 퇴사자 재입사도 보류합니다.

## 실행 (PowerShell, 저장소 루트)

```powershell
.\.venv\Scripts\python.exe -m pip install -r .\Back_end\requirements.txt -r .\database\requirements.txt
# 스키마 소유자 접속은 WISYNC_MIGRATION_DATABASE_URL, 운영자 접속은 DATABASE_URL (값은 .env에만, 커밋 금지)
.\.venv\Scripts\python.exe -m database.db.directory.cli migrate
.\.venv\Scripts\python.exe -m database.db.directory.cli department 001 "합성 부서 A"
# 표준 CSV: 미리보기 → 출력된 approval 값으로 승인
.\.venv\Scripts\python.exe -m database.db.directory.cli import .\tests\fixtures\exchange\standard.csv --employee-width 4 --department-width 3
.\.venv\Scripts\python.exe -m database.db.directory.cli import .\tests\fixtures\exchange\standard.csv --employee-width 4 --department-width 3 --approve <approval>
# 기업별 파일: exchange_installation에 등록한 수신 폴더 안의 파일 이름만 받습니다
.\.venv\Scripts\python.exe -m database.db.directory.cli exchange employees.csv --version 1 --batch hr_001
.\.venv\Scripts\python.exe -m database.db.directory.cli exchange employees.csv --version 1 --batch hr_001 --approve <approval>
```

운영자 역할을 분리할 때는 마이그레이션 후 스키마 소유자가 `grants/directory.sql`, `grants/exchange.sql`을 실행합니다. `wisync_directory_operator`, `wisync_auth_runtime` 역할(NOLOGIN)은 DBA가 먼저 만듭니다. 기업마다 DB, 수신 폴더, 운영자 로그인을 분리하고 PUBLIC의 CONNECT 권한을 회수합니다.

## 검증

```powershell
# PostgreSQL 없이 항상 실행: A사·B사 CSV·JSON 변환, 거절 규칙
.\.venv\Scripts\python.exe -m pytest tests/unit/test_employee_exchange.py
# 격리 시험 클러스터의 관리자 접속을 줄 때만 실행. 임시 DB·역할을 만들고 끝나면 지웁니다.
$env:WISYNC_TEST_POSTGRES_URL = 'host=127.0.0.1 port=55433 user=<시험 소유자> dbname=postgres'
.\.venv\Scripts\python.exe -m pytest tests/integration/test_employee_directory.py
```

시험용 클러스터는 `initdb`로 git 제외 폴더(`data/pgdata/`)에 따로 만들고 `127.0.0.1`에서만 받게 합니다. 운영·개발 DB 주소를 넣지 마세요.

## 보류한 항목

WI-sync 통합 작업본의 아래 기능은 New_shingi의 7일 보관·다운로드 기록·메일·내 정보·비밀번호 재설정 기능과 DB 구조, 로그인 방식이 충돌해 옮기지 않았습니다.

- PostgreSQL 교육 저장소(`WISYNC_DB_ENGINE=postgresql`), 교육 화면 사용자 대응표(`legacy_account_map`), DB 세션 로그인
- 영상 파일 중복 제거 저장(`media_assets`, `video_renders`)과 SQLite → PostgreSQL 이관 스크립트

이 기능을 옮기려면 PostgreSQL 스키마에 `revision_date`, `kept_from`·`downloaded`·`extended`·`warned`, 사용자 `email`·`mail_prefs`, `password_resets`를 더하고 계정 API를 다시 설계해야 합니다.
