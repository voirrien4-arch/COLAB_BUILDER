# Run all five mandatory quality tools locally and write reports to reports/.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..
New-Item -ItemType Directory -Force -Path reports | Out-Null

Write-Host "== ruff =="
& .\.venv\Scripts\ruff.exe check app tests | Tee-Object reports\ruff.txt
& .\.venv\Scripts\ruff.exe format --check app tests | Tee-Object -Append reports\ruff.txt

Write-Host "== mypy =="
& .\.venv\Scripts\python.exe -m mypy app | Tee-Object reports\mypy.txt

Write-Host "== bandit =="
& .\.venv\Scripts\python.exe -m bandit -r app -f json -o reports\bandit.json
& .\.venv\Scripts\python.exe -m bandit -r app | Tee-Object reports\bandit.txt

Write-Host "== semgrep =="
& .\.venv\Scripts\semgrep.exe --config .semgrep.yml --config auto app tests --json --output reports\semgrep.json
& .\.venv\Scripts\semgrep.exe --config .semgrep.yml --config auto app tests | Tee-Object reports\semgrep.txt

Write-Host "== CodeQL (local CLI, optional) =="
if (Test-Path C:\tools\codeql\codeql.exe) {
  & C:\tools\codeql\codeql.exe database create reports\codeql-db --language=python --overwrite
  & C:\tools\codeql\codeql.exe database analyze reports\codeql-db --format=sarif-latest --output=reports\codeql.sarif
} else {
  Write-Host "CodeQL CLI not installed locally; CI runs it via github/codeql-action (see .github/workflows/quality.yml)."
}
Write-Host "Done. Reports in reports/"
