---
title: Bildanpassungen
slug: image-adjustments
order: 35
description: Alle Ton- und Farbregler, ihr Einfluss auf Zielfarben und wann die Vorschau ins Bild übernommen werden sollte.
---

# Bildanpassungen

Bildanpassungen verändern das Zielbild vor der Farbreduktion. Sie kalibrieren kein Filament, ändern keine Deckdistanz und garantieren nicht, dass eine angezeigte Farbe physisch druckbar ist.

Bewege einen Regler, um seine Wirkung zu sehen; die Vorschau aktualisiert sich nach dem Beenden der Bedienung. Alle Regler beginnen bei null. Der Rücksetz-Pfeil neben einem Regler oder ein Doppelklick auf seinen Namen setzt diesen Regler zurück, die Rücksetzfunktion des Bereichs setzt alle Regler zurück und schaltet den Stil aus. Klicke auf einen Wert, um ihn einzugeben; die Eingabetaste bestätigt, Escape bricht ab. **Auto** stellt Belichtung und Kontrast anhand des Bildes ein, sodass sich seine Töne weiter zwischen Schwarz und Weiß verteilen; die anderen Regler bleiben unverändert. Nutzt ein Bild schon den ganzen Bereich, werden beide auf null gesetzt.

## Stile

Die Bilder unter **Stil** zeigen sechs Looks an deinem eigenen Bild. Klicke auf einen, um ihn in der Vorschau zu sehen, und erneut darauf, um ihn auszuschalten. **Stärke** mischt den Look mit dem Bild, von 1 % bis 100 %.

| Stil | Ergebnis | Passende Filamente |
| --- | --- | --- |
| Schwarzweiß | Graustufen. | Schwarz, Grau, Weiß |
| Hoher Kontrast | Überwiegend Schwarz und Weiß mit wenigen Grautönen dazwischen. | Schwarz, Weiß |
| Sepia | Dunkelbraun bis Creme. | Schwarz, Braun, Beige |
| Warm | Dunkelbraun über Orange bis Blassgelb. | Schwarz, Braun, Orange, Beige |
| Kühl | Marineblau über Blau bis Blassblau. | Blau, Cyan, Weiß |
| Zwei Farben | Von einer dunklen zu einer hellen Farbe deiner Wahl. | Die beiden gewählten Farben |

Ein Stil färbt jeden Pixel nur nach seiner Helligkeit, daher können Bereiche verschmelzen, die sich nur in der Farbe unterscheiden. Er wirkt nach den Reglern: Mit **Belichtung**, **Kontrast** und den anderen Tonreglern bestimmst du, was dunkel oder hell wird. **Zwei Farben** blendet Schaltflächen ein, um die Farben **Dunkel** und **Hell** zu wählen und zu tauschen. Das letzte Paar wird auf diesem Gerät gespeichert.

Ein Stil ändert nur das Bild. Transparente Bereiche bleiben transparent, und deine Filamente, Paletten und Druckeinstellungen bleiben unverändert. Er reduziert auch keine Farben: Klicke auf **Anwenden** und reduziere die Farben dann wie gewohnt.

## Ton- und Farbregler

![Schematische negative, neutrale und positive Beispiele für alle zwölf Bildanpassungen.](32_adjustment_controls.svg)

_Gezeigt werden schematische Wirkungsrichtungen, keine kalibrierten Druckvorhersagen. Die Effekte hängen von der Quelle und anderen aktiven Anpassungen ab._

### Tonwerte

