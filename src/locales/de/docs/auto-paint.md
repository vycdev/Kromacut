---
title: Steuerung der Autofärbung
slug: auto-paint
order: 62
description: Filamentdaten, druckbare Details, Farbabstimmung, Höhenbegrenzungen und Zuverlässigkeit.
---

# Steuerung der Autofärbung

Die Autofärbung sagt das Aussehen dünner, übereinanderliegender Filamentschichten voraus und wählt druckbare Höhen für das vorbereitete Bild. Mehrere sichtbare Farben können durch unterschiedliche Dicken desselben physischen Filaments entstehen. Zwanzig Bildfarben benötigen daher nicht zwangsläufig zwanzig Spulen.

Die Autofärbung ist der erste Tab im 3D-Modus, und neue Nutzer starten dort. Kromacut merkt sich, ob du zuletzt **Autofärbung** oder **Manuell** verwendet hast. Lege [physische Größe, Schichthöhen und effektive Linienbreite](3d-mode#3d-print-settings) fest, füge tatsächlich verfügbare Filamente hinzu, warte auf die Berechnung und klicke auf **3D-Modell erstellen**. Eingaben lösen automatisch eine Neuberechnung aus; die angezeigte Geometrie aktualisiert sich erst beim Erstellen.

Solange noch keine Filamente vorhanden sind, wähle **Community-Profile durchsuchen**, um ein [Community-Profil](#community-profiles) herunterzuladen, oder füge eigene Spulen hinzu.

## Große Paletten und Abbrechen

Die Suchzeit hängt von der Anzahl verschiedener Zielfarben ab, nicht nur von den Bildmaßen. Ab 1.024 Zielfarben zeigt der erweiterte Farbabgleich Hinweise und wartet auf **Autofärbung starten**. Bei Fotos zuerst **2D → Farben reduzieren → Anwenden** mit 16–32 Farben versuchen. **Gesamtlimit für Wiederholungen** ausschalten oder **Schnell** und **Kompakt** wählen reduziert ebenfalls den Suchaufwand; diese Optionen können das Ergebnis ändern. Die Abkürzung setzt alle drei Optionen und wartet weiterhin auf den Start. Farben werden nicht automatisch reduziert. Der Schwellenwert ist ein Hinweis aus Messungen mit ausgewogener Suche und Wiederholungen, keine Zeitgrenze; kleinere Paletten können bei tieferer Suche oder mehr Filamenten ebenfalls langsam sein. Mit **Schattierung erhalten** unter **Details**, dem Standard für neue Einstellungen, werden ähnliche Farben für die Suche gruppiert, sodass sie von selbst startet.

Während der Filamentsuche beendet **Autofärbung abbrechen** den Hintergrundprozess. Die Suche bleibt bis **Autofärbung starten** oder einer Einstellungsänderung gestoppt. Einstellungsänderungen und der Wechsel zu 2D brechen laufende Arbeit ebenfalls ab. Die Fortschrittsanzeige ist keine Zeitschätzung. Beim Abbrechen entsteht kein neues Modell; eine frühere Vorschau kann sichtbar bleiben. Nach dem Berechnen **3D-Modell erstellen** wählen.

## Filamenteingaben

| Steuerelement | Eingabe oder Aktion | Wirkung |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Filament hinzufügen** | Die [Filamentbibliothek](#filament-library) öffnen und ein Filament ankreuzen oder ein neues anlegen. | Fügt ein verfügbares Material hinzu, keinen physischen Druckerschacht. |
| **Farbfeld / Hex** | Die deckende Filamentfarbe auswählen oder einen Hex-Wert eingeben. | Ändert Mischfarben und exportierte Materialfarbe. Gib die tatsächliche Spulenfarbe an, keine gewünschte Ausgabefarbe. |
| **Name** | Die Spule sinnvoll benennen. | Identifiziert sie. Ein leerer Name wird durch eine automatische farbbasierte Bezeichnung ersetzt. |
| **HD** | Deckdistanz unter Auflicht, 0,01 bis 2 mm. | Kürzere HD verdeckt untere Farben schneller. Längere HD benötigt mehr Dicke und lässt bei gleicher Dicke mehr durch. |
| **Status-Chip** | **Schätzung** (auf schmalen Smartphones als Zauberstab) oder eine kalibrierte Zuverlässigkeitsangabe prüfen; per Mauszeiger RGB-Kanalwerte anzeigen. Ein Klick öffnet das HD-Menü der Zeile. | Beschreibt die HD-Datenlage dieser Zeile, nicht die Genauigkeit des gesamten Bildes. |
| **Eines von meinen verwenden…** | Vergleiche im Menü des Status-Chips den Plan mit einem Filament, das du besitzt. | Ersetzt das Filament erst, wenn du zustimmst. Siehe [Eines deiner eigenen Filamente verwenden](#use-one-of-your-own-filaments). |
| **Dieses Filament kalibrieren…** | Im Menü des Status-Chips **Kalibrieren** mit diesem Filament bereits ausgewählt öffnen. | Physische Daten nur für diese Spule erfassen. |
| **HD aus Farbe schätzen** | Im Menü des Status-Chips die HD aus der Farbfeldfarbe schätzen. | Ein Ausgangswert, keine Messung. |
| **Aus TD umrechnen…** | Im Menü des Status-Chips herkömmliche Transmission Distance für Lithophanien/Hinterleuchtung eingeben und **Umrechnen** drücken. | Rechnet ungefähr TD × 0,1 um, rundet auf 0,01 mm und begrenzt auf den HD-Bereich. Einen HD-Wert nicht erneut umrechnen. |
| **Filament entfernen** | Im Menü des Status-Chips die Zeile entfernen. | Das Filament steht nicht mehr zur Verfügung. Gespeicherte Profile bleiben bis zum Speichern unverändert. |
| **Kalibrieren** | Deckdistanz, Palettenprobe oder Stapelmatrix öffnen. | Physische Daten gemäß [Kalibrierabläufe](calibration-workflows) erfassen. |

Das Übernehmen eines HD-Werts, Umrechnen von TD oder Verwenden von **HD aus Farbe schätzen** löscht die gespeicherte HD-Kalibrierung dieser Zeile. Wird die Farbe eines kalibrierten Filaments geändert, wird dessen Kalibrierung inaktiv und eine farbbasierte Schätzung verwendet. Die Rückkehr zur gemessenen Farbe kann erhaltene Kalibrierung wieder aktivieren, sofern sie zwischenzeitlich nicht gelöscht oder ersetzt wurde. Eine Namensänderung ist keine Messung. Name, Marke und Farbe bearbeitest du in der [Filamentbibliothek](#filament-library); klicke dazu auf den Namen des Filaments.

Gemessenes Kanalverhalten beeinflusst sowohl die vorhergesagte Farbe als auch die Übergangsdicke. Gehe bei verändertem Material oder Prozess nicht davon aus, dass die alte Vorschau weiterhin bestätigt ist.

## Filamentbibliothek

Die Bibliothek führt jedes Filament einmal auf, für alle deine Profile. Öffne sie mit **Filament hinzufügen**, über den Namen eines Filaments oder mit **Filamentbibliothek…** im Menü **⋯**. Filamente aus gespeicherten, importierten und heruntergeladenen Profilen kommen automatisch hinein. Filamente aus einem geöffneten Projekt kommen erst hinein, wenn du ihren Namen anklickst oder sie in einem Profil speicherst. Gleicher Name, gleiche Marke und gleiche Farbe gelten als dasselbe Filament.

- Ein **angekreuztes** Filament wird im aktuellen Profil verwendet.
- **Name, Marke und Farbe** gehören zum Filament. Eine Änderung gilt für jedes gespeicherte Profil, das es verwendet. Eine neue Farbe macht die für die alte Farbe erfassten Messungen inaktiv.
- Die **Start-HD** wird kopiert, wenn du das Filament zu einem Profil hinzufügst. Danach gehören HD und Kalibrierung zum Profil: Eine Kalibrierung in einem Profil ändert kein anderes.
- **Importieren…** übernimmt Filamente aus einem Profil oder einer HueForge-Spulenliste, ohne ein Profil anzulegen. **Exportieren** speichert die ganze Bibliothek als `.kfil`-Datei.
- **Löschen** ist möglich, sobald kein Profil das Filament mehr verwendet.

### Slicer-Einstellungen

Ein Filament kann optionale Slicer-Einstellungen mitbringen, die für dieses Filament in die 3MF geschrieben werden. Mit **Slicer-Vorgabe** wird nichts geschrieben.

- **Slicer-Profil** nennt ein Filamentprofil, das dein Slicer bereits hat. Die 3MF öffnet sich mit diesem Profil und allen seinen Einstellungen, also so nah wie möglich an deinem gewohnten Setup. Gib den Namen genau so ein, wie ihn der Slicer anzeigt.
- **Hier festlegen** schreibt nur die Werte, die du einträgst. Eine leere Temperatur für die erste Schicht folgt den übrigen Schichten, und **Bett** gilt für jeden Plattentyp.

Kennt der Slicer das genannte Profil nicht, verwendet er seine allgemeinen Vorgaben. Bei einem Mehrkopfdrucker erhält jeder Kopf die Einstellungen des Filaments, mit dem er beginnt. Stehen **Filamentwechsel** auf **Von Hand**, nutzt der ganze Druck die Einstellungen des ersten Filaments. Bambu Studio liest Filamenteinstellungen nur zusammen mit einem [Druckprofil](3d-mode#print-profiles), das deinen Drucker nennt, oder bei Wechseln **Von Hand**. Kalibrierdrucke enthalten diese Einstellungen nicht. Prüfe die Temperaturen vor dem Druck im Slicer. Filamente, die sich Farbe und Slot teilen, brauchen dieselben Einstellungen, sonst werden keine geschrieben.

## Eines deiner eigenen Filamente verwenden

Um statt eines Filaments aus der Liste eines zu drucken, das du besitzt, öffne das Menü seines Status-Chips und wähle **Eines von meinen verwenden…**. Nach dem Öffnen eines Projekts zählt ein Hinweis über der Liste die Filamente, die in deiner Bibliothek fehlen. **Meine verwenden…** beginnt dort mit dem ersten.

- Die ähnlichsten Filamente deiner Bibliothek stehen oben, nach Farbe und Deckdistanz. **Ähnlich** bedeutet eine ähnliche Farbe und höchstens die doppelte oder halbe HD. Ein Hinweis erscheint, wenn keines ähnlich ist. **In Verwendung** kennzeichnet ein Filament, das schon in der Liste steht; wählst du es, bleibt ein Filament weniger.
- Die Autofärbung plant neue Schichten für das gewählte Filament. **Jetzt** und **Mit …** zeigen das Bild, das jeder Plan druckt, genauso vorhergesagt wie das 3D-Modell, mit mittlerem Farbabstand zum Bild (ΔE, niedriger ist besser), Höhe und Wechseln.
- Ein nicht kalibriertes Filament ist als weniger sicher gekennzeichnet. [Kalibriere es](calibration-workflows), bevor du dich auf das Bild verlässt.
- Nichts ändert sich, bis du **… verwenden** drückst. Dann nimmt das Filament den Platz des alten ein, auch als Basisschicht oder Füller. Ein gespeichertes Profil bleibt, wie es ist, bis du es speicherst. **Rückgängig** holt das alte Filament und seinen Plan zurück, solange du die Liste nicht wieder änderst.

Das geht nur mit der Autofärbung, denn der Modus Manuell druckt Bildfarben und hat keine Filamentliste. Bei einem Bild mit sehr vielen Farben startest du die Planung mit **Autofärbung starten**.

## Filamentprofile

Das Laden eines gespeicherten Profils ersetzt das Arbeits-Filamentset. **Ungespeicherte Änderungen** bedeutet, dass das aktuelle Set vom ausgewählten Profil abweicht. **Speichern** steht neben dem Profilmenü; die Schaltfläche **⋯** enthält die übrigen Aktionen.

| Aktion | Ergebnis |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Speichern**                                | Überschreibt das ausgewählte Profil mit dem aktuellen Set. Deaktiviert ohne Änderungen. Ohne ausgewähltes Profil fragt es nach einem Namen und speichert ein neues. |
| **Als neues Profil speichern** | Einen nichtleeren Namen eingeben, um das aktuelle Set als separates Profil zu speichern. |
| **Profil umbenennen**              | Ändert die Bezeichnung, nicht die Filamente. Ohne ausgewähltes Profil nicht verfügbar. |
| **Importieren → Aus Datei…** | Natives `.kfil`, älteres `.kapp`, JSON oder unterstützte HueForge-Spulen-CSV/TSV einlesen. |
| **Importieren → Community-Profile…** | Ein von anderen Nutzern geteiltes Profil herunterladen. Siehe [Community-Profile](#community-profiles). |
| **Als .kfil-Datei exportieren**                    | Exportiert das aktuelle Set. Desktop öffnet Speichern unter, Browser nutzt seinen Downloadablauf. Abbrechen ändert keine Kalibrierung. |
| **Profil löschen**              | Entfernt das gespeicherte Profil. Bei Bedarf zuerst eine Sicherung exportieren. |

Wenn du aus dem ausgewählten Profil nur Filamente entfernst, nutzt die Autofärbung weiterhin kompatible Matrixmessungen für Rezepte, deren Basis und Schichten nur die übrigen Filamente verwenden. Andere ungespeicherte Änderungen deaktivieren die Erscheinungsdaten des Profils. Palettenproben benötigen das unveränderte Profil. Der Export dieser Änderungen erstellt ein separat benanntes Profil ohne inkompatible Erscheinungsdaten des alten Sets. Aktive HD-Kalibrierung je Filament ist von Matrix- und Probendaten auf Profilebene getrennt. Siehe [Profilkompatibilität und Importverhalten](settings-and-controls#filament-profile-files).

### Community-Profile

**Importieren → Community-Profile…** listet Filamentprofile auf, die über das GitHub-Repository von Kromacut geteilt wurden. **Herunterladen** speichert eines als dein eigenes Profil und wählt es aus; danach funktioniert es offline und lässt sich wie jedes andere Profil bearbeiten. Jeder Eintrag zeigt Drucker, Düse, Schichthöhen, Hintergrund und Beleuchtung, mit denen er gemessen wurde.

Auch die früheren integrierten Vorlagen sind dort zu finden. **Snapmaker U1 · SnapSpeed PLA** enthält vier Matrizen, die auf einem U1 mit weißem, schwarzem, gelbem und rotem PLA bei 0,08 mm Schichthöhe und 0,2 mm für die erste Schicht gemessen wurden; stelle dieselben Schichthöhen ein, um sie zu nutzen. **Bambu Lab PLA Basic (estimated)** verwendet beworbene Farben und geschätzte HD-Werte: Entferne Farben, die du nicht besitzt, und kalibriere deine Spulen.

Unter [Community-Profile und -Paletten](community-profiles) erfährst du, was die Angaben bedeuten und wann du selbst kalibrieren solltest.

## Normale Farbabstimmung

Ist **Verbesserte Farbabstimmung ausgeschaltet**, sortiert Kromacut die Filamente nach Helligkeit von dunkel nach hell und berechnet ihre Übergänge. Die Reihenfolge des Hinzufügens wird nicht übernommen. Auch die Zuordnung von Bild zu Höhe verwendet die Helligkeit: Sie normiert diese zwischen dem dunkelsten und hellsten nichttransparenten Bildpixel, legt diesen Bereich zwischen Grundlagenoberfläche und Stapeloberseite und rastet dann auf druckbare Schichten ein. Mit einer **Basisschicht** landen die dunkelsten Pixel auf der dunkelsten vorhergesagten Oberfläche statt auf der nackten Basis, die heller sein kann. Zwei unterschiedliche Farbtöne gleicher Helligkeit können daher unabhängig von ihrem Farbton dieselbe Höhe erhalten. Wiederholungen und Optimierungseinstellungen sind inaktiv.

Nutze diese einfachere Ausgangsmethode für helligkeitsgeführte Reliefs. Die verbesserte Abstimmung berücksichtigt die Bildfarbe sowohl bei der Materialreihenfolge als auch bei der Zuordnung druckbarer Farben und ist deshalb geeignet, wenn Farbtonunterschiede wichtig sind.

## Maximale Höhe

Leere **Maximale Höhe** oder drücke **Auto**, um die berechnete, am Schichtraster ausgerichtete Stapelhöhe zu verwenden. Das Feld erlaubt 0,5 bis 20 mm. Die Grenze ist ein Höchstwert, kein Zielwert; das Ergebnis kann kürzer sein.

Eine Grenze zwischen gültigen Schichtgrenzen wird abgerundet. Sind normale Übergänge zu hoch, staucht Kromacut sie und zeigt zum Vergleich die automatische Höhe.

![Automatische und höhenbegrenzte Stapel behalten die deckende Grundlage, während obere Übergänge kürzer werden.](15_transition_height.svg)

_Schematische Darstellung. Farbbänder kennzeichnen Materialabschnitte, nicht das vorhergesagte Mischfarbenaussehen._

Ohne **Basisschicht** muss die Grundlage weiterhin etwa 95 % Deckkraft in jedem modellierten RGB-Kanal erreichen. Eine zu niedrige Grenze verwirft den Stapel, statt einen durchscheinenden Untergrund als deckend zu behandeln. Erhöhe die Grenze oder verwende ein für die Grundlage geeignetes Filament mit kürzerer HD. Mit einer Basis kann die erste Farbe dünn bleiben und die Basis durchscheinen lassen, und die Maximale Höhe schließt die Basis ein.

Stauchung kann nützliche Zwischenfarben entfernen. Sie skaliert nicht einfach ein ansonsten identisches Bild gleichmäßig. Beim **Flachdruck** ist der transparente Träger zusätzliche Geometrie, und die Anordnung der ersten Schicht unterscheidet sich vom Relief. Prüfe die vollständigen **Modell**-Abmessungen und die Dicke im Slicer; Maximale Höhe ist nicht die Plattendicke einschließlich Träger.

## Druckbare Details

Stelle [**Linienbreite** unter **3D-Druckeinstellungen**](3d-mode#effective-line-width) auf die geplante Extrusionsbreite des Slicers, nicht auf Düsendurchmesser oder Pixelgröße. Die Breitenwarnungsvorschau der Autofärbung und die optionale Bereinigung isolierter Punkte nutzen denselben Wert; ihre Steuerelemente bleiben hier.

Stell dir einen **zwei Pixel breiten violetten Streifen** auf blauem Hintergrund vor. Bei **0,10 mm/Pixel** ist er **0,20 mm breit**. Ist die geplante Extrusionslinie **0,40 mm breit**, ist der Streifen schmaler als die Linie. Kromacut kann ihn als **gefährdet** markieren, erhält ihn aber auch bei aktivierter Bereinigung. Ein schmaler sichtbarer Bildbereich kann Teil einer viel breiteren darunterliegenden Materialschicht sein; Slicer-Bahnen können Details erhalten, die diese reine Bildprüfung markiert.

![Ein zwei Pixel breiter violetter Streifen ist schmaler als die geplante Extrusionsbreite. Gelborange ist eine Breitenwarnung, keine Filamentfarbe. Die Bereinigung isolierter Punkte erhält den Streifen und ersetzt nur einen winzigen eingeschlossenen rosa Punkt durch Blau.](13_printable_detail.svg)

_Dies ist eine Breitenschätzung, keine exakte Slicer-Bahn. Die Farbbalken vergleichen Breiten; die Quadrate zeigen das Beispielbild._

**Isolierte Farbpunkte auslassen** bietet zwei Möglichkeiten:

- **Aus:** Alle Quellpixel bleiben in der Eingabe der Autofärbung erhalten, einschließlich jedes hervorgehobenen Bereichs.
- **Ein:** Nur Farben, die ausschließlich in winzigen, kompakten, eingeschlossenen Punkten vorkommen, werden vor Abstimmung und Modellerzeugung durch die umgebende breitere Farbe ersetzt. Die gesamte Ausdehnung eines Punkts muss kleiner als die effektive Linienbreite sein. Es muss genau eine eindeutige umgebende Farbe mit einem breiteren Bereich geben. Kommt dieselbe Quellfarbe irgendwo im Bild auch in einer Linie oder einem größeren Bereich vor, bleibt sie überall erhalten.

Dünne Linien, diagonale Verbindungen, an größere Bereiche angeschlossene Verzweigungen, Details am Bildrand sowie Punkte neben Transparenz oder mehreren Farben bleiben erhalten. Die Bereinigung macht niemals einen Pixel zum Loch und bearbeitet dein ursprüngliches 2D-Bild nicht. Sie ist bewusst vorsichtig und kann unerwünschte Punkte übriglassen; für umfassendere Bildbearbeitung nutze die [2D-Bereinigung](dedithering-cleanup).

Mit **Vorschau** kannst du Folgendes prüfen:

- **Gefährdet:** Gelborange markiert schmale Quellfarbbereiche neben breiteren Farben; Rosa markiert schmale Bereiche ohne breiteren Nachbarn. Andere Pixel werden abgedunkelt. Dies sind Warnungen, keine Vorhersage, dass ein Detail nicht gedruckt werden kann.
- **Ergebnis:** Die Pixel, die die Autofärbung nach der optionalen Bereinigung erhält. Keine Slicer-Vorschau und keine Druckbarkeitsgarantie.
- **Zu dünn / geeignet / ausgelassen:** Der Anteil des Bildes, der überall noch schmaler als die Linienbreite ist, die Pixel, die die Regeln für isolierte Punkte erfüllen, und die tatsächlich ersetzte Anzahl. **Markierte Pixel erhalten** zählt ausdrücklich Warnungen, die das Bild nicht verändern.

Werden geeignete Punktfarben ausgelassen, zählt die Autofärbung die Zielfarben und plant den Stapel anhand des bereinigten Bildes. Das Entfernen einer ganzen Zielfarbe kann die Zuordnung anderswo verändern; prüfe daher das neu erstellte Ergebnis. Ein Warnungsanteil größer null bei **0 ausgelassenen Pixeln** bedeutet, dass die Bereinigung sämtliche Quelldetails erhalten hat.

Lass die Autofärbung nach dem Umschalten fertig rechnen und klicke erneut auf **3D-Modell erstellen**. Die Analyse misst zusammenhängende Quellfarbbereiche, keine physischen Materialschichten, Wände, Füllungen oder Extrusion mit variabler Breite. Prüfe stets die geslicten Bahnen. Gehen dort tatsächlich Details verloren, vergrößere das Modell in XY, verbreitere sie in 2D oder wähle eine feinere Extrusionsbreite, die Drucker und Slicer unterstützen.

## Verbesserte Farbabstimmung

Die verbesserte Abstimmung sucht Materialfolgen für die aktuelle 2D-Palette. Filamente ohne nützlichen Beitrag zur Abdeckung können entfallen. Acht verfügbare Spulen müssen nicht acht Abschnitte erzeugen. In neuen Einstellungen ist sie eingeschaltet. Früher gespeicherte Einstellungen und Projekte behalten ihre Auswahl.

Die Optimierung reduziert die vorbereitete Palette nicht heimlich erneut. Mehr Quellfarben benötigen mehr Arbeit. Bereite das Bild unter [Farben reduzieren](reducing-colors) vor und beurteile sein erreichbares Aussehen anschließend in 3D.

Das Ausschalten der verbesserten Abstimmung schaltet auch **Details** aus. Neue Berechnungen brechen ältere ab; Fortschrittsangaben sind Näherungen. Eine fehlgeschlagene Berechnung kann nicht auf einen unzusammenhängenden manuellen Stapel zurückfallen. Ein älteres erstelltes Modell kann sichtbar bleiben, bis ein gültiges neues Ergebnis erstellt wird.

### Gesamtlimit für Wiederholungen

Wähle **Aus** oder bis zu **2, 4, 6, 8 oder 12 zusätzliche Vorkommen** für den gesamten Stapel. Dies ist weder eine Erlaubnis je Filament noch eine genaue Wechselanzahl. Schwarz → Gelb → Schwarz verwendet ein zusätzliches Vorkommen von Schwarz. Die Rückkehr zu einem Material über einem neuen Untergrund eröffnet einen weiteren möglichen Mischpfad.

![Ein gemeinsames Wiederholungsbudget und eigenständige Zielzuordnungen im Vergleich zum Zusammenführen verworfener Farben.](14_repeats_separation.svg)

_Schematische Folgen und Zuordnungen, keine Materialvorhersagen._

Mehr Wiederholungen erlauben eine breitere Suche und möglicherweise mehr Materialwechsel beim Drucken. Das Budget ist eine Obergrenze. Unnötige Abschnitte können entfallen.

### Details

**Details** legt fest, was geschieht, wenn mehrere Bildfarben gleich gedruckt würden.

| Auswahl | Wirkung |
| --- | --- |
| **Schattierung erhalten** | Der Standard für neue Einstellungen. Hält benachbarte Bildfarben auseinander, damit Gesichter und Himmel ihre Form behalten. Manche Farben passen etwas weniger genau. |
| **Ähnlichste Farben** | Gibt jeder Bildfarbe ihre ähnlichste druckbare Farbe. Ähnliche Töne können als eine einheitliche Fläche gedruckt werden. |
| **Dithering** | Wie **Ähnlichste Farben**, dazu kleine Blöcke in benachbarten Höhen. Siehe [Höhen-Dithering](#height-dithering). |
| **Farbtrennung** | Gibt jeder Bildfarbe eine eigene druckbare Farbe innerhalb einer Fehlergrenze. Geeignet für Logos und Schrift. |

Deine Filamente und die Anzahl der Schichten begrenzen weiterhin, wie viele Töne druckbar sind. Bei zwei Filamenten druckt **Schattierung erhalten** in der Regel das dunklere zuerst. Wenn eine exakte Farbe wichtiger ist als die Schattierung, vergleiche mit **Ähnlichste Farben**.

### Farbtrennung erhalten

Normale Abstimmung kann unterschiedliche Bildfarben derselben Ausgabe zuordnen. Wähle unter **Details** die Option **Farbtrennung**, wenn diese Unterschiede wichtig sind, etwa bei Schrift vor ihrem Hintergrund oder benachbarten Gesichtstonwerten.

**Grenze für eindeutige Zuordnung (ΔE)** ist der feste maximale Farbunterschied, innerhalb dessen eine Bildfarbe eine eigene druckbare Ausgabe erhalten darf. Bereich: 1 bis 100; Standard: 6. Kleinere Werte verlangen genauere Entsprechungen und sind schwerer einzuhalten. Höhere Werte erlauben mehr Fehler, erzeugen aber keine besseren physischen Filamente.

**Eindeutige Zuordnung für jede Farbe verlangen** ist standardmäßig aktiviert. Unvollständige Zuordnungen schlagen fehl. Deaktiviere die Option für eine **Teilpalette**: Nicht zugeordnete Farben verlieren ihre eigene Ausgabe und werden mit erhaltenen Zuordnungen zusammengeführt. Das Bild bleibt gefüllt, verliert aber Unterschiede. Ist keine Farbe geeignet, schlägt auch der Teilmodus fehl, weil kein Ziel zum Zusammenführen übrigbleibt.

Nach einer Berechnung zeigt eine einzeilige Zusammenfassung unter diesen Einstellungen, wie viele Farben erhalten blieben und das schlechteste erhaltene ΔE. **Details** öffnet die vollständige Aufschlüsselung in der Ansicht **Ergebnisse**.

Die Optimierung maximiert zuerst erhaltene Farben und die Abdeckung des Quellbilds. Danach bevorzugt sie weniger zusätzliche Vorkommen, weniger Materialabschnitte und weniger physische Schichten, erst anschließend geringere Fehler innerhalb der Grenze. Wiederholungsbudgets werden schrittweise untersucht; die Suche kann enden, sobald alle Farben erhalten sind. Eine abschließende Löschprüfung entfernt einzelne Abschnitte, die diese Prioritäten nicht verbessern.

Bei einem Fehlschlag im strikten Modus erwäge weniger 2D-Farben, mehr Höhe oder Wiederholungen, ein weiteres geeignetes Filament, eine größere ΔE-Grenze oder teilweises Zusammenführen. Wähle den tatsächlich gewünschten Kompromiss, statt eine Grenze nur zum Ausblenden der Fehlermeldung zu erhöhen.

**Details** hat immer nur eine Auswahl, daher lässt sich die Farbtrennung nicht mit **Schattierung erhalten** oder **Dithering** kombinieren.

## Höhen-Dithering

Höhen-Dithering kann Rundungsfehler auf kleine Blöcke mit benachbarten druckbaren Höhen verteilen, wenn seine Eingabe Höhen zwischen den verfügbaren Schichtgrenzen enthält. Diese Höhenunterschiede können aus Betrachtungsabstand Zwischentöne andeuten. Die Funktion benötigt die verbesserte Abstimmung und wirkt auf die exportierte Höhenkarte, nicht auf das 2D-Quellbild. Wähle dafür unter **Details** die Option **Dithering**.

![Der Mechanismus des Höhen-Ditherings bei Zwischenhöhen: direktes Einrasten im Vergleich zur Verteilung des Rundungsfehlers auf benachbarte druckbare Höhen.](16_height_dithering.svg)

_Schematischer Mechanismus, kein garantiertes Vorher-nachher-Ergebnis. Unterschiedliche Oberhöhen bedeuten keine zusätzlichen Spulenfarben._

Bei aktiviertem Dithering sucht die Autofärbung eine Zwischenhöhe zwischen der ausgewählten und einer direkt benachbarten druckbaren Schicht, wenn deren Mischung die vorhergesagte Farbübereinstimmung verbessert. Exakte Farbtreffer und kalibrierte Zielzuordnungen behalten ihre Höhe; Bereiche ohne sinnvolle benachbarte Mischung bleiben unverändert. Erstelle das Modell nach einer Änderung neu und vergleiche Vorschau und Slicer-Ergebnis. Ohne Dithering gilt wieder die normale diskrete Zuordnung.

Die Punktgröße richtet sich nach **Linienbreite** in den **3D-Druckeinstellungen** im Verhältnis zur **Pixelgröße**, gerundet auf eine ganzzahlige Pixelblockgröße. Das ist eine Näherung, keine exakte Mindestbreitengarantie. Randbereiche werden anders behandelt, um Grenzartefakte zu verringern. Prüfe im Slicer auf winzige Inseln und zusätzliche Leerfahrten.

Wo Zwischenhöhenfehler vorhanden sind, kann die Umverteilung großflächige Tonwerte verbessern, während kleine Grafiken unruhiger oder die Geometrie aufwendiger werden. Sie erweitert keinen fehlenden Farbumfang und bestätigt keine ungestützte Kalibrierung. Entstehen viele kleine Bereiche, kann die Kombination mit dem Flachdruck besonders teuer sein, da diese Bereiche jede vollflächige Schicht gemeinsam belegen.

## Optimierungseinstellungen

![Gleichmäßige, mittige und randbetonte Priorität am selben Bild; höheres Übergangsdetail zeigt mehr mögliche Höhenoptionen.](18_optimizer_choices.svg)

_Schematische Gewichte und Optionen, keine gemessenen Farben oder exakten Schichtzahlen. Abgedunkelte Bereiche erhalten weniger Priorität, werden aber nicht aus dem Bild entfernt._

| Steuerelement | Auswahl und Wirkung |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Algorithmus** | **Schnell:** engere, schnellere Suche. **Ausgewogen:** allgemeiner Standard. **Gründlich:** tiefere Verfeinerung von mehreren Startpunkten. **Tief:** breitere, aufwendigere Suche. **Exakte Grundreihenfolge:** zutreffende Reihenfolgen ohne Wiederholung vollständig durchgehen. |
| **Bereichspriorität** | **Gleichmäßig:** gleiches Pixelgewicht. **Mitte stärker gewichten:** Farben nahe der Mitte bevorzugen. **Ränder stärker gewichten:** Farben nahe den Bildrändern bevorzugen. Ändert Zuordnungsprioritäten, nicht Zuschnitt oder Extrusion. |
| **Wichtiger Bereich** | **In 2D markieren** öffnet das Werkzeug, mit dem du markierst, was am besten passen soll. Der Regler legt fest, wie stark die Markierung zählt, standardmäßig 50 %. Siehe [Wichtiger Bereich](#important-area). |
| **Übergangsdetail** | **Kompakt (80 %)**, **Detailliert (90 %, Standard)** und **Maximum (95 %)** legen Deckkraft-Endpunkte der Übergänge fest. Höhere Werte erlauben höhere Übergänge und mehr druckbare Zwischenfarben, begrenzt durch frühe Konvergenz und Höhenlimit. |
| **Startwert (optional)** | **Automatisch** verwendet einen stabilen, aus den Eingaben abgeleiteten Startwert. Gib eine Ganzzahl ein, um eine andere deterministische Suche zu vergleichen; leere das Feld für Automatisch. Kein Qualitätsregler. |

Übergangsdetail beeinflusst obere Materialübergänge, nicht die erforderliche deckende Grundlage. Es erhöht weder die Bildauflösung noch verringert es die Linienbreite. Zusätzliche Übergangsfarben müssen dem aktuellen Bild nicht helfen.

Bei gleichem Startwert behalten höhere heuristische Stufen das beste Ergebnis der niedrigeren Stufe bei, außer mit **Schattierung erhalten**. Es bleibt dennoch eine Optimierung von Vorhersagen. Exakte Grundreihenfolge prüft bei acht Filamenten 109.600 nichtleere Reihenfolgen, bei neun 986.409. Wiederholungen verwenden eine separate Verfeinerung, keinen vollständigen Beweis über jeden wiederholten Stapel.

## Wichtiger Bereich

Markiere ein Gesicht oder eine Beschriftung [in 2D](loading-images#mark-the-important-area), und die Autofärbung bevorzugt die Farben dort. Die markierten Pixel teilen sich den Prozentsatz am Regler und das ganze Bild den Rest, sodass eine kleine Markierung so viel zählt wie eine große. Mit mehr Filamenten bewirken Markierungen mehr; mit nur zwei ändern sie selten etwas.

Ist **Verbesserte Farbabstimmung** eingeschaltet, plant die Autofärbung einmal ohne und einmal mit den Markierungen. Der zweite Plan gilt nur, wenn der markierte Bereich näher herankommt. Unter **Ergebnisse** stehen beide Werte für den markierten Bereich und für den Rest des Bildes, damit du siehst, was der Rest dafür einbüßt. Markierungen zählen pro Farbe: Eine Wand in derselben Farbe wie ein Gesicht ändert sich mit. Mit **Schattierung erhalten** verstärken Markierungen dort auch die Schattierung, sodass ein markiertes Gesicht weniger flach wirkt.

- Normale Modelle und **Flachdruck** brauchen **Verbesserte Farbabstimmung**. Ohne sie bestimmt die Helligkeit die Schichten, und Markierungen ändern nichts.
- **Stapel pro Region** und **Mehrkopfmodus** nutzen die Markierungen mit und ohne sie. Dort werden die fertigen Modelle verglichen, deshalb zeigen die **Ergebnisse** den markierten Bereich erst, wenn du das Modell erstellt hast.

## Ergebnisansicht

Nach der Berechnung der Autofärbung zeigt der rechte Bereich einen Umschalter **3D-Modell** / **Ergebnisse**. **Ergebnisse** öffnet sich, sobald zum ersten Mal Ergebnisse vorliegen, und jedes **3D-Modell erstellen** wechselt zurück zu **3D-Modell**. Eine Neuberechnung behält die gewählte Ansicht bei. Auf Smartphones füllen die **Ergebnisse** den Bildschirm und öffnen sich nur, wenn du sie auswählst. Oben stehen dein Bild und der vorhergesagte Druck; ziehe den Trenner, um beide zu vergleichen.

| Abschnitt | Inhalt |
| --------- | ------ |
| **Zusammenfassung** | Wie gut die Farben übereinstimmen und ob sie kalibriert sind, außerdem durchschnittlicher ΔE, Sicherheit und Stapelhöhe. |
| **Wichtiger Bereich** | Erscheint, wenn Markierungen das Modell ändern können: durchschnittliches ΔE im markierten Bereich und im Rest des Bildes, ohne und mit Markierung. |
| **Nächster Schritt** | Was als Nächstes zu tun ist: eine Palettenprobe für die größten simulierten Farben drucken, eine Validierungsprobe abschließen oder ein anderes Filament ausprobieren. Auch **Nächstes Filament empfehlen** befindet sich hier. |
| **Farben** | Jede Bildfarbe neben ihrer vorhergesagten Druckfarbe, mit ΔE, Herkunft der Vorhersage und Bildanteil. Die schlechteste Farbe ist markiert. Sortiere die Liste nach **Größte Fläche** oder **Größte Abweichung**. |
| **Typisch** / **95. Perzentil** / **Schlechtester Wert** | **Typisch** ist der flächengewichtete Median-ΔE des Bildes. Höchstens 5 % der Bildfläche mit Vorhersage sind schlechter als das **95. Perzentil**. **Schlechtester Wert** ist die einzelne schlechteste Farbe. |
| **Übergangszonen** und **Details** | Standardmäßig eingeklappt, der farbige Balken des Filamentstapels ist aber immer sichtbar. Details enthält die Aufschlüsselung der Farbtrennung sowie die unten beschriebenen Faktoren der Ergebniszuverlässigkeit, das Erscheinungsmodell und Optimierungsstatistiken. |

Klicke in der Liste **Farben** auf eine Farbe, um zu sehen, wo sie im Bild vorkommt.

ΔE vergleicht eine Zielfarbe mit der Vorhersage von Kromacut für diese Farbe. Ein kleiner ΔE bedeutet nur, dass die Vorhersage nah dran ist; eine simulierte Vorhersage kann trotzdem vom echten Druck abweichen. Ist **Verbesserte Farbabstimmung** aus, legt ein Standardmodell die Höhen nach Helligkeit statt nach diesen Treffern fest; der Bericht weist die aufgeführten Farben daher nur als nächste druckbare Treffer aus. Mit **Mehrkopfmodus** oder **Stapel pro Region** kann der Druck andere Stapel als die gemeinsame Abfolge verwenden; der Bericht kennzeichnet die aufgeführten Farben und ΔE-Werte daher als Schätzungen.

Wenn sich nach dem Erstellen eine Einstellung geändert hat und das Modell nicht mehr dazu passt, zeigt der Tab **3D-Modell** einen Punkt und die Ansicht einen kleinen **Veraltet**-Hinweis. Das alte Modell bleibt sichtbar und lässt sich weiterhin drehen, zoomen und exportieren. Klicke im Hinweis auf **Neu erstellen** oder auf **3D-Modell erstellen**, wenn das Modell den Ergebnissen entsprechen soll.

**Kopieren** neben der Überschrift **Farben** legt die Liste als Tabelle in die Zwischenablage, die du in eine Tabellenkalkulation einfügen kannst.

## Ergebnisse vergleichen

Klicke bei einem erstellten Modell auf **Dieses behalten**, um es zurückzulegen. Ändere beliebige Einstellungen, erstelle das Modell neu und öffne **Vergleichen**, um beide nebeneinander zu sehen: das Bild, das jedes druckt, den durchschnittlichen ΔE, die Höhe, die Filamentwechsel und Filamente sowie eine Liste der unterschiedlichen Einstellungen. Grün markiert den besseren Wert. Bild und ΔE verwenden die Farben, die das Modell wirklich druckt, und können daher von den nächsten Treffern unter **Ergebnisse** abweichen.

**Dieses verwenden** stellt alle Einstellungen des behaltenen Ergebnisses wieder her, auch Filamente und Seed, und erstellt es neu. **Rückgängig** neben dem Modell kehrt zu deinen vorherigen Einstellungen zurück. Der [wichtige Bereich](#important-area) im Bild bleibt dabei, wie er ist. Haben sich dieser, die Kalibrierung oder die Kromacut-Version inzwischen geändert, kann der Plan abweichen; ein Hinweis sagt es dir.

Du kannst bis zu vier Autofärbungs-Modelle behalten; kleine Bilder über den Karten wählen aus, welches verglichen wird. Nach einer Änderung am 2D-Bild bleiben behaltene Ergebnisse erhalten, sind aber als aus einer anderen Version erstellt markiert. Sie werden in [Projektdateien](loading-images#save-and-open-projects) gespeichert. Ein anderes Bild zu laden entfernt sie, ebenso ein Neuladen ohne gespeichertes Projekt.

## Übergangszonen und Zuverlässigkeit

Diese Anzeigen befinden sich in der Ergebnisansicht: Zonen unter **Übergangszonen**, alles andere unter **Details**.

| Anzeige | Bedeutung |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Übergangszonen** | Physische Materialabschnitte mit Beginn, Ende und Dicke. Stauchungsmarkierungen zeigen eine geringere als die ideale Dicke. |
| **Gesamthöhe / physische Schichten** | Berechnete Stapelabmessungen, nicht die Anzahl der Bildfarben oder Spulen. |
| **Farbtrennungsstatus** | Erhaltene und zusammengeführte Farben, druckbare Kapazität, schlechtester erhaltener ΔE-Wert und Wiederholungen. Zusammengeführte Ziele sind keine erfolgreichen Zuordnungen oberhalb der Grenze. |
| **Erscheinungsmodell** | Ob Simulation, angepasstes Verhalten, lokale Vergleiche oder Stapelmatrix-Daten die Vorhersage stützen. Eine Messungsanzahl bedeutet nicht, dass jede Ausgabe gemessen wurde. |
| **Vorhersagezuverlässigkeit: Durchschnitt / Minimum** | Datenstärke der tatsächlich zugeordneten Farben. Der gewichtete Mittelwert kann einen schwachen Bereich verdecken, den das Minimum sichtbar macht. Zähler unterscheiden Messungen, Interpolation, angepasste Vorhersagen und Simulation. |
| **Ergebniszuverlässigkeit** | Kombinierte Indikatoren für HD-Kalibrierung, Abdeckung und Stauchung. Kein gemessener Genauigkeitsprozentsatz und nicht mit Vorhersagezuverlässigkeit identisch. |
| **Kalibrierung / Abdeckung / Stauchung** | Qualität der HD-Daten, Filamentabdeckung der Quellfarben und Einfluss des Höhenlimits. Hohe Werte zertifizieren den Druck nicht. |
| **Qualitätswert** | Vergleichswert der Optimierung, keine Messung. Bei unvollständiger, nichtstrikter Farbtrennung lautet die Beschriftung **Teilpalette**. |
| **Iterationen / Aus Zwischenspeicher** | Suchaufwand und Wiederverwendung von Ergebnissen. Mehr Iterationen beweisen keine bessere Farbe. |
| **Exaktes Optimum / Bestes gefundenes Ergebnis** | Vollständiger zutreffender Vergleich ohne Wiederholungen gegenüber heuristischer oder wiederholter Stapelverfeinerung. Keines beweist physische Genauigkeit. |
| **Kein entfernbarer Abschnitt** | Kein einzelner Abschnitt kann unter Erhalt der gewählten Prioritäten gelöscht werden. Eine andere Umordnung mehrerer Abschnitte könnte trotzdem besser sein. |

Die Datenstützung nimmt mit Abstand von Messungen ab, wenn nahe Beobachtungen einander widersprechen oder wenn zurückgehaltene Vorhersagen die gemessenen Farben verfehlen. Normale Abstimmung kann begrenzte Unsicherheitskosten berücksichtigen. Die Farbtrennung verwendet für die Eignung weiterhin den unveränderten ΔE-Wert. Unsicherheit kann deshalb keine Farbe außerhalb der Grenze gültig machen.

Prüfe diese Datenzusammenfassung nach Änderungen an Prozess oder Schichthöhe. Ein hoher allgemeiner Kalibrierwert bedeutet nicht, dass jedes neue Rezept gestützt ist. Siehe [Kalibrierabläufe](calibration-workflows).

## Nächstes Filament vorschlagen

**Nächstes Filament empfehlen** befindet sich im Abschnitt **Nächster Schritt** der Ergebnisansicht. Die Funktion sucht eine hypothetische Farbe, die die Abdeckung dieses Bildes verbessern könnte. Sie ist weder ein Produktangebot noch eine bereits im Drucker geladene Spule.

| Feld oder Aktion | Bedeutung |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Hex-Farbfeld** | Vorgeschlagene deckende Filamentfarbe. |
| **Gesch. ΔE +…%** | Geschätzte Verringerung des mischungsbezogenen mittleren Bildfehlers durch Hinzufügen. Höher ist besser; keine Zuverlässigkeitsangabe. |
| **HD** | Anfangsschätzung, übernommen vom nach wahrnehmungsbezogenem Farbabstand nächsten vorhandenen Filament. Nicht für ein Produkt gemessen. |
| **Erfasst** | Anteil der Bildpixel mit verbessertem geschätztem Fehler. |
| **Abgrenzung** | Unterschied zu aktuellen Filamenten auf einer Skala von 0 bis 1. Höhere Werte zeigen eine eigenständigere Abdeckungslücke. |
| **Zu Filamenten hinzufügen** | Fügt eine Arbeitszeile namens `Kromacut-Suggestion-…` hinzu und berechnet damit neu. |

Suche eine echte Spule, wenn der Vorschlag hilfreich ist, und gib anschließend ihre tatsächliche Farbe und Kalibrierung ein. Drucke nicht in der Annahme, dass die hypothetische Zeile bereits verfügbar sei. Vorschläge werden bei Änderungen der Bildfarben oder des Filamentsets zurückgesetzt. Wird kein Kandidat gefunden, deckt das aktuelle Set das Bild nach dieser Näherungsprüfung bereits gut ab.

## Stapel pro Region

Aktiviere **Stapel pro Region**, damit jede Bildfarbe ihren eigenen Filamentstapel erhält. Normalerweise druckt jede Farbe die ersten Schichten einer gemeinsamen Filamentabfolge. Braucht eine Farbe einen ungewöhnlichen Stapel, müssen deshalb alle darüberliegenden Farben diese Schichten ebenfalls drucken. Mit dieser Option beginnt jede Farbe auf dem gemeinsamen Fundament und setzt sich mit ihrem eigenen kurzen Stapel aus beliebigen geladenen Filamenten fort. Eine Farbe wechselt nur, wenn ihr eigener Stapel voraussichtlich gleich gut oder besser aussieht. Oft ist das einfach der sichtbare obere Teil ihres alten Stapels, denn wenige Schichten tiefer verändern die unteren Schichten die Farbe nicht mehr.

- Mehrere Filamente teilen sich eine gedruckte Schicht, daher ist ein Mehrmaterialdrucker (AMS, CFS oder Werkzeugwechsler) erforderlich. Exportiere als 3MF und weise jedes Filamentobjekt im Slicer zu.
- **Max. Filamente pro Schicht** (2–16, Standard 4) begrenzt, wie viele Filamente eine Schicht enthalten darf. Beim Flachdruck enden alle Farben auf derselben Bildschicht, daher sinkt das Limit nie unter das, was der normale Flachdruck bereits braucht.
- Reliefdrucke brauchen mehr Werkzeugwechsel als die gemeinsame Abfolge. Flachdruckplatten werden meist dünner, bei etwa gleich vielen Werkzeugwechseln.
- Höhen-Dithering gilt hier nicht, und Stapel pro Region lassen sich nicht mit dem Mehrkopfmodus kombinieren. Ist **Farbtrennung** gewählt, bleiben die getrennten Farben auch auf ihren eigenen Stapeln innerhalb des Limits getrennt. Geplant werden bis zu 128 Bildfarben, bei sehr großen Bildern weniger; bei mehr Farben nutzt das Modell die gemeinsame Abfolge. Reduziere große Paletten daher vorher in 2D. **Schattierung erhalten** wirkt nur auf die gemeinsame Abfolge; der eigene Stapel einer Region zielt auf ihre ähnlichste Farbe.

## Basisschicht

**Basisschicht** fügt eine erste Schicht aus einem Filament deines Profils unter dem ganzen Modell hinzu, etwa eine durchgehend schwarze oder weiße Rückseite. Die Basis ist eine erste Schicht dick und nutzt die Höhe **Erste Schicht**, mit der das Modell erstellt wird; beim Flachdruck mit der Bildseite nach unten wird sie auf ganze reguläre Schichten aufgerundet. Die Autofärbung plant ihre eigenen Farben darüber: Die erste Farbe muss kein deckendes Fundament mehr sein, daher kann die Basis durch dünne Schichten scheinen, und die vorhergesagten Farben berücksichtigen das. **Keine** fügt wie bisher keine Basis hinzu. Löschst du das Basisfilament aus dem Profil, springt die Auswahl auf Keine zurück.

- Wählst du das Filament, mit dem die Autofärbung ohnehin beginnen würde, ändert sich nichts, denn dieses Filament ist schon das Fundament.
- Die Basis funktioniert mit jeder Druckmethode der Autofärbung. Bei der gemeinsamen Wechselfolge beginnt der Druck im Basisfilament. Beim Flachdruck mit der Bildseite nach oben ist sie die unterste Schicht, beim Flachdruck mit der Bildseite nach unten die Rückseite der Platte, die zuletzt gedruckt wird. Stapel pro Region und der Mehrkopfmodus behalten sie als erste Schicht jeder Farbe.
- Die Füllung ersetzt die Basis nie. Sie druckt nur verdeckte Schichten darüber.
- **Maximale Höhe** schließt die Basis ein.

Eine geänderte Basis führt die Autofärbung erneut aus, daher werden die Ergebnisse aktualisiert und das Modell wird als veraltet markiert. Die Druckanleitung ergänzt einen Kasten **Basisschicht**, der das Basisfilament nennt.

## Füllung für verdecktes Material

Tief im Druck können die Schichten darüber Material vollständig verdecken. **Verdecktes Material** druckt dieses Material in einem anderen Filament aus deinem Profil, etwa einem günstigen oder reichlich vorhandenen. Kromacut wertet Material nur dann als verdeckt, wenn die Füllung keine vorhergesagte Farbe um mehr als ΔE 1 verschiebt. Ein dünnes dunkles Fundament über einer hellen Füllung bleibt deshalb, wie es ist. **Auto** behält Fundament und Hinterfüllung wie bisher, ebenso die Wahl des Fundamentfilaments.

- Beim Flachdruck und bei Stapeln pro Region druckt die Füllung die verdeckten unteren Schichten jeder Farbe und die Hinterfüllung unter kürzeren Säulen. Sie ist ein weiteres Filamentobjekt namens Filler, außer dasselbe Filament druckt auch sichtbare Schichten.
- Bei der gemeinsamen Wechselfolge können sich nur Schichten ändern, die unter jeder Farbe verdeckt sind, daher ist meist nichts verdeckt. Ist doch etwas verdeckt, beginnt der Druck mit der Füllung, nach der Basisschicht, falls eine gesetzt ist, und wechselt dann zum Fundament.
- Im Mehrkopfmodus kommt die Füllung auf einen freien Druckkopf. Ohne freien Kopf kommt sie auf einen Kopf, dessen Filament diese Schichten nicht mehr brauchen, und der Druckkopfplan ergänzt nach den Füllschichten einen Wechselpunkt. Ist gar kein Kopf frei, behalten diese Schichten ihr eigenes Filament, und die Zeile unter der Auswahl sagt das.
- Die Zeile unter der Auswahl zeigt, wie viel des Modells die Füllung druckt und wie viele Wechsel oder Werkzeugwechsel sie hinzufügt oder spart. Sie meldet auch, wenn eine Schicht mehr Filamente enthält als **Max. Filamente pro Schicht**.

Eine geänderte Füllung markiert das Modell als veraltet, ohne die Autofärbung erneut auszuführen. Erstelle das Modell neu, um sie anzuwenden. Die 3D-Vorschau zeigt Füllteile in der Farbe der Füllung, und der Schichtbereich zeigt sie im Inneren des Modells. Die Druckanleitung ergänzt einen Kasten **Füllung**, der angibt, was zu laden ist, außer bei der gemeinsamen Wechselfolge, bei der der Wechselplan die Füllung enthält.

## Mehrkopfdruck

Aktiviere den Mehrkopfmodus in der Autofärbung und wähle 2–8 Druckköpfe sowie eine Suchtiefe. Beim Erstellen werden die Filamentreihenfolgen im Hintergrund analysiert und jedem Bildbereich wird auf jeder Schicht sein eigenes Filament zugewiesen. Die Vorschau zeigt die simulierte Mischung; **Filamentfarben** zeigt das tatsächliche Filament. Mehrkopfmodus und Flachdruck schließen sich gegenseitig aus.

Das Einschalten von **Mehrkopfmodus** schaltet **Flachdruck** und **Stapel pro Region** aus; das Einschalten einer dieser Optionen schaltet **Mehrkopfmodus** aus. Ein kurzer Hinweis neben dem Schalter nennt den ausgeschalteten Modus.

Befolge nach erfolgreicher Erstellung den Druckkopfplan in der Druckanleitung: Lade vor dem Druck die aufgeführten Filamente, lasse mit LEER markierte Druckköpfe unbenutzt und wechsle an jedem Kontrollpunkt nur die markierten Druckköpfe. Exportiere als 3MF, um die physischen Druckkopfzuweisungen, Filamentfarben und M600-Pausenmarkierungen auf denselben Wechselschichten zu erhalten. Verwende einen kompatiblen Mehrkopfdrucker und prüfe Druckkopfzuordnung, Schichthöhen und Pausen im Slicer.

Wenn die Analyse fehlschlägt oder keine nutzbare Verbesserung findet, wird das normale Modell für einen Druckkopf erstellt. Seine Startfarbe, Farbwechselanweisungen und ein entsprechender Hinweis werden angezeigt. Ein Bildwechsel bricht die laufende Analyse ab; erstelle das Modell für das neue Bild erneut.

Kalibrierdrucke verwenden dieselbe Kopfanzahl, solange der Mehrkopfmodus eingeschaltet ist; siehe [Kalibrierabläufe](calibration-workflows). Abschnitte, Fenster, Suchtiefe und den vollständigen Ablauf erklärt [Mehrkopfdruck](multi-head-printing).

Weiter: [Flachdruck](flat-paint), [Kalibrierabläufe](calibration-workflows) oder [Ergebnisse erzeugen und exportieren](generating-exporting-output).
