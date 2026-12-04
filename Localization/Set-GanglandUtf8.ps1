<#
.SYNOPSIS
Enables or restores UTF-8 display for the original GOG Gangland 1.4 executable.
.DESCRIPTION
With the Chinese MMF font selected, save map UI strings as plain UTF-8.
Existing numeric references still work. Only characters present in the font
can display; this does not add glyphs, translate resources, or enable IME input.
Install and Restore require the game to be closed. An original backup is kept.
.EXAMPLE
.\Localization\Set-GanglandUtf8.ps1 -Action Restore
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Stage', 'Install', 'Restore')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$game = Join-Path $root 'GangLand.exe'
$test = Join-Path $PSScriptRoot 'GangLand.utf8.staged'
$backup = Join-Path $PSScriptRoot 'GangLand.original.exe.bak'
$originalHash = '4E4FC4CBC766B2F47FD0FB7717A9E176D7E8CDB3C93A9153C157DAC99AB767A6'
$utf8Hash = '81E23B2D56EF26A58D524D814A2841552F4DA36204957F223A3866DF98E42060'

function Assert-FileHash([string]$Path, [string]$Expected) {
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Expected) {
        throw "Unexpected file version: $Path. Not modifying it."
    }
}

$gameHash = (Get-FileHash -LiteralPath $game -Algorithm SHA256).Hash
if (($Action -eq 'Restore' -and $gameHash -eq $originalHash) -or
    ($Action -ne 'Restore' -and $gameHash -eq $utf8Hash)) {
    Write-Output 'The installed game is already in the requested state.'
    return
}

$running = Get-Process -Name 'GangLand','GangLand-UTF8-test' -ErrorAction SilentlyContinue
if ($running) { throw 'Close Gangland before changing its executable.' }

if ($Action -eq 'Restore') {
    Assert-FileHash $game $utf8Hash
    Assert-FileHash $backup $originalHash
    $temp = Join-Path $root ([IO.Path]::GetRandomFileName())
    [IO.File]::Copy($backup, $temp, $false)
    try {
        Assert-FileHash $temp $originalHash
        [IO.File]::Replace($temp, $game, [System.Management.Automation.Language.NullString]::Value)
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
    Assert-FileHash $game $originalHash
    Write-Output 'Original GangLand.exe restored. The backup was retained.'
    return
}

Assert-FileHash $game $originalHash
if (-not [IO.File]::Exists($backup)) { [IO.File]::Copy($game, $backup, $false) }
Assert-FileHash $backup $originalHash
if (-not [IO.File]::Exists($test)) {
    # Labeled fragments from NASM -f bin utf8-font.asm, not its inter-fragment padding.
    $fragments = @{
        0x1f8308 = 'jRQOifnoFxsAAOu+'
        0x1f85b1 = 'jRQOienobhgAAOu7'
        0x1f899d = 'jRQeifnoghQAAItMJBTriw=='
        0x1f8b76 = 'jRQeifnoqRIAAItMJBDrvg=='
        0x1f9116 = 'jRQuifnoCQ0AAItMJBTruA=='
        0x1f93ef = 'jRQuifnoMAoAAItMJBTrvg=='
        0x1f9e14 = 'h+6NFA6J6egJAAAAifWJxulP/v//D7bAPMJyQDzwczwp8YP5AnI1Uw+2WgGNW4CD+z93JzzgcmKD+QNyHg+2SgKNSYCD+T93EjzgdQX2wyB0CTztdTf2wyB0MlvD'
        0x1f9ea1 = 'g+APweAGCdiJy0brA4PgH8HgBgnYRlvD'
    }
    $bytes = [IO.File]::ReadAllBytes($backup)
    foreach ($fragment in $fragments.GetEnumerator()) {
        [Convert]::FromBase64String($fragment.Value).CopyTo($bytes, [int]$fragment.Key)
    }
    $stream = [IO.File]::Open($test, 'CreateNew', 'Write', 'None')
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
}
Assert-FileHash $test $utf8Hash
if ($Action -eq 'Stage') {
    Write-Output "Original backed up. To test, copy $test into a separate game installation as GangLand.exe."
    return
}

Assert-FileHash $game $originalHash
[IO.File]::Replace($test, $game, [System.Management.Automation.Language.NullString]::Value)
Assert-FileHash $game $utf8Hash
Write-Output 'UTF-8 font reader installed for normal GOG launches.'
