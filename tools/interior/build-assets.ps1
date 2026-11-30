<#
Builds the web assets for the Section 04 interior (assets\interior\) from the CC0 source files.

  .\tools\interior\build-assets.ps1 [-Source ..\infiniviz-assets\polyhaven] [-Encoder ..\infiniviz-assets\tools\basis64]
  (-Encoder: folder with Binomial's basis_encoder_threads_wasm64.js/.wasm; needed for 4096 x 4096)

* Room materials -> KTX2:
    colour  4K (desktop) + 2K (phones)   ETC1S, sRGB
    normal  2K (desktop) + 1K (phones)   UASTC + RDO + Zstandard
    ARM     2K (desktop) + 1K (phones)   ETC1S  (R = ambient occlusion, G = roughness, B = metalness)
* Scanned models -> glTF with KTX2 textures (KHR_texture_basisu): colour 2K, normal + ARM 1K.
* Garden backplate -> 8K and 4K JPEG.
Intermediate files go to ..\infiniviz-assets\work-interior (outside the website). Nothing is downloaded.
Re-running skips files that are already up to date.
#>
param(
  [string]$Source = (Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))) 'infiniviz-assets\polyhaven'),
  [string]$Encoder = (Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))) 'infiniviz-assets\tools\basis64')
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$out = Join-Path $repo 'assets\interior'
$work = Join-Path (Split-Path -Parent $Source) 'work-interior'
New-Item -ItemType Directory -Force $out, $work | Out-Null

Add-Type -AssemblyName System.Drawing   # the backplate step below uses System.Drawing types directly
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public static class Img {
  static Bitmap Load(string p) { using (var fs = System.IO.File.OpenRead(p)) using (var i = Image.FromStream(fs, false, false)) return new Bitmap(i); }
  static Bitmap Resize(Bitmap src, int w, int h) {
    var b = new Bitmap(w, h, PixelFormat.Format24bppRgb);
    using (var g = Graphics.FromImage(b)) using (var a = new ImageAttributes()) {
      g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.PixelOffsetMode = PixelOffsetMode.HighQuality;
      a.SetWrapMode(WrapMode.TileFlipXY);
      g.DrawImage(src, new Rectangle(0, 0, w, h), 0, 0, src.Width, src.Height, GraphicsUnit.Pixel, a);
    }
    return b;
  }
  static byte[] Bytes(Bitmap b, out int stride) {
    var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    stride = d.Stride; var a = new byte[stride * b.Height]; Marshal.Copy(d.Scan0, a, 0, a.Length); b.UnlockBits(d); return a;
  }
  static void Put(Bitmap b, byte[] a) {
    var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
    Marshal.Copy(a, 0, d.Scan0, a.Length); b.UnlockBits(d);
  }
  public static void Save(Bitmap b, string p, bool png) {
    if (png) { b.Save(p, ImageFormat.Png); return; }
    var enc = Array.Find(ImageCodecInfo.GetImageEncoders(), e => e.MimeType == "image/jpeg");
    var ps = new EncoderParameters(1); ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 95L);
    b.Save(p, enc, ps);
  }
  /** Resize (optionally to neutral grey) and save as JPG (colour) or PNG (data maps). */
  public static void ResizeTo(string src, string dst, int size, bool gray, bool png, int quality) {
    using (var s = Load(src)) using (var r = Resize(s, size, size)) {
      if (gray) {
        int stride; var a = Bytes(r, out stride);
        for (int i = 0; i + 2 < a.Length; i += 3) { byte l = (byte)Math.Min(255, 0.0722 * a[i] + 0.7152 * a[i + 1] + 0.2126 * a[i + 2]); a[i] = a[i + 1] = a[i + 2] = l; }
        Put(r, a);
      }
      if (png) { r.Save(dst, ImageFormat.Png); return; }
      var enc = Array.Find(ImageCodecInfo.GetImageEncoders(), e => e.MimeType == "image/jpeg");
      var ps = new EncoderParameters(1); ps.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
      r.Save(dst, enc, ps);
    }
  }
  /** Packs ambient occlusion (or white) and roughness into an ARM map (R = AO, G = roughness, B = 0). */
  public static void PackArm(string ao, string rough, string dst, int size) {
    using (var rs = Load(rough)) using (var rr = Resize(rs, size, size)) {
      int stride; var r = Bytes(rr, out stride);
      byte[] o = null;
      if (!string.IsNullOrEmpty(ao)) { using (var os = Load(ao)) using (var orr = Resize(os, size, size)) { int s2; o = Bytes(orr, out s2); } }
      var outB = new byte[r.Length];
      for (int i = 0; i + 2 < r.Length; i += 3) { outB[i] = 0; outB[i + 1] = r[i + 1]; outB[i + 2] = o != null ? o[i + 2] : (byte)255; } // BGR order
      using (var b = new Bitmap(size, size, PixelFormat.Format24bppRgb)) { Put(b, outB); b.Save(dst, ImageFormat.Png); }
    }
  }
}
'@

