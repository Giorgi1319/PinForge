# Builds "PinForge.exe" (dist\PinForge\) and puts a shortcut on the Desktop.
# Usage:  powershell -ExecutionPolicy Bypass -File build_exe.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$py = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $py)) {
    Write-Host 'Creating .venv ...'
    py -3 -m venv (Join-Path $root '.venv')
    & $py -m pip install --disable-pip-version-check pywebview pyinstaller
}
Set-Location $root
& $py tools\make_icon.py app.ico
& $py -m PyInstaller --noconfirm --clean --windowed --name 'PinForge' --icon (Join-Path $root 'app.ico') `
    --add-data "$(Join-Path $root 'web');web" --distpath dist --workpath build_pyi --specpath build_pyi desktop.py
if ($LASTEXITCODE -ne 0) { throw 'PyInstaller failed' }

$exe = Join-Path $root 'dist\PinForge\PinForge.exe'
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'PinForge.lnk'
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = $exe
$s.WorkingDirectory = Split-Path $exe
$s.IconLocation = "$exe,0"
$s.Description = 'CubeMX-style pin and peripheral configurator for ESP32-S3'
$s.Save()
Write-Host "Built: $exe"
Write-Host "Shortcut: $lnk"
