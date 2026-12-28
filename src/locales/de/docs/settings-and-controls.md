---
title: Einstellungen und Steuerung
slug: settings-and-controls
order: 80
description: Kopfzeilenaktionen, Designs, Speicherung, Paletten, Profile und Arbeitsbereichssteuerung.
---

# Einstellungen und Steuerung

Diese Seite sammelt Funktionen, die die gesamte App betreffen oder leicht übersehen werden.

## Steuerelemente der Kopfzeile

| Steuerelement | Funktion |
| ------------- | ------------------------------------------------------------------------------ |
| Kromacut-Logo | Kehrt bei geöffneter Dokumentation zur App zurück; öffnet sonst die Startseite. |
| Zurück zur App | Erscheint bei geöffneter Dokumentation; kehrt zur App zurück. |
| Anleitungen | Öffnet diese Anleitungen. **Zurück zur App** führt zu deiner Arbeit zurück. |
| Einstellungen | Öffnet den Einstellungsdialog mit Sprache, Darstellung, Ressourcen und Update-Funktionen. |

Auf größeren Bildschirmen zeigen die Einstellungen ihre Bereiche links: **Allgemein**, **Erweitert**, **Über** und in der Desktop-App **Updates**. Auf Smartphones steht alles auf einer Seite.

Die Darstellungsauswahl bietet **System**, **Dunkel** und **Hell**. **System** folgt dem Farbschema des Betriebssystems oder Browsers und aktualisiert sich, wenn diese Vorgabe geändert wird. Die Auswahl wird für spätere Sitzungen gespeichert.

Die Auswahl **Sprache** ändert Oberfläche, Dokumentation, Diagramme und öffentliche Seiten. Wähle **Systemsprache**, um einer unterstützten Browser- oder Betriebssystemsprache zu folgen, oder wähle Englisch, Französisch, Deutsch, Italienisch, Rumänisch, Spanisch, Japanisch, vereinfachtes Chinesisch, Hindi, europäisches Portugiesisch, Ukrainisch oder Bengalisch. Die Auswahl wird lokal gespeichert und verändert weder Motiv, Filamentprofile, Druckeinstellungen noch erzeugte Geometrie. Übersetzungen und Schriften sind in der Desktop-App enthalten; kein Online-Übersetzungsdienst erhält deine Arbeit.

Auch öffentliche Seiten bieten eine Sprachauswahl. Übersetzte Dokumentation verwendet teilbare Links mit Sprachpräfix, etwa `/ro/docs/overview`. Seitennamen und Abschnittsanker bleiben über die Sprachen hinweg stabil. Dateiendungen, numerische Modelldaten, selbst eingegebene Namen und Originaltitel von Community-Kunstwerken werden nicht übersetzt.

Der Einstellungsdialog enthält Links zur Dokumentation, zu Discord, Reddit, GitHub und Patreon und zeigt die aktuelle Kromacut-Version. **Datenschutz und lokale Daten**, **Nutzungsbedingungen** und **Auszeichnungen** sind ebenfalls hier verfügbar und öffnen sich in deinem Browser in der gewählten Sprache.

