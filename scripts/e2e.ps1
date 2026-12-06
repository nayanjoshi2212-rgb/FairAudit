# End-to-end check against the RUNNING stack (engine :8000, API :5021, real SQL Server).
# Safe to re-run: every run uses unique names.
param([string]$Api = 'http://localhost:5021')
$root = Split-Path $PSScriptRoot
$cred = Get-Content "$root\.dev-admin-credentials.txt"
$adminEmail = ($cred[0] -split ': ', 2)[1]
$adminPw = ($cred[1] -split ': ', 2)[1]
$script:fail = 0

function Check($name, $ok, $extra = '') {
  if ($ok) { "PASS  $name" } else { "FAIL  $name $extra"; $script:fail++ }
}

function Call($method, $path, $token, $body) {
  $h = @{}
  if ($token) { $h.Authorization = "Bearer $token" }
  try {
    $p = @{ Uri = "$Api$path"; Method = $method; Headers = $h; UseBasicParsing = $true }
    if ($body) { $p.Body = ($body | ConvertTo-Json -Depth 6); $p.ContentType = 'application/json' }
    $r = Invoke-WebRequest @p
    $json = $null
    if ($r.Content) { try { $json = $r.Content | ConvertFrom-Json } catch { } }
    [pscustomobject]@{ Status = [int]$r.StatusCode; Json = $json; Raw = $r.Content }
  } catch {
    $code = 0
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    $raw = $_.ErrorDetails.Message
    if (-not $raw -and $_.Exception.Response) {
      try {
        $stream = $_.Exception.Response.GetResponseStream()
        $stream.Position = 0
        $raw = (New-Object IO.StreamReader($stream)).ReadToEnd()
      } catch { }
    }
    $json = $null
    if ($raw) { try { $json = $raw | ConvertFrom-Json } catch { } }
    [pscustomobject]@{ Status = $code; Json = $json; Raw = $raw }
  }
}

function Upload($token, $file, $customerId) {
  Add-Type -AssemblyName System.Net.Http
  $c = New-Object System.Net.Http.HttpClient
  $c.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $token)
  $f = New-Object System.Net.Http.MultipartFormDataContent
  $bytes = [IO.File]::ReadAllBytes($file)
  $f.Add((New-Object System.Net.Http.ByteArrayContent(, $bytes)), 'file', [IO.Path]::GetFileName($file))
  if ($customerId) { $f.Add((New-Object System.Net.Http.StringContent($customerId)), 'customerId') }
  $r = $c.PostAsync("$Api/api/datasets", $f).Result
  $txt = $r.Content.ReadAsStringAsync().Result
  $json = $null
  try { $json = $txt | ConvertFrom-Json } catch { }
  [pscustomobject]@{ Status = [int]$r.StatusCode; Json = $json; Raw = $txt }
}

function Login($email, $password) {
  # The API rate-limits logins (10/min per IP); wait out the window instead of failing.
  for ($i = 0; $i -lt 6; $i++) {
    $r = Call POST '/api/auth/login' $null @{ email = $email; password = $password }
    if ($r.Status -ne 429) { return $r }
    Start-Sleep -Seconds 15
  }
  return $r
}

$tag = [guid]::NewGuid().ToString('N').Substring(0, 6)
$pw = "E2e-Pass-$tag-99"

$h = Call GET '/api/health'
Check 'health: api, database and engine all ok' ($h.Json.api -eq 'ok' -and $h.Json.database -eq 'ok' -and $h.Json.engine -eq 'ok') $h.Raw
$login = Login $adminEmail $adminPw
Check 'super admin login' ($login.Status -eq 200) $login.Raw
$adminTok = $login.Json.token
$plans = Call GET '/api/public/plans'
Check 'public pricing lists seeded plans' (@($plans.Json).Count -ge 3)
$starter = $plans.Json | Where-Object { $_.name -eq 'Starter' }

