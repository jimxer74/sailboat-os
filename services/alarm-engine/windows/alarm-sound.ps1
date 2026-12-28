# Sound helper for the alarm engine. Reads one command per line and answers each with one JSON line.
# load <name> <base64 wav> | probe | play <name>
# It ends when its input closes, so it cannot outlive the alarm engine. It never changes the volume or mute.
$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator { }

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevice {
  [PreserveSig] int Activate(ref Guid iid, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object result);
}
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IEndpointVolume {
  [PreserveSig] int RegisterControlChangeNotify(IntPtr n);
  [PreserveSig] int UnregisterControlChangeNotify(IntPtr n);
  [PreserveSig] int GetChannelCount(out uint n);
  [PreserveSig] int SetMasterVolumeLevel(float v, IntPtr c);
  [PreserveSig] int SetMasterVolumeLevelScalar(float v, IntPtr c);
  [PreserveSig] int GetMasterVolumeLevel(out float v);
  [PreserveSig] int GetMasterVolumeLevelScalar(out float v);
  [PreserveSig] int SetChannelVolumeLevel(uint n, float v, IntPtr c);
  [PreserveSig] int SetChannelVolumeLevelScalar(uint n, float v, IntPtr c);
  [PreserveSig] int GetChannelVolumeLevel(uint n, out float v);
  [PreserveSig] int GetChannelVolumeLevelScalar(uint n, out float v);
  [PreserveSig] int SetMute(bool m, IntPtr c);
  [PreserveSig] int GetMute(out bool m);
}
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMeter {
  [PreserveSig] int GetPeakValue(out float peak);
}

public class Output { public float Volume = -1; public bool? Muted; public float Peak = -1; public string Error; }

public static class AlarmSound {
  [DllImport("winmm.dll")] static extern bool PlaySound(byte[] wav, IntPtr module, uint flags);
  const uint MemoryNoDefault = 0x4 | 0x2;

  static T Get<T>(IDevice device) where T : class {
    Guid iid = typeof(T).GUID;
    object found;
    return device.Activate(ref iid, 23, IntPtr.Zero, out found) == 0 ? found as T : null;
  }
  static IDevice Device() {
    IDevice device;
    var list = (IDeviceEnumerator)(object)new DeviceEnumerator();
    return list.GetDefaultAudioEndpoint(0, 0, out device) == 0 ? device : null;
  }
  static Output Read(IDevice device) {
    var result = new Output();
    if (device == null) { result.Error = "No sound output was found on this computer."; return result; }
    var volume = Get<IEndpointVolume>(device);
    float level; bool muted;
    // An unreadable level is reported as unknown. It is no reason to keep an alarm silent.
    if (volume != null && volume.GetMasterVolumeLevelScalar(out level) == 0) result.Volume = level;
    if (volume != null && volume.GetMute(out muted) == 0) result.Muted = muted;
    return result;
  }
  public static Output Probe() { return Read(Device()); }
  public static Output Play(byte[] wav) {
    var device = Device();
    var result = Read(device);
    if (result.Error != null) return result;
    var meter = Get<IMeter>(device);
    bool played = false;
    var thread = new Thread(delegate() { played = PlaySound(wav, IntPtr.Zero, MemoryNoDefault); });
    thread.IsBackground = true;
    thread.Start();
    while (!thread.Join(20)) {
      float peak;
      if (meter != null && meter.GetPeakValue(out peak) == 0) result.Peak = Math.Max(result.Peak, peak);
    }
    if (!played) result.Error = "Windows could not play the alarm tone.";
    return result;
  }
}
'@

$tones = @{}
function Send-Reply($reply) {
  [Console]::Out.WriteLine((ConvertTo-Json $reply -Compress))
  [Console]::Out.Flush()
}
function Send-Output($output) {
  if ($output.Error) { Send-Reply @{ ok = $false; detail = $output.Error }; return }
  $peak = $null
  if ($output.Peak -ge 0) { $peak = [Math]::Min(1, $output.Peak) }
  $volume = $null
  if ($output.Volume -ge 0) { $volume = $output.Volume }
  Send-Reply @{ ok = $true; volume = $volume; muted = $output.Muted; peak = $peak }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $part = $line.Split(" ")
    switch ($part[0]) {
      "load" { $tones[$part[1]] = [Convert]::FromBase64String($part[2]); Send-Reply @{ ok = $true } }
      "probe" { Send-Output ([AlarmSound]::Probe()) }
      "play" {
        if (-not $tones.ContainsKey($part[1])) { throw "Unknown tone." }
        Send-Output ([AlarmSound]::Play($tones[$part[1]]))
      }
      default { throw "Unknown command." }
    }
  } catch {
    Send-Reply @{ ok = $false; detail = "Sound helper: " + $_.Exception.Message }
  }
}