In der Desktop-App enthalten die Einstellungen außerdem eine Zeile **Im Slicer öffnen**. Sie zeigt, welchen Slicer **Im Slicer öffnen** verwendet: **Jedes Mal fragen**, **Systemstandard** oder Name und Speicherort des gespeicherten Slicers. **Ändern** öffnet die Slicer-Auswahl und speichert den gewählten Slicer, ohne eine Datei zu öffnen. **Vergessen** erscheint, wenn eine Auswahl gespeichert ist, und sorgt dafür, dass Kromacut wieder fragt. Siehe [Speichern und Abbrechen](generating-exporting-output#saving-and-cancelling).

Der Web- und der Desktop-Editor suchen beim Öffnen und bei sichtbarem Fenster alle 15 Minuten auf GitHub nach Mitteilungen. Die Funktion ist standardmäßig aktiviert. GitHub erhält die üblichen Verbindungsdaten. Kennungen bereits angezeigter Mitteilungen bleiben auf dem Gerät. Deaktiviere **Mitteilungen in der App** in den Einstellungen, um diese Anfragen zu beenden.

Jede Mitteilung erscheint einmal pro Browserprofil oder Desktop-App und verschwindet nach Ablauf. Mit × kannst du sie schließen. Das Deaktivieren der Mitteilungen hat keine Auswirkung auf die Suche nach Desktop-Updates.

Mitteilungen können formatierten Text, Links und Bilder enthalten. Beim Laden eines Bildes erhält der Bildanbieter die üblichen Verbindungsdaten. Links öffnen sich in einem neuen Tab oder im Standardbrowser.

## Arbeitsbereichsmodi

Mit **2D-Bild** und **3D-Modell** wechselst du zwischen Bildvorbereitung und Modellerzeugung. Auf Smartphones heißen sie kurz **2D** und **3D**. Ziehe auf Smartphones am Griff unter dem Bild, um es höher oder niedriger zu machen. Doppeltippen stellt die ursprüngliche Höhe wieder her.

Die vertikale Trennlinie zwischen Steuerbereich und Vorschau lässt sich ziehen. Verbreitere den linken Bereich für detaillierte Einstellungen oder die Vorschau zum Untersuchen von Bild oder Modell.

Dokumentationsseiten verwenden teilbare `/docs/...`-Links. Ein solcher Link öffnet direkt die passende Anleitung.

Drücke **Strg+K** (**Cmd+K** unter macOS) oder die Lupe in der Kopfzeile, um jedes Werkzeug, jede Ansicht, Karte, Einstellung oder Anleitung nach Namen zu suchen. Mit den Pfeiltasten wählst du einen Treffer, **Enter** öffnet ihn. Eine Einstellung wird nur gezeigt, nie geändert. Ein Werkzeug oder eine Ansicht, die schon an ist, geht dabei wieder aus.

Klappe auf kleineren Bildschirmen **Inhalt** auf, um eine Anleitung zu wählen, oder **Auf dieser Seite**, um zu einem Abschnitt zu springen. Beide schließen sich nach der Auswahl, damit mehr Platz zum Lesen bleibt. Abbildungen lassen sich durch Anklicken oder durch Fokussieren ihres Links und Drücken von Enter in voller Größe öffnen.

Die meisten Seitenleistenbereiche lassen sich über ihre Überschrift einklappen. Das versteckt die Steuerelemente, nicht deren Wirkung: Aktive Bildanpassungen, Druckeinstellungen und Optimierungsoptionen gelten weiterhin. Zusammenfassungen und Statuspunkte eingeklappter Bereiche helfen, aktive Änderungen zu erkennen. Der aufgeklappte oder eingeklappte Zustand wird gespeichert. Aufklappen setzt einen Bereich nicht zurück.

**Rückgängig / Wiederholen** teilt den Bildbearbeitungsverlauf zwischen 2D und 3D. Es ist kein Rückgängig-Verlauf für Filamentänderungen, Kalibrierung, Schichthöhen oder Optimierungseinstellungen. Verwende dafür, sofern vorhanden, die Rücksetzfunktion des jeweiligen Bereichs und erstelle nach dem Wiederherstellen eines Bildstands das Modell neu.

Im 2D-Modus macht **Strg+Z** (**Cmd+Z** unter macOS) eine Bildbearbeitung rückgängig, und **Strg+Umschalt+Z** (**Cmd+Umschalt+Z**) stellt sie wieder her. Unter Windows und Linux stellt auch **Strg+Y** sie wieder her. In bearbeitbaren Feldern, Dialogen, Popovers, Menüs und geöffneten Listen, beim Zuschneiden, während der Verarbeitung und im 3D-Modus werden die Kürzel ignoriert. Siehe [Tastenkürzel für den 2D-Verlauf](image-adjustments#2d-history-shortcuts).

In 2D funktionieren auch einzelne Tasten: **B** für Pinsel, **E** für Radierer, **G** für Füllen, **T** für Text, **I** zum Aufnehmen einer Farbe, **R** zum Messen, **C** für Zuschneiden, **M** zum Markieren des wichtigen Bereichs, **[** und **]** für die Werkzeuggröße, **+** und **-** zum Zoomen, **1** für 100 % und **0**, um das Bild einzupassen. Drücke **?** oder die Fragezeichen-Schaltfläche in der Kopfzeile für eine Liste aller Tastenkürzel. Halte die **Leertaste** und ziehe, um das Bild bei aktivem Werkzeug zu verschieben.

In 3D spielt die **Leertaste** die Schichten ab, **←** und **→** gehen eine Schicht weiter, **F** passt das Modell ein, und **1**, **2**, **3** und **4** zeigen es schräg, von oben, von vorne und von unten.

## Experimentelle WebAssembly-Beschleunigung

Der Schalter **WebAssembly-Beschleunigung** in den Einstellungen führt **Raster glätten** und die Farbreduktion hinter **Anwenden** unter **Farben reduzieren** mit schnelleren WebAssembly-Versionen derselben Schritte aus. Bei Bildern ab etwa 512 × 512 Pixeln gilt das auch für **Kanten bereinigen** und **Kleine Farben zusammenführen**. Auch **3MF herunterladen** schreibt und komprimiert das Modell schneller; die Datei enthält dasselbe Modell. Die Farbreduktion gewinnt bei großen Fotos am meisten. Der Schalter ist standardmäßig an. Das Ergebnis ist Pixel für Pixel identisch, du kannst ihn also jederzeit ein- oder ausschalten. Lässt sich die WebAssembly-Version nicht laden oder ausführen, übernimmt die Standardversion und der Schritt wird trotzdem fertig. Andere Werkzeuge sind noch nicht betroffen.

## Gespeicherte Druckeinstellungen

Kromacut merkt sich im Browser Druckeinstellungen wie **Pixelgröße**, **Schichthöhe**, **Erste Schicht**, **Linienbreite** und **Geglättetes Netz**.

Verwende die Rücksetz-Schaltfläche unter **3D-Druckeinstellungen**, um zu den Standardwerten dieses Bereichs zurückzukehren, einschließlich 0,42 mm effektiver Linienbreite.

Gespeicherte Einstellungen gehören lokal zum aktuellen Browser und zur Website beziehungsweise zur Desktop-App. Sie sind weder eine Sicherung des Motivs noch ein vollständig gespeichertes Projekt. Verschiedene Browser und die Desktop-App müssen sie nicht teilen. Exportiere wichtige Paletten und Filamentprofile, bevor du App- oder Browserdaten löschst. Das Laden eines Profils stellt dessen Filamente und Daten wieder her, kein Bild und kein fertig erstelltes Netz.

Filamentprofile mit ihren Kalibrierungs- und Erscheinungsdaten liegen im größeren IndexedDB-Speicher des Browsers statt in den wenigen Megabyte des gewöhnlichen Website-Speichers. Profile aus früheren Versionen werden beim ersten Öffnen dieser Version automatisch und unverändert dorthin verschoben. Ist IndexedDB nicht verfügbar, etwa in manchen privaten Fenstern, bleiben Profile im gewöhnlichen Website-Speicher, wo sehr große Kalibrierungssätze möglicherweise nicht gespeichert werden können. Auch die Wiederherstellungskopie des Arbeitsbilds liegt in IndexedDB; siehe [Rückgängig, Herunterladen und Leeren](loading-images#undo-download-and-clear). Die [Filamentbibliothek](auto-paint#filament-library) wird zusammen mit den Profilen gespeichert.

**Deine Daten** in den Einstellungen zeigt, wie viel Kromacut ungefähr in diesem Browser oder der Desktop-App speichert. **Löschen…** entfernt alles: das geöffnete Bild mit seinen Rückgängig-Schritten, die Filamentbibliothek, Filamentprofile samt Kalibrierung, eigene Paletten, Druckprofile, die Browserkopien gespeicherter Projekte, die aktuellen Filamente und alle Einstellungen. Vorher kannst du Projekt, Bibliothek, alle Profile und Paletten als Dateien speichern und später wieder importieren. Schließe vor dem Löschen andere Kromacut-Tabs, denn ein offener Tab kann seine Arbeit erneut speichern. Gespeicherte und exportierte Dateien bleiben erhalten, ebenso die Slicer-Auswahl und die Diagnosedateien der Desktop-App.

Die Website behält außerdem eine Kopie ihrer eigenen Dateien im Browser, damit Kromacut beim nächsten Mal schneller startet und ohne Verbindung funktioniert. Die Kopie enthält keine deiner Daten und zählt nicht zur hier angezeigten Größe. **Löschen…** entfernt auch sie, und beim Öffnen legt Kromacut eine neue an. Nach einem Update kann bei langsamer Verbindung noch einmal die vorherige Version starten, während die neue geladen wird.

## Gespeicherter Zustand der Autofärbung

Die Einstellungen der Autofärbung bleiben sitzungsübergreifend erhalten, darunter:

- Filamente.
- Farbmodus.
- Maximale Höhe und Schichthöhe des Kalibrierkeils.
- Verbesserte Farbabstimmung und die Auswahl unter **Details**.
- Die ΔE-Grenze für eindeutige Zuordnung bei der Farbtrennung und die Vorgabe, ob jede Farbe eindeutig zugeordnet werden muss.
- Gesamtlimit für Wiederholungen, also die gemeinsam genutzten zusätzlichen Filamentvorkommen im Stapel.
- Übergangsdetail.
- Linienbreite, bearbeitet unter **3D-Druckeinstellungen**, für Breitenwarnungen, die Bereinigung isolierter Punkte und Höhen-Dithering sowie die gespeicherte Auswahl **Isolierte Farbpunkte auslassen**. Diese Bereinigungsoption entfernt nicht jede Breitenwarnung und steuert nicht das Höhen-Dithering.
- Flachdruck und dessen Auswahl für Bildseite oben ohne transparente Schicht.
- Mehrkopfmodus, Druckkopfzahl, Suchtiefe und Farbgruppierung.
- Stapel pro Region und Max. Filamente pro Schicht.
- Basisschicht und Füllung. Ein gelöschtes Basisfilament fällt auf Keine zurück, eine gelöschte Füllung auf Auto.
- Optimierungsalgorithmus und Startwert.
- Bereichspriorität.
- Stärke des wichtigen Bereichs. Die Markierungen selbst gehören zum Bild und seinem Projekt.

Profile sind von diesem gespeicherten Zustand getrennt. Verwende Profile für benannte Filamentsets, die geladen, importiert oder exportiert werden können.

## Palettendateien

Eigene Paletten dienen der 2D-Farbreduktion. Palettendateien verwenden `.kpal`. Beim Export einer Palette in der Desktop-App öffnet sich **Speichern unter**. Wähle einen beschreibbaren Speicherort oder brich ab, um weiterzuarbeiten. Im Browser erfolgt der übliche Download.

Palettenformat-Version 2 ergänzt zwei optionale Felder: `disabledColors` für gespeicherte, aber von der Quantisierung ausgeschlossene Farben und `colorNames` für optionale Anzeigenamen je Farbe. Beide bleiben beim Exportieren und erneuten Importieren erhalten. Dateien der Version 1 werden unverändert geladen, wobei alle Farben aktiviert und unbenannt sind. Öffnet eine ältere Kromacut-Version eine v2-Datei, behandelt sie einfach alle Farben als aktiviert.

Nutze eigene Paletten, wenn das reduzierte Bild einem bekannten Filamentset oder einer festen Farbsammlung entsprechen soll.

## Filamentprofildateien

Filamentprofile der Autofärbung sind benannte Filamentsets zum Speichern, Laden, Importieren und Exportieren. Sie verwenden `.kfil` und speichern Filamentfarben, Namen, Deckdistanzen, Kalibrierdaten, gespeicherte Aufzeichnungen und Bewertungen von Palettenproben sowie, sofern vorhanden, begrenzte Stapelmatrix-Pläne und gemessene Farben. Ältere `.kapp`-Profile lassen sich weiterhin importieren. Frühere Versionen speicherten unkalibrierte Werte auf der herkömmlichen TD-Skala; beim Laden oder Importieren werden sie automatisch umgerechnet (×0,1). Jede Datei enthält vollständige Kopien ihrer Filamente und funktioniert daher auch ohne deine Filamentbibliothek.

Öffne das Menü **⋯** neben dem Autofärbungsprofil und wähle **Aus Datei…**, um eine Datei zu importieren, oder **Community-Profile…**, um ein [geteiltes Profil herunterzuladen](community-profiles). Eine ältere Datei mit derselben ID ohne Erscheinungsdaten wird als separate, umbenannte Kopie importiert, statt neuere Kalibrierdaten zu löschen. Bei einem Speicherfehler bleibt die bestehende Profilliste unverändert und eine Fehlermeldung erscheint. **Als .kfil-Datei exportieren** im selben Menü exportiert das aktuelle Filamentset. Exporte verwenden standardmäßig `.kfil`. Hat das geladene Profil ungespeicherte Filamentänderungen, entsteht beim Export ein neues Profil „ungespeicherte Änderungen“ ohne Erscheinungsdaten, die an die alten Filamentidentitäten gebunden sind.

### Unterstützte Importformate

| Format | Endung | Hinweise |
| ----------------------- | -------------- | ------------------------------------------------------------------------------ |
| Kromacut-Profil | `.kfil` | Natives Format. Unterstützt einzelne Profile und Arrays mehrerer Profile in einer Datei. |
| Älteres Kromacut-Profil | `.kapp` | Früheres natives Format, beim Import weiterhin vollständig unterstützt. |
| Rohes JSON | `.json` | Akzeptiert, wenn die Datei ein Profilobjekt oder ein Array von Profilobjekten enthält. |
| HueForge-Spulen-CSV/TSV | `.csv`, `.tsv` | Siehe unten. |

### Umgang mit Duplikaten

Beim Import vergleicht Kromacut jedes eingehende Profil mit den bereits vorhandenen:

- **Gleiche ID:** Überschreibt normalerweise das bestehende Profil. Würden dabei gespeicherte Erscheinungsdaten durch eine Datei ohne nutzbare Daten ersetzt, wird stattdessen eine separate Kopie importiert.
- **Gleicher Inhalt, andere ID:** Wird nur übersprungen, wenn sowohl Filamentdaten als auch Erscheinungsdaten einem vorhandenen Profil entsprechen.
- **Gleicher Name, anderer Inhalt:** Wird mit einer angehängten Zahl importiert, etwa `My Spools (2)`.

Nach jedem Import zeigt eine kurze Zusammenfassung die Anzahl importierter, überschriebener, übersprungener oder umbenannter Profile.

### Aus HueForge importieren

Exporte der HueForge-Spulenbibliothek (`.csv` oder `.tsv`) lassen sich direkt importieren. Speichere in HueForge mit **Export Spools** eine CSV-Datei, öffne danach das Menü **⋯** neben dem Autofärbungsprofil, wähle **Aus Datei…** und dann die Datei. Das Trennzeichen, Komma oder Tabulator, wird automatisch an der Kopfzeile erkannt. Jede Spule wird zu einem Filamenteintrag namens `<Brand>-<Color Name>-<Hex>`, beispielsweise `Inland Basic-Light Brown-#BF9C81`. HueForge-UUIDs bleiben als Filament-IDs erhalten, damit ein erneuter Import derselben Bibliothek keine Duplikate erzeugt. HueForge-TD-Werte werden als herkömmliche Eingaben für hinterleuchtete Lithophanien behandelt und beim Import in Deckdistanzen für Auflicht umgerechnet.

## Desktop-Update-Hinweise

In der Desktop-App kann Kromacut auf eine verfügbare neuere Version hinweisen. Über den Hinweis kannst du die Downloadseite öffnen oder die Erinnerung schließen.

Öffne **Einstellungen**, um manuell nach Updates zu suchen. Die Desktop-Einstellungen enthalten auch **Beim Start suchen**. Diese Option steuert die Update-Suche beim Öffnen der App und ist standardmäßig aktiviert. Die manuelle Suche funktioniert auch bei ausgeschalteter Option.

Unter Linux lassen sich AppImages mit eingebetteten Aktualisierungsinformationen durch kompatible Werkzeuge wie AppImageUpdate aktualisieren. Diese verwenden die `.AppImage.zsync`-Datei der Veröffentlichung, um geänderte Teile herunterzuladen. Bei älteren AppImages ohne Aktualisierungsinformationen muss einmalig eine unterstützte Version manuell heruntergeladen werden. Die `.zsync`-Datei ist kein Installationsprogramm, und der Aktualisierungshinweis von Kromacut installiert Updates nicht automatisch.

## Diagnose der Autofärbung auf dem Desktop

Die Desktop-App kann strukturierte Informationen über neue Berechnungen der Autofärbung aufzeichnen. Öffne **Einstellungen** und aktiviere vor einer Berechnung **Diagnosedaten der Autofärbung aufzeichnen**. Diese Einstellung startet eine bereits abgeschlossene Berechnung nicht neu und zeichnet deren Ergebnis nicht nachträglich auf.

Jede Berechnung erstellt eine eigene `.jsonl`-Datei im Diagnoseordner der Autofärbung von Kromacut. Mit **Ordner öffnen** neben der Einstellung findest du die Dateien. Jede Zeile ist ein vollständiges JSON-Ereignis, sodass Fortschritte, Fehler und Abbrüche auch lesbar bleiben, wenn eine Berechnung nicht fertig wird.

Eine vollständige Aufzeichnung enthält grundlegende Laufzeitinformationen, den aktiven Filament- und Kalibrierstand, Modell- und Optimierungseinstellungen, eine begrenzte Auswahl an Fortschrittsdaten, den Status der Erscheinungsanpassung, Entscheidungen zu aufeinanderfolgenden Wiederholungsstufen, endgültige physische Schichten, jeden endgültigen druckbaren Farbkandidaten, Delta-E-Vergleiche zwischen Zielen und Kandidaten, Vorhersagezuverlässigkeit und die Messungen, die zu interpolierten oder lokal angepassten Farben beigetragen haben. Sie zeichnet verarbeitete Palettenfarben und Gewichte auf, nicht das hochgeladene Quellbild. Kalibrier- und Profildaten können dennoch sensibel sein; prüfe eine Aufzeichnung, bevor du sie öffentlich teilst.

Die Aufzeichnung dient Untersuchungen und kann große Dateien erzeugen. Lass sie für normales Drucken deaktiviert, wenn du keine Aufzeichnung benötigst.

## Dateien vom Desktop öffnen

Desktop-Installationen verknüpfen `.kfil`-Dateien und ältere `.kapp`-Dateien mit Filamentprofilen sowie `.kpal`-Dateien mit Paletten. Doppelklicke auf eine Datei, um sie in Kromacut zu importieren und auszuwählen. Läuft die App bereits, wird das vorhandene Fenster verwendet. Die üblichen Regeln für Validierung, Migration, Duplikate und den Erhalt von Kalibrierungen gelten weiterhin.

Vom Desktop geöffnete Dateien warten, solange der Paletteneditor, der Kalibrierungsdialog oder ein Formular zum Umbenennen oder Speichern eines neuen Profils geöffnet ist. Schließe die Bearbeitung ab oder brich sie ab, um die wartenden Importe fortzusetzen; eingegebene Namen und das bearbeitete Profil bleiben bis dahin unverändert.

Importe warten auch, während du den Namen oder das HD-Feld eines Filaments bearbeitest oder dessen Farbauswahl oder das Popover **Aus TD umrechnen** geöffnet ist. Verlasse das Feld oder schließe die Farbauswahl beziehungsweise das Popover, um die wartenden Importe fortzusetzen; bevor ein anderes Profil ungespeicherte Filamentänderungen ersetzt, musst du weiterhin entscheiden, ob du sie behalten möchtest.

Vor dem Ersetzen ungespeicherter Filamentänderungen bietet Kromacut **Änderungen behalten** oder **Profil öffnen** an. Behalte die Änderungen, um sie zuerst zu speichern; beim Öffnen des Profils werden sie verworfen. So geöffnete Dateien müssen kleiner als 32 MiB sein. Allgemeine JSON-Dateien, Bilder und Modelle behalten ihre üblichen Importabläufe.

Unter Linux benötigen portable AppImages eine Desktop-Integration für Dateiverknüpfungen. Ist Kromacut nicht als Standard ausgewählt, verwende **Öffnen mit** im Dateimanager.

Weiter: [Fehlerbehebung](troubleshooting).
