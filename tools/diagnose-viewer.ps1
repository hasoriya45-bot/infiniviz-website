<#
INFINIVIZ - reproduce Section 04 viewer failures in headless Microsoft Edge.

  .\tools\diagnose-viewer.ps1 [-Url https://hasoriya45-bot.github.io/infiniviz-website/] [-LimitSec 300]

Loads the page's self-test (?selftest=1) under four conditions and reports what Section 04 did:
  normal        - WebGL available (software rendering), network normal
  cdn-blocked   - cdn.jsdelivr.net and cdnjs.cloudflare.com unreachable (as when an ISP blocks a CDN);
                  the site vendors every library, so this must behave like "normal"
  no-webgl      - WebGL unavailable (GPU disabled, no software fallback; like "hardware acceleration" off)
  webgl1-only   - WebGL 2 disabled
#>
param([string]$Url = 'https://hasoriya45-bot.github.io/infiniviz-website/', [int]$LimitSec = 300)
. (Join-Path $PSScriptRoot 'lib\checks.ps1')
$edge = Find-Edge
if (-not $edge) { Write-Host 'Microsoft Edge not found' -ForegroundColor Red; exit 1 }
$tmp = Join-Path $env:TEMP ("ivz-diag-" + (Get-Date -Format 'HHmmss'))
New-Item -ItemType Directory -Force $tmp | Out-Null
$cases = [ordered]@{
  'normal'      = @('--use-angle=swiftshader', '--enable-unsafe-swiftshader')
  'cdn-blocked' = @('--use-angle=swiftshader', '--enable-unsafe-swiftshader', '"--host-resolver-rules=MAP cdn.jsdelivr.net 0.0.0.0, MAP cdnjs.cloudflare.com 0.0.0.0"')
  'no-webgl'    = @('--disable-gpu', '--disable-software-rasterizer', '--disable-3d-apis')
  'webgl1-only' = @('--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-webgl2')
}
foreach ($name in $cases.Keys) {
  $prof = Join-Path $tmp "p-$name"
  $browserArgs = @('--headless=new', '--hide-scrollbars', '--mute-audio', "`"--user-data-dir=$prof`"") + $cases[$name]
  $text = Get-SelftestResult -Edge $edge -BrowserArgs $browserArgs -W 1440 -H 900 -Url "${Url}?selftest=1" -ProfileDir $prof -LimitSec $LimitSec
  if (-not $text) { Write-Host ("{0,-12} page did not finish its self-test within {1} s (scripts probably failed to load)" -f $name, $LimitSec) -ForegroundColor Red; continue }
  $r = $text | ConvertFrom-Json
  Write-Host ("{0,-12} viewer: {1,-10} ({2})  viewpoints rendered: {3}/{4}" -f $name, $r.viewer.status, $r.viewer.kind, $r.viewer.panoramasLoaded, $r.viewer.views)
  if ($r.viewer.reason) { Write-Host "             fallback reason: $($r.viewer.reason) $($r.viewer.detail)" -ForegroundColor Yellow }
  @($r.errors) | Select-Object -First 3 | ForEach-Object { Write-Host "             js: $_" -ForegroundColor DarkYellow }
}
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
