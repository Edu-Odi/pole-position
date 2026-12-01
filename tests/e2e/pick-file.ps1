param(
  [Parameter(Mandatory = $true)][string]$Path,
  [string]$Title = ('Bild ausw' + [char]0xE4 + 'hlen')
)
# Steuert den nativen Datei-Dialog (nur für die automatisierten End-to-End-Tests).
Add-Type -AssemblyName UIAutomationClient, System.Windows.Forms
$root = [System.Windows.Automation.AutomationElement]::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Title)
$w = $null
for ($i = 0; $i -lt 60; $i++) {
  $w = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
  if ($w) { break }
  Start-Sleep -Milliseconds 250
}
if (-not $w) { Write-Error "Dialog '$Title' nicht gefunden"; exit 2 }
$w.SetFocus()
Start-Sleep -Milliseconds 500
[System.Windows.Forms.SendKeys]::SendWait($Path + '{ENTER}')
