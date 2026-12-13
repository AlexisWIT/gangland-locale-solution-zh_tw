# GangLand - Locale Solution (zh_TW)

This project localizes the **GOG Windows release of Gangland 1.4** into Traditional Chinese (Taiwan). The [20 translation worksheets](./Localization/Translation/Catalog) contain 3,092 text entries and 16 captions for the loading screens, business dialogs and game results. A UTF-8 reader patch lets translators write plain Chinese. The companion font pack renders the Chinese interface with Source Han Sans TW and Source Han Serif TW. Voice audio and other artwork retain the original language.

**Requirements:** Your own Gangland 1.4 GOG installation, Node.js 22, and Windows PowerShell. Place `Localization` alongside `GangLand.exe` and the game's `Data` directory. Run the commands below in PowerShell **from the game directory**. No `npm install` or system font installation is needed.

## Extract and edit translation sources

If you want to edit the included translation, **skip extraction** and open the [catalogue](./Localization/Translation/Catalog). To inspect a fresh copy of the English sources, run the [extractor](./Localization/Export-TranslationSources.cjs) against the stock game archives or an installation of this translation.

```powershell
node .\Localization\Export-TranslationSources.cjs .\Translation-Extract
```

The destination **must not already exist**. Without an argument the script targets `Localization\Translation`, which is already populated in this project. The extractor reads `locale.lfm`, `text.lfm`, `maps.lfm`, and `lua.lfm` under `Data`. It exports the following files.

- `Catalog\*.json` contains UTF-8 worksheets grouped by category, with English `source` keys and blank `zh` fields.
- `Reference\` contains the original English catalogue and its startup settings, plus selected speech, hint, popup, character, item and map INIs for context.

The builder reads the worksheets in `Localization\Translation` and the exact English lookup keys from the stock text, map, and Lua archives. Edit only `zh` in the working worksheets. Keep `source` and any `originalOverride` unchanged. A blank `zh` uses the stock wording. Preserve placeholders such as `%s`, `%d`, `%1` and shortcuts such as `[F1]`. Where the source contains `\\n` in JSON, keep that notation in the translation. The builder converts it to the game's `&#10;` line break. Do not insert physical line breaks in a value.

Write Chinese normally next to numbered placeholders. The builder encodes a non-ASCII character immediately after `%1`, `%2` and similar markers as a numeric character reference. This keeps the script formatter from consuming part of the character while reading the number.

In `hint.json`, keep a colon between the heading and the instruction, for example `彈藥：隨時注意彈藥存量！`. The builder writes an ASCII colon and space there so the pause menu can split the two fields. Similar English rows can belong to different missions. Keep each exact spelling, including repeated spaces, and update both translations when their wording should match.

Campaign checkpoint names and “Start from the beginning” are in [savepoint.json](./Localization/Translation/Catalog/savepoint.json). The game translates these names when you open the starting-point dialog, including names stored in existing saves.

The English catalogue supplies 2,726 text keys. The extractor adds 46 from INI files, 61 for the campaign starting-point dialog, 120 from [compiled Lua calls](./Localization/Script-Strings.cjs) and 139 from [client labels and messages assembled at runtime](./Localization/Runtime-Labels.cjs). Keep the exact case of menu labels such as `CAMPAIGN` and `SKIRMISH`. Mission scripts sometimes use different punctuation or spacing for almost identical lines.

[captions.json](./Localization/Translation/Catalog/captions.json) controls 11 images referenced by the locale. The builder typesets translated captions with Source Han and uses two illustrations from `Data\user_interface.lfm` for the six business buttons. It packs the results inside `locale.lfm` and redirects the Chinese filename entries. The original UI archive stays unchanged. Leaving any caption blank keeps the original image for every layout using that caption.

## Build the locale and companion fonts

The font builder accepts the stock `Data\fonts.lfm` or a previously installed build from this project. Run the following in order, proceeding only if the locale build succeeds:

```powershell
node .\Localization\Build-Locale.cjs
if ($LASTEXITCODE -eq 0) { node .\Localization\Build-Fonts.cjs }
```

