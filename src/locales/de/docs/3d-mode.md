---
title: 3D-Modus
slug: 3d-mode
order: 60
description: Physische Abmessungen, manuelle Farbstapel, Netzerzeugung und Vorschausteuerung.
---

# 3D-Modus

Der 3D-Modus macht Bildfarben zu physischen Schichten. Bereite das Bild in 2D vor, wähle Abmessungen und Druckmethode und klicke auf **3D-Modell erstellen**. Das Ändern einer Einstellung erstellt das angezeigte Modell nicht automatisch neu.

**Autofärbung** sagt Mischfarben deiner tatsächlichen Filamente voraus und sucht einen passenden Stapel für das Bild. Mit **Manuell** bestimmst du Farbreihenfolge und Dicke selbst. Bei einem frischen Start öffnet sich 3D mit **Autofärbung**; danach merkt sich Kromacut, was du zuletzt verwendet hast. Keine der Methoden steuert den Drucker: Exportiere das Modell und prüfe es im Slicer.

## 3D-Druckeinstellungen

Die Karte zeigt **Pixelgröße** und **Linienbreite**, darunter **Schichthöhe** und **Erste Schicht**, in einem Raster aus zwei mal zwei Feldern; die Einheit steht jeweils im Feld. In einer schmalen Seitenleiste stehen die Felder in einer Spalte untereinander. Fahre mit dem Mauszeiger über das ⓘ neben **Geglättetes Netz** oder tippe darauf, um eine kurze Erklärung der Glättung zu sehen.

