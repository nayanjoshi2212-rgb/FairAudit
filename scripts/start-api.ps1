# Starts the .NET API. Development mode reads secrets from dotnet user-secrets.
# Creates / migrates the FairAudit database on first run.
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
$root = Split-Path $PSScriptRoot
$env:ASPNETCORE_ENVIRONMENT = 'Development'
Set-Location "$root\api"
dotnet run --project FairAudit.Api --no-launch-profile --urls http://localhost:5021
