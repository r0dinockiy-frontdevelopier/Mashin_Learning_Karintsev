Option Explicit

' Runs the current RomaWebUI build without opening a command-prompt window.
' A stale Electron process can keep an old preload script in memory even after
' the source has been rebuilt, so the shortcut must launch the current build
' rather than activating an arbitrary process from an earlier run.
Dim shell, fileSystem, rootDir, powershellPath, launcherScript, command

Set shell = CreateObject("WScript.Shell")
Set fileSystem = CreateObject("Scripting.FileSystemObject")
rootDir = fileSystem.GetParentFolderName(fileSystem.GetParentFolderName(WScript.ScriptFullName))
powershellPath = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"
launcherScript = fileSystem.BuildPath(rootDir, "scripts\launch-romawebui.ps1")

If Not fileSystem.FileExists(powershellPath) Then
  MsgBox "PowerShell was not found at " & powershellPath & ".", vbCritical, "RomaWebUI"
  WScript.Quit 1
End If

If Not fileSystem.FileExists(launcherScript) Then
  MsgBox "RomaWebUI launcher could not find scripts\launch-romawebui.ps1.", vbCritical, "RomaWebUI"
  WScript.Quit 1
End If

command = """" & powershellPath & """ -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & launcherScript & """"
shell.Run command, 0, False
