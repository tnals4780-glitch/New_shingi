$ErrorActionPreference = 'Stop'
$root = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'ai\models\video'
New-Item -ItemType Directory -Path $root -Force | Out-Null
$zip = Join-Path $root 'ffmpeg-9.1.zip'
if (-not (Test-Path -LiteralPath $zip)) {
    & curl.exe -fsSL --retry 3 --proto '=https' --proto-redir '=https' -C - -o "$zip.part" 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip'
    if ($LASTEXITCODE -ne 0) { throw 'FFmpeg download failed.' }
    Move-Item -LiteralPath "$zip.part" -Destination $zip
}
if ((Get-FileHash -LiteralPath $zip).Hash -ne 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd') { throw 'FFmpeg checksum mismatch.' }
Expand-Archive -LiteralPath $zip -DestinationPath $root -Force
foreach ($tool in 'ffmpeg','ffprobe') {
    $version = & (Join-Path $root "ffmpeg-9.1-essentials_build\bin\$tool.exe") -version
    if ($LASTEXITCODE -ne 0) { throw "$tool check failed" }
    Write-Host $version[0]
}
