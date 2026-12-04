param([Parameter(Mandatory)][string]$Work, [Parameter(Mandatory)][string]$Font)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName WindowsBase,PresentationCore
$face = [Windows.Media.GlyphTypeface]::new([Uri]::new($Font))
$plan = Get-Content -LiteralPath (Join-Path $Work 'plan.json') -Raw | ConvertFrom-Json
foreach ($group in $plan.groups) {
    $codes = $group.codes
    $em = [double]$group.em
    $height = [int]$group.height
    $stride = [int]$group.stride
    $columns = [int]$group.columns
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
                throw ('Source typeface has no U+{0:X4}' -f $cp)
            }
            $id = $face.CharacterToGlyphMap[$cp]
            $shape = $face.GetGlyphOutline($id, $em, $em)
            $box = $shape.Bounds
            $advance = [Math]::Max(1, [Math]::Round($face.AdvanceWidths[$id] * $em))
            $width = $advance
            if (!$box.IsEmpty) {
                $dx = [Math]::Max(0, -[Math]::Floor($box.Left))
                $width = [Math]::Max($advance, [Math]::Ceiling($box.Right + $dx))
                if ($width -gt $stride -or $box.Height -gt $height) { throw "Glyph $cp exceeds cell in $($group.id)" }
                $baseline = [Math]::Min($height - $box.Bottom, [Math]::Max(-$box.Top, [Math]::Round($height / 2 + $em * 0.4)))
                $x = ($i % $columns) * $stride + $dx
                $y = [Math]::Floor($i / [double]$columns) * $height + $baseline
                $ctx.PushTransform([Windows.Media.TranslateTransform]::new($x,$y))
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