$jobs = New-Object System.Collections.Generic.List[object]
function Fresh($src, $dst) { (Test-Path $dst) -and ((Get-Item $dst).LastWriteTime -gt (Get-Item $src).LastWriteTime) }
function Prep($src, $dst, [int]$size, [switch]$Gray, [switch]$Png, [int]$Quality = 95) {
  if (-not (Fresh $src $dst)) { [Img]::ResizeTo($src, $dst, $size, [bool]$Gray, [bool]$Png, $Quality) }
}
function Job($src, $dst, $mode, [bool]$srgb, [bool]$normal = $false, [int]$quality = 200) {
  $jobs.Add([pscustomobject]@{ src = $src; out = $dst; mode = $mode; srgb = $srgb; normal = $normal; quality = $quality })
}

# ---------------------------------------------------------------- room materials
$polyhaven = 'white_oak_veneer', 'mocha_oak_veneer', 'plastered_wall', 'poly_wool_herringbone', 'rough_linen', 'walnut_veneer_02', 'black_oak_veneer'
$ambient = @{ marble012 = 'Marble012'; travertine004 = 'Travertine004' }
foreach ($id in $polyhaven + $ambient.Keys) {
  $w = Join-Path $work $id; New-Item -ItemType Directory -Force $w | Out-Null
  $o = Join-Path $out "tex\$id"; New-Item -ItemType Directory -Force $o | Out-Null
  if ($ambient.ContainsKey($id)) {
    $a = Join-Path $Source "ambientcg\$($ambient[$id])"; $n = $ambient[$id]
    $diff = Join-Path $a "${n}_4K-JPG_Color.jpg"; $nor = Join-Path $a "${n}_4K-JPG_NormalGL.jpg"
    $rough = Join-Path $a "${n}_4K-JPG_Roughness.jpg"; $ao = Join-Path $a "${n}_4K-JPG_AmbientOcclusion.jpg"
    if (-not (Test-Path $ao)) { $ao = $null }
    foreach ($s in 2048, 1024) { $dst = Join-Path $w "arm_$s.png"; if (-not (Fresh $rough $dst)) { [Img]::PackArm($ao, $rough, $dst, $s) } }
  } else {
    $t = Join-Path $Source "textures-4k\$id"
    $diff = Join-Path $t "${id}_diff_4k.jpg"; $nor = Join-Path $t "${id}_nor_gl_4k.jpg"; $arm = Join-Path $t "${id}_arm_4k.jpg"
    foreach ($s in 2048, 1024) { Prep $arm (Join-Path $w "arm_$s.png") $s -Png }
  }
  $gray = $id -eq 'rough_linen'
  if ($id -ne 'plastered_wall') { # painted plaster uses only relief + roughness
    Prep $diff (Join-Path $w 'diff_4096.jpg') 4096 -Gray:$gray
    Prep $diff (Join-Path $w 'diff_2048.jpg') 2048 -Gray:$gray
    Job (Join-Path $w 'diff_4096.jpg') (Join-Path $o "${id}_diff_4k.ktx2") 'etc1s' $true $false 255
    Job (Join-Path $w 'diff_2048.jpg') (Join-Path $o "${id}_diff_2k.ktx2") 'etc1s' $true $false 230
  }
  foreach ($s in 2048, 1024) { Prep $nor (Join-Path $w "nor_$s.png") $s -Png }
  Job (Join-Path $w 'nor_2048.png') (Join-Path $o "${id}_nor_2k.ktx2") 'uastc' $false $true
  Job (Join-Path $w 'nor_1024.png') (Join-Path $o "${id}_nor_1k.ktx2") 'uastc' $false $true
  Job (Join-Path $w 'arm_2048.png') (Join-Path $o "${id}_arm_2k.ktx2") 'etc1s' $false $false 200
  Job (Join-Path $w 'arm_1024.png') (Join-Path $o "${id}_arm_1k.ktx2") 'etc1s' $false $false 200
  Write-Host "  prepared $id"
}

