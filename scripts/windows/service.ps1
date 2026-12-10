param(
  [Parameter(Mandatory = $true, Position = 0)]
  [ValidateSet("install", "uninstall", "start", "stop")]
  [string]$Command,
  [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
)

$ErrorActionPreference = "Stop"
$TaskName = "SailboatOS"
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "node is not on PATH. Install Node 22 or newer and reopen the shell." }
$supervisor = Join-Path $Root "scripts\supervisor.mjs"

function Get-SailboatTask {
  Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}

switch ($Command) {
  "install" {
    # Current-user logon task. No administrator rights.
    $action = New-ScheduledTaskAction -Execute $node -Argument "`"$supervisor`"" -WorkingDirectory $Root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Hidden -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
    Write-Host "Installed scheduled task $TaskName for $env:USERNAME."
    Write-Host "It starts at logon, hidden, without a console window. No administrator prompt is required."
    Write-Host "Start it now with: npm run service:start"
  }
  "uninstall" {
    if (Get-SailboatTask) {
      Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
      Write-Host "Removed scheduled task $TaskName."
    } else {
      Write-Host "No scheduled task named $TaskName."
    }
  }
  "start" {
    if (-not (Get-SailboatTask)) { throw "Task $TaskName is not installed. Run npm run service:install first." }
    Start-ScheduledTask -TaskName $TaskName
    Write-Host "Started $TaskName."
  }
  "stop" {
    if (-not (Get-SailboatTask)) { throw "Task $TaskName is not installed." }
    Stop-ScheduledTask -TaskName $TaskName
    Write-Host "Stopped $TaskName. Children exit with the supervisor."
  }
}
