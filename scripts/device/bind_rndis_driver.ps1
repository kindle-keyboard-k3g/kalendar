<#
.SYNOPSIS
    Binds Microsoft's built-in signed Remote NDIS driver (rndiscmp.inf) to a Kindle USBNetwork gadget.

.DESCRIPTION
    Windows 10/11 binds Linux g_ether (USB\VID_0525&PID_A4A2, Class_02/SubClass_02/Prot_FF) to
    usbser.inf (Ports / COM port). This script uses official Win32 SetupAPI + newdev!DiInstallDevice
    to switch the device's setup class from Ports to Net and install Microsoft's built-in WHQL-signed
    C:\Windows\INF\rndiscmp.inf driver (rolls back class properties on failure).
    Logs output to outputs/bind_rndis_driver/<YYYY-MM-DD_HHMMSS>.log.

.PARAMETER HardwareMatch
    Regex matching the PnP InstanceId. Defaults to 'VID_0525&PID_A4A2'.

.PARAMETER DriverInfPath
    Full path to Microsoft's built-in rndiscmp.inf.

.PARAMETER ModelMatch
    Substring matching the localized driver description inside DriverInfPath. Defaults to 'NDIS'.

.EXAMPLE
    pwsh -File scripts/device/bind_rndis_driver.ps1
#>
[CmdletBinding()]
param(
    [string]$HardwareMatch = 'VID_0525&PID_A4A2',
    [string]$DriverInfPath = 'C:\Windows\INF\rndiscmp.inf',
    [string]$ModelMatch = 'NDIS'
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$OutDir = Join-Path $RepoRoot 'outputs\bind_rndis_driver'
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$LogPath = Join-Path $OutDir "$Timestamp.log"

function Write-Log([string]$Message) {
    $line = "[$(Get-Date -Format 'o')] $Message"
    Add-Content -LiteralPath $LogPath -Value $line -Encoding utf8
    Write-Host $line
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
)
if (-not $isAdmin) { throw 'Administrator privileges are required.' }
if (-not (Test-Path -LiteralPath $DriverInfPath)) { throw "INF not found: $DriverInfPath" }

$target = Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match $HardwareMatch } | Select-Object -First 1
if (-not $target) { throw "No present PnP device matching '$HardwareMatch'." }
Write-Log "Found device: $($target.InstanceId) (Class=$($target.Class), FriendlyName=$($target.FriendlyName))"

