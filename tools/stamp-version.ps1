<#
INFINIVIZ - cache-busting version stamp.

  .\tools\stamp-version.ps1                  # version = current date and time (yyMMddHHmm)
  .\tools\stamp-version.ps1 -Version 2a      # or any version you choose

GitHub Pages lets browsers reuse a file for up to 10 minutes, so right after a deploy a returning
visitor could get the new HTML with the old CSS or JavaScript (a broken layout, or a script that no
longer matches the page). This writes one version into every page:
  - css/styles.css?v=<version> and js/main.js?v=<version>
  - an import-map entry for every module in js/ ("./js/x.js": "./js/x.js?v=<version>"), so modules that
    import each other (project-page.js imports main.js) all load the same, current copy.
publish.ps1 runs this before every commit. If you push another way, run it first.
#>
param([string]$Version = (Get-Date -Format 'yyMMddHHmm'))
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^[0-9A-Za-z._-]+$') { throw "Version may only contain letters, digits, '.', '_' and '-'" }
$repo = Split-Path -Parent $PSScriptRoot
$utf8 = New-Object Text.UTF8Encoding $false
$modules = Get-ChildItem (Join-Path $repo 'js') -Recurse -Filter *.js -File | Sort-Object FullName |
  ForEach-Object { './' + $_.FullName.Substring($repo.Length + 1).Replace('\', '/') }

foreach ($page in 'index.html', 'project.html', 'interior.html') {
  $path = Join-Path $repo $page
  $html = [IO.File]::ReadAllText($path)
  $nl = if ($html.Contains("`r`n")) { "`r`n" } else { "`n" }
  $html = [regex]::Replace($html, '(href|src)="(css/styles\.css|js/main\.js)(\?v=[^"]*)?"', "`$1=`"`$2?v=$Version`"")
  # Import map: drop the previous ./js/ entries and list every module first, before the vendor entries.
  $m = [regex]::Match($html, '(<script type="importmap">\s*\{\s*"imports":\s*\{)([\s\S]*?)(\}\s*\}\s*</script>)')
  if (-not $m.Success) { throw "$page has no import map" }
  $rest = (($m.Groups[2].Value -split '\r?\n') | Where-Object { $_ -notmatch '^\s*"\./js/' }) -join $nl
  $entries = ($modules | ForEach-Object { "      `"$_`": `"$($_)?v=$Version`"" }) -join ",$nl"
  $sep = if ($rest.Trim()) { ',' } else { '' }
  $map = $m.Groups[1].Value + $nl + $entries + $sep + $rest + $m.Groups[3].Value
  try { $null = ([regex]::Match($map, '<script type="importmap">([\s\S]*)</script>').Groups[1].Value | ConvertFrom-Json) }
  catch { throw "$page import map would not be valid JSON; nothing written" }
  $html = $html.Substring(0, $m.Index) + $map + $html.Substring($m.Index + $m.Length)
  [IO.File]::WriteAllText($path, $html, $utf8)
}
Write-Host "Stamped version $Version on index.html, project.html, interior.html ($(@($modules).Count) modules)"
