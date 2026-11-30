# Shared helpers for the INFINIVIZ tools (dot-source this file).

function Read-JsonFile([string]$Path) {
  $txt = [IO.File]::ReadAllText($Path).TrimStart([char]0xFEFF)
  return $txt | ConvertFrom-Json
}

function Find-Edge {
  return @('C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', 'C:\Program Files\Microsoft\Edge\Application\msedge.exe') |
    Where-Object { Test-Path $_ } | Select-Object -First 1
}

# ---------------------------------------------------------------------------------------------
# Headless Edge, driven through its DevTools protocol (CDP) in real time.
# The site's self-test (?selftest=1) writes its result into <pre id="ivz-selftest">; this polls for it.
# (--dump-dom with a virtual-time budget can't be used: virtual time only waits for network requests,
# not for the Web Workers that transcode the KTX2 textures, so the page was dumped too early.)
# ---------------------------------------------------------------------------------------------
$script:cdpId = 0
function Invoke-Cdp($Sock, [string]$Method, $Params = @{}) {
  $script:cdpId++
  $id = $script:cdpId
  $bytes = [Text.Encoding]::UTF8.GetBytes((@{ id = $id; method = $Method; params = $Params } | ConvertTo-Json -Compress -Depth 8))
  $null = $Sock.SendAsync([ArraySegment[byte]]::new($bytes), [Net.WebSockets.WebSocketMessageType]::Text, $true, [Threading.CancellationToken]::None).Wait(30000)
  $buf = New-Object byte[] 65536
  while ($true) {
    $ms = New-Object IO.MemoryStream
    do {
      $t = $Sock.ReceiveAsync([ArraySegment[byte]]::new($buf), [Threading.CancellationToken]::None)
      if (-not $t.Wait(90000)) { throw "Edge DevTools did not answer $Method" }
      $ms.Write($buf, 0, $t.Result.Count)
    } while (-not $t.Result.EndOfMessage)
    $msg = [Text.Encoding]::UTF8.GetString($ms.ToArray()) | ConvertFrom-Json
    if ($msg.id -eq $id) { return $msg }   # skip events
  }
}

<#
Opens $Url in headless Edge ($BrowserArgs: flags such as --use-angle=swiftshader and a unique
--user-data-dir) and returns the self-test JSON text, or $null if none appeared within $LimitSec.
#>
function Get-SelftestResult([string]$Edge, [string[]]$BrowserArgs, [int]$W, [int]$H, [string]$Url, [string]$ProfileDir, [int]$LimitSec = 480, [string]$ShotPath = '') {
  $devPort = Get-Random -Minimum 9300 -Maximum 9800
  $proc = Start-Process -FilePath $Edge -ArgumentList ($BrowserArgs + @("--window-size=$W,$H", "--remote-debugging-port=$devPort", 'about:blank')) -PassThru -WindowStyle Hidden
  $sock = $null
  try {
    $ws = $null
    for ($i = 0; $i -lt 60 -and -not $ws; $i++) {
      # (parentheses: PowerShell 5.1 passes a JSON array down the pipeline as one object otherwise)
      try { $ws = ((Invoke-RestMethod "http://127.0.0.1:$devPort/json/list" -TimeoutSec 2) | Where-Object { $_.type -eq 'page' } | Select-Object -First 1).webSocketDebuggerUrl } catch { }
      if (-not $ws) { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ws) { throw 'could not reach headless Edge (DevTools)' }
    $sock = New-Object Net.WebSockets.ClientWebSocket
    $null = $sock.ConnectAsync([Uri]$ws, [Threading.CancellationToken]::None).Wait(15000)
    $null = Invoke-Cdp $sock 'Page.navigate' @{ url = $Url }
    $deadline = (Get-Date).AddSeconds($LimitSec)
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Seconds 2
      $r = Invoke-Cdp $sock 'Runtime.evaluate' @{ expression = "(document.getElementById('ivz-selftest') || {}).textContent || ''"; returnByValue = $true }
      if ($r.result.result.value) {
        if ($ShotPath) {
          # Screenshot of Section 04 with the interior rendered (inside the phone test frame if there is one)
          $js = "(function () { var f = document.getElementById('f'); var d = (f && f.contentDocument) || document; var v = d.querySelector('[data-viewer]'); if (v) v.scrollIntoView({ block: 'center' }); return !!v; })()"
          $null = Invoke-Cdp $sock 'Runtime.evaluate' @{ expression = $js; returnByValue = $true }
          Start-Sleep -Seconds 8   # software rendering: give the render loop a few frames
          $shot = Invoke-Cdp $sock 'Page.captureScreenshot' @{ format = 'jpeg'; quality = 85 }
          if ($shot.result.data) { [IO.File]::WriteAllBytes($ShotPath, [Convert]::FromBase64String($shot.result.data)) }
        }
        return [string]$r.result.result.value
      }
    }
    return $null
  } finally {
    if ($sock) { $sock.Dispose() }
    Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    if ($ProfileDir) {
      Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" | Where-Object { $_.CommandLine -like "*$ProfileDir*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    }
  }
}
