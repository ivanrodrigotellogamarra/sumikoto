param(
  [Parameter(Mandatory = $true)]
  [string]$Version
)

$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $PSScriptRoot
$backupRoot = Join-Path (Split-Path -Parent $projectDir) "sumikoto_backups"

if (-not (Test-Path $backupRoot)) {
  throw "No existe la carpeta de respaldos: $backupRoot"
}

$target = Get-ChildItem -Path $backupRoot -Directory | Where-Object {
  $_.Name -eq $Version -or $_.Name -like "${Version}_*"
} | Sort-Object Name -Descending | Select-Object -First 1

if (-not $target) {
  $available = (Get-ChildItem -Path $backupRoot -Directory | Select-Object -ExpandProperty Name) -join ", "
  throw "No se encontro el respaldo '$Version'. Disponibles: $available"
}

$copyDirs = @("src", "public", "electron")
foreach ($d in $copyDirs) {
  $srcPath = Join-Path $target.FullName $d
  $dstPath = Join-Path $projectDir $d
  if (Test-Path $srcPath) {
    if (Test-Path $dstPath) {
      Remove-Item -Path $dstPath -Recurse -Force
    }
    Copy-Item -Path $srcPath -Destination $dstPath -Recurse -Force
  }
}

$copyFiles = @("index.html", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "ABRIR_SUMIKOTO.bat")
foreach ($f in $copyFiles) {
  $srcPath = Join-Path $target.FullName $f
  if (Test-Path $srcPath) {
    Copy-Item -Path $srcPath -Destination (Join-Path $projectDir $f) -Force
  }
}

Write-Output "Restaurado desde: $($target.Name)"
Write-Output "Ejecuta 'npm.cmd run build' en $projectDir para recompilar dist/."
