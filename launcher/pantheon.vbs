Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exe = fso.BuildPath(dir, "Pantheon.exe")
Set shell = CreateObject("WScript.Shell")
If fso.FileExists(exe) Then
  shell.Run """" & exe & """", 0, False
Else
  ps1 = fso.BuildPath(dir, "start-pantheon.ps1")
  shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """", 0, False
End If
