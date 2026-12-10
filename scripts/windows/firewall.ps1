# Sailboat OS inbound ports on the Private profile only.
# Requires an elevated PowerShell. A standard user cannot add a firewall rule.
param(
  [ValidateSet("install", "uninstall")]
  [string]$Command = "install"
)

$ErrorActionPreference = "Stop"

$current = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $current.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "Run this in PowerShell opened with Run as administrator"
  exit 1
}

$Name = "Sailboat OS LAN"
$Ports = 8080, 8443, 8789

function Get-SailboatRules {
  try {
    return @(Get-NetFirewallRule -DisplayName $Name -ErrorAction Stop)
  } catch {
    if ($_.FullyQualifiedErrorId -like "CmdletizationQuery_NotFound*") { return @() }
    throw
  }
}

function Test-PortsPresent($rules) {
  $open = New-Object System.Collections.Generic.List[string]
  foreach ($rule in @($rules)) {
    $filters = @($rule | Get-NetFirewallPortFilter -ErrorAction Stop)
    foreach ($filter in $filters) {
      foreach ($port in @($filter.LocalPort)) { $open.Add([string]$port) }
    }
  }
  foreach ($port in $Ports) {
    if (-not $open.Contains([string]$port)) { return $false }
  }
  return $true
}

if ($Command -eq "uninstall") {
  $existing = @(Get-SailboatRules)
  if ($existing.Count -gt 0) {
    $existing | Remove-NetFirewallRule -ErrorAction Stop
  }
  $left = @(Get-SailboatRules)
  if ($left.Count -gt 0) { exit 1 }
  Write-Host "Removed firewall rule '$Name' if it was present."
  exit 0
}

$existing = @(Get-SailboatRules)
if ($existing.Count -gt 0) {
  $existing | Remove-NetFirewallRule -ErrorAction Stop
}
New-NetFirewallRule -DisplayName $Name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Ports -Profile Private -ErrorAction Stop | Out-Null
$created = @(Get-SailboatRules)
if ($created.Count -lt 1 -or -not (Test-PortsPresent $created)) { exit 1 }
Write-Host "Allowed TCP $($Ports -join ', ') on the Private profile only."
Write-Host "Public and Domain profiles are unchanged. Do not forward these ports to the internet."
exit 0
