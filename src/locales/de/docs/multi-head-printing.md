---
title: Mehrkopfdruck
slug: multi-head-printing
order: 65
description: Filamentzuweisungen, Druckkopfwechsel und 3MF-Exporte für den Mehrkopfdruck planen.
---

# Mehrkopfdruck

Der Mehrkopfmodus ordnet den von der [Autofärbung](auto-paint) gewählten druckbaren Aufbau neu. Jeder Bildbereich kann in derselben Schicht ein anderes Filament verwenden. Mehrere Druckköpfe halten Filamente zwischen manuellen Nachladevorgängen bereit. Die Analyse sucht bessere vorhergesagte Farbtreffer und plant nötige Wechsel. Weniger Pausen sind möglich, aber nicht garantiert.

## Voraussetzungen

- Verwende **Autofärbung** mit mindestens einem Filament in der Liste und aktiviere den **Mehrkopfmodus**.
- Wähle **2–8 Druckköpfe** und eine **Suchtiefe**, dann **3D-Modell erstellen**. Für ein sinnvolles Fenster benötigt die Analyse mindestens zwei verfügbare Filamente.

Das Einschalten des Mehrkopfmodus schaltet **Flachdruck** und **Stapel pro Region** aus, und das Einschalten einer dieser beiden Optionen schaltet den Mehrkopfmodus aus. Kalibriere die tatsächlich vorhandenen Filamente; siehe [Kalibrierungstheorie](calibration-theory). Modus, Druckkopfzahl und Suchtiefe bleiben zwischen Sitzungen gespeichert. Erstelle das Modell nach geänderten Eingaben erneut.

## Abschnitte und Fenster

Ein **Abschnitt** ist ein zusammenhängender Block aus Schichten mit demselben Filament im Aufbau der Autofärbung. Seine Dicke stammt aus dem druckbaren Ergebnis der Autofärbung einschließlich Kalibrierung und Höhenbeschränkungen, nicht allein aus der Bildhelligkeit.

Ein **Fenster** umfasst N aufeinanderfolgende Abschnitte. N wird durch die gewählte Druckkopfzahl, die verfügbaren Filamente und die Abschnitte oberhalb des ersten Abschnitts begrenzt, der sein Filament immer behält; nicht benötigte Köpfe bleiben im Druckkopfplan als **LEER** markiert. Die Analyse wählt nützliche, nicht überlappende Fenster aus; sie gruppiert nicht automatisch alle Abschnitte. Abschnitte außerhalb gewählter Fenster behalten ihr geplantes Filament und werden im Druckkopfplan berücksichtigt.

![Farbabschnitte in beispielhaften Fenstern; übrige Abschnitte behalten ihr geplantes Filament.](01_window_run_diagram.svg)

## Filamente je Fenster wählen

Bei K verschiedenen Filamenten in einem Fenster und N Abschnittspositionen gibt es **K^N** mögliche Reihenfolgen einschließlich Wiederholungen. Die Analyse vergleicht vorhergesagte Mischfarben anhand der Farbdifferenz **ΔE** und weist jedem Bildfarbbereich eine Reihenfolge zu. Eine Abschnittsposition ist kein fester physischer Druckkopf: Der Plan ordnet die benötigten Filamente den Köpfen zu.

![Eine andere Reihenfolge derselben Filamente verändert die vorhergesagte Mischung; die Farben sind schematisch.](03_beer_lambert_blending.svg)

![Die 27 Reihenfolgen für drei Filamente und drei Positionen mit einer Tabelle zum Wachstum von K^N.](05_combo_search_space.svg)

Die **Suchtiefe** bestimmt die Auswahlhürde für Fenster, deren mögliche Anzahl und die Zahl geprüfter Reihenfolgen:

- **Schnell** verwendet weniger Fensterauswahl-Durchläufe und ein kleineres Kombinationsbudget.
- **Ausgewogen** ist der voreingestellte Kompromiss zwischen Aufwand und Abdeckung.
- **Gründlich** erlaubt mehr Fenster und ein größeres Kombinationsbudget; große Suchräume können weiterhin stichprobenartig untersucht werden.

