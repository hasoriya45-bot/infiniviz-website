<#
INFINIVIZ - automated website tests (run by publish.ps1, or on their own).

  .\tools\test-site.ps1 [-AllowFixture] [-LimitSec 480]   (seconds allowed per browser self-test)

1. Static checks: every local link/image/script in the HTML exists, JSON files parse,
   every KTX2 texture, glTF model and backplate the Section 04 interior uses is present.
2. Browser checks in headless Microsoft Edge at desktop (1440x900) and phone (390x844) size,
   using the site's built-in self-test (?selftest=1): no JS errors, all sections present,
   12 projects, no horizontal overflow, the 3D interior starts, every viewpoint renders,
   walkthrough collision keeps the camera out of walls and furniture, mode switching works.
3. Screenshots are saved to ..\infiniviz-test-results\<timestamp>\ for a visual check.
Exit 0 = all passed, 1 = something failed (details printed).
#>
param([switch]$AllowFixture, [int]$Port = 8099, [int]$LimitSec = 480)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\checks.ps1')

$repo = Split-Path -Parent $PSScriptRoot
$fail = New-Object System.Collections.Generic.List[string]
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$results = Join-Path (Split-Path -Parent $repo) "infiniviz-test-results\$stamp"
New-Item -ItemType Directory -Force $results | Out-Null