The [locale builder](./Localization/Build-Locale.cjs) produces `Localization\Build\zh-TW\Data\locale.lfm`. The [font builder](./Localization/Build-Fonts.cjs) reads that compiled locale and redraws every mapped glyph in the 18 `chinesebig5` bitmap fonts, including Chinese, Latin letters, digits, and punctuation. It keeps the original game filenames, character IDs, and line heights. The other five language sets pass through byte for byte.

| Game font | Source face | MMF sizes |
|---|---|---|
| Arial, Verdana | Source Han Sans TW Regular | Arial 14, 15, 16, 19 · Verdana 14 |
| Palatino Linotype, Times New Roman | Source Han Serif TW Regular | Palatino Linotype 28 · Times New Roman 12, 15, 18 |
| Impact, Terminal Bold | Source Han Sans TW Bold | Impact 17, 19, 20, 21, 23, 26, 29, 50 · Terminal Bold 14 |

The builder includes printable ASCII and verifies coverage of the compiled translation in every size. Five legacy keys use the corresponding Taiwanese glyphs from the supplied fonts (`隠 → 隱`, `爲 → 為`, `絶 → 絕`, `塡 → 填`, `黒 → 黑`). The output includes `Data\fonts.lfm` and both [font licenses](./Localization/FontSource) in `Build\zh-TW\FONT-LICENSE.txt`. Installation is a separate step.

## Enable Chinese in the game

1. **Close Gangland.** Back up `config\system.ini`, `Data\locale.lfm`, and `Data\fonts.lfm` separately. Keep the originals even after later rebuilds.
2. In [config/system.ini](./config/system.ini), add or update the following section. Leave the renderer and other settings alone. `chinesebig5` is the **font directory name**, not the encoding to use when saving the translation.

   ```ini
   [Fonts]
   BasePath = data/fonts/chinesebig5
   WarnMissing = 0
   ```

3. Enable UTF-8 reading for the supported GOG executable:

   ```powershell
   .\Localization\Set-GanglandUtf8.ps1 -Action Install
   ```

   The [patch script](./Localization/Set-GanglandUtf8.ps1) checks the executable version and keeps a backup. Selecting the font alone does not make the stock reader understand UTF-8.
4. Copy **both** built archives into the game's `Data` directory, then launch normally:

   ```powershell
   Copy-Item .\Localization\Build\zh-TW\Data\locale.lfm .\Data\locale.lfm
   Copy-Item .\Localization\Build\zh-TW\Data\fonts.lfm  .\Data\fonts.lfm
   ```

To undo the installation, close the game, restore your two archive backups and previous font settings, then run `.\Localization\Set-GanglandUtf8.ps1 -Action Restore` to restore the executable.

## Troubleshoot missing characters

| Symptom | What to check |
|---|---|
| English appears but Chinese is garbled or blank throughout | Confirm the UTF-8 reader patch is installed, `BasePath` matches the example above, and both archives came from the same build. Keep the worksheets in UTF-8; do not convert them to Big5. |
| One character disappears, or appears in body text but not a title | Set `WarnMissing = 1`, restart, and reproduce the problem. Check `console.log` for `Character not found`: it reports the decimal character code and font. For example, `[char]26696` in PowerShell displays `案`. Turn logging back to `0` afterward; repeated warnings can make the log grow quickly. |
| A newly added character is still missing after editing | Rebuild **the locale first, then the fonts**, and reinstall both outputs. The font builder scans compiled catalogue values, not loose custom map files or every character in the typeface. |
| The build reports `Source typeface has no U+…` or rejects non-BMP text | Use a supported equivalent in the worksheet and rebuild. The reader supports the Unicode Basic Multilingual Plane (U+0000–U+FFFF), not supplementary characters such as many emoji. The builder checks the bundled font's hash, so replacing the OTF alone is not a supported fix. |

## Preview
![Project Screenshot](Localization/Docs/screenshot_1.PNG)
