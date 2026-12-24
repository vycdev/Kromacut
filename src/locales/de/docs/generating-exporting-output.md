---
title: Ergebnisse erzeugen und exportieren
slug: generating-exporting-output
order: 70
description: Modell erstellen, prüfen, Dateien exportieren und Druckanleitung kopieren.
---

# Ergebnisse erzeugen und exportieren

Der Exportablauf beginnt, sobald das 2D-Bild und die 3D-Einstellungen fertig vorbereitet sind.

![Bild und Einstellungen vorbereiten, einen Modellstand erstellen, prüfen und anschließend den vollständigen Stapel exportieren. Geänderte Einstellungen erfordern eine neue Erstellung; eine begrenzte Vorschau begrenzt den Export nicht.](40_build_export_snapshot.svg)

## Vor dem Export

Prüfe folgende Punkte:

1. Reduziere das Bild im 2D-Modus auf eine praktikable Anzahl von Farben.
2. Lege unter **3D-Druckeinstellungen** die physischen Abmessungen mit **Pixelgröße** fest. Gleiche **Schichthöhe** und **Erste Schicht** mit deinem Slicer ab. Setze **Linienbreite** auf die geplante Extrusionsbreite für die Prüfung druckbarer Details und das Höhen-Dithering in der Autofärbung.
3. Wähle **Manuell** oder **Autofärbung**.
4. Klicke auf **3D-Modell erstellen**.
5. Prüfe das Modell und die **Schichtvorschau**.

Zeigt Kromacut eine **Leistungswarnung**, kann die Erstellung wegen Bildgröße, Pixelanzahl, Schichtanzahl oder ähnlicher Last langsam sein. Du kannst mit **Trotzdem erstellen** fortfahren oder abbrechen und den Auftrag vereinfachen.

## 3D-Modell erstellen

Klicke auf **3D-Modell erstellen**, wenn Vorschau und Exportgeometrie die aktuellen 3D-Einstellungen widerspiegeln sollen.

Während der Erstellung zeigt Kromacut Fortschritte wie das Einlesen von Bildfarbschichten, Zuordnen von Bildfarben oder Erstellen von Farbschichten. Die Exportfunktionen sind wieder sinnvoll nutzbar, sobald die Fortschrittsanzeige verschwindet und das aktualisierte Modell geprüft werden kann. **Abbrechen** auf der Fortschrittskarte stoppt die Erstellung und holt das vorherige Modell zurück, sofern es nicht zu groß war, um im Speicher zu bleiben. Auch der Browser-Tab zeigt den Prozentwert und meldet **Fertig**, wenn du beim Abschluss in einem anderen Fenster warst.

Ein neu berechneter Stapel der Autofärbung ist nicht dasselbe wie ein neu erstelltes Netz. Der Export verwendet das zuletzt erstellte Modell; die Druckanleitung bleibt an diesen Modellstand gebunden. Warte nach Bildänderungen, Profilwechseln, gespeicherter Kalibrierung oder geänderten Druckeinstellungen auf die aktuelle Berechnung und erstelle das Modell vor dem Export erneut. Eine ältere Vorschau kann sichtbar bleiben, während neue Einstellungen berechnet oder verworfen werden. Ihre Anzeige beweist nicht, dass die neuen Einstellungen erfolgreich waren.

## STL oder 3MF wählen

Öffne das 3D-Downloadmenü und wähle:

| Format | Geeignet, wenn |
| ------ | ------------------------------------------------------------------------------------------ |
| STL | Du ein breit unterstütztes Modell mit einer einzigen Geometrie möchtest und Filamentwechsel manuell behandelst. |
| 3MF | Du eine farbfähige Ausgabe für Slicer möchtest, die mehrere farbige Objekte erhalten können. |

Der 3MF-Export erhält in der Autofärbung möglichst die tatsächlichen Filamentfarben. Prüfe vor dem Drucken trotzdem die Zuweisungen im Slicer.

Eine Vorschau der Autofärbung kann Dutzende Mischfarben aus nur wenigen tatsächlichen Spulen zeigen. Die 3MF-Datei weist den physischen Schichten diese echten Filamente zu, nicht je ein Material pro vorhergesagter Mischung. Deshalb kann die normale Filamentfarbansicht eines Slicers anders aussehen als Kromacuts Ansicht **Mischfarben**, ohne dass Materialzuweisungen falsch sind. Vergleiche zur Kontrolle der Zuweisungen mit den **Filamentfarben**.