$an = Call POST '/api/admin/users' $adminTok @{ email = "analyst-$tag@e2e.local"; displayName = "E2E Analyst $tag"; role = 'Analyst'; password = $pw }
$cu = Call POST '/api/admin/customers' $adminTok @{ name = "E2E Customer $tag"; analystId = $an.Json.id }
$cuser = Call POST '/api/admin/users' $adminTok @{ email = "customer-$tag@e2e.local"; displayName = "E2E Cust $tag"; role = 'Customer'; password = $pw; customerId = $cu.Json.id }
$an2 = Call POST '/api/admin/users' $adminTok @{ email = "analyst2-$tag@e2e.local"; displayName = "E2E Analyst2 $tag"; role = 'Analyst'; password = $pw }
$cu2 = Call POST '/api/admin/customers' $adminTok @{ name = "E2E Customer2 $tag"; analystId = $an2.Json.id }
$cuser2 = Call POST '/api/admin/users' $adminTok @{ email = "customer2-$tag@e2e.local"; displayName = "E2E Cust2 $tag"; role = 'Customer'; password = $pw; customerId = $cu2.Json.id }
$created = @($an.Status, $cu.Status, $cuser.Status, $an2.Status, $cu2.Status, $cuser2.Status) | Where-Object { $_ -ne 201 }
Check 'admin created analysts, customers and customer users' (@($created).Count -eq 0)
$sub = Call POST '/api/admin/subscriptions' $adminTok @{ customerId = $cu.Json.id; planId = $starter.id; status = 'Active' }
$sub2 = Call POST '/api/admin/subscriptions' $adminTok @{ customerId = $cu2.Json.id; planId = $starter.id; status = 'Active' }
Check 'admin assigned the Starter plan to both customers' ($sub.Status -eq 201 -and $sub2.Status -eq 201)

$anTok = (Login "analyst-$tag@e2e.local" $pw).Json.token
$an2Tok = (Login "analyst2-$tag@e2e.local" $pw).Json.token
$cuTok = (Login "customer-$tag@e2e.local" $pw).Json.token
$cu2Tok = (Login "customer2-$tag@e2e.local" $pw).Json.token
Check 'all four accounts can log in' ($anTok -and $an2Tok -and $cuTok -and $cu2Tok)

$csv = "$root\analysis-engine\data\sample_lending.csv"
$up = Upload $cuTok $csv
Check 'customer uploads the sample CSV (1200 rows)' ($up.Status -eq 201 -and $up.Json.rowCount -eq 1200) "$($up.Status) $($up.Raw)"
$ds = $up.Json.id
Check 'non-CSV upload is rejected' ((Upload $cuTok "$root\scripts\e2e.ps1").Status -eq 400)
$sk = Call GET '/api/me/subscription' $cuTok
Check 'quota shows 1 used, 4 remaining' ($sk.Json.subscription.usedSubmissions -eq 1 -and $sk.Json.subscription.remainingSubmissions -eq 4)

$run = Call POST '/api/audits' $anTok @{ datasetId = $ds; yTrue = 'actual_repaid'; yPred = 'model_decision'; positiveLabel = '1'; sensitiveAttributes = @('gender', 'age_band') }
Check 'analyst runs the audit through the REAL python engine' ($run.Status -eq 201) $run.Raw
Check 'overall risk is High on the deliberately biased sample' ($run.Json.risk -eq 'High') "got $($run.Json.risk)"
$aid = $run.Json.id
$det = Call GET "/api/audits/$aid" $anTok
$dpd = $det.Json.metrics | Where-Object { $_.attribute -eq 'gender' -and $_.key -eq 'demographic_parity_difference' }
Check 'gender demographic parity difference persisted (~0.1249, Fail)' ([math]::Abs($dpd.value - 0.1249) -lt 0.001 -and $dpd.status -eq 'Fail') "$($dpd.value) $($dpd.status)"
$dir = $det.Json.metrics | Where-Object { $_.attribute -eq 'age_band' -and $_.key -eq 'disparate_impact_ratio' }
Check 'age_band disparate impact ratio persisted (~0.6642, Fail)' ([math]::Abs($dir.value - 0.6642) -lt 0.001 -and $dir.status -eq 'Fail') "$($dir.value) $($dir.status)"
Check 'recommendations and caveats generated' (@($det.Json.recommendations).Count -gt 0 -and @($det.Json.caveats).Count -gt 0)

