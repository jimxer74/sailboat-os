# Sailboat OS inbound ports on the Private profile only.
# Requires an elevated PowerShell. A standard user cannot add a firewall rule.
param(
  [ValidateSet("install", "uninstall")]
  [string]$Command = "install"
)

$Name = "Sailboat OS LAN"
$Ports = 8080, 8443, 8789

$existing = Get-NetFirewallRule -DisplayName $Name -ErrorAction SilentlyContinue
if ($Command -eq "uninstall") {
  if ($existing) { $existing | Remove-NetFirewallRule }
  Write-Host "Removed firewall rule '$Name' if it was present."
  exit 0
}

if ($existing) { $existing | Remove-NetFirewallRule }
New-NetFirewallRule -DisplayName $Name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Ports -Profile Private | Out-Null
Write-Host "Allowed TCP $($Ports -join ', ') on the Private profile only."
Write-Host "Public and Domain profiles are unchanged. Do not forward these ports to the internet."