# ---------------------------------------------------------------- scanned models
$models = 'mid_century_lounge_chair', 'potted_plant_02', 'potted_plant_04', 'modern_ceiling_lamp_01', 'ceramic_vase_01', 'ceramic_vase_02', 'ceramic_vase_04', 'dining_chair_02', 'wooden_bowl_01', 'standing_picture_frame_01'
foreach ($id in $models) {
  $src = Join-Path $Source "models-4k\$id"
  $gltf = Join-Path $src "${id}_4k.gltf"
  $w = Join-Path $work "model_$id"; New-Item -ItemType Directory -Force $w | Out-Null
  $o = Join-Path $out "models\$id"; New-Item -ItemType Directory -Force (Join-Path $o 'textures') | Out-Null
  $roles = Join-Path $w 'roles.json'
  & node (Join-Path $PSScriptRoot 'rewrite-gltf.cjs') $gltf (Join-Path $o "$id.gltf") $roles
  $map = Get-Content $roles -Raw | ConvertFrom-Json
  foreach ($p in $map.PSObject.Properties) {
    $img = Join-Path $src $p.Name
    $base = [IO.Path]::GetFileNameWithoutExtension($p.Name) -replace '_\d+k$', ''
    $dst = Join-Path $o "textures\$base.ktx2"
    switch ($p.Value) {
      'base' { $tmp = Join-Path $w "$base.jpg"; Prep $img $tmp 2048; Job $tmp $dst 'etc1s' $true $false 230 }
      'nor'  { $tmp = Join-Path $w "$base.png"; Prep $img $tmp 1024 -Png; Job $tmp $dst 'uastc' $false $true }
      default { $tmp = Join-Path $w "$base.png"; Prep $img $tmp 1024 -Png; Job $tmp $dst 'etc1s' $false $false 200 }
    }
  }
  Get-ChildItem $src -Filter *.bin | Copy-Item -Destination $o -Force
  & node (Join-Path $PSScriptRoot 'rewrite-gltf.cjs') $gltf (Join-Path $o "$id.gltf") $roles --apply
  Write-Host "  prepared model $id"
}

# ---------------------------------------------------------------- encode everything
$jobsFile = Join-Path $work 'jobs.json'
$jobs | ConvertTo-Json -Depth 3 | Set-Content -Encoding utf8 $jobsFile
$ErrorActionPreference = 'Continue' # the encoder logs to stderr; keep going and report failures instead
& node (Join-Path $PSScriptRoot 'encode-ktx2.cjs') $Encoder $jobsFile 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -match '\.ktx2|FAILED|could not' }
$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------- garden backplate
$sky = Join-Path $out 'sky'; New-Item -ItemType Directory -Force $sky | Out-Null
$bp = Join-Path $Source 'hdris\charolettenbrunn_park_tonemapped.jpg'
$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ps = New-Object System.Drawing.Imaging.EncoderParameters 1; $ps.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, [long]86)
$i = [System.Drawing.Image]::FromFile($bp)
foreach ($size in @(@(8192, 'garden_8k.jpg'), @(4096, 'garden_4k.jpg'))) {
  $dst = Join-Path $sky $size[1]
  if (Fresh $bp $dst) { continue }
  $b = New-Object System.Drawing.Bitmap $size[0], ($size[0] / 2)
  $g = [System.Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $g.DrawImage($i, 0, 0, $size[0], $size[0] / 2)
  $b.Save($dst, $enc, $ps); $g.Dispose(); $b.Dispose()
}
$i.Dispose()
Write-Host "Done: $out"
