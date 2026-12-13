param([Parameter(Mandatory)][string]$Work)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName WindowsBase,PresentationCore
$captions = Get-Content -LiteralPath (Join-Path $Work 'captions.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$sansPath = Join-Path $PSScriptRoot 'FontSource\Source Han Sans\SourceHanSansTW-Bold.otf'
$serifPath = Join-Path $PSScriptRoot 'FontSource\Source Han Serif\SourceHanSerifTW-Regular.otf'
$sans = [Windows.Media.GlyphTypeface]::new([Uri]::new($sansPath))
$serif = [Windows.Media.GlyphTypeface]::new([Uri]::new($serifPath))

# Each caption is a single line of type. Center the outlines in the part
# of the texture the game displays, keeping space at the edges for filtering.
function New-CaptionLine($Face, [string]$Text, [double]$Em, [double]$Spacing,
                         [double]$CenterY, [double]$CenterX = 256, [double]$MaxWidth = 484) {
    $line = [Windows.Media.GeometryGroup]::new()
    $x = 0.0
    foreach ($ch in $Text.ToCharArray()) {
        $cp = [int]$ch
        if (!$Face.CharacterToGlyphMap.ContainsKey($cp) -or $Face.CharacterToGlyphMap[$cp] -eq 0) {
            throw ('No glyph for UI caption U+{0:X4}' -f $cp)
        }
        $id = $Face.CharacterToGlyphMap[$cp]
        $shape = $Face.GetGlyphOutline($id, $Em, $Em).Clone()
        $shape.Transform = [Windows.Media.TranslateTransform]::new($x, 0)
        $line.Children.Add($shape)
        $x += $Face.AdvanceWidths[$id] * $Em + $Spacing
    }
    $box = $line.Bounds
    $scale = [Math]::Min(1.0, $MaxWidth / $box.Width)
    if ($scale -lt 0.45) { throw "UI caption too long: $Text" }
    $left = $CenterX - ($box.Left + $box.Width / 2) * $scale
    $top = $CenterY - ($box.Top + $box.Height / 2)
    $line.Transform = [Windows.Media.MatrixTransform]::new($scale, 0, 0, 1, $left, $top)
    return $line
}

function Save-CaptionTexture($Visual, $Job) {
    $format = [Windows.Media.PixelFormats]::Bgra32
    if ($Job.kind -eq 'loading') { $format = [Windows.Media.PixelFormats]::Rgb24 }
    $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new($Job.width, $Job.height, 96, 96, [Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($Visual)
    $pixels = [Windows.Media.Imaging.FormatConvertedBitmap]::new($bitmap, $format, $null, 0)
    $encoder = [Windows.Media.Imaging.PngBitmapEncoder]::new()
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($pixels))
    $file = [IO.File]::Create((Join-Path $Work $Job.name))
    try { $encoder.Save($file) } finally { $file.Dispose() }
}

function Write-LoadingCaption($Visual, $Text) {
    $ctx = $Visual.RenderOpen()
    $ctx.DrawRectangle([Windows.Media.Brushes]::Black, $null, [Windows.Rect]::new(0, 0, 512, 512))
    $ctx.Close()
    $line = New-CaptionLine $serif $Text 25 19 256
    foreach ($radius in 15, 6, 0) {
        $layer = [Windows.Media.DrawingVisual]::new()
        $brush = [Windows.Media.Brushes]::AliceBlue
        if ($radius) {
            $layer.Effect = [Windows.Media.Effects.BlurEffect]::new()
            $layer.Effect.Radius = $radius
            $brush = [Windows.Media.Brushes]::DeepSkyBlue
        }
        $ctx = $layer.RenderOpen()
        $ctx.DrawGeometry($brush, $null, $line)
        $ctx.Close()
        [void]$Visual.Children.Add($layer)
    }
}

function Write-OutlinedLine($Context, $Line, $Fill, $Stroke, [double]$Size) {
    $pen = [Windows.Media.Pen]::new($Stroke, $Size)
    $pen.LineJoin = [Windows.Media.PenLineJoin]::Round
    $Context.DrawGeometry($Stroke, $pen, $Line)
    $Context.DrawGeometry($Fill, $null, $Line)
}

# Gangland uses the upper left 151 x 206 pixels of each 256 x 256 button.
function Write-BusinessCard($Context, $Job) {
    $panel = [Windows.Media.RectangleGeometry]::new([Windows.Rect]::new(4, 17, 141, 168), 16, 16)
    $border = [Windows.Media.Pen]::new([Windows.Media.Brushes]::DeepSkyBlue, 2)
    $Context.DrawGeometry([Windows.Media.Brushes]::Black, $border, $panel)
    $Context.PushClip($panel)
    $icon = [Windows.Media.Imaging.BitmapImage]::new([Uri]::new((Join-Path $Work $Job.art)))
    $Context.DrawImage($icon, [Windows.Rect]::new(-14, 21, 337, 337))
    $shade = [Windows.Media.LinearGradientBrush]::new(
        [Windows.Media.Colors]::Black, [Windows.Media.Colors]::Transparent, 90.0)
    $Context.DrawRectangle($shade, $null, [Windows.Rect]::new(4, 17, 141, 100))
    if ($Job.disabled) {
        $Context.PushOpacity(0.65)
        $Context.DrawGeometry([Windows.Media.Brushes]::Black, $null, $panel)
        $Context.Pop()
    }
    $Context.Pop()
    $black = [Windows.Media.Brushes]::Black
    $red = [Windows.Media.Brushes]::Red
    $title = if ($Job.disabled) { [Windows.Media.Brushes]::LightGray } else { $red }
    $line = New-CaptionLine $sans $Job.lines[0] 26 3 15 74.5 138
    Write-OutlinedLine $Context $line $title $black 4
    if ($Job.disabled) {
        $Context.PushTransform([Windows.Media.RotateTransform]::new(-24, 74.5, 101))
        $line = New-CaptionLine $sans $Job.lines[1] 22 0 101 74.5 135
        Write-OutlinedLine $Context $line $red $black 4
        $Context.Pop()
    } else {
        for ($i = 1; $i -lt $Job.lines.Count; $i++) {
            $line = New-CaptionLine $sans $Job.lines[$i] 15 0 (24 + 18 * $i) 74.5 136
            Write-OutlinedLine $Context $line ([Windows.Media.Brushes]::Cyan) $black 3
        }
    }
}

foreach ($job in $captions) {
    $visual = [Windows.Media.DrawingVisual]::new()
    if ($job.kind -eq 'loading') {
        Write-LoadingCaption $visual $job.lines[0]
        Save-CaptionTexture $visual $job
        continue
    }
    $ctx = $visual.RenderOpen()
    try {
        switch ($job.kind) {
            'intro' {
                for ($i = 0; $i -lt 3; $i++) {
                    $brush = if ($i -eq 2) { [Windows.Media.Brushes]::Red } else { [Windows.Media.Brushes]::White }
                    $line = New-CaptionLine $sans $job.lines[$i] 23 1 (30 + $i * 32)
                    $ctx.DrawGeometry($brush, $null, $line)
                }
            }
            'result' {
                $line = New-CaptionLine $sans $job.lines[0] 89 6 48
                Write-OutlinedLine $ctx $line ([Windows.Media.Brushes]::Firebrick) ([Windows.Media.Brushes]::Orange) 6
            }
            'family' {
                $line = New-CaptionLine $sans $job.lines[0] 40 2 21
                $ctx.DrawGeometry([Windows.Media.Brushes]::Orange, $null, $line)
            }
            'card' { Write-BusinessCard $ctx $job }
            default { throw "Unknown UI layout: $($job.kind)" }
        }
    } finally { $ctx.Close() }
    Save-CaptionTexture $visual $job
}
