# COM local server for dsh-notify's Windows local notifications.
#
# The toast XML asks for a background activation. Windows hands that
# activation to the COM server registered as the toast AUMID's
# CustomActivator, which is this script (registered under its CLSID by
# windows.js). The server implements INotificationActivationCallback, the
# interface the toast platform calls, and writes each invoked argument into
# the actions directory the Host polls. It does not start any other program.
#
# The registry command has no -WatchPid: DcomLaunch starts that copy on
# demand and it exits after its idle window. The Host-warmed copy receives
# -WatchPid <host pid> so it also exits when the Host quits or crashes.
#
# Pure ASCII on purpose: Windows PowerShell 5.1 decodes a BOM-less script with
# the ANSI code page.

$ErrorActionPreference = "Stop"

$actionDir = ""
$watchPid = 0
for ($i = 0; $i -lt $args.Length - 1; $i++) {
    if ($args[$i] -eq "-ActionDir") { $actionDir = $args[$i + 1] }
    if ($args[$i] -eq "-WatchPid") { [int]::TryParse($args[$i + 1], [ref]$watchPid) | Out-Null }
}
if ($actionDir -eq "") { exit 2 }

$CLSID = "7B6E4D3A-2C5F-4E8A-9D1B-6A0C3F2E8D74"
$ACTIVE_MINUTES = 10

