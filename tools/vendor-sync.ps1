<#
INFINIVIZ - copy the exact pinned versions of the JavaScript libraries into vendor/ so the site
never depends on a third-party CDN being reachable (some networks block cdn.jsdelivr.net).

  .\tools\vendor-sync.ps1

Re-run only when upgrading a library version below. Follows relative imports recursively.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$vendor = Join-Path $repo 'vendor'
$LENIS = '1.1.13'; $GSAP = '3.12.5'
# Three.js r187, three-mesh-bvh and the path tracer (Section 04) live in vendor/r187/: see tools/interior/vendor-r187.mjs
$cdn = 'https://cdn.jsdelivr.net/npm'

$entries = @(
  "lenis@$LENIS/dist/lenis.min.js"
)
$extra = @{
  "gsap/gsap.min.js"          = "https://cdnjs.cloudflare.com/ajax/libs/gsap/$GSAP/gsap.min.js"
  "gsap/ScrollTrigger.min.js" = "https://cdnjs.cloudflare.com/ajax/libs/gsap/$GSAP/ScrollTrigger.min.js"
}

function Get-LocalPath([string]$pkgPath) {
  # lenis@1.1.13/dist/lenis.min.js -> vendor/lenis/lenis.min.js
  $name, $rest = $pkgPath -split '@[^/]+/', 2
  if ($name -eq 'three-mesh-bvh') { $rest = $rest -replace '^build/', '' }
  if ($name -eq 'lenis') { $rest = $rest -replace '^dist/', '' }
  return Join-Path $vendor (Join-Path $name $rest)
}

$seen = @{}; $queue = New-Object System.Collections.Queue
$entries | ForEach-Object { $queue.Enqueue($_) }
$ProgressPreference = 'SilentlyContinue'
while ($queue.Count) {
  $p = $queue.Dequeue(); if ($seen[$p]) { continue }; $seen[$p] = $true
  $dst = Get-LocalPath $p
  New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
  Invoke-WebRequest "$cdn/$p" -OutFile $dst -UseBasicParsing
  if ($p -like '*.js' -and $p -like 'three@*') {
    $txt = [IO.File]::ReadAllText($dst)
    foreach ($m in [regex]::Matches($txt, "(?:from|import)\s*\(?\s*['""](\.{1,2}/[^'""]+)['""]")) {
      $base = [Uri]"https://x/$p"
      $rel = ([Uri]::new($base, $m.Groups[1].Value)).AbsolutePath.TrimStart('/')
      if (-not $seen[$rel]) { $queue.Enqueue($rel) }
    }
  }
}
foreach ($k in $extra.Keys) {
  $dst = Join-Path $vendor $k; New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
  Invoke-WebRequest $extra[$k] -OutFile $dst -UseBasicParsing
}
$files = Get-ChildItem $vendor -Recurse -File
"vendor/: {0} files, {1:N0} KB (lenis {2}, gsap {3}; three r187 in vendor/r187)" -f $files.Count, (($files | Measure-Object Length -Sum).Sum / 1KB), $LENIS, $GSAP
