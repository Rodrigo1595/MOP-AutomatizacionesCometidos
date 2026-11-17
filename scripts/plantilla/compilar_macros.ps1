# Compila las macros de la plantilla (scripts/plantilla/macros/*.vba) a
# macros/vbaProject.bin, que generar_plantilla.py mete en la .xlsm.
#
# Uso (Windows con Excel, desde la raiz del repo):
#   powershell -ExecutionPolicy Bypass -File scripts/plantilla/compilar_macros.ps1 [-Python ruta\python.exe]
#   python scripts/plantilla/generar_plantilla.py
#
# Excel solo deja escribir codigo en un libro por COM con "Confiar en el acceso al
# modelo de objetos de proyectos de VBA" (AccessVBOM). El script lo activa solo
# mientras compila y deja el valor que habia, aunque falle.
# Excel abre el libro con las macros deshabilitadas (AutomationSecurity): aqui no
# se ejecuta nada, solo se guarda el proyecto VBA.
param([string]$Python = "python")
$ErrorActionPreference = "Stop"

$aqui = $PSScriptRoot
$macros = Join-Path $aqui "macros"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("plantilla-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
$base = Join-Path $tmp "base.xlsx"
$xlsm = Join-Path $tmp "compilada.xlsm"

& $Python (Join-Path $aqui "generar_plantilla.py") --sin-macros $base
if ($LASTEXITCODE -ne 0) { throw "generar_plantilla.py --sin-macros fallo" }

$reg = "HKCU:\Software\Microsoft\Office\16.0\Excel\Security"
if (-not (Test-Path $reg)) { New-Item -Path $reg -Force | Out-Null }
$previo = (Get-ItemProperty $reg -Name AccessVBOM -ErrorAction SilentlyContinue).AccessVBOM
Set-ItemProperty $reg -Name AccessVBOM -Value 1 -Type DWord

$excel = $null
$antes = @(Get-Process excel -ErrorAction SilentlyContinue | ForEach-Object Id)
try {
    $excel = New-Object -ComObject Excel.Application
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $excel.AutomationSecurity = 3  # msoAutomationSecurityForceDisable
    $wb = $excel.Workbooks.Open($base)
    $proyecto = $wb.VBProject

    function Set-CodigoModulo($componente, $archivo) {
        $cm = $componente.CodeModule
        if ($cm.CountOfLines -gt 0) { $cm.DeleteLines(1, $cm.CountOfLines) }  # "Option Explicit" automatico
        $cm.AddFromString([IO.File]::ReadAllText((Join-Path $macros $archivo), [Text.Encoding]::UTF8))
    }

    $modulo = $proyecto.VBComponents.Add(1)  # vbext_ct_StdModule
    $modulo.Name = "Plantilla"
    Set-CodigoModulo $modulo "Plantilla.vba"
    Set-CodigoModulo $proyecto.VBComponents.Item("HojaCometidos") "HojaCometidos.vba"

    $wb.SaveAs($xlsm, 52)  # xlOpenXMLWorkbookMacroEnabled
    $wb.Close($false)
}
finally {
    if ($excel) {
        $excel.Quit()
        [Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null
        $excel = $null
        [GC]::Collect(); [GC]::WaitForPendingFinalizers()
    }
    # Excel guarda su configuracion al cerrarse (y volveria a dejar AccessVBOM en 1):
    # se espera a que termine el proceso que abrio este script antes de restaurar.
    $nuevos = Get-Process excel -ErrorAction SilentlyContinue | Where-Object { $antes -notcontains $_.Id }
    $nuevos | Wait-Process -Timeout 60 -ErrorAction SilentlyContinue
    if ($null -eq $previo) { Remove-ItemProperty $reg -Name AccessVBOM -ErrorAction SilentlyContinue }
    else { Set-ItemProperty $reg -Name AccessVBOM -Value $previo -Type DWord }
    $ahora = (Get-ItemProperty $reg -Name AccessVBOM -ErrorAction SilentlyContinue).AccessVBOM
    if ("$ahora" -ne "$previo") { Write-Warning "AccessVBOM quedo en '$ahora' (antes '$previo'): revisalo en Excel > Opciones > Centro de confianza > Configuracion de macros." }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($xlsm)
try {
    $entrada = $zip.GetEntry("xl/vbaProject.bin")
    if (-not $entrada) { throw "Excel no guardo xl/vbaProject.bin" }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entrada, (Join-Path $macros "vbaProject.bin"), $true)
}
finally { $zip.Dispose() }

# Mismo hash que hash_macros() en generar_plantilla.py (fuentes con LF).
$sha = [Security.Cryptography.SHA256]::Create()
$bytes = New-Object System.Collections.Generic.List[byte]
foreach ($f in "Plantilla.vba", "HojaCometidos.vba") {
    $texto = [IO.File]::ReadAllText((Join-Path $macros $f), [Text.Encoding]::UTF8).Replace("`r`n", "`n")
    $bytes.AddRange([Text.UTF8Encoding]::new($false).GetBytes($texto))
}
$hash = ($sha.ComputeHash($bytes.ToArray()) | ForEach-Object { $_.ToString("x2") }) -join ""
[IO.File]::WriteAllText((Join-Path $macros "vbaProject.sha256"), "$hash`n")
Remove-Item -Recurse -Force $tmp
Write-Host "Macros compiladas: scripts/plantilla/macros/vbaProject.bin ($hash)"
