param([Parameter(Mandatory)][string]$Work, [string]$Font)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName WindowsBase,PresentationCore
$faces = @{}
$plan = Get-Content -LiteralPath (Join-Path $Work 'plan.json') -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($group in $plan.groups) {
    $fontPath = if ($group.font) { $group.font } else { $Font }
    if (!$faces.ContainsKey($fontPath)) {
        $faces[$fontPath] = [Windows.Media.GlyphTypeface]::new([Uri]::new($fontPath))
    }
    $face = $faces[$fontPath]
    $codes = $group.codes
    $em = [double]$group.em
    $height = [int]$group.height
    $stride = [int]$group.stride
    $columns = [int]$group.columns
    # Reserve room for descenders so Latin letters share a baseline.
    $latinBaseline = [Math]::Round([Math]::Min($height / 2 + $em * 0.36, $height - $em * 0.25))
    $cjkBaseline = [Math]::Round($height / 2 + $em * 0.4)
    $w = $columns * $stride
    $h = $height * [int][Math]::Ceiling($codes.Count / [double]$columns)
    $metrics = [byte[]]::new(2 * $codes.Count)
    $view = [Windows.Media.DrawingVisual]::new()
    $ctx = $view.RenderOpen()
    try {
        $ctx.DrawRectangle([Windows.Media.Brushes]::Black, $null, [Windows.Rect]::new(0,0,$w,$h))
        for ($i = 0; $i -lt $codes.Count; $i++) {
            $cp = [int]$codes[$i]
            if (!$face.CharacterToGlyphMap.ContainsKey($cp) -or $face.CharacterToGlyphMap[$cp] -eq 0) {
                throw ('Source typeface has no U+{0:X4} in {1}' -f $cp, $group.id)
            }
            $id = $face.CharacterToGlyphMap[$cp]
            $shape = $face.GetGlyphOutline($id, $em, $em)
            $box = $shape.Bounds
            $advance = [Math]::Max(1, [Math]::Round($face.AdvanceWidths[$id] * $em))
            $width = $advance
            if (!$box.IsEmpty) {
                $dx = [Math]::Max(0, -[Math]::Floor($box.Left))
                $width = [Math]::Max($advance, [Math]::Ceiling($box.Right + $dx))
                if ($width -gt $stride) { throw "Glyph $cp exceeds cell in $($group.id)" }
                # Tall punctuation such as the vertical bar can exceed a small MMF line.
                $scaleY = [Math]::Min(1.0, $height / $box.Height)
                $baseline = if ($cp -lt 0x250) { $latinBaseline } else { $cjkBaseline }
                $baseline = [Math]::Min($height - $box.Bottom * $scaleY,
                    [Math]::Max(-$box.Top * $scaleY, $baseline))
                $x = ($i % $columns) * $stride + $dx
                $y = [Math]::Floor($i / [double]$columns) * $height + $baseline
                $ctx.PushTransform([Windows.Media.MatrixTransform]::new(1,0,0,$scaleY,$x,$y))
                $ctx.DrawGeometry([Windows.Media.Brushes]::White, $null, $shape)
                $ctx.Pop()
            }
            $metrics[2*$i] = [byte]$width
            $metrics[2*$i+1] = [byte]$advance
        }
    } finally { $ctx.Close() }
    $rt = [Windows.Media.Imaging.RenderTargetBitmap]::new($w,$h,96,96,[Windows.Media.PixelFormats]::Pbgra32)
    $rt.Render($view)
    $grayscale = [Windows.Media.Imaging.FormatConvertedBitmap]::new($rt,[Windows.Media.PixelFormats]::Gray8,$null,0)
    $pixels = [byte[]]::new($w * $h)
    $grayscale.CopyPixels($pixels,$w,0)
    [IO.File]::WriteAllBytes((Join-Path $Work ($group.id + '.pixels')), $pixels)
    [IO.File]::WriteAllBytes((Join-Path $Work ($group.id + '.metrics')), $metrics)
}
