$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
# Match Windows GPU counters with adapter names and memory sizes by DXGI LUID.
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class Adapters {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
 public struct Desc {
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Name;
  public uint Vendor, Device, SubSys, Revision;
  public UIntPtr Dedicated, SystemRam, Shared;
  public uint Low, High;
  public uint Flags;
  public string Key {get{return string.Format("luid_0x{0:X8}_0x{1:X8}",High,Low);}}
 }
 [DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(ref Guid guid, out IntPtr factory);
 [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Enum1(IntPtr self, uint index, out IntPtr adapter);
 [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Desc1(IntPtr self, out Desc desc);
 static Delegate Method(IntPtr ptr,int slot,Type t){
  return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(ptr),IntPtr.Size*slot),t);
 }
 public static List<Desc> List(){
  var result=new List<Desc>();
  var iid=new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
  IntPtr f,a;
  Marshal.ThrowExceptionForHR(CreateDXGIFactory1(ref iid,out f));
  try{
   var next=(Enum1)Method(f,12,typeof(Enum1));
   for(uint i=0;next(f,i,out a)==0;i++){
    try {
     Desc d;
     if(((Desc1)Method(a,10,typeof(Desc1)))(a,out d)==0 && (d.Flags & 2)==0)result.Add(d);
    } finally {Marshal.Release(a);}
   }
  }finally{Marshal.Release(f);}
  return result;
 }
}
"@
$list = @([Adapters]::List() | Sort-Object @{Expression={$_.Vendor -in 0x1002,0x10de,0x8086};Descending=$true}, @{Expression={$_.Dedicated.ToUInt64()};Descending=$true})
if (!$list.Count) { exit }
$live = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction SilentlyContinue | ForEach-Object {$_.Name -replace '_phys_.*$',''})
$gpu = $list | Where-Object {$_.Key -in $live} | Sort-Object @{Expression={$_.Vendor -in 0x1002,0x10de};Descending=$true},@{Expression={$_.Dedicated.ToUInt64()};Descending=$true} | Select-Object -First 1
if (!$gpu) {$gpu=$list[0]}
$pattern=$gpu.Key+'_phys_*'
$total=$gpu.Dedicated.ToUInt64()/1MB
$parentId=[int]$args[0]
while (Get-Process -Id $parentId -ErrorAction SilentlyContinue) {
  $memory = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction SilentlyContinue | Where-Object Name -like $pattern
  $engines = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction SilentlyContinue | Where-Object Name -like ('*_'+$pattern)
  $pct=$null
  if ($engines) {
    $busy=@{}
    foreach ($engine in $engines) {
      $id=$engine.Name -replace '^pid_\d+_',''
      $busy[$id]+=[int]$engine.UtilizationPercentage
    }
    $pct=[Math]::Min(100.0,($busy.Values | Measure-Object -Maximum).Maximum)
  }
  $shared=$total -lt 512
  $used=$null
  if($memory){
    $field=if($shared){'SharedUsage'}else{'DedicatedUsage'}
    $used=($memory | Measure-Object -Property $field -Sum).Sum/1MB
  }
  $capacity=if($shared){$gpu.Shared.ToUInt64()/1MB}else{$total}
  [Console]::WriteLine((@{name=$gpu.Name;used=$used;total=$capacity;pct=$pct;shared=$shared} | ConvertTo-Json -Compress))
  Start-Sleep -Milliseconds 1100
}


