param(
  [string]$Label = "snapshot",
  [int]$MaxBackups = 4
)

$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $PSScriptRoot
$backupRoot = Join-Path (Split-Path -Parent $projectDir) "sumikoto_backups"
$manifestPath = Join-Path $backupRoot "manifest.json"

New-Item -ItemType Directory -Force -Path $backupRoot | Out-Null

# Load existing manifest or discover folders
$entries = @()
if (Test-Path $manifestPath) {
  try {
    $raw = Get-Content $manifestPath -Raw | ConvertFrom-Json
    if ($raw -and $raw.backups) {
      $entries = @($raw.backups | Where-Object { Test-Path (Join-Path $backupRoot $_.folder) })
    }
  } catch {
    $entries = @()
  }
}

$nextNumber = 1
if ($entries.Count -gt 0) {
  $maxExisting = ($entries | Measure-Object -Property number -Maximum).Maximum
  if ($maxExisting -ge 1) {
    $nextNumber = [int]$maxExisting + 1
  }
}

$safeLabel = ($Label -replace '[^a-zA-Z0-9_-]+', '_').Trim('_')
if (-not $safeLabel) { $safeLabel = "snapshot" }

$versionTag = "v{0:D3}" -f $nextNumber
$timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$folderName = "${versionTag}_${timestamp}_${safeLabel}"
$destDir = Join-Path $backupRoot $folderName

New-Item -ItemType Directory -Force -Path $destDir | Out-Null

$copyDirs = @("src", "public", "electron", "scripts")
foreach ($d in $copyDirs) {
  $srcPath = Join-Path $projectDir $d
  if (Test-Path $srcPath) {
    Copy-Item -Path $srcPath -Destination (Join-Path $destDir $d) -Recurse -Force
  }
}

$copyFiles = @("index.html", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "ABRIR_SUMIKOTO.bat")
foreach ($f in $copyFiles) {
  $srcPath = Join-Path $projectDir $f
  if (Test-Path $srcPath) {
    Copy-Item -Path $srcPath -Destination (Join-Path $destDir $f) -Force
  }
}

$meta = [ordered]@{
  version   = $versionTag
  number    = $nextNumber
  label     = $safeLabel
  folder    = $folderName
  createdAt = (Get-Date).ToString("o")
}
$meta | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $destDir "backup_meta.json") -Encoding UTF8

$entries = @($entries) + @([pscustomobject]$meta)
$entries = @($entries | Sort-Object -Property number)

# Enforce rolling cap: drop oldest snapshots beyond MaxBackups
while ($entries.Count -gt $MaxBackups) {
  $oldest = $entries[0]
  $oldestPath = Join-Path $backupRoot $oldest.folder
  if (Test-Path $oldestPath) {
    Remove-Item -Path $oldestPath -Recurse -Force
    Write-Output "Respaldo antiguo eliminado: $($oldest.folder)"
  }
  if ($entries.Count -gt 1) {
    $entries = @($entries[1..($entries.Count - 1)])
  } else {
    $entries = @()
  }
}

$manifest = [ordered]@{
  maxBackups = $MaxBackups
  updatedAt  = (Get-Date).ToString("o")
  backups    = $entries
}
$manifest | ConvertTo-Json -Depth 6 | Set-Content -Path $manifestPath -Encoding UTF8

Write-Output "Respaldo creado: $folderName"
Write-Output "Respaldos activos ($($entries.Count)/$MaxBackups):"
foreach ($e in $entries) {
  Write-Output "  - $($e.version) | $($e.createdAt) | $($e.label) ($($e.folder))"
}
