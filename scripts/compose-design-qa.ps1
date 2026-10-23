Add-Type -AssemblyName System.Drawing

$sourcePath = 'C:\Users\Fahd\.codex\generated_images\019ff818-de11-7aa2-9ac4-50fcd81ef8b1\exec-ff8b71c3-5a85-48a6-8952-2e05e1a66f23.png'
$implementationPath = Join-Path $PSScriptRoot '..\output\design-qa\landing-1440-viewport.png'
$outputPath = Join-Path $PSScriptRoot '..\output\design-qa\source-vs-implementation.png'

$source = [System.Drawing.Image]::FromFile($sourcePath)
$implementation = [System.Drawing.Image]::FromFile($implementationPath)
$canvas = New-Object System.Drawing.Bitmap 2880, 1024
$graphics = [System.Drawing.Graphics]::FromImage($canvas)
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.Clear([System.Drawing.Color]::White)
$graphics.DrawImage($source, 0, 0, 1440, 1024)
$graphics.DrawImage($implementation, 1440, 0, 1440, 1024)
$canvas.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)

$graphics.Dispose()
$canvas.Dispose()
$implementation.Dispose()
$source.Dispose()
