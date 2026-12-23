---
title: Schnellstart
slug: quick-start
order: 20
description: Ein praktischer erster Durchlauf vom Bild bis zum Export.
---

# Schnellstart

Diese Anleitung führt durch ein typisches Projekt vom Laden des Bildes bis zum Export.

## Ein Bild laden oder importieren

Ist kein Bild geladen, zeigt die 2D-Vorschau einen Ablagebereich. Ziehe ein Bild darauf oder klicke auf **Bild auswählen**. Wenn du dich zuerst umsehen möchtest, klicke auf **Beispiel ausprobieren**, um das Kromacut-Logo zu laden. Später startet die Schaltfläche **Datei auswählen** in der Vorschau-Werkzeugleiste ein neues Projekt mit einem anderen Bild. Hat das aktuelle Bild oder sein Rückgängig-Verlauf ungespeicherte Änderungen, fragt Kromacut zuerst, ob du **Projekt speichern…**, **Nicht speichern** oder **Abbrechen** wählen willst.

Nach dem Laden kannst du mit dem Mausrad zoomen und durch Ziehen den Ausschnitt verschieben. Bei transparenten Bildern erscheint dahinter ein Schachbrettmuster. Über die Hintergrund-Schaltfläche änderst du es in Weiß, Schwarz oder Schlicht.

## Das Bild anpassen

Nutze in **2D** die **Bildanpassungen**, bevor du Farben reduzierst. Belichtung, Kontrast, Lichter, Tiefen, Weiß, Schwarz, Sättigung, Dynamik, Farbton, Temperatur, Tönung und Klarheit beeinflussen, welche Farben die Palettenwerkzeuge finden. Ein **Stil** ganz oben, zum Beispiel **Sepia**, färbt das ganze Bild mit einem Klick um.

Klicke im Bereich Bildanpassungen auf **Anwenden**, um die aktuellen Anpassungen fest ins Bild zu übernehmen, bevor du Farben reduzierst, 3D-Geometrie erstellst oder das Bild herunterlädst. Laufende Anpassungen sind zunächst nur eine Vorschau und ändern das Quellbild noch nicht. [Bildanpassungen](image-adjustments) erklärt Vorher-nachher-Beispiele und das Zurücksetzen.

## Bei Bedarf skalieren

Ist das Bild deutlich größer als die Details, die du drucken möchtest, verkleinere es vor der Farbreduktion mit **Bild skalieren** prozentual. Dadurch sinkt die tatsächliche Pixelauflösung. Das spätere 3D-Modell lässt sich oft schneller erstellen und leichter auf die gewünschte physische Größe bringen. Verwende für Fotos vor der Farbreduktion die Standardmethode **Weich**; **Scharf** fügt nie eine Farbe hinzu und eignet sich daher für ein Bild, dessen Farben bereits reduziert sind.

## Farben reduzieren

Im Bereich **Farben reduzieren**:

1. Lass **Palette** auf **Automatisch**, sofern du noch keine bestimmte Palette verwenden möchtest.
2. Beginne mit **Anzahl der Farben: 16**. Ein niedrigerer Wert erzeugt weniger Ausgangsfarbbereiche, ein höherer erhält mehr Details in der Vorschau. Bei der Autofärbung ist dies nicht die Anzahl der Spulen oder Wechsel.
3. Lass **Algorithmus** auf dem Standard **K-Means**. Er ist für die meisten Bilder der empfohlene Einstieg.
4. Klicke auf **Anwenden**.

Prüfe das Ergebnis unter **Bildfarben**. Fahre über ein Farbfeld, um zu sehen, wo seine Farbe verwendet wird, oder klicke darauf, um es mit einer benachbarten oder ähnlichen Farbe zusammenzuführen, etwa einen verirrten Unschärfeton mit der Kontur. **Umfärben…** ändert es in eine beliebige Farbe; verwende den Radierer oder setze Alpha auf null (vollständig transparent), um Pixel aus der Silhouette zu entfernen.

## Raster glätten oder bereinigen

Hinterlässt die Farbreduktion einzelne Farbpunkte, nutze **Raster glätten** zur Rauschbereinigung. Das ist besonders hilfreich, weil einzelne unerwünschte Pixel im 2D-Bild zu einzelnen Geometrieteilen im 3D-Modell werden können.

Beginne mit den Standardwerten für **Stärke** und **Durchläufe** und klicke auf **Anwenden**. Erhöhe die Anzahl der Durchläufe nur, wenn nach einem Durchlauf noch zu viele vereinzelte Pixel vorhanden sind.