$cs = @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class RndisBinder {
    const uint SPDIT_CLASSDRIVER = 1;
    const uint DI_ENUMSINGLEINF = 0x00010000;
    const uint DI_FLAGSEX_ALLOWEXCLUDEDDRVS = 0x00000800;
    const uint SPDRP_CLASS = 0x00000007;
    const uint SPDRP_CLASSGUID = 0x00000008;
    const uint DIIDFLAG_INSTALLNULLDRIVER = 0x00000002;
    const string NET_CLASS_NAME = "Net";
    const string NET_CLASS_GUID = "{4d36e972-e325-11ce-bfc1-08002be10318}";

    [StructLayout(LayoutKind.Sequential)]
    public struct SP_DEVINFO_DATA {
        public uint cbSize;
        public Guid ClassGuid;
        public uint DevInst;
        public IntPtr Reserved;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct SP_DEVINSTALL_PARAMS_W {
        public uint cbSize;
        public uint Flags;
        public uint FlagsEx;
        public IntPtr hwndParent;
        public IntPtr InstallMsgHandler;
        public IntPtr InstallMsgHandlerContext;
        public IntPtr FileQueue;
        public IntPtr ClassInstallReserved;
        public uint Reserved;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string DriverPath;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct SP_DRVINFO_DATA_W {
        public uint cbSize;
        public uint DriverType;
        public IntPtr Reserved;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
        public string Description;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
        public string MfgName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
        public string ProviderName;
        public long DriverDate;
        public ulong DriverVersion;
    }

    [DllImport("setupapi.dll", SetLastError = true)]
    static extern IntPtr SetupDiCreateDeviceInfoList(IntPtr classGuid, IntPtr hwndParent);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetupDiOpenDeviceInfoW(IntPtr devInfoSet, string deviceInstanceId, IntPtr hwndParent, uint openFlags, ref SP_DEVINFO_DATA devInfoData);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetupDiGetDeviceRegistryPropertyW(IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, uint property, out uint regType, byte[] buffer, uint bufferSize, out uint requiredSize);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetupDiSetDeviceRegistryPropertyW(IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, uint property, byte[] buffer, uint bufferSize);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetupDiGetDeviceInstallParamsW(IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, ref SP_DEVINSTALL_PARAMS_W devInstallParams);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetupDiSetDeviceInstallParamsW(IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, ref SP_DEVINSTALL_PARAMS_W devInstallParams);

    [DllImport("setupapi.dll", SetLastError = true)]
    static extern bool SetupDiBuildDriverInfoList(IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, uint driverType);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetupDiEnumDriverInfoW(IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, uint driverType, uint memberIndex, ref SP_DRVINFO_DATA_W drvInfoData);

    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool SetupDiSetSelectedDriverW(IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, ref SP_DRVINFO_DATA_W drvInfoData);

    [DllImport("setupapi.dll", SetLastError = true)]
    static extern bool SetupDiDestroyDeviceInfoList(IntPtr devInfoSet);

    [DllImport("newdev.dll", SetLastError = true)]
    static extern bool DiInstallDevice(IntPtr hwndParent, IntPtr devInfoSet, ref SP_DEVINFO_DATA devInfoData, ref SP_DRVINFO_DATA_W drvInfoData, uint flags, out bool needReboot);

    static byte[] ToUnicodeZ(string s) {
        return Encoding.Unicode.GetBytes(s + "\0");
    }

    static byte[] ReadProp(IntPtr hSet, ref SP_DEVINFO_DATA dev, uint prop) {
        uint regType, needed;
        SetupDiGetDeviceRegistryPropertyW(hSet, ref dev, prop, out regType, null, 0, out needed);
        if (needed == 0) return null;
        byte[] buf = new byte[needed];
        if (!SetupDiGetDeviceRegistryPropertyW(hSet, ref dev, prop, out regType, buf, needed, out needed))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "ReadProp " + prop);
        return buf;
    }

    static void WriteProp(IntPtr hSet, ref SP_DEVINFO_DATA dev, uint prop, byte[] data) {
        if (!SetupDiSetDeviceRegistryPropertyW(hSet, ref dev, prop, data, (uint)data.Length))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "WriteProp " + prop);
    }

    static void InstallFromNetClass(string instanceId, string infPath, string modelMatch) {
        IntPtr hSet = SetupDiCreateDeviceInfoList(IntPtr.Zero, IntPtr.Zero);
        if (hSet == new IntPtr(-1)) throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiCreateDeviceInfoList");
        try {
            var dev = new SP_DEVINFO_DATA { cbSize = (uint)Marshal.SizeOf(typeof(SP_DEVINFO_DATA)) };
            if (!SetupDiOpenDeviceInfoW(hSet, instanceId, IntPtr.Zero, 0, ref dev))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiOpenDeviceInfoW");

            var parms = new SP_DEVINSTALL_PARAMS_W { cbSize = (uint)Marshal.SizeOf(typeof(SP_DEVINSTALL_PARAMS_W)) };
            if (!SetupDiGetDeviceInstallParamsW(hSet, ref dev, ref parms))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiGetDeviceInstallParamsW");

            parms.Flags |= DI_ENUMSINGLEINF;
            parms.FlagsEx |= DI_FLAGSEX_ALLOWEXCLUDEDDRVS;
            parms.DriverPath = infPath;
            if (!SetupDiSetDeviceInstallParamsW(hSet, ref dev, ref parms))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiSetDeviceInstallParamsW");

            if (!SetupDiBuildDriverInfoList(hSet, ref dev, SPDIT_CLASSDRIVER))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiBuildDriverInfoList");

            SP_DRVINFO_DATA_W selected = new SP_DRVINFO_DATA_W();
            bool found = false;
            string seen = "";
            for (uint i = 0; ; i++) {
                var drv = new SP_DRVINFO_DATA_W { cbSize = (uint)Marshal.SizeOf(typeof(SP_DRVINFO_DATA_W)) };
                if (!SetupDiEnumDriverInfoW(hSet, ref dev, SPDIT_CLASSDRIVER, i, ref drv)) break;
                seen += "[" + drv.ProviderName + "/" + drv.Description + "] ";
                if (drv.Description.IndexOf(modelMatch, StringComparison.OrdinalIgnoreCase) >= 0) {
                    selected = drv;
                    found = true;
                    break;
                }
            }
            if (!found) throw new InvalidOperationException("Driver not found in INF. Seen: " + seen);

            if (!SetupDiSetSelectedDriverW(hSet, ref dev, ref selected))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiSetSelectedDriverW");

            bool needReboot = false;
            if (!DiInstallDevice(IntPtr.Zero, hSet, ref dev, ref selected, 0, out needReboot))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "DiInstallDevice");
        } finally {
            SetupDiDestroyDeviceInfoList(hSet);
        }
    }

    public static string Bind(string instanceId, string infPath, string modelMatch) {
        byte[] oldClass = null;
        byte[] oldGuid = null;
        IntPtr hSet = SetupDiCreateDeviceInfoList(IntPtr.Zero, IntPtr.Zero);
        if (hSet == new IntPtr(-1)) throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiCreateDeviceInfoList");
        try {
            var dev = new SP_DEVINFO_DATA { cbSize = (uint)Marshal.SizeOf(typeof(SP_DEVINFO_DATA)) };
            if (!SetupDiOpenDeviceInfoW(hSet, instanceId, IntPtr.Zero, 0, ref dev))
                throw new Win32Exception(Marshal.GetLastWin32Error(), "SetupDiOpenDeviceInfoW");

            oldGuid = ReadProp(hSet, ref dev, SPDRP_CLASSGUID);
            // SPDRP_CLASS is read-only / derived on Windows 10+; write SPDRP_CLASSGUID first.
            WriteProp(hSet, ref dev, SPDRP_CLASSGUID, ToUnicodeZ(NET_CLASS_GUID));
        } finally {
            SetupDiDestroyDeviceInfoList(hSet);
        }

        try {
            InstallFromNetClass(instanceId, infPath, modelMatch);
            return "OK bound " + instanceId + " to " + infPath + " (Net class)";
        } catch {
            // Roll back original setup class properties on failure.
            IntPtr hRb = SetupDiCreateDeviceInfoList(IntPtr.Zero, IntPtr.Zero);
            if (hRb != new IntPtr(-1)) {
                try {
                    var dev = new SP_DEVINFO_DATA { cbSize = (uint)Marshal.SizeOf(typeof(SP_DEVINFO_DATA)) };
                    if (SetupDiOpenDeviceInfoW(hRb, instanceId, IntPtr.Zero, 0, ref dev)) {
                        if (oldClass != null) WriteProp(hRb, ref dev, SPDRP_CLASS, oldClass);
                        if (oldGuid != null) WriteProp(hRb, ref dev, SPDRP_CLASSGUID, oldGuid);
                    }
                } finally {
                    SetupDiDestroyDeviceInfoList(hRb);
                }
            }
            throw;
        }
    }
}
'@

Add-Type -TypeDefinition $cs -ErrorAction Stop
$result = [RndisBinder]::Bind($target.InstanceId, $DriverInfPath, $ModelMatch)
Write-Log $result

Start-Sleep -Seconds 3
$after = Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match $HardwareMatch } | Select-Object -First 1
Write-Log "After bind: Class=$($after.Class), Status=$($after.Status), FriendlyName=$($after.FriendlyName)"
Get-NetAdapter | Where-Object { $_.InterfaceDescription -match 'NDIS|RNDIS|Kindle' } | Format-Table -AutoSize
Write-Host "Output log: $LogPath"