| Steuerelement | Auswirkung auf das Modell | Was zu prüfen ist |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Pixelgröße** | Millimeter je Bildpixel in beiden horizontalen Richtungen. | Die Zeile **Modell** unter den Feldern schätzt physische Breite, Höhe und Tiefe vor dem Erstellen. |
| **Schichthöhe** | Der reguläre vertikale Schritt für Höhen und Wechsel. | Mit dem Slicer abgleichen. Kleinere Schichten ermöglichen feinere Höhenabstufungen, keine schmaleren Extrusionslinien. |
| **Erste Schicht** | Der erste Schritt über der Druckplatte. | Getrennt abgleichen. Die erste Farbe muss mindestens so dick sein wie der größere Wert aus regulärer und erster Schichthöhe. |
| **Linienbreite** | Extrusionsbreite für die Prüfung druckbarer Details der Autofärbung und Höhen-Dithering. | Die geplante Slicer-Linienbreite verwenden, nicht Düsendurchmesser oder Pixelgröße. Ändert das Druckerprofil nicht. |
| **Geglättetes Netz** | Ersetzt pixelgestufte Grenzen durch geglättete, verbundene Konturen. | Ändert die Exportgeometrie, nicht nur die Beleuchtung. Fügt keine Bilddetails hinzu und bügelt die Oberfläche nicht. |
| **Filamentwechsel** | Legt fest, wie der Drucker das Filament wechselt. Mit **Von Hand** pausiert die 3MF-Datei bei jedem Wechsel. | Ändert die 3MF-Datei, nicht das Modell; ein Neuaufbau ist nicht nötig. Siehe [Pausen für Wechsel von Hand](generating-exporting-output#pauses-for-swaps-by-hand). |
| **Zurücksetzen** | Stellt 0,1 mm/Pixel, 0,12 mm reguläre Schichthöhe, 0,2 mm erste Schichthöhe und 0,42 mm Linienbreite wieder her und deaktiviert die Glättung. | Setzt auch manuelle Dicken auf Mindestwerte zurück, erhält aber die aktuelle Farbreihenfolge. Filamentwechsel steht danach wieder auf **Automatisch**. |

### Pixelgröße ist nicht Düsengröße

Ein 1000 Pixel breites Bild erzeugt bei **0,1 mm/Pixel** ein etwa **100 mm** breites Modell. Bei **0,2 mm/Pixel** wird es etwa **200 mm** breit, mit genau denselben Bildpixeln. Transparente Außenränder zählen nicht zu den Modellgrenzen.

![Dasselbe Bildraster wird bei größerer Pixelgröße physisch größer; eine Bildskalierung verändert dagegen die Pixelanzahl.](10_physical_size.svg)

_Schematische Darstellung. XY-Größe, Bildauflösung und Extrusionsbreite sind getrennte Einstellungen._

Um mit 2000 Bildpixeln eine Breite von 100 mm beizubehalten, verwende **0,05 mm/Pixel**. Mehr Pixel können feinere Kanten beschreiben, der Drucker hat aber weiterhin eine Grenze durch die Extrusionsbreite. Stelle **Linienbreite** unter **3D-Druckeinstellungen** ein und untersuche diese Begrenzung mit der [Vorschau druckbarer Details](auto-paint#printable-detail).

Eine größere Pixelgröße reduziert nicht die Pixelanzahl und macht die Netzerzeugung nicht grundsätzlich günstiger. Für weniger Aufwand skaliere oder beschneide das Bild im [2D-Modus](loading-images) oder vereinfache seine Palette.

### Effektive Linienbreite

Übertrage die geplante Extrusionsbreite des Slicers in **Linienbreite**. Erlaubt sind 0,1 bis 2 mm. Beim Zurücksetzen der **3D-Druckeinstellungen** wird sie zusammen mit den übrigen Standardwerten auf 0,42 mm gesetzt. Dieses Feld verändert das Druckerprofil nicht.

Die Autofärbung verwendet die Breite für die Vorschau der Breitenwarnungen, die optionale Bereinigung isolierter Farbpunkte und die Blockgröße des Höhen-Ditherings. Die Funktionen zur Warnungsprüfung oder zum Auslassen isolierter Punkte bleiben in der [Autofärbung](auto-paint#printable-detail). Eine Warnung bedeutet nicht, dass ein Detail entfernt wird oder nicht druckbar ist.

### Schichthöhen und gültige Grenzen

Bei einer **ersten Schicht von 0,20 mm** und **regulären Schichten von 0,08 mm** liegen die Schichtoberseiten bei 0,20, 0,28, 0,36 und 0,44 mm. Sie liegen nicht bei 0,08, 0,16, 0,24 und 0,32 mm. Kromacut gleicht die Farbdicken an dieses Raster an.

Ist **Erste Schicht** dünner als die **Schichthöhe**, verwendet Kromacut stattdessen eine reguläre Schicht als erste Schicht, und ein Hinweis unter den Feldern sagt das. Bei einer ersten Schicht von 0,10 mm und regulären Schichten von 0,30 mm liegen die Schichtoberseiten bei 0,30, 0,60 und 0,90 mm. Modell, Druckanleitung und die Slicer-Einstellungen im 3MF verwenden alle diese erste Schicht, sodass jeder Farbwechsel auf einer Slicer-Schicht beginnt. Stelle bei einer STL die erste Schicht im Slicer auf denselben Wert.

Eine Änderung der **Schichthöhe** setzt manuelle Dicken auf den neuen regulären Schritt zurück und wendet dann den Mindestwert der ersten Farbe an. Eine Änderung von **Erste Schicht** setzt die erste Farbe auf ihren neuen Mindestwert. Lege diese Werte vor der Feinabstimmung der Regler fest und prüfe den Plan bei späteren Änderungen erneut.

Die Felder erlauben breite Anwendungsbereiche: 0,01–10 mm/Pixel für die Pixelgröße, 0,01–10 mm für die Schichthöhe und 0–10 mm für die erste Schicht. Das sind Eingabegrenzen, keine Druckempfehlungen. Die erste Farbe wird weiterhin an ihren physischen Mindestwert angepasst. Nutze Werte, die Düse, Material und Slicer unterstützen. Eine feinere Schichthöhe verändert die verfügbaren Rezepte der Autofärbung, macht eine vorhandene Kalibrierung aber nicht automatisch kompatibel.

### Druckprofile

Ein **Druckprofil** speichert deine Slicer-Einstellungen einmal und schreibt sie in jede 3MF. Ohne Druckprofil öffnet der Slicer die Datei mit einem allgemeinen **Kromacut**-Drucker und Werkseinstellungen statt mit deinen üblichen Einstellungen.

1. Richte in deinem Slicer ein beliebiges Projekt mit deinem üblichen Drucker und Prozess ein und speichere es als 3MF.
2. Klicke unter **3D-Druckeinstellungen** neben **Kein Druckprofil** auf **Speichern**.
3. Klicke auf **Aus Slicer-Projekt lesen** und wähle diese Datei aus. Benenne das Profil und speichere es.

Die 3MF öffnet sich dann mit deinen eigenen Drucker- und Prozessprofilen, und nur die hier ausgefüllten Einstellungen ändern sich. Jede Einstellung ist optional: Eine leere zeigt **Vom Slicer** und behält den Wert deines Slicer-Profils. Neue Profile beginnen mit 1 Wandlinie und 100 % Füllung, damit Farbschichten geschlossen bleiben. Filamente ohne eigenes Slicer-Profil verwenden das Profil des ersten Filaments aus diesem Projekt.

Das funktioniert in Bambu Studio, OrcaSlicer und Snapmaker Orca, wenn die Profile im öffnenden Slicer installiert sind. Ein Druckprofil ohne verknüpfte Slicer-Profile ignoriert Bambu Studio. STL-Dateien, Kalibrierdrucke und PrusaSlicer verwenden keine Druckprofile.

Die Auswahl eines Profils setzt auch **Schichthöhe**, **Erste Schicht** und **Linienbreite**, sofern das Profil sie enthält. Du kannst sie weiterhin ändern; **Speichern** übernimmt die Änderung ins Profil. Im Menü **⋯** bearbeitest, duplizierst und löschst du Profile und teilst sie als `.kprint`-Dateien. Ein Projekt behält das Profil, mit dem es gespeichert wurde.

Ein Profil kann auch dein **Druckbett** enthalten, aus derselben Datei gelesen oder eingetippt. Die 3D-Vorschau zeichnet es um den Druck und sagt, wenn der Druck dafür zu groß ist, auch um 90° gedreht. Downloads ändern sich nicht.

## Manueller Modus

**Schichthöhen je Farbe** listet die nichttransparenten **Bildfarben** auf. Jede Zeile hat einen Ziehgriff, ein Farbfeld, einen Dickenregler und die Dicke in Schichten und Millimetern. Der Wert ist die Dicke des Farbabschnitts, nicht dessen absolute Oberhöhe. Ein Abschnitt kann mehrere Slicer-Schichten umfassen.

![Drei manuelle Farbabschnitte ergeben aufsummierte Höhen; ein dickerer unterer Abschnitt hebt jede spätere Oberfläche an.](11_manual_layers.svg)

_Schematischer Querschnitt. Unter einer späteren Farboberfläche liegen die früheren Abschnitte._

Setze beispielsweise Schwarz auf **0,20 mm**, Rot auf **0,16 mm** und Weiß auf **0,08 mm**, bei regulären Schichten von 0,08 mm. Schwarze Bereiche enden bei 0,20 mm, rote bei 0,36 mm und weiße bei 0,44 mm. Rot beginnt auf Slicer-Schicht 2, Weiß auf Schicht 4. Prüfe vor dem Druck die erzeugten Anweisungen und ihre Interpretation im Slicer.

### Farben umordnen

Ziehe die Zeilen von oben nach unten in Druckreihenfolge. Die oberste Zeile beginnt auf der Druckplatte. Spätere Zeilen werden nur dort auf frühere gedruckt, wo das Bild sie benötigt; so entsteht das Stufenrelief. Eine verschobene Farbe erhält einen anderen Materialuntergrund, eine andere Oberflächenhöhe und eine andere Wechselfolge. Eine an die erste Stelle verschobene Zeile wird bei Bedarf auf das Minimum der ersten Schicht angehoben. Die Sortiertaste ordnet alle Farben von dunkel nach hell, von hell nach dunkel oder nach Häufigkeit und behält die Schichtzahl jeder Farbe bei.

Manuelle Vorschau und Export verwenden Bildfarben, nicht das HD-Modell der Autofärbung. Dünnes Rot über Schwarz kann dunkler gedruckt werden als sein Farbfeld, auch wenn die manuelle Vorschau rot aussieht. Wähle Materialien und Dicken entsprechend.

### Dicken anpassen und zurücksetzen

Ziehe einen Regler und lasse ihn zum Übernehmen los. Oder klicke auf die Höhe und gib sie ein: Sie rastet auf ganze Schichten ein. Spätere Abschnitte werden in Schritten der **Schichthöhe** verändert. Der erste beginnt bei seinem Mindestwert und addiert reguläre Schritte. Ein dickerer unterer Abschnitt hebt alle späteren Oberflächen an und verschiebt ihre Wechsel, nicht nur Bereiche, in denen die untere Farbe sichtbar bleibt. **Schichten je Farbe** ganz oben gibt jeder Farbe dieselbe Anzahl Schichten.

Das Zurücksetzen von **Schichthöhen je Farbe** sortiert nach Helligkeit von dunkel nach hell und weist Mindestdicken zu. Das unterscheidet sich vom Zurücksetzen der **3D-Druckeinstellungen**, das auch physische Druckparameter ändert, aber die Reihenfolge erhält.

Manuelle Steuerung und Wechselanweisungen unterstützen **64 Farben**. Reduziere größere Paletten in 2D. Vollständig transparente Pixel erzeugen kein Material, auch keinen weißen Untergrund. Unverbundene undurchsichtige Inseln bleiben separate Teile, sofern das Bild sie nicht verbindet.

## Geglättetes Netz

Ohne Glättung folgen die Konturen dem quadratischen Pixelraster. Mit Glättung werden verbundene Grenzen zu geglätteter, verschweißter Geometrie. Dieser Unterschied wird exportiert; es ist kein Vorschaufilter.

Glättet Modellkonturen in Vorschau und Exporten. Mittel entspricht der bisherigen Glättung. Zum Anwenden neu erstellen.

| Stärke | Verwendung |
| --- | --- |
| **Keine** | Pixel-Art, exakte Rasterkanten oder schnellste Erstellung. |
| **Minimal** | Leichte Glättung gezackter Ecken. |
| **Mittel** | Das vertraute Ergebnis der bisherigen aktivierten Einstellung. |
| **Stark** | Stärkere Glättung entlang der Konturen und verbleibenden Stufen bei gleicher Bewegungsgrenze wie Mittel. |

Die Bewegung bleibt unter einem halben Pixel. Modell neu erstellen und Slicer-Vorschau prüfen. Bisherige Ein/Aus-Einstellungen werden zu Mittel/Keine.

![Pixelgestufte und geglättete diagonale Konturen im Vergleich über demselben Quellraster.](12_smooth_boundaries.svg)

_Schematischer Konturvergleich, keine Slicer-Simulation._

Nutze die Funktion für gekrümmte oder diagonale Konturen, die zu treppenförmig wirken. Lass sie bei absichtlicher Pixelkunst oder exakten Rasterkanten ausgeschaltet. Keine der beiden Optionen repariert unbedruckbar kleine Details oder erfindet fehlende Quellauflösung.

Geglättetes Netz funktioniert auch mit [Flachdruck](flat-paint). Beide Ausrichtungen behalten eine flache Platte und gemeinsame Farbgrenzen; wähle eine Stärke und baue das Modell neu.

## Autofärbung

Die Autofärbung nimmt echte Filamentfarben und **Deckdistanzen (HD)** entgegen, sagt Mischfarben voraus und ordnet Bildfarben druckbaren Höhen zu. [Steuerung der Autofärbung](auto-paint) erklärt sämtliche Einstellungen für Filamente, Abstimmung, Details und Zuverlässigkeit.

Die Karte gliedert ihre Einstellungen in **Filamente**, **Größe**, **Farbabstimmung**, **Druckmethode** und **Optimierung**. **Basisschicht** und **Verdecktes Material** stehen zusammen über **Optimierung**. Fahre mit der Maus über das ⓘ neben einer Einstellung oder tippe darauf, um eine kurze Erklärung zu sehen. **Mehr erfahren** öffnet darin den passenden Abschnitt der Anleitung.

## Filament-Deckdistanz kalibrieren

**Kalibrieren** unter der Filamentliste öffnet **Deckdistanz**, **Palettenprobe** und **Stapelmatrix**. Die [Kalibrierabläufe](calibration-workflows) erklären Druck und Ergebniserfassung, die [Kalibrierungstheorie](calibration-theory) das optische Modell.

## Filamentprofile

Profile speichern benannte Filamentsets und kompatible Daten. Ungespeicherte Änderungen werden nicht automatisch ins ausgewählte Profil zurückgeschrieben. Siehe [Filamente und Profile](auto-paint#filament-profiles) und [Profildateien](settings-and-controls#filament-profile-files).

### Community-Profile

**Importieren → Community-Profile…** lädt von anderen Nutzern geteilte Filamentprofile herunter, etwa **Snapmaker U1 · SnapSpeed PLA** mit gemessenen Stapeln bei 0,08 mm. Siehe [Community-Profile](auto-paint#community-profiles).

## Maximale Höhe

Die Grenze verkürzt Übergänge der Autofärbung entlang gültiger Schichtgrenzen, kann aber die deckende Grundlage nicht entfernen, solange keine **Basisschicht** gesetzt ist. Lies [Maximale Höhe](auto-paint#max-height), einschließlich des Hinweises zum Flachdruckträger.

## Druckbare Details

Stelle **Linienbreite** unter **3D-Druckeinstellungen** ein und nutze anschließend **Vorschau** in der Autofärbung, um schmale Quellfarbbereiche zu prüfen. **Isolierte Farbpunkte auslassen** ersetzt optional Farben, die nur in winzigen eingeschlossenen Punkten vorkommen, erhält dabei aber dünne Linien und verbundene Details. Warnungen und tatsächlich ausgelassene Pixel werden getrennt gezählt. Siehe [Druckbare Details](auto-paint#printable-detail).

## Verbesserte Farbabstimmung

Suche Materialreihenfolgen mit Wiederholungen und wähle unter **Details**, wie Schattierungen behandelt werden: **Schattierung erhalten**, **Ähnlichste Farben**, **Dithering** oder **Farbtrennung**. Siehe [Verbesserte Farbabstimmung](auto-paint#enhanced-color-matching).

## Flachdruck

Erzeuge eine Mehrmaterialplatte statt eines Stufenreliefs, entweder mit Bildseite unten und transparentem Träger oder trägerlos mit Bildseite oben. Lies vor dem Export [Flachdruck](flat-paint), da Betrachtungsrichtung und Objektzuweisungen wichtig sind.

## Optimierungseinstellungen

**Algorithmus**, **Bereichspriorität**, **Wichtiger Bereich**, **Übergangsdetail** und **Startwert** steuern die Farbabstimmung, nicht die Druckgeschwindigkeit. Siehe [Optimierungseinstellungen](auto-paint#optimizer-settings).

## Übergangszonen und Zuverlässigkeit

Nach der Berechnung der Autofärbung schaltest du den rechten Bereich zwischen **3D-Modell** und **Ergebnisse** um. Ein kleiner **Veraltet**-Hinweis markiert ein Modell, das nicht mehr zu den Einstellungen passt, und nennt, was sich geändert hat; er blockiert das Modell nie. Zonen beschreiben physische Abschnitte. Zuverlässigkeit beschreibt Datenlage und Modellgrenzen, nicht gemessene Druckgenauigkeit. Siehe [Ergebnisansicht](auto-paint#results-view) und [Das Ergebnis lesen](auto-paint#transition-zones-and-confidence).

## Palettenprobe

Vergleiche eine gedruckte Probe mit ausgewählten Bildfarben und erfasse, welche Kandidaten passen. Siehe [Kalibrierabläufe](calibration-workflows#palette-proof-compare-artwork-colors).

## Stapelmatrix

Fotografiere eine gespeicherte Rezepttafel, prüfe ihre Ausrichtung und speichere gemessene Farben für kompatible Stapel. Siehe [Kalibrierabläufe](calibration-workflows#stack-matrix-photograph-known-recipes).

## Vorschausteuerung

Ziehe mit der primären Maustaste zum Drehen, nutze das Mausrad zum Zoomen und ziehe mit der sekundären Taste zum Verschieben. Kamerabewegungen verändern niemals physische Abmessungen. Das Raster unter dem Modell hat bei Drucken bis 400 mm Felder von 10 mm. Neben dem Modell siehst du ein kleines Bild deines 2D-Bilds; schließe es mit dem **✕** und blende es in derselben Ecke wieder ein. Lass die Maus auf dem Druck ruhen, um dort Schicht, Höhe und Filament zu sehen.

**Schräg**, **Oben**, **Vorne** und **Unten** springen zu einer Ansicht. **Unten** zeigt das Motiv eines Flachdrucks mit der Bildseite unten. Seitliches Ziehen dreht den Druck auf seinem Bett. **Modell einpassen** passt die zuletzt gewählte Ansicht ein. Breite und Tiefe stehen an den Kanten des Drucks. **Vollbild** blendet die Einstellungen aus; mit Escape kommen sie zurück. Klicke auf das kleine Bild, um das 2D-Bild groß über dem Modell zu sehen. Doppelklicke auf eine Stelle des Modells, um sie zu zentrieren und näher heranzugehen; ein Doppelklick neben das Modell passt es wieder ein.

Die Kamera bleibt in beiden Projektionen knapp außerhalb des Modells. Der orthografische Zoom ist begrenzt, damit die Kamera auch beim Wechsel zur Perspektive außerhalb bleibt.

| Werkzeugleistenfunktion | Verwendung | Auswirkung auf den Druck |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Farbtreu** | Ausgewählte Farbfelder ohne Szenenbeleuchtung oder filmische Tonwertabbildung vergleichen. | Nur Vorschau. Hängt weiterhin von Modell und Bildschirm ab; keine Kalibrierungsbestätigung. |
| **Schattiert** | Beleuchtetes Relief und Form prüfen. | Nur Vorschau; Beleuchtung verändert den Farbeindruck. |
| **Transparent** | Überlappende Schichten sehen. | Nur Vorschau; macht kein Filament transparent. |
| **Drahtmodell** | Nach Schichten gefärbte Detailkanten prüfen. | Nur Vorschau, keine Extrusionsbahnen. |
| **Höhe** | Ein flaches Relief besser erkennen, im Ansichtsmenü. | Nur Vorschau. Exporte behalten die wahre Höhe. |
| **Vorschaufarben** | Zwischen den simulierten **Mischfarben** der Autofärbung und den physischen **Filamentfarben** wechseln. | Nur Vorschau. Exporte behalten echte Materialzuweisungen. |
| **Kamera umschalten** | Perspektivische Tiefe oder orthografische Ausrichtung ohne perspektivische Verkürzung. | Nur Vorschau. Blickwinkel und Zoom bleiben beim Wechsel erhalten. |
| **Rückgängig / Wiederholen** | Den gemeinsamen Bildbearbeitungsverlauf durchlaufen. | Kein Rückgängig-Verlauf für 3D-Felder oder Filamentänderungen. Nach Bildänderungen neu erstellen. |
| **Bild speichern** | Das Modell so, wie du es siehst, als PNG mit transparentem Hintergrund herunterladen, auf seine Größe zugeschnitten. Du kannst den Hintergrund behalten, Druckbett und Maße hinzufügen oder die Auflösung verdoppeln. | Keine. |
| **Herunterladen** | Die erstellte STL oder 3MF exportieren. | Verwendet das zuletzt erstellte Modell, nicht noch nicht übernommene Seitenleisteneinstellungen. |

Ansichtsmodus und die Auswahl **Mischfarben** / **Filamentfarben** werden gespeichert. **Vorschaufarben** erscheint nur für ein erstelltes Autofärbungsmodell.

## Schichtvorschau

Ziehe die unteren und oberen Griffe der unteren Leiste, um einen Höhenbereich einzeln zu betrachten. Positionen rasten am Schichtraster ein. Fahre über Materialsegmente, um Start- oder Wechselinformationen zu sehen. **Schichten abspielen** baut den Druck Schicht für Schicht auf, und die Leiste nennt die aktuelle Schicht und ihr Filament. Die Zahlen unter der Leiste sind die Schichten, in denen das Filament wechselt. Die Pfeile neben der Wiedergabe gehen eine Schicht weiter. Die Zahl daneben ist das Abspieltempo: 1×, 2× oder 4×. **Nur eine Schicht zeigen** am Ende der Leiste blendet alle anderen Schichten aus; Wiedergabe, Pfeile und Griffe gehen sie dann durch.

Fokussiere einen Griff und bewege ihn mit den Pfeiltasten um jeweils eine gedruckte Schicht. Umschalt+Pfeil oder Bild auf/ab bewegt ihn um zehn Schichten; Pos1/Ende springt zur Bereichsgrenze. Die Griffe können sich nicht kreuzen.

![Begrenzungsgriffe blenden Schichten zur Prüfung aus; der Export enthält weiterhin das vollständige Modell.](19_preview_only.svg)

_Schematische Darstellung. Das Ausblenden einer Schicht am Bildschirm löscht sie niemals aus dem Export._

Der Flachdruck hat eine einfarbige Reglerbahn, weil mehrere Materialien in derselben Druckschicht liegen können. Drehe die Standardanordnung mit Bildseite unten von unten in die Ansicht, um ihr Motiv zu sehen.

Eine fehlgeschlagene Berechnung der Autofärbung kann das vorherige erfolgreich erstellte Modell sichtbar lassen. Betrachte es nicht als Beleg, dass die neuen Einstellungen funktioniert haben. Falls ein erstellter Modellstand existiert, verwendet die Druckanleitung diesen. Behebe den Fehler, erstelle das Modell erneut, prüfe es und exportiere anschließend.

Weiter: [Steuerung der Autofärbung](auto-paint), [Flachdruck](flat-paint) oder [Ergebnisse erzeugen und exportieren](generating-exporting-output).