STL enthält keine Filamentfarben oder automatischen Spulenzuweisungen. Verwende den kopierten Wechselplan mit den Farbwechselfunktionen des Slicers. Auch eine 3MF-Datei ist weiterhin ein Modell und kein direkt ausführbarer G-Code: Wähle Drucker, Düse, Filamentprofile, Temperaturen und Geschwindigkeiten selbst und slice das Modell anschließend. Ein sehr detailreiches Modell, etwa ein großes Foto mit vielen Farben, kann für STL zu detailreich sein; lade stattdessen 3MF herunter.

Beim **Flachdruck** bietet das Downloadmenü nur 3MF an: Das Modell enthält je ein Objekt pro tatsächlichem Filament sowie in der Standardanordnung mit Bildseite unten ein transparentes Trägerobjekt. Die optionale Anordnung mit Bildseite oben lässt diesen Träger weg. Eine farblose STL mit nur einer Geometrie wäre bei beiden flachen Platten nutzlos. Beide Ausrichtungen unterstützen alle Stärken von **Geglättetes Netz**. Baue das Modell nach einer Änderung der Stärke neu, um sie auf die Vorschau und die exportierte Geometrie anzuwenden.

Erfolgreiche **Mehrkopf**-Modelle bieten ebenfalls nur 3MF an, weil STL ihre Druckkopfzuweisungen nicht speichern kann. Fällt der Aufbau auf ein normales Einkopfmodell zurück, steht STL weiterhin zur Verfügung.

Reliefmodelle mit **Stapel pro Region** bieten ebenfalls nur 3MF an, weil jede Farbe ihren eigenen Stapel hat und das Modell ein Objekt pro Filament enthält. Ist ein Reliefaufbau auf die gemeinsame Filamentfolge zurückgefallen, steht STL weiterhin zur Verfügung.

Beim Export eines Bildes als 3MF versucht Kromacut, das bearbeitete 2D-Bild mit reduzierten Farben in voller Größe als verlustfreie PNG-Datei unter `Metadata/kromacut-source.png` zu speichern. Lässt sich das Bild nicht lesen oder einbetten, kannst du das Modell trotzdem ohne die PNG-Datei exportieren. Eine 3MF-Datei ist ein ZIP-Archiv: Öffne sie mit einem Archivprogramm oder kopiere sie und benenne die Kopie so um, dass sie auf `.zip` endet, um das Bild herauszuholen. Eine verkleinerte Kopie des Bildes dient als Vorschau der Datei. Dateibrowser, die 3MF-Miniaturen anzeigen, und Slicer wie Bambu Studio und Orca-basierte Slicer können so das Motiv statt eines leeren Modells zeigen. Ein Slicer, der das Projekt erneut speichert, kann diese Vorschau durch sein eigenes Rendering ersetzen und das PNG weglassen. Behalte daher die von Kromacut exportierte 3MF-Datei, wenn du das Bild brauchst.

## Druckanleitung

Der Bereich **Druckanleitung** enthält:

