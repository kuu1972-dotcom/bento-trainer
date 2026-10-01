param([switch]$Apply)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$menuPath = Join-Path $root 'data/menu.json'
$embeddedPath = Join-Path $root 'data/menu-data.js'
$workerPath = Join-Path $root 'service-worker.js'
$pageUrl = 'https://www.hottomotto.com/menu_list/index/47'
$page = Invoke-WebRequest -Uri $pageUrl -UseBasicParsing -TimeoutSec 30
$categoryBounds = @([regex]::Matches($page.Content, '<li class="c-tab__cont-item[^>]*>') | ForEach-Object Index)
if ($categoryBounds.Count -ne 4) { throw 'Cannot identify the four menu categories' }
$categoryNames = @('bento', 'okazu', 'side', 'event')
$oldItems = @(Get-Content -LiteralPath $menuPath -Raw -Encoding UTF8 | ConvertFrom-Json)
$oldById = @{}
foreach ($item in $oldItems) { $oldById[$item.id] = $item }

$sourceName = '\u307b\u3063\u3068\u3082\u3063\u3068 \u6c96\u7e04\u770c\u30e1\u30cb\u30e5\u30fc'
$sourceName = [regex]::Unescape($sourceName)
$items = [System.Collections.Generic.List[object]]::new()
$imageUrls = @{}
$seen = @{}
foreach ($link in $page.Links) {
  if ($link.href -notmatch '^https://www\.hottomotto\.com/menu_list/view/47/(\d+)$') { continue }
  $productId = $Matches[1]
  $id = "hm_$productId"
  if ($seen.ContainsKey($id)) { throw "Duplicate product: $id" }
  $seen[$id] = $true
  $html = $link.outerHTML
  $nameMatch = [regex]::Match($html, '<p\s+class="c-menu__title">(?<name>.*?)</p>', 'Singleline')
  $imageMatch = [regex]::Match($html, '<source[^>]*srcset="(?<url>/files/menu_img/[^" ]+)', 'Singleline')
  if (-not $nameMatch.Success -or -not $imageMatch.Success) { throw "Cannot parse $id" }
  $name = [System.Net.WebUtility]::HtmlDecode($nameMatch.Groups['name'].Value).Trim()
  $imageUrl = 'https://www.hottomotto.com' + [System.Net.WebUtility]::HtmlDecode($imageMatch.Groups['url'].Value)
  $imageUrls[$id] = $imageUrl
  $linkPosition = $page.Content.IndexOf($link.href, $categoryBounds[0])
  if ($linkPosition -lt 0) { throw "Cannot find category for $id" }
  $categoryIndex = 0
  for ($index = 1; $index -lt $categoryBounds.Count; $index++) {
    if ($linkPosition -ge $categoryBounds[$index]) { $categoryIndex = $index }
  }

  $previous = $oldById[$id]
  $renamed = $previous -and $previous.name -cne $name
  $item = [ordered]@{
    id = $id
    name = $name
    category = $categoryNames[$categoryIndex]
    is_new = $html.Contains('c-label--new')
    image = "images/$id.jpg"
    voices = @()
    aliases = @($name)
    source = $sourceName
    source_url = $link.href
  }
  if ($previous -and -not $renamed) {
    $item.voices = @($previous.voices)
  } else {
    $item.voices = @("sounds/$id.wav", "sounds/${id}_order.wav")
  }
  if ($previous -and $previous.reading -and -not $renamed) { $item.reading = $previous.reading }
  $items.Add($item)
}

if ($items.Count -lt 100) { throw "Only $($items.Count) products parsed; refusing to update" }
$added = @($items | Where-Object { -not $oldById.ContainsKey($_.id) })
$removed = @($oldItems | Where-Object { -not $seen.ContainsKey($_.id) })
$renamed = @($items | Where-Object { $oldById.ContainsKey($_.id) -and $oldById[$_.id].name -cne $_.name })
Write-Output "Official: $($items.Count); added: $($added.Count); removed: $($removed.Count); renamed: $($renamed.Count)"
foreach ($item in $added) { Write-Output "+ $($item.id) $($item.name)" }
foreach ($item in $removed) { Write-Output "- $($item.id) $($item.name)" }
foreach ($item in $renamed) { Write-Output "~ $($item.id) $($oldById[$item.id].name) -> $($item.name)" }
if (-not $Apply) { return }

Add-Type -AssemblyName System.Speech
$speaker = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$speaker.SelectVoice('Microsoft Haruka Desktop')
foreach ($item in $items) {
  $imagePath = Join-Path $root $item.image
  if (-not (Test-Path -LiteralPath $imagePath) -or $oldById[$item.id].name -cne $item.name) {
    Invoke-WebRequest -Uri $imageUrls[$item.id] -OutFile $imagePath -TimeoutSec 30
  }
  if ($added.id -contains $item.id -or $renamed.id -contains $item.id) {
    $spokenName = if ($item.reading) { $item.reading } else { $item.name }
    foreach ($variant in @(@{ path = $item.voices[0]; text = $spokenName }, @{ path = $item.voices[1]; text = "$spokenName お願いします" })) {
      $speaker.SetOutputToWaveFile((Join-Path $root $variant.path))
      try { $speaker.Speak($variant.text) } finally { $speaker.SetOutputToNull() }
    }
  }
}
$speaker.Dispose()

$json = ConvertTo-Json -InputObject @($items) -Depth 8
[System.IO.File]::WriteAllText($menuPath, $json + "`n", [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($embeddedPath, "window.BENTO_MENU_ITEMS = $json;`n", [System.Text.UTF8Encoding]::new($false))

$cachePaths = [System.Collections.Generic.List[string]]::new()
foreach ($path in @('./', './index.html', './style.css', './app.js', './manifest.json', './data/menu.json', './data/menu-data.js', './images/icon-192.svg', './images/icon-512.svg', './images/icon-192.png', './images/icon-512.png')) { $cachePaths.Add($path) }
foreach ($item in $items) {
  $cachePaths.Add("./$($item.image)")
  foreach ($voice in $item.voices) { $cachePaths.Add("./$voice") }
}
$quoted = @($cachePaths | Select-Object -Unique | ForEach-Object { '  "' + $_ + '",' })
$worker = Get-Content -LiteralPath $workerPath -Raw -Encoding UTF8
$worker = [regex]::Replace($worker, 'const CACHE_FILES = \[[\s\S]*?\];', "const CACHE_FILES = [`n$($quoted -join "`n")`n];", 1)
[System.IO.File]::WriteAllText($workerPath, $worker, [System.Text.UTF8Encoding]::new($false))
Write-Output "Updated menu, embedded data, cache list, and required media."
