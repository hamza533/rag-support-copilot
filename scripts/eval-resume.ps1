# Resume the evaluation once a day on the Gemini free tier (Windows).
# Each run spends that day's quota, saves finished questions to eval/runs/*.jsonl and stops
# on "quota exhausted"; the next run continues where it left off. Once every question is
# done, a run only rebuilds eval/results.md/json and the scheduled task unregisters itself.
#
# Register (runs daily after the quota reset at midnight US Pacific; 13:30 in UTC+5):
#   powershell -ExecutionPolicy Bypass -File scripts\eval-resume.ps1 -Register -At 13:30
# Unregister:
#   Unregister-ScheduledTask -TaskName RagSupportCopilotEval -Confirm:$false
param([switch]$Register, [string]$At = "13:30")

$ErrorActionPreference = "Continue"
$Repo = Split-Path -Parent $PSScriptRoot
$TaskName = "RagSupportCopilotEval"

if ($Register) {
    $action = New-ScheduledTaskAction -Execute "powershell.exe" `
        -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -WorkingDirectory $Repo
    $trigger = New-ScheduledTaskTrigger -Daily -At $At
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 6) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
        -Description "Resume the RAG Support Copilot evaluation on the Gemini free tier" -Force | Out-Null
    Write-Output "Registered $TaskName daily at $At"
    exit 0
}

Set-Location $Repo
$Log = Join-Path $Repo "eval\runs\eval.log"
New-Item -ItemType Directory -Force (Split-Path $Log) | Out-Null
function Log($msg) { Add-Content -Path $Log -Value $msg -Encoding utf8 }

Log "=== $((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')) scheduled resume"

# Docker Desktop may still be starting after a reboot.
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 20
}
if (-not $ready) { Log "Docker is not running; skipped."; exit 1 }

# Pipe through Add-Content: Windows PowerShell's `*>>` would write UTF-16 into the log.
docker compose up -d --no-build --wait db api 2>&1 | ForEach-Object { "$_" } | Add-Content -Path $Log -Encoding utf8
docker compose exec -T api python -m eval.run 2>&1 | ForEach-Object { "$_" } | Add-Content -Path $Log -Encoding utf8
$code = $LASTEXITCODE

# Done when no setup is still incomplete; then stop scheduling.
$results = Join-Path $Repo "eval\results.md"
if ($code -eq 0 -and (Test-Path $results) -and -not (Select-String -Path $results -Pattern "incomplete" -Quiet)) {
    Log "All questions done; unregistering $TaskName."
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
}
exit $code
