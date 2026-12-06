# Starts the Python fairness engine bound to localhost only.
# Reads FAIRNESS_* from the git-ignored .env at the repo root.
$root = Split-Path $PSScriptRoot
Get-Content "$root\.env" | ForEach-Object {
  if ($_ -match '^\s*([^#=]+)=(.*)$') { Set-Item -Path "Env:$($Matches[1].Trim())" -Value $Matches[2].Trim() }
}
Set-Location "$root\analysis-engine"
& .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
