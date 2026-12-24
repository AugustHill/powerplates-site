# Power Plates Matchmaker setup. Asks for passcodes and your Follow Up Boss API
# key, saves them in the website's private settings on Netlify, then restarts
# the site. Nothing you type is saved in a file. Run it again to change them.
#   -KeyOnly    change just the Follow Up Boss API key
#   -CheckOnly  check that this computer can reach the settings; changes nothing
param([switch]$KeyOnly, [switch]$CheckOnly)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$site = 'e202c609-667a-4e1c-a0cb-92096948cd91'
$page = 'https://tampapowerplates.com/match'
$statusAddress = 'https://tampapowerplates.com/api/match/status'

# The Netlify tool may be installed for every terminal, or only inside the
# Claude app's own folder. Look in both places.
$tool = Get-ChildItem -ErrorAction SilentlyContinue -Path @(
    "$env:APPDATA\npm\node_modules\netlify-cli\bin\run.js",
    "$env:LOCALAPPDATA\Packages\*Claude*\LocalCache\Roaming\npm\node_modules\netlify-cli\bin\run.js"
) | Select-Object -First 1

function Invoke-Netlify { & node $tool.FullName @args }

# The settings now saved on the website. Values are compared, never shown.
function Get-SavedSetting {
    $json = (Invoke-Netlify env:list --context production --json | Out-String).Trim()
    if (-not $json.StartsWith('{')) { throw 'Netlify did not answer. Copy this message to Claude.' }
    $json | ConvertFrom-Json
}

function Save-Setting([string]$name, [string]$value) {
    Invoke-Netlify env:set $name $value --context production --force | Out-Null
    if ((Get-SavedSetting).$name -cne $value) { throw "Netlify did not save $name. Copy this message to Claude." }
    Write-Host "Saved $name"
}

function Read-Passcode([string]$question, [bool]$optional) {
    while ($true) {
        $value = (([string](Read-Host $question)) -replace '\s+', ' ').Trim()
        if ($optional -and -not $value) { return '' }
        if ($value.Contains('"')) { Write-Host 'Leave out quotation marks.' -ForegroundColor Yellow; continue }
        if ($value.Length -ge 10) { return $value }
        Write-Host 'Make it at least 10 characters. Three words with spaces works well.' -ForegroundColor Yellow
    }
}

function Read-ApiKey {
    while ($true) {
        $typed = Read-Host 'Paste your Follow Up Boss API key, then press Enter (it stays hidden)' -AsSecureString
        $key = (New-Object System.Net.NetworkCredential('', $typed)).Password.Trim()
        if (-not $key) { continue }
        try {
            $auth = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${key}:"))
            Invoke-RestMethod -Uri 'https://api.followupboss.com/v1/identity' -Headers @{ Authorization = "Basic $auth" } | Out-Null
            Write-Host 'Follow Up Boss accepted the key.'
            return $key
        }
        catch {
            Write-Host 'Follow Up Boss did not accept that key. Try copying it again.' -ForegroundColor Yellow
        }
    }
}

$before = $env:NETLIFY_SITE_ID
$env:NETLIFY_SITE_ID = $site
try {
    if (-not $tool) { throw 'The Netlify tool was not found on this computer. Copy this message to Claude.' }
    # Make sure the settings can be reached before asking you anything.
    $saved = Get-SavedSetting
    if ($CheckOnly) {
        Write-Host 'Ready: this computer can reach the website settings.'
        return
    }
    if ($KeyOnly -and -not $saved.MATCH_PASSCODE_DERRICK) {
        Write-Host 'Run the full setup first (the same command without -KeyOnly).' -ForegroundColor Yellow
        return
    }
    $wasOn = $false
    try { $wasOn = (Invoke-RestMethod -Uri $statusAddress).ready } catch { }

    Clear-Host
    Write-Host 'Power Plates Matchmaker setup'
    Write-Host ''

    $mine = ''
    $brooke = ''
    if (-not $KeyOnly) {
        $mine = Read-Passcode 'Make up a passcode for yourself' $false
        while ($true) {
            $brooke = Read-Passcode 'Make up a different passcode for Brooke (or just press Enter to skip)' $true
            if (-not $brooke -or $brooke -ne $mine) { break }
            Write-Host 'It needs to be different from yours.' -ForegroundColor Yellow
        }
    }
    $key = Read-ApiKey

    Write-Host ''
    if ($mine) { Save-Setting 'MATCH_PASSCODE_DERRICK' $mine }
    if ($brooke) { Save-Setting 'MATCH_PASSCODE_BROOKE' $brooke }
    Save-Setting 'FOLLOWUPBOSS_API_KEY' $key

    Write-Host ''
    Write-Host 'Restarting the website. This takes a minute or two.'
    Invoke-Netlify deploy --trigger | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Your settings are saved, but the website did not restart. Copy this message to Claude.' }
    if ($wasOn) {
        Write-Host 'Done. The new settings take effect in a couple of minutes.' -ForegroundColor Green
        return
    }

    $ready = $false
    for ($i = 0; $i -lt 48 -and -not $ready; $i++) {
        Start-Sleep -Seconds 5
        try { $ready = (Invoke-RestMethod -Uri $statusAddress).ready } catch { }
    }
    Write-Host ''
    if ($ready) {
        Write-Host "All set. On your phone, go to $page and type your passcode." -ForegroundColor Green
    }
    else {
        Write-Host "Your settings are saved, but the site has not come back yet. Try $page in a few minutes." -ForegroundColor Yellow
    }
}
finally {
    $env:NETLIFY_SITE_ID = $before
}
