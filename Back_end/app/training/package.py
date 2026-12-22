"""Build a local-only player from the published course, excluding source documents."""
import json
from pathlib import Path
from tempfile import TemporaryFile
from zipfile import ZipFile

from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

FRONT = Path(__file__).resolve().parents[3] / 'Front_end'
FILES = ('components/prototype-ui.js', 'pages/prototype/screens/pkg.js',
         'pages/prototype/router.js', 'styles/prototype.css',
         'styles/prototype-theme-ibm.css', 'styles/prototype-theme-ibm-dark.css',
         'styles/wi-sync-logo-navy.png', 'styles/wi-sync-logo-white.png', 'styles/wi-sync-favicon.png')


def package(course, video, revision_date, review_csv):
    body = course['body']
    if course['status'] != 'published' or video is None or not video.is_file() or not all(
            body.get('items', {}).get(k, {}).get('status') == 'ready' for k in ('video', 'quiz', 'game')):
        raise HTTPException(409, '게시가 완료된 영상·게임·퀴즈가 필요합니다.')
    titles = {card['id']: card['title'] for card in body['cards']}
    data = dict(title=course['process'], version=course['version'], date=revision_date,
                held=[f'{step["id"]}단계 {step["title"]}' for step in body.get('held', [])],
                bars=[titles[key] for key in body['order']],
                quiz=[dict(q=q['prompt'], opts=q['choices'], a=q['choices'][q['correct']],
                           why=q['explanation'], step=str(q['step']) + '단계') for q in body['quiz']])
    target = TemporaryFile()
    try:
        with ZipFile(target, 'w') as archive:
            for name in FILES:
                archive.write(FRONT / name, Path(name).name)
            archive.writestr('index.html', """<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>WI-Sync 교육</title>
<link rel="icon" type="image/png" href="wi-sync-favicon.png">
<link rel="stylesheet" href="prototype.css"><link rel="stylesheet" href="prototype-theme-ibm.css">
<link rel="stylesheet" href="prototype-theme-ibm-dark.css"><div id="app"></div>
<script src="course.js"></script><script src="prototype-ui.js"></script>
<script src="pkg.js"></script><script src="router.js"></script></html>""")
            archive.writestr('course.js', 'const Pages = {}, LIVE = false; window.trainingPackage = ' +
                             json.dumps(data) + ';')
            archive.writestr('검수기록.csv', review_csv)
            archive.write(video, 'lesson.mp4')
        size = target.tell()
        target.seek(0)
    except BaseException:
        target.close()
        raise
    return StreamingResponse(iter(lambda: target.read(256 * 1024), b''), media_type='application/zip',
                             headers={'Content-Disposition': 'attachment; filename="WI-Sync.zip"',
                                      'Content-Length': str(size)}, background=BackgroundTask(target.close))
