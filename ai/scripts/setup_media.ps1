$ErrorActionPreference = 'Stop'
$root = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'ai\models\image'
New-Item -Path $root -ItemType Directory -Force | Out-Null
function Get-VerifiedMediaFile($name, $url, $hash) {
    $target = Join-Path $root $name
    if (Test-Path -LiteralPath $target) {
        if ((Get-FileHash -LiteralPath $target).Hash -ne $hash) { throw "Checksum mismatch: $name" }
        return
    }
    $partial = "$target.part"
    & curl.exe -fsSL --retry 3 --proto '=https' --proto-redir '=https' -C - -o $partial $url
    if ($LASTEXITCODE -ne 0) { throw "Download failed: $name" }
    if ((Get-FileHash -LiteralPath $partial).Hash -ne $hash) { throw "Checksum mismatch: $partial" }
    Move-Item -LiteralPath $partial -Destination $target
}
Get-VerifiedMediaFile 'vulkan.zip' 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1248-c48ce01/sd-master-c48ce01-bin-win-vulkan-x64.zip' '88d535146a09ba4a3126d1104654169f96c97f5b17bf9771c1979b6dde8bb3b6'
Expand-Archive -LiteralPath (Join-Path $root 'vulkan.zip') -DestinationPath (Join-Path $root 'bin') -Force
Write-Host 'Engine ready. Downloading SDXL Lightning 4-step (6.94 GB)...'
Get-VerifiedMediaFile 'sdxl_lightning_4step.safetensors' 'https://huggingface.co/ByteDance/SDXL-Lightning/resolve/main/sdxl_lightning_4step.safetensors' 'e0d996ee0013e79d9d3561f50fcafb9a17e3ff07b780358e3b66d67932c4d490'
Write-Host 'Image model verified.'
