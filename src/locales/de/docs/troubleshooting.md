---
title: Fehlerbehebung
slug: troubleshooting
order: 90
description: Häufige Probleme und erste Lösungsversuche.
---

# Fehlerbehebung

Beginne hier, wenn ein Ergebnis falsch aussieht oder eine Funktion deaktiviert ist.

## Die Autofärbung ist bei einem kleinen Foto langsam

Ein kleines, nicht quantisiertes Foto kann Tausende verschiedene Farben enthalten, die für viele Stapel bewertet werden. Farben unter **2D → Farben reduzieren → Anwenden** reduzieren (mit 16–32 beginnen), Wiederholungen ausschalten oder **Schnell / Kompakt** wählen. Ab 1.024 Zielfarben zeigt der erweiterte Farbabgleich Hinweise und wartet auf **Autofärbung starten**. **Autofärbung abbrechen** stoppt die laufende Suche; zum Fortsetzen neu starten oder Einstellungen ändern. Die Prozentzahl ist keine Zeitschätzung. **Schattierung erhalten** gruppiert ähnliche Farben und startet ohne zu warten. Siehe [Autofärbung](auto-paint).

## Ein Bild Lässt Sich Nicht Öffnen

**Bild konnte nicht geöffnet werden** bedeutet, dass die Datei nicht vollständig gelesen werden konnte, meist weil sie beschädigt oder nur teilweise heruntergeladen ist. Das aktuelle Bild bleibt erhalten. Kromacut lehnt ein beschädigtes PNG in jedem Browser und in der Desktop-App ab, auch wenn ein anderes Programm einen Teil davon oder ein leeres Bild anzeigt. Lade oder exportiere die Datei erneut und importiere dann die neue Kopie. Siehe [Bilder laden](loading-images). HEIC-Fotos vom iPhone, TIFF, PSD und ähnliche Formate öffnen sich nur, wenn der Browser sie dekodieren kann; sonst nennt die Fehlermeldung das Format, und du speicherst die Datei als PNG oder JPEG. Projekte, Filamentprofile und Paletten öffnest du mit ihren eigenen Schaltflächen **Projekt öffnen** und **Importieren**.

## Ein Bild Ist Zu Groß Zum Öffnen

Verkleinere die Datei vor dem erneuten Import in einem Bildbearbeitungsprogramm. Die Fehlermeldung zeigt die Bildmaße und eine vorsichtige Zielgröße für dein Gerät. Das aktuelle Bild und der Rückgängig-Verlauf bleiben erhalten. Ein langes, schmales Bild kann passen, wenn der Browser seine Maße unterstützt; auch die Gesamtpixelzahl zählt. Siehe [Bilder laden](loading-images).

## Ein Link zeigt „Seite nicht gefunden“

Die Adresse kann einen Tippfehler enthalten oder auf eine nicht mehr vorhandene Seite zeigen. Mit **Kromacut öffnen** erreichst du das Werkzeug, mit **Zur Startseite** die Einstiegsseite und über **Dokumentation durchsuchen** die aktuelle Anleitung. Eine unbekannte Dokumentationsadresse wird nicht automatisch durch eine andere Anleitung ersetzt.

## 3D-Modell erstellen aktualisiert die Vorschau nicht

3D-Einstellungen werden erst beim Klicken auf **3D-Modell erstellen** übernommen. Ändere die gewünschten Einstellungen und erstelle das Modell anschließend erneut.

## Wechselanweisungen sind deaktiviert

Im manuellen Modus deaktivieren Bilder mit mehr als 64 Farben die Wechselanweisungen. Kehre zu **2D** zurück und reduziere das Bild unter **Farben reduzieren** auf höchstens 64 Farben. Der Flachdruck hat absichtlich keine manuelle Wechselfolge, weil jede Druckschicht mehrere Filamente enthalten kann.

## Das Modell ist zu hoch

Probiere in dieser Reihenfolge:

1. Setze in der Autofärbung **Maximale Höhe** niedriger und achte auf gestauchte Übergangszonen.
2. Prüfe im manuellen Modus die Anzahl der Bildfarben. Viele Farben erzeugen viele gestapelte Farbbereiche, wodurch das Modell von selbst höher wird.
3. Reduziere Farben in **2D**, wenn nicht jede Farbe als eigener gedruckter Bereich benötigt wird.
4. Verringere im manuellen Modus eine oder mehrere Farbhöhen.
5. Prüfe, ob **Schichthöhe** und **Erste Schicht** den tatsächlichen Slicer-Einstellungen entsprechen.

## Das Modell ist in X oder Y zu groß

Verringere **Pixelgröße**, um das Modell zu verkleinern. Schneide das Bild zuerst zu, wenn es ungenutzte Ränder oder Hintergrund enthält.

## Das Bild hat Farbpunkte oder winzige Inseln

