# Persistent Warm Windows WinRT OCR Daemon for Skydive
# Zero third-party installs. Reads JSON lines {"id":1,"path":"...","sw":1920,"sh":1080} on stdin
# and returns exact normalized (0..1000) bounding boxes for every visible text element.

$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-Op($op, $type) {
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  $t.Wait()
  return $t.Result
}

$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType=WindowsRuntime]

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if (-not $line) { continue }
  $id = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    if ($req.cmd -eq 'quit') {
      [Console]::Out.WriteLine((@{ id = $id; ok = $true } | ConvertTo-Json -Compress))
      [Console]::Out.Flush()
      break
    }
    if ($null -eq $engine) {
      [Console]::Out.WriteLine((@{ id = $id; ok = $false; error = 'OcrEngine unavailable' } | ConvertTo-Json -Compress))
      [Console]::Out.Flush()
      continue
    }
    $path = [string]$req.path
    $sw = [double]($req.sw)
    $sh = [double]($req.sh)
    if ($sw -le 0) { $sw = 1920 }
    if ($sh -le 0) { $sh = 1080 }

    $file = Await-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
    $stream = Await-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $dec = Await-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Await-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $ocr = Await-Op ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    $stream.Dispose()

    $items = New-Object System.Collections.Generic.List[object]
    foreach ($ln in $ocr.Lines) {
      $text = ([string]$ln.Text).Trim()
      if ($text.Length -lt 2) { continue }
      $words = @($ln.Words)
      if ($words.Count -eq 0) { continue }
      $minX = 1e9; $minY = 1e9; $maxX = 0.0; $maxY = 0.0
      foreach ($w in $words) {
        $br = $w.BoundingRect
        if ($br.X -lt $minX) { $minX = $br.X }
        if ($br.Y -lt $minY) { $minY = $br.Y }
        $ex = $br.X + $br.Width
        $ey = $br.Y + $br.Height
        if ($ex -gt $maxX) { $maxX = $ex }
        if ($ey -gt $maxY) { $maxY = $ey }
      }
      if ($maxX -le $minX -or $maxY -le $minY) { continue }
      $nx = [int][Math]::Round(($minX / $sw) * 1000)
      $ny = [int][Math]::Round(($minY / $sh) * 1000)
      $nw = [int][Math]::Max(8, [Math]::Round((($maxX - $minX) / $sw) * 1000))
      $nh = [int][Math]::Max(10, [Math]::Round((($maxY - $minY) / $sh) * 1000))
      $cx = [int][Math]::Round($nx + $nw / 2)
      $cy = [int][Math]::Round($ny + $nh / 2)
      $items.Add(@{
        t = $text.Substring(0, [Math]::Min(48, $text.Length))
        x = $cx
        y = $cy
        bx = $nx
        by = $ny
        w = $nw
        h = $nh
      })
      if ($items.Count -ge 75) { break }
    }

    $resp = @{ id = $id; ok = $true; elements = $items }
    [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine((@{ id = $id; ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
}
