# Generates the Flowboard PWA icons from the app's blue gradient + check mark.
# Usage: powershell -ExecutionPolicy Bypass -File scripts\generate-icons.ps1
param(
  [string]$OutDir = (Join-Path $PSScriptRoot '..\client\public\icons')
)

Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function New-FlowboardIcon {
  param(
    [int]$Size,
    [string]$Path,
    [switch]$Square
  )

  $bitmap = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $rect = New-Object System.Drawing.RectangleF(0, 0, $Size, $Size)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 59, 130, 246),
    [System.Drawing.Color]::FromArgb(255, 29, 78, 216),
    45
  )

  if ($Square) {
    $graphics.FillRectangle($brush, $rect)
  } else {
    $radius = [float]($Size * 0.28)
    $diameter = $radius * 2
    $rounded = New-Object System.Drawing.Drawing2D.GraphicsPath
    $rounded.AddArc(0, 0, $diameter, $diameter, 180, 90)
    $rounded.AddArc($Size - $diameter, 0, $diameter, $diameter, 270, 90)
    $rounded.AddArc($Size - $diameter, $Size - $diameter, $diameter, $diameter, 0, 90)
    $rounded.AddArc(0, $Size - $diameter, $diameter, $diameter, 90, 90)
    $rounded.CloseFigure()
    $graphics.FillPath($brush, $rounded)
    $rounded.Dispose()
  }

  $pen = New-Object System.Drawing.Pen(
    [System.Drawing.Color]::White,
    [float]($Size * 0.085)
  )
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

  $points = [System.Drawing.PointF[]]@(
    (New-Object System.Drawing.PointF([float]($Size * 0.30), [float]($Size * 0.52))),
    (New-Object System.Drawing.PointF([float]($Size * 0.44), [float]($Size * 0.66))),
    (New-Object System.Drawing.PointF([float]($Size * 0.71), [float]($Size * 0.36)))
  )
  $graphics.DrawLines($pen, $points)

  $bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $pen.Dispose()
  $brush.Dispose()
  $graphics.Dispose()
  $bitmap.Dispose()
}

New-FlowboardIcon -Size 192 -Path (Join-Path $OutDir 'icon-192.png')
New-FlowboardIcon -Size 512 -Path (Join-Path $OutDir 'icon-512.png')
New-FlowboardIcon -Size 512 -Path (Join-Path $OutDir 'maskable-512.png') -Square
New-FlowboardIcon -Size 180 -Path (Join-Path $OutDir 'apple-touch-icon.png') -Square

Get-ChildItem $OutDir | Select-Object Name, Length