Innerhalb des Budgets jeder Suchtiefe werden alle Kombinationen geprüft. Größere Räume verwenden eine begrenzte deterministische Stichprobe sowie die aktuelle Reihenfolge. Gleiche Eingaben liefern reproduzierbare Ergebnisse. Jede Suchtiefe berücksichtigt dieselben Bildfarben; eine tiefere Suche garantiert keinen besseren realen Druck. Zur Gruppierung der Zielfarben siehe [Farbgruppierung](#color-grouping).

## Farbgruppierung

Vor der Suche fasst Kromacut deine Palette zu Zielfarben zusammen, die nachgebildet werden sollen. Die Einstellung **Farbgruppierung** bestimmt das Verfahren:

- **Nach Schicht (bisher)** — Farben, die im Ergebnis der Autofärbung derselben Druckschicht zugeordnet sind, werden zu einer Zielfarbe zusammengefasst. Verschiedene Farbtöne können daher eine Zielfarbe teilen. Pro belegter Schicht gibt es höchstens eine Zielgruppe.
- **Nach Farbe (Farbton)** — unterschiedliche Farbtöne können auf ihren ursprünglichen Druckschichten getrennte Zielfarben bleiben. Große Paletten werden innerhalb eines Gruppenbudgets reduziert, wobei mindestens eine Gruppe pro belegter Schicht erhalten bleibt; Farben verschiedener Druckschichten werden nie zusammengefasst.

Die Farbgruppierung garantiert weder einen geringeren Farbfehler noch mehr gedruckte Farben. Das Ergebnis hängt vom Bild, der Filamentkalibrierung, der Kopfanzahl und den ausgewählten Fenstern ab. Schnelle Mischungsprognosen liefern eine begrenzte Kandidatenliste. Die ausgewählten Reihenfolgen und endgültigen Filamentpfade der Regionen werden mit dem vollständigen kalibrierten Erscheinungsmodell und nutzungsgewichtetem CIEDE2000 anhand der ursprünglichen Farben jeder Gruppe bewertet. Der Aufbau kann länger dauern. Die druckbaren Farben bleiben durch deine Filamente und deren physische Schichtfolgen begrenzt.

Die Farbgruppierung wird sofort beim Ändern gespeichert, noch vor dem Aufbau. Erstelle das Modell mit beiden Optionen neu und vergleiche die Vorschauen deines Bildes.

## Druckkopfplan und Export

Nach erfolgreicher Erstellung zeigt die Vorschau die zugewiesene simulierte Farbe jedes Bereichs. **Physische Farben** zeigt stattdessen das tatsächliche Filament. Öffne die **Druckanweisungen** und befolge den **Druckkopfplan**:

- Lade vor dem Druck jedes aufgeführte Filament in seinen nummerierten Druckkopf. Als **LEER** markierte Köpfe bleiben unbenutzt.
- Lade an jedem aufgeführten Schichtkontrollpunkt nur die markierten Köpfe neu. Unveränderte Belegungen bleiben erhalten; nicht jede Fenstergrenze braucht eine Pause.
- Exportiere als **3MF**, um zugewiesene Geometrie, physische Filamentfarben und Druckkopfzuweisungen zu erhalten. Die Datei speichert die gewählte Druckkopfzahl als Extruderzahl und fügt **M600**-Pausenmarkierungen an den Wechselpunkten des Plans ein. Für Mehrkopfmodelle bietet das Downloadmenü nur 3MF an, weil STL diese Zuweisungen nicht speichern kann.
- Mit einer **Füllung** lädt der Druckkopfplan sie auf einen freien Kopf oder auf einen Kopf, dessen Filament diese Schichten nicht mehr brauchen, mit einem Wechselpunkt danach. Ist kein Kopf frei, behalten die verdeckten Schichten ihr Filament. Siehe [Füllung für verdecktes Material](auto-paint#filler-for-hidden-material).

![Drei Köpfe behalten unveränderte Filamente zwischen Phasen; nur geänderte Belegungen erfordern manuelles Nachladen.](02_nozzle_swap_schedule.svg)

Verwende einen kompatiblen Mehrkopfdrucker. Die 3MF enthält nur ein allgemeines Druckerprofil. Wähle daher vor dem Slicen deinen eigenen Drucker im Slicer, zum Beispiel **Snapmaker U1** in Snapmaker Orca. Prüfe vor dem Druck die Kopfzuordnung, erste und reguläre Schichthöhen sowie die Pausenbehandlung im Slicer. Ein Kontrollpunkt kann das Nachladen mehrerer Köpfe erfordern. Ein [Druckprofil](3d-mode#print-profiles) kann das für dich übernehmen.

Kalibrierdrucke verwenden dieselbe Kopfanzahl. Unter [Kalibrierabläufe](calibration-workflows) findest du die Deckdistanz-Chargen, den Druckkopfplan der Palettenprobe und das Filamentlimit der Stapelmatrix.

## Rückfall und Neuerstellung

Schlägt die Analyse fehl, findet sie keine nutzbare Verbesserung des normalen Aufbaus oder ist die vorhergesagte Verbesserung zu gering, um die Kopfwechsel zu rechtfertigen, entsteht ein normales Einkopfmodell mit Hinweis sowie ursprünglicher Startfarbe und Wechselanweisungen. Probiere andere Filamente, eine andere Druckkopfzahl oder Suchtiefe und erstelle das Modell erneut.

Die Analyse läuft im Hintergrund. Bei einem Bildwechsel wird eine laufende Analyse abgebrochen; erstelle das Modell für das neue Bild erneut. Anweisungen und Exporte beschreiben das erstellte Modell. Geänderte Einstellungen erfordern eine Neuerstellung.

Weiter: [Ausgabe erzeugen und exportieren](generating-exporting-output).
