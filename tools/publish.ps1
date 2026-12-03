<#
INFINIVIZ - step 3 of 3: test, then publish to GitHub Pages.

  .\tools\publish.ps1                       # run every test and show what WOULD be published (no changes)
  .\tools\publish.ps1 -Publish -Message "Add Nimesh Bedroom 3D experience"

With -Publish: runs all tests; if anything fails it STOPS before committing. Otherwise it commits,
pushes to the existing remote/branch, waits for the GitHub Pages deployment and checks the live files.
Credentials are handled by Git Credential Manager; no tokens are stored or printed.
#>
param([switch]$Publish, [string]$Message = '', [switch]$SkipTests, [switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'lib\checks.ps1')
$git = (Get-Command git -ErrorAction SilentlyContinue).Source
if (-not $git) { $git = 'C:\Program Files\Git\cmd\git.exe' }
# Git writes normal progress to stderr; never let that count as a PowerShell error. Use the exit code instead.
function Invoke-Git { $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { & $git @args 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev } }
Push-Location $repo
try {
  if ($VerifyOnly) { $SkipTests = $true }
  if (-not $SkipTests) {
    & (Join-Path $PSScriptRoot 'test-site.ps1')
    if ($LASTEXITCODE -ne 0) { Write-Host "`nNOT PUBLISHED: tests failed. Fix the problems above and run again." -ForegroundColor Red; exit 1 }
  }
  $branch = (& $git rev-parse --abbrev-ref HEAD).Trim()
  $remote = (& $git remote get-url origin).Trim()
  Write-Host "`nRepository: $remote  (branch $branch)"
  if (-not $VerifyOnly) {
    $changes = & $git status --porcelain
    if (-not $changes) { Write-Host 'Nothing to publish - the working tree matches the last commit.' -ForegroundColor Yellow; exit 0 }
    Write-Host "Changes to publish:"; $changes | ForEach-Object { Write-Host "  $_" }
    if (-not $Publish) { Write-Host "`nDRY RUN - nothing committed. Re-run with -Publish to commit and push." -ForegroundColor Yellow; exit 0 }

    if (-not $Message) { $Message = "Update website ($(Get-Date -Format 'yyyy-MM-dd HH:mm'))" }
    # New cache-busting version, so returning visitors get this deploy's CSS and JavaScript at once.
    & (Join-Path $PSScriptRoot 'stamp-version.ps1')
    Invoke-Git add -A | Out-Null
    $msgFile = Join-Path $env:TEMP "infiniviz-commit-$PID.txt"
    [IO.File]::WriteAllText($msgFile, ($Message -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding $false))
    Invoke-Git commit -q -F $msgFile | Out-Null
    $commitCode = $LASTEXITCODE
    Remove-Item $msgFile -ErrorAction SilentlyContinue
    if ($commitCode -ne 0) { throw 'git commit failed' }
    Write-Host "Committed $((& $git rev-parse --short HEAD).Trim()): $(($Message -split "`n")[0])"
    Invoke-Git push origin $branch | ForEach-Object { Write-Host "  $_" }
    if ($LASTEXITCODE -ne 0) { throw 'git push failed (check the sign-in window / network)' }
  }
  $sha = (& $git rev-parse HEAD).Trim()

  # Wait for GitHub Pages to deploy this commit.
  $slug = ($remote -replace '\.git$', '') -replace '^https://github.com/', ''
  $h = @{ 'User-Agent' = 'infiniviz-publish'; 'Accept' = 'application/vnd.github+json' }
  Write-Host 'Waiting for GitHub Pages deployment ...'
  $deadline = (Get-Date).AddMinutes(10); $run = $null
  do {
    Start-Sleep -Seconds 15
    try { $run = (Invoke-RestMethod "https://api.github.com/repos/$slug/actions/runs?head_sha=$sha&per_page=5" -Headers $h).workflow_runs | Where-Object { $_.name -match 'pages' } | Select-Object -First 1 } catch { }
  } while ((-not $run -or $run.status -ne 'completed') -and (Get-Date) -lt $deadline)
  if (-not $run -or $run.conclusion -ne 'success') { Write-Host "Pages deployment did not succeed: $($run.status)/$($run.conclusion)" -ForegroundColor Red; exit 1 }
  Write-Host 'Pages deployment: success' -ForegroundColor Green

  # Verify the live files.
  $owner, $name = $slug.Split('/')
  $live = "https://$($owner.ToLower()).github.io/$name/"
  $urls = @($live, "${live}js/main.js", "${live}css/styles.css", "${live}project.html", "${live}interior.html",
    "${live}js/interior/viewer.js", "${live}js/interior/scene.js", "${live}js/interior/materials.js",
    "${live}vendor/r187/three/build/three.module.js", "${live}vendor/r187/three/build/three.core.js",
    "${live}vendor/r187/three/examples/jsm/libs/basis/basis_transcoder.wasm",
    "${live}assets/interior/sky/garden_8k.jpg", "${live}assets/interior/sky/garden_4k.jpg",
    "${live}assets/interior/tex/white_oak_veneer/white_oak_veneer_diff_4k.ktx2",
    "${live}assets/interior/models/dining_chair_02/dining_chair_02.gltf")
  $bad = foreach ($u in $urls) { try { $null = Invoke-WebRequest "${u}?v=$($sha.Substring(0,7))" -UseBasicParsing -Method Head -TimeoutSec 30 } catch { $u } }
  if ($bad) { Write-Host 'Live check failed for:' -ForegroundColor Red; $bad | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }; exit 1 }
  Write-Host "LIVE: $live  ($($urls.Count) files verified)" -ForegroundColor Green
} finally { Pop-Location }
