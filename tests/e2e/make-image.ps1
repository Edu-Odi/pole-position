param([Parameter(Mandatory = $true)][string]$Out, [string]$Label = 'Test', [int]$W = 900, [int]$H = 1100)
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap $W, $H
$g = [System.Drawing.Graphics]::FromImage($bmp)
$rect = New-Object System.Drawing.Rectangle 0, 0, $W, $H
$br = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 30, 10, 80)), ([System.Drawing.Color]::FromArgb(255, 220, 40, 160)), 60
$g.FillRectangle($br, $rect)
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 18
$g.DrawLine($pen, [int]($W / 2), 0, [int]($W / 2), $H)
$f = New-Object System.Drawing.Font 'Segoe UI', 80, ([System.Drawing.FontStyle]::Bold)
$g.DrawString($Label, $f, [System.Drawing.Brushes]::White, 40, 60)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
