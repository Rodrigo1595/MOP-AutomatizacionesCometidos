' Modulo "Plantilla" de la plantilla de cometidos (EP-01, 2026-11-17).
'
' Fuente de verdad: este archivo. Se compila a vbaProject.bin con
' scripts/plantilla/compilar_macros.ps1 (necesita Excel) y generar_plantilla.py
' lo mete en la .xlsm. Nunca editar las macros dentro de Excel.
'
' Las macros solo ordenan la hoja: muestran los pares Fecha/Porc. Cometido que
' hacen falta, dejan en gris (y vacian) los que no aplican a cada fila y arman
' el desplegable de fechas. No leen ni escriben nada fuera del libro. Las reglas
' que mandan estan en el backend (backend/src/services/validar-cometidos.js).
'
' Las posiciones salen de nombres definidos por el generador (cfg*), asi que un
' cambio de columnas en el catalogo no obliga a recompilar.
Option Explicit

Private Const GRIS As Long = 14277081 ' RGB(217, 217, 217)

Private Function Cfg(ByVal nombre As String) As Variant
    Cfg = Application.Evaluate(ThisWorkbook.Names(nombre).RefersTo)
End Function

Private Sub Proteger(ByVal ws As Worksheet)
    ' Mismos permisos que deja el generador (openpyxl).
    ws.Protect DrawingObjects:=False, Contents:=True, Scenarios:=False, _
        AllowFormattingColumns:=True, AllowFormattingRows:=True, _
        AllowInsertingRows:=True, AllowDeletingRows:=True, _
        AllowSorting:=True, AllowFiltering:=True
End Sub

' Dias cometido de la fila; 0 si esta vacio o no es un numero valido.
Private Function DiasDeFila(ByVal ws As Worksheet, ByVal fila As Long) As Long
    Dim v As Variant
    v = ws.Cells(fila, CLng(Cfg("cfgColDias"))).Value
    DiasDeFila = 0
    If IsEmpty(v) Then Exit Function
    If Not IsNumeric(v) Then Exit Function
    If CDbl(v) < 1 Or CDbl(v) > CDbl(Cfg("cfgPares")) Then Exit Function
    If CDbl(v) <> Int(CDbl(v)) Then Exit Function
    DiasDeFila = CLng(v)
End Function

' Fecha de una celda: fecha de Excel o texto dd-mm-aaaa / dd/mm/aaaa.
Private Function LeerFecha(ByVal v As Variant, ByRef d As Date) As Boolean
    Dim p() As String
    LeerFecha = False
    If VarType(v) = vbDate Then
        d = v
        LeerFecha = True
        Exit Function
    End If
    If VarType(v) <> vbString Then Exit Function
    p = Split(Replace(Trim$(v), "/", "-"), "-")
    If UBound(p) <> 2 Then Exit Function
    If Not (IsNumeric(p(0)) And IsNumeric(p(1)) And IsNumeric(p(2))) Then Exit Function
    If CLng(p(1)) < 1 Or CLng(p(1)) > 12 Or CLng(p(0)) < 1 Or CLng(p(2)) < 1900 Then Exit Function
    d = DateSerial(CInt(p(2)), CInt(p(1)), CInt(p(0)))
    LeerFecha = (Day(d) = CLng(p(0)))
End Function

Private Sub Habilitar(ByVal rng As Range)
    rng.Interior.Pattern = xlNone
End Sub

Private Sub Deshabilitar(ByVal rng As Range)
    rng.ClearContents
    rng.Interior.Color = GRIS
End Sub

' Deja en gris y vacios los pares que no aplican a la fila segun sus Dias:
' con 1 dia solo va Porc. Cometido 1; con N dias, los N primeros pares.
' Sin Dias (fila vacia) no se toca nada.
Private Sub PrepararFila(ByVal ws As Worksheet, ByVal fila As Long)
    Dim n As Long, primera As Long, ultima As Long, pares As Long
    pares = CLng(Cfg("cfgPares"))
    primera = CLng(Cfg("cfgColFecha1"))
    ultima = primera + 2 * pares - 1
    n = DiasDeFila(ws, fila)
    If n = 0 Then
        Habilitar ws.Range(ws.Cells(fila, primera), ws.Cells(fila, ultima))
        Exit Sub
    End If
    Habilitar ws.Range(ws.Cells(fila, primera), ws.Cells(fila, primera + 2 * n - 1))
    If n < pares Then Deshabilitar ws.Range(ws.Cells(fila, primera + 2 * n), ws.Cells(fila, ultima))
    If n = 1 Then Deshabilitar ws.Cells(fila, primera)
End Sub

' Muestra los pares que pide la fila con mas dias. Con 1 dia (o ninguno) solo
' queda visible "Porc. Cometido", sin numero.
Private Sub AjustarColumnas(ByVal ws As Worksheet)
    Dim pares As Long, primera As Long, maxDias As Long, fila As Long, k As Long, n As Long
    pares = CLng(Cfg("cfgPares"))
    primera = CLng(Cfg("cfgColFecha1"))
    maxDias = 1
    For fila = 2 To CLng(Cfg("cfgUltimaFila"))
        n = DiasDeFila(ws, fila)
        If n > maxDias Then maxDias = n
    Next fila
    For k = 1 To pares
        ws.Columns(primera + 2 * (k - 1)).Hidden = (maxDias = 1 Or k > maxDias)
        ws.Columns(primera + 2 * (k - 1) + 1).Hidden = (k > maxDias)
    Next k
    If maxDias = 1 Then
        ws.Cells(1, primera + 1).Value = Cfg("cfgTituloPorc")
    Else
        ws.Cells(1, primera + 1).Value = Cfg("cfgTituloPorc") & " 1"
    End If
