#Requires -RunAsAdministrator
<#
  One-time setup of the Windows 11 mini PC as the attendance display.
  Run from an ADMIN account, in this folder:

    powershell -ExecutionPolicy Bypass -File .\setup-kiosk.ps1 -KioskUser display -DisplayKey <key>

  -KioskUser   existing local (standard) account that signs in automatically
  -DisplayKey  DISPLAY_KEY from the server's .env (opens /display without login).
               Omit it to keep the old behaviour (admin login on the display).
  -RebootTime  daily restart time, default 04:30 (before staff arrive)

  Safe to run again: every step overwrites its own previous result.
#>
param(
  [Parameter(Mandatory = $true)] [string]$KioskUser,
  [string]$DisplayKey = '',
  [string]$RebootTime = '04:30'
)

$ErrorActionPreference = 'Stop'
$KioskDir = 'C:\PresensiKiosk'

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }

function Set-Policy([string]$Path, [string]$Name, [int]$Value) {
  if (-not (Test-Path $Path)) { New-Item -Path $Path -Force | Out-Null }
  New-ItemProperty -Path $Path -Name $Name -Value $Value -PropertyType DWord -Force | Out-Null
}

Step "Checking prerequisites"
$user = Get-LocalUser -Name $KioskUser -ErrorAction SilentlyContinue
if (-not $user) { throw "Local user '$KioskUser' does not exist. Create it first (see README)." }
$chromePaths = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
)
if (-not ($chromePaths | Where-Object { Test-Path $_ })) {
  Write-Warning "Google Chrome is not installed for all users yet. Install it before restarting."
}
$qualifiedUser = "$env:COMPUTERNAME\$KioskUser"
$DisplayKey = $DisplayKey.Trim()
if ($DisplayKey -and $DisplayKey -notmatch '^[A-Za-z0-9]{32,}$') {
  throw "DisplayKey must be at least 32 letters/digits (copy DISPLAY_KEY from the server's .env)."
}

Step "Copying launcher to $KioskDir"
New-Item -ItemType Directory -Path $KioskDir -Force | Out-Null
Copy-Item -Path (Join-Path $PSScriptRoot 'start-display.cmd') -Destination $KioskDir -Force

$keyFile = Join-Path $KioskDir 'display-key.txt'
if ($DisplayKey) {
  Step "Saving the display key (readable only by '$KioskUser', Administrators and SYSTEM)"
  [System.IO.File]::WriteAllText($keyFile, $DisplayKey, (New-Object System.Text.ASCIIEncoding))
  # SIDs instead of names: works on any Windows language. S-1-5-18 = SYSTEM, S-1-5-32-544 = Administrators.
  & icacls.exe $keyFile /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F' "${qualifiedUser}:R" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not set permissions on $keyFile" }
} elseif (Test-Path $keyFile) {
  Write-Host "Keeping the existing display key in $keyFile"
} else {
  Write-Warning "No -DisplayKey given: the display will ask for an admin login."
}

Step "Task: open the display when '$KioskUser' signs in"
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" `
  -Argument "/c start `"Presensi display`" /min `"$KioskDir\start-display.cmd`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $qualifiedUser
$trigger.Delay = 'PT15S'
$principal = New-ScheduledTaskPrincipal -UserId $qualifiedUser -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Presensi Display' -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null

Step "Task: restart the PC every day at $RebootTime (clears memory, applies updates)"
$rAction = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\shutdown.exe" `
  -Argument '/r /f /t 60 /c "Daily restart of the attendance display"'
$rTrigger = New-ScheduledTaskTrigger -Daily -At $RebootTime
$rPrincipal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$rSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Presensi Daily Restart' -Action $rAction -Trigger $rTrigger `
  -Principal $rPrincipal -Settings $rSettings -Force | Out-Null

Step "Power: never sleep, never turn the screen off, no hibernation"
foreach ($setting in 'standby-timeout-ac', 'standby-timeout-dc', 'monitor-timeout-ac',
                     'monitor-timeout-dc', 'hibernate-timeout-ac', 'hibernate-timeout-dc') {
  & powercfg.exe /change $setting 0
}
& powercfg.exe /hibernate off   # also frees several GB on the eMMC

Step "Windows Search indexing off (saves CPU and eMMC writes)"
Stop-Service -Name WSearch -Force -ErrorAction SilentlyContinue
Set-Service -Name WSearch -StartupType Disabled

Step "Windows: no widgets, tips, background apps, OneDrive, peer-to-peer updates"
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Dsh' 'AllowNewsAndInterests' 0
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\CloudContent' 'DisableWindowsConsumerFeatures' 1
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\CloudContent' 'DisableSoftLanding' 1
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\AppPrivacy' 'LetAppsRunInBackground' 2
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\OneDrive' 'DisableFileSyncNGSC' 1
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization' 'DODownloadMode' 0

Step "Windows Update: no automatic restart between 05:00 and 22:00"
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' 'SetActiveHours' 1
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' 'ActiveHoursStart' 5
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate' 'ActiveHoursEnd' 22

Step "Edge: do not preload in the background"
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' 'StartupBoostEnabled' 0
Set-Policy 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' 'BackgroundModeEnabled' 0

Step "Chrome: no background mode, sync, translate, password or notification prompts"
$chrome = 'HKLM:\SOFTWARE\Policies\Google\Chrome'
Set-Policy $chrome 'BackgroundModeEnabled' 0
Set-Policy $chrome 'SyncDisabled' 1
Set-Policy $chrome 'BrowserSignin' 0
Set-Policy $chrome 'TranslateEnabled' 0
Set-Policy $chrome 'PasswordManagerEnabled' 0
Set-Policy $chrome 'AutofillAddressEnabled' 0
Set-Policy $chrome 'AutofillCreditCardEnabled' 0
Set-Policy $chrome 'PromotionalTabsEnabled' 0
Set-Policy $chrome 'DefaultNotificationsSetting' 2
Set-Policy $chrome 'HardwareAccelerationModeEnabled' 1

Step "Done"
Get-ScheduledTask -TaskName 'Presensi Display', 'Presensi Daily Restart' |
  Select-Object TaskName, State | Format-Table -AutoSize
Write-Host "Next: set up automatic sign-in for '$KioskUser' (README step 5), then restart." -ForegroundColor Green
