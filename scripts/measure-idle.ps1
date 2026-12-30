param([int]$Warmup = 20, [string]$Executable = "$PSScriptRoot/../target/release/branchline.exe")
$ErrorActionPreference = 'Stop'
$process = Start-Process -FilePath (Resolve-Path $Executable).Path -WindowStyle Hidden -PassThru
function Measure-BranchlineTree {
    $all = Get-CimInstance Win32_Process -Filter "Name='branchline.exe' OR Name='msedgewebview2.exe' OR Name='git.exe'"
    $ids = @($process.Id)
    do {
        $previous = $ids.Count
        $ids += @($all | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | Select-Object -ExpandProperty ProcessId)
    } while ($previous -lt $ids.Count)
    $tree = @($all | Where-Object { $_.ProcessId -in $ids })
    if (!$tree.Count) { throw 'No running application' }
    [pscustomobject]@{
        Processes = $tree.Count
        WorkingSetMiB = [Math]::Round(($tree | Measure-Object WorkingSetSize -Sum).Sum / 1MB, 1)
        PrivateMiB = [Math]::Round(($tree | Measure-Object PrivatePageCount -Sum).Sum / 1MB, 1)
        CpuSeconds = (($tree | Measure-Object UserModeTime -Sum).Sum + ($tree | Measure-Object KernelModeTime -Sum).Sum) / 10000000
        ReadBytes = ($tree | Measure-Object ReadTransferCount -Sum).Sum
        WriteBytes = ($tree | Measure-Object WriteTransferCount -Sum).Sum
    }
}
try {
    Start-Sleep -Seconds $Warmup
    Measure-BranchlineTree
    Start-Sleep -Seconds 10
    Measure-BranchlineTree
} finally {
    if (!$process.HasExited) {
        [void]$process.CloseMainWindow()
        if (!$process.WaitForExit(3000)) { $process.Kill() }
    }
}
