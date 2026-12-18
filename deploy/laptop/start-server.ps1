# SMART QUEST server launcher for Windows. Run in PowerShell:
#   powershell -ExecutionPolicy Bypass -File deploy\laptop\start-server.ps1
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force -Path (Join-Path $data 'backups') | Out-Null
Set-Location (Join-Path $root 'server')

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host 'Node.js 22 belum terpasang. Pasang dari https://nodejs.org (LTS 22 atau lebih baru).'; exit 1 }
$major = [int](node -p 'process.versions.node.split(".")[0]')
if ($major -lt 22) { Write-Host "Node.js $major terlalu lama. Butuh versi 22 atau lebih baru."; exit 1 }

$secretFile = Join-Path $data 'secret.txt'
if (-not (Test-Path $secretFile)) {
  $secret = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
  [IO.File]::WriteAllText($secretFile, $secret)
}
$env:SMARTQUEST_SECRET = (Get-Content $secretFile -Raw).Trim()
$env:SMARTQUEST_DB = Join-Path $data 'smartquest.db'
if (-not $env:PORT) { $env:PORT = '8080' }

$first = -not (Test-Path $env:SMARTQUEST_DB)
if ($first) {
  Write-Host '=== Pertama kali: buat akun administrator ==='
  $env:ADMIN_USER = Read-Host 'Username admin'
  do {
    $sec = Read-Host 'Password admin (minimal 12 karakter)' -AsSecureString
    $pw = [System.Net.NetworkCredential]::new('', $sec).Password
    if ($pw.Length -lt 12) { Write-Host 'Terlalu pendek.' }
  } while ($pw.Length -lt 12)
  $env:ADMIN_PASSWORD = $pw
  node --disable-warning=ExperimentalWarning scripts/import-questions.js
} else {
  node --disable-warning=ExperimentalWarning scripts/backup.js (Join-Path $data 'backups')
}
Get-ChildItem (Join-Path $data 'backups') | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item -Force

Write-Host "Server berjalan di http://localhost:$($env:PORT)  (dashboard admin: http://localhost:$($env:PORT)/admin)"
Write-Host 'Biarkan jendela ini terbuka. Tekan Ctrl+C untuk berhenti.'
node --disable-warning=ExperimentalWarning src/server.js