Nutze nach der Farbreduktion **Raster glätten**. Bleiben zu viele einzelne Pixel übrig, versuche weniger Farben oder einen anderen Quantisierungsalgorithmus.

## Die Autofärbung wirkt ungenau

Häufige Ursachen:

- Die Deckdistanzen der Filamente sind geschätzt statt kalibriert.
- Das Filamentset deckt die Bildfarben nicht gut ab.
- **Maximale Höhe** staucht die Übergangszonen zu stark.
- Die Optimierung benötigt aktivierte **Verbesserte Farbabstimmung**.
- Das wichtige Motiv liegt in der Mitte oder an den Rändern, aber **Bereichspriorität** steht auf **Gleichmäßig**.
- Das wichtige Motiv nimmt wenig Bildfläche ein. [Markiere es](loading-images#mark-the-important-area), damit seine Farben mehr zählen.

Kalibriere deine Filamente und öffne **Ergebnisse**, um Hinweise zu finden: Die Liste **Farben** zeigt, welche Farben abweichen, und **Nächster Schritt** sagt, was du drucken oder hinzufügen solltest.

Prüfe die Zeile **Erscheinungsmodell** gesondert. Ein hoher Gesamtwert garantiert keine physische Genauigkeit. **Nur geschätzt** oder null aktive Matrixrezepte bedeutet, dass das aktuelle Ergebnis keine anwendbaren Matrixmessungen nutzt. Das Speichern eines kalibrierten Profils macht dessen Daten nicht mit jeder Schichthöhe oder jedem geänderten Filamentset kompatibel. Siehe [Kalibrierabläufe](calibration-workflows).

## Ein Schalter hat einen anderen ausgeschaltet

**Flachdruck** und **Mehrkopfmodus** schalten sich gegenseitig aus, ebenso **Mehrkopfmodus** und **Stapel pro Region**. Das Ausschalten von **Verbesserte Farbabstimmung** blendet auch **Details** aus; schaltest du sie vor dem Neuladen wieder ein, ist deine Auswahl wieder da. **Glatte Vernetzung** und **Flachdruck** lassen sich gemeinsam verwenden; baue nach Änderungen neu. Siehe [Flachdruck](flat-paint) und [Autofärbung](auto-paint).

## Die Farbtrennung findet kein Ergebnis

Die **Grenze für eindeutige Zuordnung** ist eine feste Grenze des vorhergesagten Farbfehlers. Ist **Eindeutige Zuordnung für jede Farbe verlangen** aktiviert, verwirft bereits eine nicht zugeordnete Farbe das Ergebnis. Erwäge eine kleinere 2D-Palette, ein zusätzliches hilfreiches Filament, mehr Übergangshöhe oder Wiederholungen oder eine lockerere Grenze. Deaktiviere die strikte Zuordnung nur, wenn das Weglassen eigenständiger Farben und Zusammenführen ihrer Bereiche akzeptabel ist. Eine zuvor erstellte Vorschau kann nach einer Verwerfung sichtbar bleiben; sie ist kein erfolgreiches Modell der verworfenen Einstellungen.

## Meine Anpassungen verschwinden in 3D oder im Download

Klicke bei den Bildanpassungen auf **Anwenden**, um das aktuelle Aussehen vor Quantisierung, Modellerstellung oder Download ins Quellbild zu übernehmen. Anpassungsvorschau und Quelle sind getrennt. Siehe [Bildanpassungen](image-adjustments).

## Das Zusammenführen einer Farbe hat deren Pixel nicht entfernt

**Zusammenführen mit…** verschiebt die Pixel einer Farbe in eine andere Farbe. Es ist kein Radierer, außer das Ziel ist das transparente Farbfeld. Führe für eine Aussparung mit dem transparenten Farbfeld zusammen, setze den Alphawert der Farbe mit **Umfärben…** auf null oder verwende den Radierer. Quantisierung kann teiltransparente Pixel undurchsichtig machen; prüfe die Silhouette danach erneut.

## Eine Diagnoseaufzeichnung der Autofärbung erstellen

Aktiviere für eine genauere Untersuchung in der Desktop-App unter **Einstellungen** die Option **Diagnosedaten der Autofärbung aufzeichnen**, führe eine neue Berechnung der Autofärbung aus und suche mit **Ordner öffnen** die entstandene `.jsonl`-Aufzeichnung. Aktiviere die Aufzeichnung vor Beginn der Berechnung. Das Erstellen eines Netzes aus einem bereits berechneten Ergebnis zeichnet die frühere Berechnung nicht nachträglich auf. Lies vor dem Teilen einer Aufzeichnung [Diagnose der Autofärbung auf dem Desktop](settings-and-controls#desktop-auto-paint-diagnostics).

## Die 3D-Erstellung ist langsam

Große Bilder, viele Farben, viele Schichten und glatte Vernetzung verlängern die Erstellung. Versuche:

- Das Bild zuzuschneiden.
- Die Anzahl der Farben zu verringern.
- **Glatte Vernetzung** auszuschalten.
- Die Bildauflösung mit **Bild skalieren** zu verringern. Eine kleinere Pixelgröße macht dasselbe Netz nur kleiner, nicht einfacher.
- Die Optionen der Autofärbung zu vereinfachen.

## Die exportierte Datei öffnet sich mit unerwarteten Farben

Prüfe bei 3MF die Material- oder Filamentzuweisungen im Slicer. Kromacut erhält Farbinformationen nach Möglichkeit, Slicer können Farben aber unterschiedlich Extrudern zuordnen.

STL enthält keine Filamentfarbzuweisungen. Verwende die **Druckanweisungen** für Filamentwechsel.

Die Ansicht **Mischfarben** der Autofärbung zeigt geschätzte Mischfarben; Slicer zeigen normalerweise physische Filamentfarben. Schalte Kromacut zur Zuweisungsprüfung auf **Filamentfarben** und kontrolliere dann die tatsächliche Spulenzuordnung. Keine der Ansichten beweist die endgültige gedruckte Farbe.

## Der Slicer öffnet sich nicht

**Im Slicer öffnen** gibt es nur in der Desktop-App. Im Browser nutzt du **3MF herunterladen** und öffnest die Datei in deinem Slicer.

Meldet Kromacut, dass die 3MF-Datei nicht geöffnet werden konnte, speichere sie mit **3MF herunterladen** und öffne sie aus deinem Slicer heraus. Öffnet sich die Datei in einem 3D-Betrachter oder einer anderen App, wurde sie vermutlich mit **Systemstandard** geöffnet. Wähle mit **Ändern** in den **Einstellungen** direkt deinen Slicer aus; sobald eine Auswahl gespeichert ist, kannst du sie auch mit **Slicer auswählen** im Downloadmenü ändern. Wurde ein gespeicherter Slicer verschoben oder deinstalliert, fordert Kromacut dich auf, erneut zu wählen. Siehe [Speichern und Abbrechen](generating-exporting-output#saving-and-cancelling).

## Der Mehrkopfmodus hat ein Einkopfmodell erstellt

Ein Hinweis, dass ein normales Einkopfmodell erstellt wurde, bedeutet: Die Mehrkopfanalyse wurde nicht abgeschlossen oder hat keine Anordnung gefunden, die den normalen Aufbau ausreichend verbessert. Die **Druckanleitung** zeigt dann statt eines Druckkopfplans die normale Startfarbe und den Wechselplan, und die exportierte Datei enthält weder Druckkopfzuweisungen noch Pausen; richte die Farbwechsel deshalb wie bei jedem Einkopfdruck in deinem Slicer ein. Probiere andere Filamente, eine andere Druckkopfzahl oder Suchtiefe und klicke erneut auf **3D-Modell erstellen**. Wurde die Analyse nicht abgeschlossen, versuche es zuerst mit weniger Druckköpfen. Siehe [Mehrkopfdruck](multi-head-printing#fallback-and-rebuilding).

## Zuschnitt oder Bildbearbeitung gingen zu weit

Nutze **Rückgängig**. Mit Wiederholen kannst du zu weit zurückgenommene Schritte wiederherstellen. Rückgängig geht nicht über das Laden eines neuen Bildes oder des Beispiels hinaus zurück, weil das ein neues Projekt startet; um frühere Arbeit zurückzuholen, öffne das gespeicherte `.kproj`-Projekt.

## Die App ist abgestürzt oder wurde neu geladen

Zeigt Kromacut **Etwas ist schiefgelaufen**, klicke auf **Neu laden**. Meldet ein Aufbau oder Export **Nicht genug Arbeitsspeicher**, schließe andere Tabs oder verkleinere das Bild bzw. reduziere seine Farben und versuche es erneut. Öffne Kromacut erneut im selben Browser oder in derselben Desktop-App. Das letzte Arbeitsbild kommt mit bis zu 30 Rückgängig- und 30 Wiederholen-Schritten, dem Projektnamen und den Anpassungen zurück; ein geöffnetes Projekt behält auch seine Einstellungen. Zuschnittauswahlen, Textentwürfe, zum Vergleichen behaltene Ergebnisse und 3D-Modelle kommen nicht zurück; erstelle das Modell neu. Nach **Bild entfernen**, in einem privaten Fenster, das Websitedaten verwirft, oder nach dem Löschen von App- oder Browserdaten wird nichts wiederhergestellt. Siehe [Rückgängig, Herunterladen und Leeren](loading-images#undo-download-and-clear).

Weiter: [Häufige Fragen](faq).
