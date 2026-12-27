# Windows 팀원용 로컬 AI 설치

설치가 끝난 Windows PC에서는 프로젝트 루트의 [front/start.bat](../../front/start.bat)를 더블클릭하면 로컬 서버가 시작되고 [WI-Sync 웹 시제품 로그인 화면](http://127.0.0.1:8765/assets/pages/prototype/index.html#/login)이 열립니다. 이 실행 경로에서는 음성 합성을 끄고 자막이 있는 무음 영상을 만듭니다. 처음 만든 관리자 계정의 암호는 이후 실행에서 변경되지 않습니다. 서버를 종료하려면 실행 창에서 Ctrl+C를 누릅니다.

배치는 시작 전에 8765 포트를 확인하고 다음과 같이 처리합니다. 이미 실행 중인 프로그램은 종료하지 않습니다.

- 새로 시작: 포트가 비어 있으면 서버를 시작합니다. Ollama가 꺼져 있으면 함께 시작하며, Ollama나 필수 모델을 준비하지 못하면 중단합니다.
- 재사용: 현재 버전의 WI-Sync 서버가 로컬 모드로 실행 중이면 그 서버를 엽니다. Ollama가 응답하지 않거나 모델이 없으면 경고만 표시합니다. 배치로 실행했을 때 경고가 있으면 키를 누를 때까지 창을 닫지 않습니다.
- 거부: 이전 버전 서버, 로컬 모드가 아닌 서버, 응답이 없거나 다른 프로그램이면 이유를 표시하고 중단합니다.

재사용할 때 실행 중인 서버의 이미지 인식(Vision) 설정은 확인할 수 없습니다.

각 팀원 PC에서 Qwen3.5 9B를 실행합니다. 다른 팀원의 PC나 API 키는 필요하지 않습니다. 첫 설치는 인터넷과 모델 저장 공간 약 6.5GB 외에 Python, Ollama, 가상환경을 설치할 여유 공간이 필요합니다.

## 처음 한 번

Git으로 내려받은 `WI-sync` 폴더에서 일반 PowerShell을 엽니다. 스크립트 내용을 확인한 뒤 실행하세요.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\setup.ps1
```

위 옵션은 해당 PowerShell 프로세스에만 적용됩니다. 조직에서 스크립트 실행이나 프로그램 설치를 제한하면 관리자가 승인한 환경에서 실행하세요.

1. Python 3.11~3.14를 확인합니다. 지원 버전이 없으면 WinGet으로 Python 3.12 설치를 요청합니다.
2. 프로젝트의 `.venv`를 만들거나 재사용하고 [패키지 목록](../../front/requirements.txt)에 따라 설치한 뒤 의존성 충돌을 검사합니다. PDF 추출용 PyMuPDF와 이미지 처리용 Pillow도 포함합니다. 가상환경을 따로 활성화할 필요가 없습니다.
3. Ollama가 없으면 WinGet 설치를 요청합니다. 필요한 경우 설치 화면에서 약관과 대상 프로그램을 확인하세요. 기존 `.env`는 유지하고 없을 때만 예시 파일을 복사합니다.
4. [프로젝트 전용 모델 저장소](../models/README.md)를 준비하고 임시 서버로 모델 식별값과 실제 응답을 확인합니다. `Inference OK`와 `Setup OK`가 나오면 성공입니다. 임시 서버는 종료됩니다.

## 개발할 때

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\start.ps1
```

이 창은 열어 두고 다른 PowerShell에서 다음 명령으로 모델을 확인하세요. 종료는 서버 창에서 Ctrl+C입니다.

```powershell
(Invoke-RestMethod http://127.0.0.1:11435/api/tags).models.name
```

기대 출력은 `qwen3.5:9b`입니다. 프로젝트용 Ollama 주소는 `http://127.0.0.1:11435/api/chat`입니다. 일반 Ollama 앱과 CLI는 기본적으로 별도 서버인 11434를 사용합니다.

SQL 없이 [FastAPI 연결 및 콘텐츠 생성](../../front/README.md)을 시험하려면 Ollama를 켜 둔 채 다른 터미널에서 다음 명령을 실행하고 [Swagger UI](http://127.0.0.1:8000/docs)를 엽니다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\front\scripts\start_api.ps1
```

게임·퀴즈·영상 장면 생성기에 [공통 클라이언트](../llm/README.md) `OllamaClient()`를 전달하면 프로젝트 서버로 연결됩니다. 영상 파일 렌더링에 사용하는 FFmpeg와 선택 사항인 Piper 음성 도구는 이 설치 범위에 포함되지 않습니다.

## 11단계 미디어 작업실 설치

기본 설치 후 이미지 생성이 필요한 Windows PC에서만 한 번 실행합니다. [SDXL Lightning 4-step](https://huggingface.co/ByteDance/SDXL-Lightning)과 [stable-diffusion.cpp Vulkan 배포본](https://github.com/leejet/stable-diffusion.cpp/releases/tag/master-1248-c48ce01)을 내려받고 SHA-256을 검증합니다. 다운로드는 약 7 GB입니다. 사용·배포 전 모델의 OpenRAIL++ 조건과 엔진 라이선스를 확인하세요.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\setup_media.ps1
```

Vulkan 지원 그래픽 드라이버가 필요합니다. 한국어 대본은 Windows 데스크톱 한국어 음성(혜미)으로 합성합니다. 팀원 PC에 해당 음성이 없으면 Windows 언어 옵션에서 한국어 음성을 설치하세요. 기존 설치 환경과 독립적으로 작동하며 ComfyUI나 별도 이미지 서버는 필요 없습니다.

위의 `start.ps1`과 `start_api.ps1`을 각각 실행하고 [미디어 작업실](http://127.0.0.1:8000/api/media/studio)을 엽니다. 작업실 사용법은 [백엔드 안내](../../front/README.md)를 참조하세요.

## 12단계 교육 영상 설치

Windows x64에서는 저장소 루트에서 아래 명령을 한 번 실행합니다. [Windows FFmpeg 배포본](https://github.com/GyanD/codexffmpeg/releases/tag/9.1)을 약 119 MB 내려받고 SHA-256을 확인한 후 FFmpeg와 FFprobe를 `ai/models/video/`에 설치합니다. 시스템 PATH는 바꾸지 않습니다. 회사에서 별도 관리하는 FFmpeg가 있으면 서버 시작 전에 `WISYNC_FFMPEG`로 실행 파일 경로를 지정할 수 있습니다.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\setup_video.ps1
~~~

`start_api.ps1`로 서버를 실행한 후 [영상 만들기](http://127.0.0.1:8000/api/media/studio#movie)를 엽니다. 직접 등록한 이미지와 WAV를 쓰는 경우 SDXL 설치는 필요 없습니다. [작업실과 대시보드의 차이](../../front/README.md)를 확인하세요.

## 문제가 생기면

| 증상 | 조치 |
| --- | --- |
| WinGet이 없거나 설치할 수 없음 | [Python](https://www.python.org/downloads/windows/) 3.12와 [Ollama](https://ollama.com/download/windows)를 설치하고 새 터미널에서 다시 시작합니다. |
| 기존 가상환경이 불완전하거나 버전이 맞지 않음 | 기존 환경을 보존하고 새 작업 폴더에 저장소를 내려받아 실행합니다. |
| 11435 포트 사용 중 | 이미 실행한 프로젝트 서버를 Ctrl+C로 종료한 뒤 재시도합니다. 다른 프로그램은 임의로 종료하지 마세요. |
| 8765 포트 사용 중 | 이전에 연 WI-Sync 실행 창에서 Ctrl+C로 서버를 종료한 뒤 배치를 다시 실행합니다. 다른 프로그램이 사용 중이면 해당 프로그램의 담당자에게 확인하세요. |
| 모델 다운로드 중단 | 네트워크와 여유 공간을 확인하고 설치 명령을 다시 실행합니다. 패키지 설치가 끝났다면 아래 모델 준비 명령만 실행할 수도 있습니다. |
| 예전에 `qwen3:4b`로 설치해 `Model qwen3.5:9b is missing`이 표시됨 | PowerShell에서 `$env:OLLAMA_HOST='127.0.0.1:11435'; ollama pull qwen3.5:9b`를 실행한 뒤 `front\start.bat`을 다시 엽니다. PC를 다시 켠 뒤처럼 11435에 Ollama가 없으면 저장소 루트에서 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\download_models.ps1`을 실행합니다. 기존 4B 모델은 지워지지 않습니다. |
| 모델 식별값 불일치 | 출력값과 팀 기준을 비교합니다. 모델 태그가 바뀌었다면 팀이 검증한 뒤 기준값을 갱신합니다. |
| 서버 시작 또는 추론 실패 | `ai/models/ollama/server.log`를 로컬에서 확인합니다. 로그와 기업 자료를 공개 저장소에 올리지 마세요. |

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ai\scripts\download_models.ps1
```

## 설치 로직의 단위 테스트

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s front/tests/unit -p test_local_ai.py
```