End Sub

' Desplegable de una celda Fecha Cometido: los dias entre Fecha Inicio y Fecha
' Termino de la fila, sin los ya elegidos en los otros pares de esa fila.
Private Sub ListaFechas(ByVal ws As Worksheet, ByVal celda As Range)
    Dim listas As Worksheet, fila As Long, col As Long, k As Long, n As Long
    Dim primera As Long, pares As Long, colLista As Long, total As Long
    Dim ini As Date, fin As Date, d As Date, otra As Date, usada As Boolean
    Dim aviso As String

    fila = celda.Row
    primera = CLng(Cfg("cfgColFecha1"))
    pares = CLng(Cfg("cfgPares"))
    colLista = CLng(Cfg("cfgColListaFechas"))
    k = (celda.Column - primera) \ 2 + 1
    n = DiasDeFila(ws, fila)

    Set listas = ThisWorkbook.Worksheets(CStr(Cfg("cfgHojaListas")))
    listas.Unprotect
    listas.Range(listas.Cells(2, colLista), listas.Cells(listas.Rows.Count, colLista)).ClearContents
    total = 0
    If n = 0 Then
        aviso = "Primero complete Dias cometido."
    ElseIf n = 1 Then
        aviso = "Con 1 dia no se elige fecha: es Fecha Inicio."
    ElseIf k > n Then
        aviso = "No aplica: Dias cometido es " & n & "."
    ElseIf Not (LeerFecha(ws.Cells(fila, CLng(Cfg("cfgColInicio"))).Value, ini) And _
                LeerFecha(ws.Cells(fila, CLng(Cfg("cfgColTermino"))).Value, fin)) Then
        aviso = "Primero complete Fecha Inicio y Fecha Termino."
    ElseIf fin < ini Or fin - ini > 366 Then
        aviso = "Revise Fecha Inicio y Fecha Termino."
    Else
        For d = ini To fin
            usada = False
            For col = primera To primera + 2 * (pares - 1) Step 2
                If col <> celda.Column Then
                    If LeerFecha(ws.Cells(fila, col).Value, otra) Then
                        If otra = d Then usada = True
                    End If
                End If
            Next col
            If Not usada Then
                total = total + 1
                listas.Cells(total + 1, colLista).Value = d
                listas.Cells(total + 1, colLista).NumberFormat = "dd-mm-yyyy"
            End If
        Next d
        If total = 0 Then aviso = "Ya se eligieron todos los dias del rango."
    End If
    listas.Protect

    With celda.Validation
        .Delete
        If total > 0 Then
            .Add Type:=xlValidateList, AlertStyle:=xlValidAlertStop, _
                Formula1:="='" & listas.Name & "'!" & listas.Range(listas.Cells(2, colLista), listas.Cells(total + 1, colLista)).Address
            .InputTitle = "Fecha Cometido " & k
            .InputMessage = "Elija un dia entre Fecha Inicio y Fecha Termino. No aparecen los ya elegidos en esta fila."
            .ErrorTitle = "Fecha no permitida"
            .ErrorMessage = "Elija una fecha de la lista."
        Else
            .Add Type:=xlValidateCustom, AlertStyle:=xlValidAlertStop, Formula1:="=FALSE"
            .InputTitle = "Fecha Cometido " & k
            .InputMessage = aviso
            .ErrorTitle = "Fecha no permitida"
            .ErrorMessage = aviso
        End If
        .ShowInput = True
        .ShowError = True
    End With
End Sub

' --- eventos de la hoja Cometidos (los llama su modulo) -----------------------

Public Sub AlCambiar(ByVal ws As Worksheet, ByVal Target As Range)
    Dim zona As Range, area As Range, fila As Range
    Set zona = Intersect(Target.EntireRow, ws.Range(ws.Rows(2), ws.Rows(CLng(Cfg("cfgUltimaFila")))))
    If zona Is Nothing Then Exit Sub
    On Error GoTo salir
    Application.EnableEvents = False
    Application.ScreenUpdating = False
    ws.Unprotect
    For Each area In zona.Areas
        For Each fila In area.Rows
            PrepararFila ws, fila.Row
        Next fila
    Next area
    AjustarColumnas ws
salir:
    Proteger ws
    Application.ScreenUpdating = True
    Application.EnableEvents = True
End Sub

Public Sub AlSeleccionar(ByVal ws As Worksheet, ByVal Target As Range)
    Dim primera As Long, pares As Long
    If Target.CountLarge <> 1 Then Exit Sub
    If Target.Row < 2 Or Target.Row > CLng(Cfg("cfgUltimaFila")) Then Exit Sub
    primera = CLng(Cfg("cfgColFecha1"))
    pares = CLng(Cfg("cfgPares"))
    If Target.Column < primera Or Target.Column > primera + 2 * pares - 1 Then Exit Sub
    If (Target.Column - primera) Mod 2 <> 0 Then Exit Sub
    On Error GoTo salir
    Application.EnableEvents = False
    Application.ScreenUpdating = False
    ws.Unprotect
    ListaFechas ws, Target
salir:
    Proteger ws
    Application.ScreenUpdating = True
    Application.EnableEvents = True
End Sub
