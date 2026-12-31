# Package-aware Windows entry shared by both startup modes.
# Get-AppxPackage locates the real image; starting that image directly loses MSIX identity.
function Resolve-RgbyDesktopEntry([string]$ClientPath) {
  $family='OpenAI.Codex_2p2nqsd0c76g0'
  $apps=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Microsoft\WindowsApps'
  $name='chatgpt-desktop.exe'
  if(!('RgbyStore.AppLink' -as [type])){
    Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
namespace RgbyStore {
  public static class AppLink {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sa, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool DeviceIoControl(SafeFileHandle handle, uint op, IntPtr input, int len, byte[] output, int capacity, out int used, IntPtr overlap);
    // Read the reparse point itself, never execute or follow an arbitrary per-user file.
    public static bool Matches(string path, string family, string image) {
      using(var h=CreateFile(path,0,7,IntPtr.Zero,3,0x00200000,IntPtr.Zero)){
        if(h.IsInvalid)return false;
        byte[] bytes=new byte[16384]; int n;
        if(!DeviceIoControl(h,0x900A8,IntPtr.Zero,0,bytes,bytes.Length,out n,IntPtr.Zero)
            || n<16 || BitConverter.ToUInt32(bytes,0)!=0x8000001B || n!=8+BitConverter.ToUInt16(bytes,4)) return false;
        var value=Encoding.Unicode.GetString(bytes,12,n-12).Split('\0');
        return value.Length>=3 && value[0]==family && value[1]==family+"!App"
          && String.Equals(value[2],image,StringComparison.OrdinalIgnoreCase);
      }
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern int GetPackageFullName(IntPtr process, ref int size, StringBuilder name);
    public static string PackageFor(IntPtr process){
      int size=512; var name=new StringBuilder(size);
      int rc=GetPackageFullName(process,ref size,name);
      return rc==0 ? name.ToString() : "unavailable:" + rc;
    }
  }
}
'@
  }
  foreach($path in @((Join-Path $apps "$family\$name"),(Join-Path $apps $name))){
    if([RgbyStore.AppLink]::Matches($path,$family,$ClientPath)){return $path}
  }
  throw 'No verified Windows execution alias for the registered ChatGPT image'
}
