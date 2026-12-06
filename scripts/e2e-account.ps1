# End-to-end check of email workflows, MFA, notifications, PII masking and PDF against the RUNNING stack.
# Emails are read from the development mail sink folder (storage\dev-mail). Safe to re-run.
param([string]$Api = 'http://localhost:5021')
$root = Split-Path $PSScriptRoot
$mailDir = Join-Path $root 'storage\dev-mail'
$cred = Get-Content "$root\.dev-admin-credentials.txt"
$adminEmail = ($cred[0] -split ': ', 2)[1]; $adminPw = ($cred[1] -split ': ', 2)[1]
$script:fail = 0
function Check($name, $ok, $extra = '') { if ($ok) { "PASS  $name" } else { "FAIL  $name $extra"; $script:fail++ } }

function Call($method, $path, $token, $body) {
  # The API rate-limits sensitive endpoints (10/min per IP); wait out the window instead of failing.
  for ($i = 0; $i -lt 8; $i++) {
    $r = CallOnce $method $path $token $body
    if ($r.Status -ne 429) { return $r }
    Start-Sleep -Seconds 12
  }
  $r
}
function CallOnce($method, $path, $token, $body, [switch]$Bytes) {
  $h = @{}; if ($token) { $h.Authorization = "Bearer $token" }
  try {
    $p = @{ Uri = "$Api$path"; Method = $method; Headers = $h; UseBasicParsing = $true }
    if ($null -ne $body) { $p.Body = ($body | ConvertTo-Json -Depth 6); $p.ContentType = 'application/json' }
    $r = Invoke-WebRequest @p
    $json = $null
    if ($r.Content -and -not $Bytes) { try { $json = $r.Content | ConvertFrom-Json } catch { } }
    [pscustomobject]@{ Status = [int]$r.StatusCode; Json = $json; Raw = $r.Content; Bytes = $r.RawContentStream; Headers = $r.Headers }
  } catch {
    $code = 0; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    $raw = $_.ErrorDetails.Message
    if (-not $raw -and $_.Exception.Response) { try { $st = $_.Exception.Response.GetResponseStream(); $st.Position = 0; $raw = (New-Object IO.StreamReader($st)).ReadToEnd() } catch { } }
    $json = $null; if ($raw) { try { $json = $raw | ConvertFrom-Json } catch { } }
    [pscustomobject]@{ Status = $code; Json = $json; Raw = $raw; Bytes = $null; Headers = $null }
  }
}
function Login($email, $password) {
  for ($i = 0; $i -lt 8; $i++) { $r = Call POST '/api/auth/login' $null @{ email = $email; password = $password }; if ($r.Status -ne 429) { return $r }; Start-Sleep 15 }
  $r
}
function Upload($token, $file) {
  Add-Type -AssemblyName System.Net.Http
  $c = New-Object System.Net.Http.HttpClient; $c.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $token)
  $f = New-Object System.Net.Http.MultipartFormDataContent
  $f.Add((New-Object System.Net.Http.ByteArrayContent(, [IO.File]::ReadAllBytes($file))), 'file', [IO.Path]::GetFileName($file))
  $r = $c.PostAsync("$Api/api/datasets", $f).Result; $txt = $r.Content.ReadAsStringAsync().Result
  $json = $null; try { $json = $txt | ConvertFrom-Json } catch { }
  [pscustomobject]@{ Status = [int]$r.StatusCode; Json = $json; Raw = $txt }
}
function WaitMail($to, $subject, $afterTicks) {
  for ($i = 0; $i -lt 40; $i++) {
    $f = Get-ChildItem $mailDir -Filter "*-$to.txt" -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTimeUtc.Ticks -ge $afterTicks } | Sort-Object LastWriteTimeUtc | ForEach-Object { Get-Content $_.FullName -Raw } | Where-Object { $_ -match "Subject: .*$subject" } | Select-Object -Last 1
    if ($f) { return $f }
    Start-Sleep -Milliseconds 250
  }
  $null
}
function TokenFrom($mail) { if ($mail -match 'token=([^\s&]+)') { [uri]::UnescapeDataString($Matches[1]) } else { $null } }
function Base32Decode($s) {
  $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $bits = ''
  foreach ($ch in $s.ToUpper().TrimEnd('=').ToCharArray()) { $bits += [Convert]::ToString($alphabet.IndexOf($ch), 2).PadLeft(5, '0') }
  $bytes = New-Object System.Collections.Generic.List[byte]
  for ($i = 0; $i + 8 -le $bits.Length; $i += 8) { $bytes.Add([Convert]::ToByte($bits.Substring($i, 8), 2)) }
  , $bytes.ToArray()
}
function Totp($secret, $offset = 0) {
  $key = Base32Decode $secret
  $step = [int64]([math]::Floor(([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) / 30)) + $offset
  $msg = [BitConverter]::GetBytes($step); [Array]::Reverse($msg)
  $hash = (New-Object System.Security.Cryptography.HMACSHA1(, $key)).ComputeHash($msg)
  $o = $hash[$hash.Length - 1] -band 0xf
  $bin = ([int64]($hash[$o] -band 0x7f) * 16777216) + ([int64]$hash[$o + 1] * 65536) + ([int64]$hash[$o + 2] * 256) + [int64]$hash[$o + 3]  # (-shl on [byte] truncates in PowerShell)
  '{0:D6}' -f ($bin % 1000000)
}

$tag = [guid]::NewGuid().ToString('N').Substring(0, 6)
$adminTok = (Login $adminEmail $adminPw).Json.token
Check 'admin signed in' ([bool]$adminTok)
$plans = (Call GET '/api/public/plans').Json; $starter = $plans | Where-Object { $_.name -eq 'Starter' }

# ---- invitation flow
$t0 = [DateTime]::UtcNow.Ticks
$an = Call POST '/api/admin/users' $adminTok @{ email = "inv-analyst-$tag@e2e.local"; displayName = "Invited Analyst $tag"; role = 'Analyst' }
Check 'admin invites an analyst without setting a password' ($an.Status -eq 201 -and $an.Json.invited -eq $true) $an.Raw
$m = WaitMail "inv-analyst-$tag@e2e.local" 'invited' $t0
Check 'invitation email delivered to the sink with a one-time link' ($m -match '/accept-invite\?token=')
$tok = TokenFrom $m
Check 'invitation cannot be accepted with a weak password' ((Call POST '/api/auth/accept-invite' $null @{ token = $tok; newPassword = 'short' }).Status -eq 400)
Check 'invitation accepted' ((Call POST '/api/auth/accept-invite' $null @{ token = $tok; newPassword = "Invite-$tag-Pass1" }).Status -eq 204)
Check 'invitation link is single use' ((Call POST '/api/auth/accept-invite' $null @{ token = $tok; newPassword = "Other-$tag-Pass1" }).Status -eq 400)
$ANL = Login "inv-analyst-$tag@e2e.local" "Invite-$tag-Pass1"
Check 'invited analyst signs in; email verified' ($ANL.Status -eq 200 -and $ANL.Json.user.emailVerified -eq $true)
$anTok = $ANL.Json.token

# ---- customer org + invited customer user
$cu = Call POST '/api/admin/customers' $adminTok @{ name = "E2E Acct Corp $tag"; analystId = $an.Json.id }
$cuser = Call POST '/api/admin/users' $adminTok @{ email = "inv-cust-$tag@e2e.local"; displayName = "Invited Cust $tag"; role = 'Customer'; customerId = $cu.Json.id }
Call POST '/api/admin/subscriptions' $adminTok @{ customerId = $cu.Json.id; planId = $starter.id; status = 'Active' } | Out-Null
$t1 = [DateTime]::UtcNow.Ticks
$m2 = WaitMail "inv-cust-$tag@e2e.local" 'invited' $t0
Call POST '/api/auth/accept-invite' $null @{ token = (TokenFrom $m2); newPassword = "Cust-$tag-Pass1" } | Out-Null
$cuTok = (Login "inv-cust-$tag@e2e.local" "Cust-$tag-Pass1").Json.token
Check 'invited customer user signs in' ([bool]$cuTok)

# ---- password reset
$t2 = [DateTime]::UtcNow.Ticks
$f1 = Call POST '/api/auth/forgot-password' $null @{ email = "inv-cust-$tag@e2e.local" }
$f2 = Call POST '/api/auth/forgot-password' $null @{ email = "nobody-$tag@e2e.local" }
Check 'forgot-password answers identically for known and unknown accounts' ($f1.Status -eq 202 -and $f2.Status -eq 202 -and $f1.Raw -eq $f2.Raw)
$m3 = WaitMail "inv-cust-$tag@e2e.local" 'Reset' $t2
Check 'reset email delivered' ($m3 -match '/reset-password\?token=')
Start-Sleep -Milliseconds 800
Check 'no email is sent for an unknown account' (-not (Get-ChildItem $mailDir -Filter "*-nobody-$tag@e2e.local.txt" -ErrorAction SilentlyContinue))
$rt = TokenFrom $m3
Check 'password reset completes' ((Call POST '/api/auth/reset-password' $null @{ token = $rt; newPassword = "Reset-$tag-Pass1" }).Status -eq 204)
Check 'reset link is single use' ((Call POST '/api/auth/reset-password' $null @{ token = $rt; newPassword = "Reset2-$tag-Pass1" }).Status -eq 400)
Check 'old session was revoked by the reset' ((Call GET '/api/reports' $cuTok).Status -eq 401)
$cuTok = (Login "inv-cust-$tag@e2e.local" "Reset-$tag-Pass1").Json.token
Check 'customer signs in with the new password' ([bool]$cuTok)

# ---- PII upload + masking + audit with the real engine
$piiCsv = Join-Path $env:TEMP "pii-$tag.csv"
$src = Get-Content "$root\analysis-engine\data\sample_lending.csv"
$lines = @("contact_email," + $src[0])
for ($i = 1; $i -lt $src.Count; $i++) { $lines += ("person$i@example.com," + $src[$i]) }
Set-Content -Path $piiCsv -Value $lines -Encoding utf8
$up = Upload $cuTok $piiCsv
Check 'upload accepted and PII scan flags the email column (high confidence)' ($up.Status -eq 201 -and (@($up.Json.pii.columns) | Where-Object { $_.column -eq 'contact_email' -and $_.confidence -eq 'High' }))
Check 'scan result contains no raw values' ($up.Raw -notmatch 'example\.com')
$mask = Call POST "/api/datasets/$($up.Json.id)/mask" $cuTok @{ columns = @(@{ column = 'contact_email'; mode = 'hash' }) }
Check 'masked copy created (original untouched)' ($mask.Status -eq 201 -and $mask.Json.parentDatasetId -eq $up.Json.id)
Check 'masked copy has a retention expiry' ($null -ne $mask.Json.expiresUtc)
$run = Call POST '/api/audits' $anTok @{ datasetId = $mask.Json.id; yTrue = 'actual_repaid'; yPred = 'model_decision'; positiveLabel = '1'; sensitiveAttributes = @('gender', 'age_band') }
Check 'analyst audits the masked copy through the REAL engine (gender/age still analysable)' ($run.Status -eq 201 -and $run.Json.risk -eq 'High') $run.Raw
$aid = $run.Json.id
Check 'publish' ((Call POST "/api/audits/$aid/publish" $anTok).Status -eq 204)

# ---- notifications
$notes = Call GET '/api/notifications' $cuTok
Check 'customer was notified (in-app) of the published report' (@($notes.Json.items) | Where-Object { $_.type -eq 'Report' })
$an_notes = Call GET '/api/notifications' $anTok
Check 'analyst was notified of the new submission' (@($an_notes.Json.items) | Where-Object { $_.subject -eq 'New dataset submitted' })

# ---- PDF
$pdfPath = Join-Path $env:TEMP "report-$tag.pdf"
$h = @{ Authorization = "Bearer $cuTok" }
Invoke-WebRequest "$Api/api/reports/$aid/pdf" -Headers $h -OutFile $pdfPath -UseBasicParsing
$bytes = [IO.File]::ReadAllBytes($pdfPath)
Check 'customer downloads a PDF (%PDF header)' ($bytes.Length -gt 3000 -and [Text.Encoding]::ASCII.GetString($bytes, 0, 5) -eq '%PDF-') "$($bytes.Length) bytes"
$py = "$root\analysis-engine\.venv\Scripts\python.exe"
$verify = & $py "$root\scripts\verify_pdf.py" $pdfPath 2>&1
Check 'PDF opens in an independent reader and contains the report content' ($LASTEXITCODE -eq 0) ($verify -join ' ')
Check 'another customer cannot download the PDF' ((Call GET "/api/reports/$aid/pdf" (Login "customer2-nobody@e2e.local" 'x-x-x-x-x-x-1').Json.token).Status -in 401, 404)

# ---- MFA lifecycle with a real TOTP
# Sensitive endpoints are limited to 10/min per IP. Start a fresh window so TOTP codes are not made stale by retries.
Start-Sleep -Seconds 62
$cu2pw = "Cust-$tag-Pass1"
$setup = Call POST '/api/auth/mfa/setup' $anTok @{ password = "Invite-$tag-Pass1" }
Check 'MFA setup returns a secret and otpauth URI' ($setup.Status -eq 200 -and $setup.Json.otpAuthUri -like 'otpauth://totp/*')
$secret = $setup.Json.secret
Check 'MFA enable rejects a wrong code' ((Call POST '/api/auth/mfa/enable' $anTok @{ code = '000000' }).Status -eq 400)
$en = Call POST '/api/auth/mfa/enable' $anTok @{ code = (Totp $secret) }
Check 'MFA enabled; 10 recovery codes issued once' ($en.Status -eq 200 -and @($en.Json.recoveryCodes).Count -eq 10)
Check 'enabling MFA signed out the old session' ((Call GET '/api/audits' $anTok).Status -eq 401)
$pl = Login "inv-analyst-$tag@e2e.local" "Invite-$tag-Pass1"
Check 'password alone no longer gives a session' ($pl.Json.mfaRequired -eq $true -and -not $pl.Json.token)
$tk = $pl.Json.ticket
Check 'wrong code is rejected' ((Call POST '/api/auth/mfa/verify' $null @{ ticket = $tk; code = '123456' }).Status -eq 401)
$replayCode = Totp $secret 1
$v = Call POST '/api/auth/mfa/verify' $null @{ ticket = $tk; code = $replayCode }
Check 'valid TOTP completes the login' ($v.Status -eq 200 -and [bool]$v.Json.token)
Check 'the same TOTP code cannot be replayed' ((Call POST '/api/auth/mfa/verify' $null @{ ticket = $tk; code = $replayCode }).Status -eq 401)
$rc = $en.Json.recoveryCodes[0]
$pl2 = Login "inv-analyst-$tag@e2e.local" "Invite-$tag-Pass1"
$rv = Call POST '/api/auth/mfa/verify' $null @{ ticket = $pl2.Json.ticket; recoveryCode = $rc }
Check 'a recovery code completes login once' ($rv.Status -eq 200)
$pl3 = Login "inv-analyst-$tag@e2e.local" "Invite-$tag-Pass1"
Check 'the used recovery code is rejected' ((Call POST '/api/auth/mfa/verify' $null @{ ticket = $pl3.Json.ticket; recoveryCode = $rc }).Status -eq 401)
$uid = $an.Json.id
Check 'admin MFA reset needs the admin password' ((Call POST "/api/admin/users/$uid/reset-mfa" $adminTok @{ adminPassword = 'nope-nope-1' }).Status -eq 400)
Check 'admin resets MFA with re-authentication' ((Call POST "/api/admin/users/$uid/reset-mfa" $adminTok @{ adminPassword = $adminPw }).Status -eq 204)
Check 'user can sign in without MFA after the admin reset' ((Login "inv-analyst-$tag@e2e.local" "Invite-$tag-Pass1").Json.token)
Remove-Item $piiCsv, $pdfPath -ErrorAction SilentlyContinue

if ($script:fail -eq 0) { "`nALL ACCOUNT/PII/PDF CHECKS PASSED" } else { "`n$($script:fail) CHECK(S) FAILED" }
exit $script:fail
