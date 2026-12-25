Option Explicit

Function Quote(value)
  Quote = """" & value & """"
End Function

Dim shell, fso, here, script, powershell, uri, command
If WScript.Arguments.Count = 0 Then WScript.Quit 0
uri = WScript.Arguments(0)
If InStr(uri, """") > 0 Or InStr(uri, vbCr) > 0 Or InStr(uri, vbLf) > 0 Then WScript.Quit 0

Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
script = fso.BuildPath(here, "windows-click.ps1")

Set shell = CreateObject("WScript.Shell")
powershell = shell.ExpandEnvironmentStrings("%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe")
command = Quote(powershell) & " -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File " & Quote(script) & " " & Quote(uri)
shell.Run command, 0, False