| Regler | Bereich | Negative Werte | Positive Werte | Bedeutung für die Druckvorbereitung |
| ---------- | ------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Belichtung | −3 bis +3 Blendenstufen, Schritt 0,01 | RGB-Werte abdunkeln. | Aufhellen; +1 verdoppelt die Kanalwerte bis zur Begrenzung. | Verschiebt großflächige Zieltonwerte. Diese Anpassung des gerenderten Bildes kann abgeschnittene RAW-Informationen nicht wiederherstellen. |
| Kontrast | −100 % bis +100 % | Tonwerte zu Mittelgrau ziehen. −100 % ergibt vor weiteren Anpassungen Mittelgrau. | Tonwerte von Mittelgrau wegschieben, mit Begrenzung bei Schwarz und Weiß. | Trennt große Bereiche, kann aber feine Schatten- und Lichtabstufungen einebnen. |
| Lichter | −100 % bis +100 % | Helle Bereiche abdunkeln. | Helle Bereiche aufhellen. | Ändert helle Tonwerte, die um Palettenplätze konkurrieren; fehlende Details lassen sich nicht zurückholen. |
| Tiefen | −100 % bis +100 % | Schattenbereiche abdunkeln. | Schattenbereiche aufhellen. | Kann vorhandene dunkle Unterschiede vor der Reduktion sichtbar machen. |
| Weiß | −100 % bis +100 % | Den hellsten Bereich abdunkeln. | Den hellsten Bereich aufhellen. | Trennt oder verbindet nahezu weiße Zielfarben. Keine Weißabgleichseinstellung. |
| Schwarz | −100 % bis +100 % | Den dunkelsten Bereich abdunkeln. | Den dunkelsten Bereich aufhellen. | Ändert nahezu schwarze Zielfarben; reines Schwarz bleibt wegen der Skalierung der Werte schwarz. |

Lichter und Tiefen wirken auf breitere Bereiche als Weiß und Schwarz. Die Bereiche überlappen sich: Ein sehr dunkler Pixel kann sowohl auf Schwarz als auch auf Tiefen reagieren. Die Tonwertbereiche werden nach Belichtung, Kontrast, Temperatur/Tönung und den HSL-Anpassungen ausgewertet; die Regler können sich daher gegenseitig beeinflussen.

### Farbe und lokale Details

| Regler | Bereich | Negative Werte | Positive Werte | Bedeutung für die Druckvorbereitung |
| ----------- | -------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Sättigung | −100 % bis +100 % | Intensität verringern; −100 % entsättigt. | Intensität erhöhen. | Ändert Unterschiede zwischen Bildfarben, nicht den physischen Farbumfang der Filamente. |
| Dynamik | −100 % bis +100 % | Die Sättigung vergleichsweise ungesättigter Farben stärker verringern. | Die Sättigung vergleichsweise ungesättigter Farben stärker erhöhen. | Weniger gleichmäßig als Sättigung, berücksichtigt aber keine Hauttöne. Reines Grau bleibt grau. |
| Farbton | −180° bis +180° | Farbtöne in eine Richtung drehen. | In die andere Richtung drehen. | Färbt das gesamte Bild um; zum Ändern einer exakten Farbe ein Farbfeld bearbeiten. |
| Temperatur | −100 bis +100 | Kühler: weniger Rot, mehr Blau. | Wärmer: mehr Rot, weniger Blau. | Eine angenäherte Farbstichkorrektur, **keine Kelvin-Angabe**. |
| Tönung | −100 bis +100 | Grün hinzufügen. | Magenta hinzufügen, Rot/Blau erhöhen und Grün verringern. | Korrigiert oder erzeugt einen Farbstich; kein gemessenes Kameraprofil. |
| Klarheit | −100 bis +100 | Lokalen Kontrast abschwächen. | Lokalen Kontrast und Kanten betonen. | Kann Kantenfarben oder Halos erzeugen, die quantisiert werden müssen. Stellt keine Details wieder her und verbreitert keine dünnen Linien. |

Außer Belichtung, die sich in Schritten von 0,01 bewegt, verwenden die Regler ganzzahlige Schritte. Alpha bleibt unverändert. Bei der Quantisierung ist das Alpha-Verhalten anders: Teiltransparente Pixel werden vollständig undurchsichtig.

## Vorschau und Anwenden