$source = @'
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace DshNotifyLocal
{
    [ComImport]
    [Guid("00000001-0000-0000-C000-000000000046")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IClassFactory
    {
        [PreserveSig]
        int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr obj);
        [PreserveSig]
        int LockServer(bool lockIt);
    }

    [ComVisible(true)]
    [Guid("53E31837-6600-4A81-9395-75CFFE746F94")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface INotificationActivationCallback
    {
        void Activate(
            [MarshalAs(UnmanagedType.LPWStr)] string appUserModelId,
            [MarshalAs(UnmanagedType.LPWStr)] string invokedArgs,
            IntPtr data,
            uint count);
    }

    public static class Inbox
    {
        public static string ActionDir = "";

        public static void Record(string invokedArgs)
        {
            string dir = ActionDir;
            if (dir == null || dir.Length == 0) return;
            string text = invokedArgs == null ? "" : invokedArgs.Trim();
            if (text.Length == 0 || text.Length > 2048) return;
            if (!text.StartsWith("dsh-notify-local://", StringComparison.OrdinalIgnoreCase)) {
                text = "dsh-notify-local://" + text;
            }
            Directory.CreateDirectory(dir);
            string name = DateTime.UtcNow.Ticks.ToString() + "-" + Guid.NewGuid().ToString("N");
            string temporary = Path.Combine(dir, "." + name + ".tmp");
            // Write a dot-prefixed temporary file and rename it into place so
            // the Host only ever sees a complete activation argument.
            File.WriteAllText(temporary, text, new UTF8Encoding(false));
            File.Move(temporary, Path.Combine(dir, name));
            Server.Touch();
        }
    }

    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.None)]
    public class NotifyActivator : INotificationActivationCallback
    {
        public void Activate(string appUserModelId, string invokedArgs, IntPtr data, uint count)
        {
            try { Inbox.Record(invokedArgs); } catch (Exception) { }
        }
    }

    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.None)]
    public class Factory : IClassFactory
    {
        public int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr obj)
        {
            obj = IntPtr.Zero;
            if (outer != IntPtr.Zero) return unchecked((int)0x80040110);
            IntPtr unk = Marshal.GetIUnknownForObject(new NotifyActivator());
            try { return Marshal.QueryInterface(unk, ref riid, out obj); }
            finally { Marshal.Release(unk); }
        }

        public int LockServer(bool lockIt) { return 0; }
    }

    public static class Server
    {
        [DllImport("ole32.dll")]
        static extern int CoRegisterClassObject(ref Guid clsid, IClassFactory factory, uint ctx, uint flags, out uint cookie);
        [DllImport("ole32.dll")]
        static extern int CoRevokeClassObject(uint cookie);
        [DllImport("user32.dll")]
        static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
        [DllImport("user32.dll")]
        static extern bool TranslateMessage(ref MSG msg);
        [DllImport("user32.dll")]
        static extern IntPtr DispatchMessage(ref MSG msg);
        [DllImport("user32.dll")]
        static extern bool PeekMessage(out MSG msg, IntPtr hwnd, uint min, uint max, uint remove);
        [DllImport("user32.dll")]
        static extern bool PostThreadMessage(uint idThread, uint msg, IntPtr wParam, IntPtr lParam);
        [DllImport("kernel32.dll")]
        static extern uint GetCurrentThreadId();

        [StructLayout(LayoutKind.Sequential)]
        public struct MSG
        {
            public IntPtr hwnd;
            public uint message;
            public IntPtr wParam;
            public IntPtr lParam;
            public uint time;
            public int x;
            public int y;
        }

        const uint WM_QUIT = 0x0012;
        const uint PM_NOREMOVE = 0x0000;

        static readonly object Gate = new object();
        static Timer Idle;
        static Timer Watch;
        static int IdleMs = 600000;
        static uint MainThreadId;
        static bool Stopping;

        // The idle timer fires on a thread-pool thread, so it must post
        // WM_QUIT to the thread that owns the message loop.
        static void Quit(object state)
        {
            lock (Gate) {
                if (Stopping) return;
                Stopping = true;
            }
            if (!PostThreadMessage(MainThreadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero)) {
                Environment.Exit(0);
            }
        }

        public static void Touch()
        {
            lock (Gate) {
                if (Idle == null || Stopping) return;
                Idle.Change(Timeout.Infinite, Timeout.Infinite);
                Idle.Change(IdleMs, Timeout.Infinite);
            }
        }

        // A warm server started by the Host must not outlive it, including a
        // crash where no disposal code runs.
        static void WatchHost(object state)
        {
            try {
                using (Process host = Process.GetProcessById((int)state)) {
                    if (!host.HasExited) return;
                }
            } catch (ArgumentException) {
            } catch (InvalidOperationException) {
            }
            Quit(null);
        }

        public static int Run(string actionDir, string clsid, int idleMs, int watchPid)
        {
            Inbox.ActionDir = actionDir;
            IdleMs = idleMs;
            Guid id = new Guid(clsid);
            uint cookie;
            int hr = CoRegisterClassObject(ref id, new Factory(), 4 /* CLSCTX_LOCAL_SERVER */, 1 /* REGCLS_MULTIPLEUSE */, out cookie);
            if (hr != 0) {
                Console.Error.WriteLine("CoRegisterClassObject failed 0x" + hr.ToString("X8"));
                return 3;
            }
            // PostThreadMessage requires a message queue on this thread.
            MainThreadId = GetCurrentThreadId();
            MSG warmup;
            PeekMessage(out warmup, IntPtr.Zero, 0, 0, PM_NOREMOVE);
            Idle = new Timer(new TimerCallback(Quit), null, IdleMs, Timeout.Infinite);
            if (watchPid > 0) {
                Watch = new Timer(new TimerCallback(WatchHost), watchPid, 1000, 1000);
            }
            MSG msg;
            while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }
            lock (Gate) {
                Stopping = true;
                Idle.Dispose();
                if (Watch != null) Watch.Dispose();
            }
            CoRevokeClassObject(cookie);
            return 0;
        }
    }
}
'@

try {
    Add-Type -TypeDefinition $source -Language CSharp | Out-Null
} catch {
    [Console]::Error.WriteLine("dsh-notify-local activator: Add-Type failed: " + $_.Exception.ToString())
    exit 4
}

exit [DshNotifyLocal.Server]::Run($actionDir, $CLSID, $ACTIVE_MINUTES * 60 * 1000, $watchPid)