# ---------------------------------------------------------------- 1. static checks
Write-Host '== Static checks ==' -ForegroundColor Cyan
foreach ($page in 'index.html', 'project.html', '404.html', 'interior.html') {
  $p = Join-Path $repo $page
  if (-not (Test-Path $p)) { $fail.Add("missing page $page"); continue }
  $html = [IO.File]::ReadAllText($p)
  foreach ($m in [regex]::Matches($html, '(?:src|href)="([^"]*)"')) {
    $ref = ($m.Groups[1].Value -split '[?#]')[0]
    if ($ref -eq '' -or $ref -match '^[a-zA-Z][a-zA-Z0-9+.-]*:' -or $ref.StartsWith('/infiniviz-website/') -or $ref.StartsWith('//')) { continue }
    if (-not (Test-Path (Join-Path $repo $ref))) { $fail.Add("$page links to missing file: $ref") }
  }
}
$jsModules = Get-ChildItem (Join-Path $repo 'js') -Recurse -Filter *.js -File | ForEach-Object { './' + $_.FullName.Substring($repo.Length + 1).Replace('\', '/') }
foreach ($page in 'index.html', 'project.html', 'interior.html') {
  $html = [IO.File]::ReadAllText((Join-Path $repo $page))
  foreach ($m in [regex]::Matches($html, '(?:<script[^>]+src|"(?:three[^"]*|three-mesh-bvh)")\s*[=:]\s*"(https?://[^"]+)"')) {
    $fail.Add("$page loads a script from a third-party CDN ($($m.Groups[1].Value)); use vendor/ so blocked CDNs cannot break the site")
  }
  # cache-busting (tools/stamp-version.ps1): one version per page; publish.ps1 re-stamps, so a missing module only warns
  $versions = @([regex]::Matches($html, '\?v=([0-9A-Za-z._-]+)"') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
  if ($versions.Count -gt 1) { $fail.Add("$page mixes cache-busting versions ($($versions -join ', ')); run tools\stamp-version.cmd") }
  $unversioned = @($jsModules | Where-Object { -not $html.Contains("`"$_`": `"$($_)?v=") })
  if ($unversioned.Count) { Write-Host "  note: $page import map does not version $($unversioned -join ', ') yet (publish.ps1 stamps it)" -ForegroundColor Yellow }
}
Get-ChildItem $repo -Recurse -Filter *.json -File | Where-Object { $_.FullName -notmatch '\\(\.git|tools\\node_modules)\\' } | ForEach-Object {
  try { $null = Read-JsonFile $_.FullName } catch { $fail.Add("invalid JSON: $($_.FullName.Substring($repo.Length + 1))") }
}
# Section 04 interior (js/interior): every texture the code asks for, every model texture, the garden backplate
$interior = Join-Path $repo 'assets\interior'
$code = (Get-Content (Join-Path $repo 'js\interior\materials.js') -Raw) + (Get-Content (Join-Path $repo 'js\interior\scene.js') -Raw)
$texIds = [regex]::Matches((Get-Content (Join-Path $repo 'js\interior\materials.js') -Raw), "scanned\('([a-z0-9_]+)'") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
$paint = 'plastered_wall'
foreach ($id in $texIds) {
  $maps = @('nor_2k', 'nor_1k', 'arm_2k', 'arm_1k') + $(if ($id -ne $paint) { @('diff_4k', 'diff_2k') } else { @() })
  foreach ($m in $maps) { if (-not (Test-Path (Join-Path $interior "tex\$id\${id}_$m.ktx2"))) { $fail.Add("interior texture missing: tex/$id/${id}_$m.ktx2") } }
}
$placements = [regex]::Match($code, 'const PLACEMENTS = \[([\s\S]*?)\r?\n\];').Groups[1].Value
$modelIds = [regex]::Matches($placements, "\['([a-z0-9_]+)',") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
foreach ($id in $modelIds) {
  $g = Join-Path $interior "models\$id\$id.gltf"
  if (-not (Test-Path $g)) { $fail.Add("interior model missing: models/$id/$id.gltf"); continue }
  $j = Read-JsonFile $g
  foreach ($b in @($j.buffers)) { if (-not (Test-Path (Join-Path (Split-Path $g) $b.uri))) { $fail.Add("$id.gltf: missing $($b.uri)") } }
  foreach ($img in @($j.images)) { if (-not (Test-Path (Join-Path (Split-Path $g) $img.uri))) { $fail.Add("$id.gltf: missing $($img.uri)") } }
}
foreach ($f in 'sky\garden_8k.jpg', 'sky\garden_4k.jpg') { if (-not (Test-Path (Join-Path $interior $f))) { $fail.Add("interior asset missing: $f") } }
Write-Host ("  interior: {0} materials, {1} models checked" -f @($texIds).Count, @($modelIds).Count)
Get-ChildItem $repo -Recurse -File | Where-Object { $_.FullName -notmatch '\\\.git\\' -and $_.Length -gt 95MB } | ForEach-Object { $fail.Add("$($_.Name) is over 95 MB (GitHub limit is 100 MB)") }
if ($fail.Count) { Write-Host "  static checks found $($fail.Count) problem(s)" -ForegroundColor Red } else { Write-Host '  all static checks passed' -ForegroundColor Green }

# ---------------------------------------------------------------- 2. browser checks
Write-Host '== Browser checks (headless Edge) ==' -ForegroundColor Cyan
$edge = Find-Edge
if (-not $edge) { $fail.Add('Microsoft Edge not found - cannot run browser tests') }
else {
  # quoted: Start-Process joins arguments with spaces, so a folder path with spaces would otherwise split
  $server = Start-Process powershell -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $repo 'serve.ps1')`"", '-Port', $Port) -WindowStyle Hidden -PassThru
  try {
    $base = "http://localhost:$Port/infiniviz-website/"
    $ready = $false
    for ($i = 0; $i -lt 30 -and -not $ready; $i++) { try { $null = Invoke-WebRequest $base -UseBasicParsing -TimeoutSec 2; $ready = $true } catch { Start-Sleep -Milliseconds 300 } }
    if (-not $ready) { throw 'local test server did not start' }
    $profileDir = Join-Path $env:TEMP "ivz-edge-$stamp"
    $common = @('--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio', "`"--user-data-dir=$profileDir`"")
    # Phone size runs inside an exact 390 px frame (tools/test-frame.html): headless windows can't go below ~480 px.
    foreach ($size in @(@{ n = 'desktop'; w = 1440; h = 900; url = "${base}?selftest=1"; shot = { param($hash) "${base}?shot=1$(if ($hash) { "#$hash" })" } },
                        @{ n = 'mobile'; w = 520; h = 900; url = "${base}tools/test-frame.html?w=390&h=844"; shot = { param($hash) "${base}tools/test-frame.html?w=390&h=844&mode=shot$(if ($hash) { "&hash=$hash" })" } })) {
      $t0 = Get-Date
      $text = Get-SelftestResult -Edge $edge -BrowserArgs $common -W $size.w -H $size.h -Url $size.url -ProfileDir $profileDir -LimitSec $LimitSec -ShotPath (Join-Path $results "$($size.n)-interior.jpg")
      if (-not $text) { $fail.Add("$($size.n): self-test did not finish within $LimitSec s (no result in page)"); continue }
      Write-Host ("  {0,-7} self-test finished in {1:N0} s" -f $size.n, ((Get-Date) - $t0).TotalSeconds)
      $r = $text | ConvertFrom-Json
      [IO.File]::WriteAllText((Join-Path $results "$($size.n)-selftest.json"), ($r | ConvertTo-Json -Depth 6))
      foreach ($f in @($r.failures)) { $fail.Add("$($size.n): $f") }
      $status = if (@($r.failures).Count) { 'FAIL' } else { 'PASS' }
      Write-Host ("  {0,-7} {1}  viewer={2} ({3})  viewpoints={4}  rendered={5}  collision={6}  js errors={7}" -f $size.n, $status, $r.viewer.status, $r.viewer.kind, $r.viewer.views, $r.viewer.panoramasLoaded, $(if ($r.viewer.collision) { if ($r.viewer.collision.ok) { 'ok' } else { 'FAIL' } } else { 'n/a' }), @($r.errors).Count) -ForegroundColor $(if ($status -eq 'PASS') { 'Green' } else { 'Red' })
      foreach ($shot in @(@{ suffix = 'top'; url = (& $size.shot '') })) {   # Section 04 is captured above, once the interior has rendered
        $png = Join-Path $results "$($size.n)-$($shot.suffix).png"
        $null = Start-Process -FilePath $edge -ArgumentList ($common + @("--window-size=$($size.w),$($size.h)", '--virtual-time-budget=20000', "`"--screenshot=$png`"", $shot.url)) -Wait -PassThru -WindowStyle Hidden -RedirectStandardError "$png.log"
      }
    }
    Remove-Item $profileDir -Recurse -Force -ErrorAction SilentlyContinue
  } catch { $fail.Add("browser test error: $($_.Exception.Message)") }
  finally { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
}

Write-Host "Results and screenshots: $results"
if ($fail.Count) {
  Write-Host "`nTESTS FAILED ($($fail.Count)):" -ForegroundColor Red
  $fail | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}
Write-Host "`nALL TESTS PASSED" -ForegroundColor Green
exit 0