![Eine laufende Vorschau zweigt vom Quellbild ab. Anwenden übernimmt dieses Aussehen und setzt die Regler zurück; Quantisierung, PNG-Export und 3D verwenden danach die übernommenen Pixel.](33_adjustment_bake.svg)

**Anwenden** übernimmt das aktuelle Aussehen fest in das zugrunde liegende Bild, setzt die Regler auf null, schaltet den Stil aus und erzeugt einen Schritt im Bildverlauf. Dabei werden keine Farben reduziert, kein Modell erstellt und keine Druckeinstellungen verändert. Bis du einen Stil wählst oder einen Regler bewegst, ist die Schaltfläche deaktiviert.

Vorschau und Anwenden laufen, wo möglich, im Hintergrund. Während Anwenden läuft, warten die Anpassungsregler darauf. Schlägt eine Vorschau fehl, berechnet **Vorschau erneut versuchen** die aktuellen Einstellungen neu. Schlägt Anwenden fehl, bleiben das aktuelle Bild und die Reglerwerte erhalten, sodass du es erneut versuchen kannst.

Die Unterscheidung ist wichtig:

- **Farbquantisierung, Bild skalieren, Bild herunterladen und 3D-Erzeugung verwenden das zugrunde liegende Arbeitsbild**, nicht die noch nicht übernommenen Vorschauanpassungen.
- **Bildfarben** beschreibt die zugrunde liegenden Pixel; die Farbfelder folgen daher nicht den laufenden Anpassungen.
- Retuschierwerkzeuge bearbeiten das zugrunde liegende Bild; aktive Anpassungen wirken anschließend erneut darauf.
- Die Rasterglättung liest das angepasste Bild. Übernimm die Anpassungen vorher, damit sie nicht zusätzlich auf das verarbeitete Ergebnis wirken.
- **Schwellen anwenden** und **Schmale Bereiche verschmelzen** lesen ebenfalls das angepasste Bild, übernehmen dann die Anpassungen und setzen die Regler zurück, so wie **Anwenden**.

Der verlässliche Ablauf lautet **Anpassungen vorprüfen → Anpassungen anwenden → quantisieren → prüfen/bereinigen → 3D erstellen**. Schneide das Bild nach Möglichkeit vorher zu und skaliere es vorher.

## Zurücksetzen und Rückgängig sind verschieden

Zurücksetzen entfernt eine laufende Anpassung, keine bereits ins Bild übernommene Änderung. Nach Anwenden stehen die Regler erwartungsgemäß auf null, weil ihre vorherige Wirkung jetzt im Bild steckt. Verwende **Rückgängig**, um das frühere Bild wiederherzustellen.

Wiederholtes Anwenden wirkt auf das bereits bearbeitete Bild. Dadurch können sich abgeschnittene Werte und verlorene Tonwertdetails summieren. Mache die Änderung zuerst rückgängig, wenn du Alternativen vergleichen möchtest.

## Tastenkürzel für den 2D-Verlauf

Mit **Strg+Z** (**Cmd+Z** unter macOS) machst du eine Bildbearbeitung rückgängig; **Strg+Umschalt+Z** (**Cmd+Umschalt+Z**) stellt sie wieder her. Unter Windows und Linux stellt auch **Strg+Y** sie wieder her. Die Kürzel gelten im 2D-Modus außerhalb von Textfeldern, Zahlenfeldern, Dialogen und geöffneten Menüs oder Listen. Beim Zuschneiden und Verarbeiten sind sie deaktiviert; im 3D-Reiter verändern sie das Bild nicht.

Warte, bis Quantisierung oder Dedithering abgeschlossen sind, bevor du ein anderes Bild importieren oder bearbeiten. Ergebnisse älterer Bearbeitungen werden verworfen, wenn sich das Bild inzwischen geändert hat oder eine weitere Verarbeitung gestartet wurde.

Weiter: [Farben reduzieren](reducing-colors).