Um zu prüfen, ob dünne Linien und kleine Bereiche breit genug für den Druck sind, öffne die **Düsengrößen-Vorschau**. **Schmale Bereiche verschmelzen** gibt dort Bereichen, die für die Linienbreite zu schmal sind, eine benachbarte Farbe. Siehe [Düsengrößen-Vorschau](dedithering-cleanup#nozzle-size-preview).

## Den 3D-Modus aktivieren

Klicke auf **3D-Modell**. Lege zuerst die grundlegenden Druckeinstellungen fest:

- **Pixelgröße** bestimmt die physische Breite und Tiefe jedes Bildpixels.
- **Schichthöhe** sollte der geplanten Schichthöhe im Slicer entsprechen.
- **Erste Schicht** sollte mit der entsprechenden Slicer-Einstellung übereinstimmen.
- **Glatte Vernetzung** kann zusammenhängende Farbgrenzen für eine glattere Geometrie abrunden.

## Autofärbung oder Manuell wählen

Bei einem frischen Start öffnet sich 3D mit **Autofärbung**. Kromacut merkt sich, ob du zuletzt **Autofärbung** oder **Manuell** verwendet hast. Frühere Versionen haben **Manuell** schon beim Öffnen gespeichert; wenn du Kromacut bereits benutzt hast, öffnet sich 3D deshalb womöglich mit **Manuell**, bis du einmal **Autofärbung** wählst.

Nutze **Autofärbung**, wenn Kromacut den physischen Filamentstapel planen soll. Die Autofärbung beginnt bei deinen tatsächlichen Filamenten statt bei den reduzierten Bildfarbfeldern. Farbe und **Deckdistanz (HD)** jedes Filaments – die Dicke, bei der es den Untergrund verdeckt – dienen zur Abschätzung des Aussehens übereinanderliegender Schichten.

Nutze **Manuell**, wenn du die reduzierten Bildfarben direkt steuern möchtest. Dieser Modus verwendet die Farbfelder unter **Bildfarben**: Ziehe die Farben in die gewünschte Druckreihenfolge und lege mit dem Regler jeder Zeile fest, wie viel Höhe diese Farbe beiträgt. Das ist eine gute Wahl, wenn die gewünschte Schichtreihenfolge bereits feststeht oder du eine kleine, einfache Palette abstimmst.

Für den ersten Durchlauf der Autofärbung:

1. Füge die Filamente hinzu, mit denen du tatsächlich drucken möchtest. Ist die Liste leer, kannst du stattdessen direkt dort ein Community-Profil herunterladen und anschließend die Farben entfernen, die du nicht besitzt. **Zum Erstellen Filamente hinzufügen** oben in der Seitenleiste öffnet dieselbe Liste. Siehe [Community-Profile](auto-paint#community-profiles).
2. Stelle jede Filamentfarbe möglichst genau ein.
3. Gib die **HD** jedes Filaments an. Klicke auf den Status-Chip des Filaments: **HD aus Farbe schätzen** reicht zum Experimentieren, und **Aus TD umrechnen…** rechnet einen herkömmlichen TD-Wert um (ungefähr das Zehnfache der HD). Kalibrierte Deckdistanzen liefern meist die besten Ergebnisse.
4. Lass **Maximale Höhe** zunächst auf **Auto**.
5. Lass **Verbesserte Farbabstimmung** eingeschaltet und **Details** auf **Schattierung erhalten**. Probiere **Ähnlichste Farben**, wenn exakte Farben wichtiger sind als Schattierung, oder **Farbtrennung** für Logos und Schrift.

Prüfe nach der Berechnung des Stapels die Übergangszonen und Angaben zur Ergebniszuverlässigkeit, bevor du exportierst. Eine niedrige Zuverlässigkeit bedeutet meist, dass im Filamentset eine hilfreiche Farbe fehlt, Deckdistanzen kalibriert werden müssen oder die maximale Höhe zu stark begrenzt ist.

## Erstellen und exportieren

Klicke auf **3D-Modell erstellen**. Sobald das Modell erscheint, kannst du mit **Schichtvorschau** prüfen, wie der Druck von unten nach oben aufgebaut wird.

Nach dem Erstellen steht **3MF herunterladen** an der Stelle von **3D-Modell erstellen**, bis du eine Einstellung änderst. Für ein STL öffne das Downloadmenü in der Vorschauleiste und wähle **STL herunterladen**. Kopiere anschließend die **Druckanweisungen**, damit Startfarbe, Wechselschichten und empfohlene Slicer-Einstellungen bereitliegen.

In der Desktop-App exportiert **Im Slicer öffnen** im selben Menü die 3MF-Datei und öffnet sie direkt in deinem Slicer. Speicherst du einen bestimmten Slicer und nicht **Systemstandard**, zeigt der Menüeintrag dessen Namen, zum Beispiel **In Bambu Studio öffnen**. Siehe [Speichern und Abbrechen](generating-exporting-output#saving-and-cancelling).

Weiter: [3D-Modus](3d-mode), [Autofärbung](auto-paint) oder [Ergebnisse erzeugen und exportieren](generating-exporting-output#before-you-export).
