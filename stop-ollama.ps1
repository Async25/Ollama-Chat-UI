param([int]$Port)
$ErrorActionPreference='Stop'
# Only act on the current user's local serve process listening on this port.
$listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen)
$ids = @($listeners.OwningProcess | Sort-Object -Unique)
if ($ids.Count -ne 1) { throw "Unexpected listener" }
$server = Get-CimInstance Win32_Process -Filter "ProcessId = $($ids[0])"
$owner = Invoke-CimMethod -InputObject $server -MethodName GetOwnerSid
if ($server.Name -ne 'ollama.exe' -or $server.CommandLine -notmatch '\sserve(\s|$)' -or
    $owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) {
    throw "Listener is not an Ollama server owned by this user"
}
$parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($server.ParentProcessId)"
if ($parent -and $parent.Name -eq 'ollama app.exe' -and
    (Split-Path $parent.ExecutablePath) -eq (Split-Path $server.ExecutablePath) -and
    $parent.CreationDate -le $server.CreationDate) {
    Stop-Process -Id $parent.ProcessId -ErrorAction SilentlyContinue
}
$remaining = Get-CimInstance Win32_Process -Filter "ProcessId = $($server.ProcessId)"
if ($remaining -and $server.CreationDate -eq $remaining.CreationDate) {
    Stop-Process -Id $server.ProcessId
}