- Empfohlene Wandlinien, Füllung, Schichthöhe und Höhe der ersten Schicht.
- **Mit dieser Farbe beginnen**.
- Einen **Farbwechselplan** mit Schichtnummern und ungefähren Höhen. Nach dem Erstellen kannst du jeden Wechsel beim Drucken abhaken; die Häkchen verschwinden, wenn sich der Plan ändert. Klicke auf einen Wechsel, um das Modell bis zu dieser Schicht zu sehen.
- Eine Schaltfläche **Kopieren** für den vollständigen Plan als Klartext.
- Einen Kasten **Basisschicht**, der das Basisfilament nennt, wenn die Autofärbung eine [Basisschicht](auto-paint#base-layer) verwendet.
- Einen Kasten **Füllung**, der das Füllfilament nennt, wenn die Autofärbung eine [Füllung](auto-paint#filler-for-hidden-material) verwendet. Beim Flachdruck und bei Stapeln pro Region heißt ihr 3MF-Objekt Filler, oder sie teilt sich ein Objekt mit einem sichtbaren Filament derselben Sorte. Bei der gemeinsamen Wechselfolge gibt es keinen Kasten: Der Wechselplan enthält die Füllung.
- Eine **Filamentschätzung** nach dem Erstellen: Gramm und Meter je Filament bei 100 % Fülldichte, für 1,75-mm-PLA. Spülen, Filamentwechsel und Stützen sind nicht enthalten.

Nutze den kopierten Plan neben der Slicer-Vorschau. Die Schichtnummern hängen von **Schichthöhe** und **Erste Schicht** ab; halte diese Werte daher konsistent. Nach einem 3MF-Download nennt ein kurzer Hinweis die ersten Schritte; **Anleitung ansehen** öffnet diesen Bereich.

![Eine erste Schicht von 0,10 mm, gefolgt von 0,04-mm-Schichten. Ein Wechsel vor Schicht 4 liegt an einer Materialgrenze von 0,18 mm, während die neue Schicht bei 0,22 mm endet.](41_swap_layers.svg)

**Wechsel bei Schicht N** bedeutet, dass das neue Filament Schicht N druckt. Bei einer ersten Schicht von 0,10 mm und regulären Schichten von 0,04 mm enden die Schichten 1, 2 und 3 beispielsweise bei 0,10, 0,14 und 0,18 mm. Soll das nächste Filament mit Schicht 4 beginnen, wechsle es nach Schicht 3 und vor der Extrusion von Schicht 4. Diese neue Schicht endet bei 0,22 mm.

Die ungefähre Höhenangabe im Plan erfordert Aufmerksamkeit: Der manuelle Ablauf zeigt die obere Z-Höhe der neuen Schicht, die Autofärbung dagegen die Materialwechselgrenze. Verwende die Schichtnummer und prüfe den tatsächlichen geslicten Materialübergang, nicht nur eine scheinbar passende Z-Zahl. Slicer können die ausgewählte Schicht und den Einfügepunkt unterschiedlich beschriften.

Im Flachdruckmodus gibt es keinen manuellen Wechselplan. Der Bereich fasst stattdessen den gewählten Mehrmaterialablauf zusammen: Weise jedes 3MF-Objekt seinem Filament zu. Nutze dann entweder transparentes Filament und drehe den standardmäßigen Druck mit Bildseite unten um, oder drucke die trägerlose Anordnung mit Bildseite oben. Keine der beiden Anordnungen darf im Slicer gespiegelt werden.

Ein Relief mit **Stapel pro Region** hat ebenfalls keinen Wechselplan: Exportiere als 3MF, weise jedes Objekt seinem Filament zu (AMS oder Werkzeugwechsler erforderlich) und drucke es mit der Bildseite nach oben, ohne Spiegelung. Stapel pro Region im Flachdruck folgen den Flachdruck-Anweisungen oben.

Im **Mehrkopfmodus** zeigt eine erfolgreiche Erstellung statt Startfarbe und Wechselplan einen **Druckkopfplan**: Lade vor dem Druck die aufgeführten Filamente in ihre nummerierten Druckköpfe, lass als **LEER** markierte Köpfe unbenutzt und lade an jedem Schichtkontrollpunkt nur die markierten Köpfe neu. Ist die Erstellung auf ein Einkopfmodell zurückgefallen, erscheinen stattdessen die normale Startfarbe und der Wechselplan. Siehe [Mehrkopfdruck](multi-head-printing#head-schedule-and-export).

## Pausen für Wechsel von Hand

Hat dein Drucker nur eine Düse und weder AMS noch Werkzeugwechsler, stelle **Filamentwechsel** in den **3D-Druckeinstellungen** auf **Von Hand**. Die 3MF-Datei pausiert dann bei jedem Wechsel aus der **Druckanleitung**, sodass du im Slicer keine Pausen hinzufügen musst. Das gilt für manuelle Modelle und normale Autofärbung. Flachdruck, Stapel pro Region und Mehrkopfmodelle bleiben bei **Automatisch**. STL-Dateien enthalten keine Pausen.

1. Lade die 3MF-Datei herunter und öffne sie als Projekt. Falls PrusaSlicer fragt, lass **Open as project** ausgewählt.
2. Wähle deinen eigenen Drucker und dein Filament. Bambu Studio und Orca-basierte Slicer verwenden den Pausenbefehl dieses Druckers. PrusaSlicer verwendet den Befehl für den Farbwechsel, meist `M600`.
3. Stelle die erste Schichthöhe aus der **Druckanleitung** ein. Die reguläre Schichthöhe ist im Modell gespeichert.
4. Slice das Modell und prüfe die Stopps am Schichtregler der Vorschau.

Lade vor dem Druck das Startfilament und bei jedem Stopp das angegebene Filament. Die Datei enthält nur ein Filament, daher kann der Slicer das ganze Modell in einer Farbe zeigen. Erscheinen keine Stopps, fehlt im Druckerprofil ein Pausenbefehl: Trage den Befehl ein, den dein Drucker unterstützt, zum Beispiel `M600` oder `M25`.

## Empfohlene Slicer-Einstellungen

Kromacut empfiehlt:

- Wandlinien: `1`
- Füllung: `100%`
- Schichthöhe: der unter **Druckanleitung** angegebene Wert
- Höhe der ersten Schicht: der unter **Druckanleitung** angegebene Wert

Ein [Druckprofil](3d-mode#print-profiles) schreibt deine eigenen Werte und die Profile deines Slicers in die 3MF.

Prüfe vor dem Drucken immer die Slicer-Vorschau. Höhen sind Näherungswerte, und Slicer können Schichtwechsel je nach Einstellung der ersten Schicht unterschiedlich darstellen.

Lass den Export bei **100 % Z-Skalierung** und verwende eine konstante Schichthöhe passend zum Modell. Eine veränderte Z-Skalierung oder variable Schichthöhen verschieben die physischen Übergänge und machen den kopierten Plan ungültig. Benötigst du eine andere Schichthöhe, stelle sie in Kromacut ein und erstelle das Modell neu. Auch eine XY-Skalierung verändert druckbare Details im Verhältnis zur Düse. Stelle die gewünschte Größe in Kromacut ein, damit die Linienbreitenprüfung diese Größe verwendet.

Prüfe kleine Inseln, Schrift, getrennte transparente Aussparungen, Grundschichten sowie Spül- und Priming-Anordnung im Slicer. Geglättete Konturen machen nicht jeden schmalen Strich druckbar. Die App kalibriert weder Fluss, Rückzug, Temperatur noch den mechanischen Aufbau deines Druckers.

## Speichern und Abbrechen

Die Desktop-App öffnet für Dateiexporte einen Dialog **Speichern unter**. Im Browser gelten dessen Download-Einstellungen; ob nach einem Speicherort gefragt wird, hängt also vom Browser ab. Das Abbrechen eines Dateidialogs sendet nichts an den Drucker. Während des Exports können das Schreiben der Geometrie und die Archivkomprimierung Zeit beanspruchen. Warte vor dem Schließen der App, bis das Speichern abgeschlossen ist.

In der Desktop-App erstellt **Im Slicer öffnen** im 3D-Downloadmenü dieselbe 3MF-Datei wie **3MF herunterladen** und öffnet sie ohne Dialog **Speichern unter** in deinem Slicer. Beim ersten Mal fragt Kromacut, welche App verwendet werden soll. Zur Auswahl stehen Bambu Studio, Orca Slicer, Snapmaker Orca, PrusaSlicer und UltiMaker Cura, wenn sie an ihrem üblichen Ort installiert sind, sowie **Systemstandard**, die Standard-App deines Systems für `.3mf`-Dateien. Mit **Durchsuchen** wählst du einen Slicer, der woanders installiert ist oder nicht aufgeführt wird. Schalte **Immer diesen Slicer verwenden** ein, damit die Frage beim nächsten Mal entfällt: Der Menüeintrag zeigt dann den Namen des Slicers, und **Slicer auswählen** im selben Menü ändert oder vergisst ihn. Auch die **Einstellungen** zeigen den gespeicherten Slicer, schon bevor ein Modell erstellt ist: **Ändern** speichert einen anderen, ohne etwas zu öffnen, und nach **Vergessen** fragt Kromacut wieder. Wurde der gespeicherte Slicer verschoben oder deinstalliert, fragt Kromacut erneut. Lege bei **Systemstandard** deinen Slicer vorher als Standard-App für `.3mf`-Dateien fest; sonst öffnet sich die Datei womöglich in einem 3D-Betrachter. Wenn der Slicer nicht gestartet werden kann, zeigt Kromacut einen Fehler an. Nutze dann **3MF herunterladen** und öffne die gespeicherte Datei manuell. Kromacut legt diese Kopie in seinem Cache-Ordner ab und kann sie nach einem Tag entfernen. Speichere das Projekt deshalb im Slicer, wenn du es behalten willst. Im Browser nutzt du **3MF herunterladen** und öffnest die heruntergeladene Datei in deinem Slicer.

## Exporttipps

- Erstelle das Modell nach geänderten 3D-Einstellungen neu.
- Verlasse dich nicht allein auf die Begrenzung der sichtbaren Schichtvorschau; der Export enthält das vollständige Modell.
- Ist das Netz zum Erstellen oder Slicen zu aufwendig, schneide die Quelle in 2D zu oder verringere ihre Auflösung und reduziere unnötige Farbbereiche. Eine größere **Pixelgröße** vergrößert dieselben Pixel; sie verringert weder deren Anzahl noch vereinfacht sie das Netz.
- Sind Wechselanweisungen wegen zu vieler Farben deaktiviert, gehe zurück zu [Farben reduzieren](reducing-colors#image-colors).

Weiter: [Einstellungen und Steuerung](settings-and-controls).
