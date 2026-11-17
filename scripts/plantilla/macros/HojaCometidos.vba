' Modulo de la hoja "Cometidos" (codeName HojaCometidos). Solo reenvia los
' eventos al modulo Plantilla. Fuente de verdad: este archivo (ver Plantilla.vba).
Option Explicit

Private Sub Worksheet_Change(ByVal Target As Range)
    Plantilla.AlCambiar Me, Target
End Sub

Private Sub Worksheet_SelectionChange(ByVal Target As Range)
    Plantilla.AlSeleccionar Me, Target
End Sub
