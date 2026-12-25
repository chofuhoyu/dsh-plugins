param(
  [Parameter(Mandatory = $true)][string]$Scheme,
  [Parameter(Mandatory = $true)][string]$VbsPath
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $VbsPath)) { throw "Click wrapper is missing: $VbsPath" }

$root = "HKCU:\Software\Classes\$Scheme"
New-Item -Path $root -Force | Out-Null
Set-ItemProperty -Path $root -Name '(default)' -Value "URL:$Scheme"
New-ItemProperty -Path $root -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null

$commandKey = "$root\shell\open\command"
New-Item -Path $commandKey -Force | Out-Null
$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
$value = "`"$wscript`" //B //Nologo `"$VbsPath`" `"%1`""
Set-ItemProperty -Path $commandKey -Name '(default)' -Value $value
Write-Output 'protocol registered'