Check 'unassigned analyst cannot see the audit (404)' ((Call GET "/api/audits/$aid" $an2Tok).Status -eq 404)
Check 'customer cannot see an unpublished report (404)' ((Call GET "/api/reports/$aid" $cuTok).Status -eq 404)
Check 'customer cannot run audits (403)' ((Call POST '/api/audits' $cuTok @{ datasetId = $ds; yPred = 'model_decision'; sensitiveAttributes = @('gender') }).Status -eq 403)
Check 'customer cannot reach the admin API (403)' ((Call GET '/api/admin/users' $cuTok).Status -eq 403)
Call PUT "/api/audits/$aid/notes" $anTok @{ notes = 'INTERNAL NOTE' } | Out-Null
Check 'publish succeeds' ((Call POST "/api/audits/$aid/publish" $anTok).Status -eq 204)
$rep = Call GET "/api/reports/$aid" $cuTok
Check 'customer sees the published report' ($rep.Status -eq 200 -and $rep.Json.risk -eq 'High')
Check 'customer report contains no analyst notes' ($rep.Raw -notmatch 'INTERNAL NOTE' -and $rep.Raw -notmatch 'analystNotes')
$csvr = Call GET "/api/reports/$aid/csv" $cuTok
Check 'customer downloads the CSV report' ($csvr.Status -eq 200 -and $csvr.Raw -match 'Demographic parity')
Check 'other customer cannot read the report (404)' ((Call GET "/api/reports/$aid" $cu2Tok).Status -eq 404)
Check 'other customer cannot download it (404)' ((Call GET "/api/reports/$aid/csv" $cu2Tok).Status -eq 404)

$bad = Call POST '/api/audits' $anTok @{ datasetId = $ds; yTrue = 'actual_repaid'; yPred = 'model_decision'; positiveLabel = 'approved'; sensitiveAttributes = @('gender') }
Check 'wrong positive label gives a clear engine validation error (422, stored as Failed)' ($bad.Status -eq 422 -and $bad.Raw -match 'Positive label') $bad.Raw
$nt = Call POST '/api/audits' $anTok @{ datasetId = $ds; yPred = 'model_decision'; positiveLabel = '1'; sensitiveAttributes = @('gender') }
$ntd = Call GET "/api/audits/$($nt.Json.id)" $anTok
$eo = $ntd.Json.metrics | Where-Object { $_.key -eq 'equal_opportunity_difference' }
Check 'no ground truth: Equal Opportunity is NotAvailable, never Pass' ($eo.status -eq 'NotAvailable' -and $null -eq $eo.value)

Call POST "/api/admin/subscriptions/$($sub.Json.id)/action" $adminTok @{ action = 'suspend' } | Out-Null
$blocked = Upload $cuTok $csv
Check 'suspended subscription blocks uploads (403 subscription_inactive)' ($blocked.Status -eq 403 -and $blocked.Json.code -eq 'subscription_inactive')
Check 'published report is still readable while suspended' ((Call GET "/api/reports/$aid" $cuTok).Status -eq 200)
Call POST "/api/admin/subscriptions/$($sub.Json.id)/action" $adminTok @{ action = 'renew'; days = 30 } | Out-Null
Check 'renewal restores uploads' ((Upload $cuTok $csv).Status -eq 201)
$logs = Call GET '/api/admin/audit-logs?pageSize=200' $adminTok
$pub = @($logs.Json.items | Where-Object { $_.action -eq 'ReportPublished' }).Count
$sus = @($logs.Json.items | Where-Object { $_.action -eq 'SubscriptionSuspend' }).Count
Check 'audit log recorded publish and subscription actions' ($pub -ge 1 -and $sus -ge 1)

if ($script:fail -eq 0) { "`nALL CHECKS PASSED" } else { "`n$($script:fail) CHECK(S) FAILED" }
exit $script:fail
