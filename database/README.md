# database

담당 브랜치: `database` / 담당자: (이름을 적어 주세요)

| 폴더 | 내용 |
| --- | --- |
| `db/` | DB 연결, 트랜잭션, 조회·저장 (`training.py`) |
| `db/directory/` | PostgreSQL 사원·부서·계정, 기업별 사원 CSV·JSON 반입 (CLI) |
| `migrations/` | SQLite 교육 DB 변경 이력 (`001`~`005`) |
| `migrations/postgresql/` | PostgreSQL 사원 디렉터리 변경 이력과 권한 SQL |
| `requirements.txt` | PostgreSQL 연결(`psycopg`)과 비밀번호 해시(`argon2-cffi`) |

교육 화면 저장소는 SQLite(`training.sqlite`)를 사용합니다. 사원 디렉터리만 PostgreSQL(`wisync` 스키마)을 쓰며 두 저장소는 아직 연결되지 않았습니다. 실행 방법과 보존·복구 기준은 [사원 디렉터리 문서](../PM/docs/EMPLOYEE_DIRECTORY.md)를 참고하세요.

DB 구조를 바꿀 때는 기존 데이터 보존과 복구 방법을 확인합니다.
