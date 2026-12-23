param([Parameter(Mandatory=$true)][string]$OutputFile)
$ErrorActionPreference = 'Stop'
$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))
$voice = New-Object -ComObject SAPI.SpVoice
$korean = $voice.GetVoices('Language=412')
if ($korean.Count -eq 0) { throw 'Install the Korean Windows desktop speech voice.' }
$voice.Voice = $korean.Item(0)
$stream = New-Object -ComObject SAPI.SpFileStream
$stream.Open($OutputFile, 3, $false)
try {
    $voice.AudioOutputStream = $stream
    # SPF_IS_NOT_XML keeps user text literal.
    [void]$voice.Speak($text, 16)
} finally {
    $stream.Close()
}
