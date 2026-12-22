"""기업별 사원 파일 형식 검증 (A사·B사 합성 데이터, PostgreSQL 없이 실행)."""
import json
import tempfile
import unittest
from pathlib import Path

from database.db.directory.exchange import PROFILES, parse
from database.db.directory.postgres import DirectoryError
from database.db.directory.roster import read_csv

FIXTURES = Path(__file__).resolve().parents[1] / 'fixtures' / 'exchange'
EXPECTED = {
    'A': {'employee_number': '0007', 'department_code': '001', 'name': '가상, "가"'},
    'B': {'employee_number': '0007', 'department_code': '001', 'name': '가상 나'},
}


class CompanyFormats(unittest.TestCase):
    def test_csv_and_json_match_for_each_company(self):
        for company in PROFILES:
            folder = FIXTURES / company
            rows = {}
            for ext in ('.csv', '.json'):
                # 엑셀이 붙이는 BOM이 있어도 같은 결과여야 합니다.
                raw = (folder / f'employees{ext}').read_bytes()
                for data in (raw, b'\xef\xbb\xbf' + raw):
                    entries = parse(data, ext, company)
                    self.assertEqual(len(entries), 1)
                    rows.setdefault(ext, entries[0][1])
                    self.assertEqual(entries[0][1], rows[ext])
            with self.subTest(company=company):
                self.assertEqual(rows['.csv'], rows['.json'])
                self.assertEqual(rows['.csv'], EXPECTED[company])

    def test_other_company_layout_is_rejected(self):
        for company, other in (('A', 'B'), ('B', 'A')):
            for ext in ('.csv', '.json'):
                with self.subTest(company=company, ext=ext), self.assertRaises(DirectoryError):
                    parse((FIXTURES / other / f'employees{ext}').read_bytes(), ext, company)

    def test_invalid_json_rows(self):
        good = {'EMP_NO': '0007', 'DEPT_CD': '001', 'EMP_NM': '가상'}
        bad_rows = [
            {**good, 'EMP_NO': 7},            # 숫자 → 앞자리 0 유실 위험
            {**good, 'EMP_NO': None},
            {**good, 'password': 'x'},        # 허용되지 않은 열
            {**good, 'EMP_NM': 'a\nb'},       # 제어 문자
            {**good, 'EMP_NM': ' 가상'},       # 양끝 공백
            {},
            {'EMP_NO': '0007', 'EMP_NM': '가상'},  # 필수 열 누락
            {**good, 'EMP_NM': '\ud800'},     # 짝 없는 서로게이트
        ]
        for bad in bad_rows:
            with self.subTest(row=repr(bad)), self.assertRaises(DirectoryError):
                parse(json.dumps([bad]).encode(), '.json', 'A')

    def test_invalid_files(self):
        cases = [
            (b'[{"EMP_NO":"1","EMP_NO":"2"}]', '.json'),            # 중복 키
            (b'{"EMP_NO":"0007"}', '.json'),                        # 배열 아님
            (b'[]', '.json'),                                       # 빈 파일
            (b'x' * 5_000_001, '.csv'),                             # 크기 초과
            (b'EMP_NO,DEPT_CD,EMP_NM\n' + b'0007,001,x\n' * 10_001, '.csv'),  # 행 수 초과
            (b'EMP_NO,DEPT_CD,EMP_NM,password\n0007,001,x,x', '.csv'),
            (b'EMP_NO,EMP_NO,DEPT_CD,EMP_NM\n1,1,001,x', '.csv'),   # 중복 열
            (b'EMP_NO,DEPT_CD,EMP_NM\n0007,001,\xff', '.csv'),       # UTF-8 아님
            (b'EMP_NO,DEPT_CD,EMP_NM\n0007,001,x', '.xml'),
        ]
        for raw, ext in cases:
            with self.subTest(ext=ext, head=raw[:30]), self.assertRaises(DirectoryError):
                parse(raw, ext, 'A')


class StandardRoster(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'roster.csv'

    def test_standard_fixture(self):
        digest, entries = read_csv(FIXTURES / 'standard.csv')
        self.assertEqual(len(digest), 64)
        self.assertEqual([line for line, _ in entries], [2, 3])
        self.assertEqual(entries[0][1]['employee_number'], '0001')

    def test_header_rules(self):
        for header in ('employee_number,department_code,name,password',
                       'employee_number,name', 'employee_number,employee_number,department_code,name'):
            self.path.write_text(header + '\n0001,001,x\n', encoding='utf-8')
            with self.subTest(header=header), self.assertRaises(DirectoryError):
                read_csv(self.path)

    def test_broken_row_is_kept_for_review(self):
        self.path.write_text('employee_number,department_code,name\n0001,001\n0002,001,x\n', encoding='utf-8')
        _, entries = read_csv(self.path)
        self.assertEqual(entries[0], (2, {}))
        self.assertEqual(entries[1][1]['name'], 'x')


if __name__ == '__main__':
    unittest.main()
