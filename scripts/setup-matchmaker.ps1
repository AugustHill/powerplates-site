# Power Plates Matchmaker setup. Asks for three things, saves them in the
# website's private settings on Netlify, then restarts the site.
# Nothing you type is saved in a file. Run it again any time to change them.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$site = 'e202c609-667a-4e1c-a0cb-92096948cd91'
$page = 'https://tampapowerplates.com/match'

function Read-Passcode([string]$question, [bool]$optional) {
    while ($true) {
        $value = (([string](Read-Host $question)) -replace '\s+', ' ').Trim()
        if ($optional -and -not $value) { return '' }
        if ($value.Contains('"')) { Write-Host 'Leave out quotation marks.' -ForegroundColor Yellow; continue }
        if ($value.Length -ge 10) { return $value }
        Write-Host 'Make it at least 10 characters. Three words with spaces works well.' -ForegroundColor Yellow
    }
}

function Save-Setting([string]$name, [string]$value) {
    netlify env:set $name $value --context production --site $site --force | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Netlify did not save $name." }
    Write-Host "Saved $name"
}

Write-Host ''
Write-Host 'Power Plates Matchmaker setup'
Write-Host ''

$mine = Read-Passcode '1. Make up a passcode for yourself' $false
while ($true) {
    $brooke = Read-Passcode '2. Make up a different passcode for Brooke (or just press Enter to skip)' $true
    if (-not $brooke -or $brooke -ne $mine) { break }
    Write-Host 'It needs to be different from yours.' -ForegroundColor Yellow
}

while ($true) {
    $key = ([string](Read-Host '3. Paste your Follow Up Boss API key (in Follow Up Boss: Admin, then API)')).Trim()
    if (-not $key) { continue }
    try {
        $auth = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${key}:"))
        Invoke-RestMethod -Uri 'https://api.followupboss.com/v1/identity' -Headers @{ Authorization = "Basic $auth" } | Out-Null
        Write-Host 'Follow Up Boss accepted the key.'
        break
    }
    catch {
        Write-Host 'Follow Up Boss did not accept that key. Try copying it again.' -ForegroundColor Yellow
    }
}

Write-Host ''
Save-Setting 'MATCH_PASSCODE_DERRICK' $mine
if ($brooke) { Save-Setting 'MATCH_PASSCODE_BROOKE' $brooke }
Save-Setting 'FOLLOWUPBOSS_API_KEY' $key

Write-Host ''
Write-Host 'Restarting the website. This takes a minute or two.'
netlify deploy --trigger --site $site | Out-Null

$ready = $false
for ($i = 0; $i -lt 48 -and -not $ready; $i++) {
    Start-Sleep -Seconds 5
    try { $ready = (Invoke-RestMethod -Uri 'https://tampapowerplates.com/api/match/status').ready } catch { }
}

Write-Host ''
if ($ready) {
    Write-Host "All set. On your phone, go to $page and type your passcode." -ForegroundColor Green
}
else {
    Write-Host "Your settings are saved, but the site has not come back yet. Try $page in a few minutes." -ForegroundColor Yellow
}
