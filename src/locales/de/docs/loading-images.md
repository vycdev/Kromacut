---
title: Bilder laden
slug: loading-images
order: 30
description: Bildpixel importieren, zuschneiden, skalieren und retuschieren, bevor sie zu Druckbereichen werden.
---

# Bilder laden

Im **2D**-Modus bereitest du das Bild vor, das das 3D-Modell verwenden soll. Farbänderungen beeinflussen die Zielfarben; Pixelbearbeitungen beeinflussen Formen und Details des Drucks.

## Eine Quelle wählen

Ist kein Bild geladen, zeigt die 2D-Vorschau einen Ablagebereich: Ziehe ein Bild darauf oder klicke auf **Bild auswählen**. Sobald ein Bild geladen ist, klicke in der Vorschau-Werkzeugleiste auf **Datei auswählen** oder ziehe ein anderes Bild in die 2D-Vorschau. Bei mehreren abgelegten Dateien wird nur die erste geladen. Verwende ein Bildformat, das dein Browser oder die Desktop-Webview decodieren kann. PNG eignet sich, wenn Transparenz wichtig ist. Entwickle Kamera-RAW-Dateien zunächst und exportiere sie in ein übliches Bildformat. Lässt sich eine Datei nicht als Bild lesen, etwa weil sie beschädigt oder unvollständig heruntergeladen ist, zeigt Kromacut einen Fehler an und behält das aktuelle Bild bei. Kromacut verwendet vorsichtige Importgrenzen von 268 Millionen Pixeln (16384×16384) und 65535 Pixeln pro Seite. Auf iPhone und iPad, auch im Desktopmodus, liegt die Pixelgrenze für die Kompatibilität mit älteren Safari-Versionen bei 16 Millionen (4096×4096). Der Browser kann eine niedrigere Grenze für Breite oder Höhe haben. Wird ein Bild abgelehnt, bleibt das aktuelle Bild erhalten. Verkleinere die Datei in einem Bildbearbeitungsprogramm auf die in der Fehlermeldung vorgeschlagene Größe und versuche es erneut.

Du kannst ein Bild auch mit **Strg+V** (**⌘V** auf dem Mac) einfügen, solange kein Textfeld oder Dialog aktiv ist. Ablegen funktioniert überall im Fenster, in 2D und 3D: Ein Bild öffnet sich in 2D, ein `.kproj`-Projekt fragt, bevor es deine Arbeit ersetzt, und ein `.kfil`-Filamentprofil wird zur Autofärbung hinzugefügt. Während einer Bearbeitung, Modellerstellung oder eines Exports werden Dateien abgelehnt.

Kromacut startet ohne Bild; die Bildwerkzeuge erscheinen, sobald eines geladen ist. **Beispiel ausprobieren** lädt das Kromacut-Logo zum Experimentieren. Das Beispiel selbst wird nie gespeichert, daher zeigt ein Neuladen mit dem unbearbeiteten Beispiel wieder den Ablagebereich; sobald du es bearbeitest, wird das bearbeitete Bild wie jedes andere gespeichert. Nach einem Absturz oder Neuladen öffnet Kromacut dein vorheriges Bild wieder, wenn sich seine gespeicherte Kopie noch lesen lässt, und zeigt andernfalls den Ablagebereich. Das Laden eines anderen Bildes oder des Beispiels startet ein neues Projekt: Es ersetzt das Arbeitsbild und beginnt einen neuen Rückgängig-Verlauf. Wenn sich das Bild oder sein Rückgängig-Verlauf seit dem letzten Speichern oder Öffnen eines Projekts geändert hat, fragt Kromacut zuerst, ob du **Projekt speichern…**, **Nicht speichern** oder **Abbrechen** wählen willst. Beim Laden wird das Bild weder veröffentlicht noch eine Quelle aus einem eingefügten Weblink heruntergeladen.

## Betrachten, ohne das Bild zu verändern

| Steuerung | Wirkung |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Mausrad | Zoomt um den Mauszeiger. Das verändert nur die Ansicht, nicht die Bildauflösung oder Druckgröße. Die Schaltflächen in der Ecke zoomen ebenfalls, und **Bild einpassen** zeigt wieder das ganze Bild. Auf Touchscreens zoomst du mit zwei Fingern. |
| Ziehen mit linker Maustaste | Verschiebt den Ausschnitt, wenn kein Retuschierwerkzeug aktiv ist. |
| Ziehen mit mittlerer Maustaste oder mit gehaltener **Leertaste** | Verschiebt den Ausschnitt auch bei aktivem Werkzeug. |
| Hintergrund | Legt fest, was hinter dem Bild zu sehen ist: Schachbrett, Weiß, Schwarz oder Schlicht. Es gehört nicht zum Bild oder Druck. Bilder mit transparenten Bereichen bekommen das Schachbrett von selbst. |
| Histogramm | Zeigt, wie sich Rot, Grün und Blau des Bildes verteilen, links dunkel und rechts hell, mit einer weißen Linie für die Helligkeit. Es folgt den Bildanpassungen und lässt transparente Pixel aus. |
| Bildgrößenanzeige | Zeigt die Pixelabmessungen und die Druckgröße des sichtbaren Bereichs bei der aktuellen **Pixelgröße**. Zeigst du mit der Maus auf das Bild, siehst du auch Farbe und Position dieses Pixels. |
| Original | Klicke für einen verschiebbaren Trenner: links das geöffnete Bild, rechts deine Bearbeitungen. Ein weiterer Klick oder Escape schließt ihn. Gedrückt halten, um statt deiner Bearbeitungen das geöffnete Bild zu sehen. Erscheint nach der ersten Bearbeitung und verändert nichts. |
| Zoom-Prozentwert | Öffnet ein Menü mit 50 % bis 400 %, **Einpassen** und **Pixelraster**, das ab 800 % Zoom Linien zwischen den Pixeln zeichnet. |
| Übersicht | Zeigt beim Hineinzoomen das ganze Bild mit einem Rahmen um den sichtbaren Ausschnitt. Ziehe den Rahmen oder drücke die Pfeiltasten, um den Ausschnitt zu verschieben. |
| Vollbild | Blendet die Einstellungen aus, sodass die Bildfläche das ganze Fenster bekommt. Drücke die Schaltfläche erneut oder Escape, um sie wieder einzublenden. |
| Weitere Werkzeuge | Enthält auf schmalen Bildschirmen die Werkzeuge, die nicht in die Werkzeugleiste passen. |

Die Vorschau stellt Pixelkanten scharf dar, statt sie zu glätten. Vergrößere das Bild, um einzelne Pixel und schmale Details zu finden.

## Zuschneiden, skalieren oder Druckgröße ändern?

![Zuschneiden entfernt einen Teil des Bildes, Skalieren verringert die Pixelauflösung, und Pixelgröße ändert den physischen Maßstab jedes Pixels.](30_crop_resize_scale.svg)

_Die schematischen Abmessungen zeigen den Zusammenhang, keine empfohlene Druckgröße._

### Zuschneiden

Klicke auf **Zuschneiden**, wähle eine Form (**Frei**, **1:1**, **4:3**, **16:9** oder **3:4**) und ziehe die Auswahl oder ihre Eck- und Kantengriffe. Die Größe neben der Auswahl ist das Ergebnis. Gib dort eine Breite oder Höhe für eine genaue Größe in Pixeln ein, und verschiebe die Auswahl mit den Pfeiltasten um ein Pixel, mit **Umschalt** um zehn. Wähle dann **Zuschneiden** in der Leiste. **Abbrechen** oder **Escape** lässt das Bild unverändert. Der Zuschnitt behält das ausgewählte Rechteck in Bildpixelauflösung. **Anpassen** erscheint, wenn das Bild transparente Ränder hat. Es passt die Auswahl an die sichtbaren Pixel an.

Schneide unerwünschte Ränder vor der Farbreduktion weg, damit sie nicht mit dem Motiv um Palettenfarben konkurrieren. Der Zuschnitt ist rechteckig; verwende Transparenz für einen unregelmäßigen Hintergrund.

**Drehen oder spiegeln** neben **Zuschneiden** dreht das Bild um eine Vierteldrehung nach links oder rechts oder spiegelt es. Dabei wird kein Pixel vermischt, und jede Drehung ist ein eigener Rückgängig-Schritt. Das Menü bleibt offen, für eine halbe Drehung klickst du also zweimal.

### Bild skalieren

**Maßstab** reicht von **1 % bis 100 %** und beginnt bei **100 %**; dabei ändert sich nichts. Die Tasten daneben springen auf **25 %**, **50 %** oder **75 %**. Du kannst auch **Breite** oder **Höhe** in Pixeln eingeben, die andere Seite folgt. Die Zeilen über **Anwenden** zeigen die Größe vorher und nachher und wie groß der Druck mit der aktuellen **Pixelgröße** wird. Klicke zum Verkleinern auf **Anwenden**. Der Rücksetz-Pfeil stellt wieder 100 % ein, nicht das Bild.

**Düse** wählt die Größe, bei der ein Pixel so breit ist wie eine gedruckte Linie, die **Linienbreite** in den [3D-Druckeinstellungen](3d-mode#effective-line-width). Feinere Pixel kann die Düse nicht drucken, daher geht kaum sichtbares Detail verloren und das Modell wird leichter. Der Druck schrumpft mit den Pixeln: Stelle nach **Anwenden** die **Pixelgröße** in 3D auf den angezeigten Wert, damit er gleich groß bleibt.

Wähle, wie Pixel zusammengefasst werden. **Weich**, die Standardeinstellung, mischt benachbarte Pixel. Das passt zu Fotos, kann aber gemischte Kantenfarben und Teiltransparenz erzeugen; skaliere daher vor der Quantisierung oder reduziere die Farben anschließend erneut. **Scharf** gibt jedem neuen Pixel die häufigste exakte Farbe in dem Bereich, den es abdeckt, und fügt daher nie eine Farbe hinzu. Verwende es für Bilder mit bereits reduzierten Farben; Fotos werden damit kantiger. Kromacut merkt sich die Wahl auf diesem Gerät, und beide Methoden funktionieren in jedem Browser gleich. Wiederholtes Anwenden skaliert das bereits skalierte Bild: Zweimal 50 % ergibt 25 % der ursprünglichen Breite und Höhe. Verwende Rückgängig, um Details wiederherzustellen, statt hier eine Vergrößerung zu versuchen.

### Physische Größe in 3D

**Pixelgröße** bezeichnet Millimeter pro Bildpixel, nicht die Bildauflösung. Ein vollständig undurchsichtiges, 1000 Pixel breites Bild ist bei 0,1 mm/Pixel 100 mm breit. Nach Verkleinerung auf 500 Pixel sind es bei derselben Einstellung 50 mm. Mit 0,2 mm/Pixel wird die Breite wieder 100 mm, verlorene Details kehren aber nicht zurück. Vollständig transparente Außenränder zählen nicht zur Modellgrundfläche.

Weniger Pixel verringern Verarbeitungs- und Geometrieaufwand. Eine Änderung der Pixelgröße allein entfernt keine Pixel. Der [3D-Modus](3d-mode) erklärt die Steuerung des physischen Maßstabs.

## Pixel retuschieren

**Pinsel**, **Radierer**, **Füllen**, **Text** und **Farbe aus Bild aufnehmen** verwenden scharf begrenzte Pixel ohne Kantenglättung. Eine eigene Farbe kann trotzdem eine Palettenfarbe hinzufügen; harte Kanten verhindern unbeabsichtigte Mischfarben an den Rändern.

![Der Pinsel fügt Pixel mit exakter Farbe hinzu, der Radierer entfernt Pixel durch Transparenz, Füllen ändert einen zusammenhängenden Bereich und Text wird zu scharf begrenzten Bildpixeln.](31_pixel_tools.svg)

| Werkzeug oder Feld | Funktionsweise | Auswirkung auf den Druck |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Pinsel | Durch Ziehen undurchsichtige Pixel malen. Größe ist ein Durchmesser von 1 bis 64 Bildpixeln, Standard 4. Gib die Größe ein oder ändere sie mit **[** und **]**. Halte **Umschalt** gedrückt und klicke, um eine gerade Linie vom Ende des letzten Strichs zu ziehen, auch mit dem Radierer. | Repariert Konturen, verbindet Bereiche oder verbreitert Details. Der Cursor zeigt die Werkzeugfläche. |
| Radierer | Verwendet dieselbe Größensteuerung, schreibt aber vollständig transparente Pixel. | Entfernt Material aus der Form und kann Löcher erzeugen oder Teile voneinander trennen. |
| Füllen | Ersetzt den angeklickten Bereich mit exakt übereinstimmendem RGB und Alpha. **Ähnliche Farben** nimmt auch nahe Farben dazu: 0 nur die exakte Farbe, 50 den größten Bereich. Verbindungen zählen über Kanten, nicht diagonal. | Färbt einen zusammenhängenden Bereich um, nicht jedes Vorkommen der Farbe. Erhöhe **Ähnliche Farben** für Fotos und Schattierungen. |
| Farbe aus Bild aufnehmen | Nimmt einen nichttransparenten Quellpixel auf und wechselt zum Pinsel. | Verwendet eine Farbe des zugrunde liegenden Bildes, keinen noch nicht übernommenen Anpassungseffekt. |
| Messen | Ziehe über das Bild, um einen Abstand in Millimetern bei der aktuellen **Pixelgröße** und in Bildpixeln abzulesen. Halte die Umschalttaste für eine gerade oder diagonale Linie. | Keine; es misst nur. |
| Werkzeugfarbe | Aus Bildfarben wählen, Farbwähler verwenden oder einen sechsstelligen Hex-Wert eingeben. Das Schließen des Popovers übernimmt die Auswahl. Die häufigsten Bildfarben stehen daneben zur Schnellauswahl. | Legt die undurchsichtige Farbe für Pinsel, Füllen oder Text fest. |
| Textgröße | Schriftgröße von 6 bis 128 Bildpixeln, Standard 24. | Größerer Text erzeugt bei gleichem physischem Maßstab größere Details; dies ist keine Millimeterangabe. |
| Schriftart | Sans, Serif, Mono oder Oxanium, mit oder ohne Fett. Sans ist die Standardschrift deines Geräts. | Fette Striche werden zuverlässiger gedruckt. Platzierter Text besteht aus Pixeln und sieht deshalb nach Rückgängig und in gespeicherten Projekten auf jedem Gerät gleich aus. |

Jede Farbauswahl zeigt unter **Zuletzt verwendet** auch die letzten acht Farben, die du benutzt hast.

### Text platzieren

Wähle Text, klicke ins Bild und schreibe. Enter fügt eine Zeile ein. Ziehe den Verschiebegriff über dem Textfeld zum Umpositionieren oder den Griff am rechten Rand zum Anpassen des Zeilenumbruchs. Größe und Farbe aktualisieren den Entwurf.

Klicke zum Übernehmen auf den Haken oder drücke **Strg+Enter** (**Command+Enter** unter macOS). Auch das Klicken an eine andere Bildstelle, ein Werkzeugwechsel oder das Öffnen von **3D-Modell** übernimmt den Text. X oder **Escape** verwirft einen offenen Entwurf; ein weiteres Escape verlässt das Werkzeug. Übernommener Text wird zu Pixeln, nicht zu einem bearbeitbaren Textobjekt.

Jeder verändernde Pinselstrich, jede Füllung und jede Textplatzierung ist ein Schritt im Bildverlauf. Ein ein Pixel breiter Strich bei 0,1 mm/Pixel ist nur 0,1 mm breit, unabhängig davon, wie groß er beim Hineinzoomen wirkt. Prüfe schmale Schrift im Slicer.

## Den wichtigen Bereich markieren

Wähle die Marker-Schaltfläche nach den Werkzeugen für Zuschnitt und Umrandung oder drücke **M** und ziehe über das, was am besten passen soll, etwa ein Gesicht oder eine Beschriftung. Die [Autofärbung](auto-paint#important-area) achtet dann stärker auf die Farben dort. **Radieren** entfernt Markierungen, **Löschen** entfernt alle. Die Größe reicht von 1 bis 256 Bildpixeln, Standard ist 32.

Markierungen liegen über dem Bild und ändern seine Pixel nie. Sie sind nur zu sehen, solange das Werkzeug offen ist. Jede Markierung ist ein Schritt zum Rückgängigmachen. Markierungen folgen Zuschnitt, Umrandung, Größenänderung, Drehen und Spiegeln und werden im Projekt gespeichert.

## Eine Umrandung hinzufügen

**Umrandung** neben **Zuschneiden** in der Vorschau-Werkzeugleiste zeichnet eine einfarbige Umrandung entlang der Kante der Form: überall dort, wo ein farbiges Pixel auf ein vollständig transparentes trifft. Sie folgt unregelmäßigen Umrissen und den Umrissen von Löchern. Alles außerhalb des Bildes gilt als transparent, daher bekommt ein Bild ohne Transparenz einen Rahmen.

Solange Umrandung geöffnet ist, zeigt das Bild eine Vorschau des Ergebnisses und es ändert sich noch nichts. **Anwenden** wendet die Umrandung als einen Rückgängig-Schritt an und schließt das Werkzeug; **Abbrechen** oder **Escape** schließt es ohne Änderungen. Umrandung, Zuschneiden und die Retuschierwerkzeuge werden einzeln verwendet.

| Einstellung | Funktionsweise | Wirkung auf den Druck |
| --- | --- | --- |
| Breite | 1 bis 64 Bildpixel, Standard 4. | Bei 0,1 mm/Pixel ist die Standardumrandung 0,4 mm breit, etwa eine Extrusionslinie. Prüfe schmalere Umrandungen im Slicer. |
| Farbe | Beginnt mit der dunkelsten der häufigsten Bildfarben. Wähle einen Farbchip, nimm mit der Pipette eine Farbe aus dem Bild oder nutze **Andere Farbe**. | Eine Bildfarbe fügt der Palette keine neue Farbe hinzu. Eine Farbe, die noch nicht im Bild ist, zeigt einen Hinweis, weil sie eine hinzufügt. |
| Position | **Außen** wächst in den transparenten Bereich, **Innen** überdeckt die Kantenpixel der Form selbst und **Mittig** teilt die Breite auf; bei ungerader Breite kommt das zusätzliche Pixel nach außen. | Außen macht die Form größer. Innen behält ihre Größe, überdeckt aber Details an der Kante. |
| Ecken | **Rund** rundet jede Ecke der Umrandung ab, innen und außen, wie bei einem abgerundeten Rahmen: Die Innenkante folgt einem Radius so groß wie die Breite, die Außenkante läuft darum herum. Bei **Innen** behält der Umriss der Form seine Ecken. Teile, die für diese Rundung zu dünn sind, etwa dünne Linien, kurze Stege, kleine Löcher und spitze Zacken, behalten ihre Form. **Eckig** behält scharfe Ecken. | Rund überdeckt die Bildpixel an Ecken und kleinen Ausbuchtungen mit der Umrandungsfarbe, auch bei der Position **Außen**. |
| Auch Löcher umranden | Standardmäßig an. Schalte es aus, um die Umrisse von Löchern unverändert zu lassen. | Ein Loch ist ein transparenter Bereich, der den Bildrand nicht erreicht. |

Erreicht eine Umrandung mit Außen oder Mittig den Bildrand, wächst die Leinwand auf dieser Seite, nur so weit wie die Umrandung es braucht. Das Feld zeigt die neue Größe vor dem Anwenden. Breite, Position, Ecken und die Löcher-Einstellung werden auf diesem Gerät gespeichert. Die Farbe wird nicht über Sitzungen hinweg gespeichert; sie beginnt mit der dunkelsten der häufigsten Bildfarben.

Umrandung arbeitet mit dem zugrunde liegenden Bild, nicht mit nicht angewendeten Anpassungen, und zählt teilweise transparente Pixel zur Form. Wende Anpassungen zuerst an, wenn sie die Pixel unter der Umrandung beeinflussen sollen.
## Kanten abrunden

**Kanten abrunden** in der Vorschau-Werkzeugleiste nach **Umrandung** rundet Ecken und Treppenstufen entlang der Kante der Form ab: überall dort, wo ein farbiges Pixel auf ein vollständig transparentes trifft. Alles außerhalb des Bildes gilt als transparent, daher bekommt ein Bild ohne Transparenz vier abgerundete Ecken, und eine Form, die den Bildrand berührt, wird dort abgerundet, wo sie auf ihn trifft. Die Leinwand wird nie größer.

Solange Kanten abrunden geöffnet ist, zeigt das Bild eine Vorschau des Ergebnisses, und noch ändert sich nichts. **Anwenden** wendet es als einen Rückgängig-Schritt an und schließt das Werkzeug; **Abbrechen** oder **Escape** schließt es ohne Änderungen. Kanten abrunden, Umrandung, Zuschneiden und die Retuschierwerkzeuge werden jeweils einzeln verwendet.

| Einstellung | Funktionsweise | Auswirkung auf den Druck |
| --- | --- | --- |
| Eckenradius | 1 bis 64 Bildpixel, Standard 4. | Bei 0,1 mm/Pixel entspricht ein Radius von 4 Pixeln 0,4 mm. |
| Innenecken füllen | Standardmäßig an: Innenecken werden gefüllt, während Außenecken beschnitten werden. Ein gefülltes Pixel übernimmt die nächstgelegene Farbe der Form. | Schalte es aus, um nur Pixel zu entfernen. |
| Auch Löcher abrunden | Standardmäßig an. Schalte es aus, um die Umrisse von Löchern unverändert zu lassen; ein Loch direkt an einer beschnittenen Ecke kann sich trotzdem öffnen. | Ein Loch ist ein transparenter Bereich, der den Bildrand nicht erreicht. |
| Dünne Teile schützen | Standardmäßig an. Linien, Punkte und Lücken, die dünner als der doppelte Radius sind, behalten ihre Breite, und ihre Enden werden passend abgerundet. Ecken mit rechtem oder stumpferem Winkel werden vollständig abgerundet; spitze Zacken zählen als dünne Teile und behalten ihre Spitze. Ein Loch nahe an einer Ecke behält seine Wand, daher wird diese Ecke weniger abgerundet. | Ausgeschaltet entfernt der Radius dünne Teile und schließt schmale Lücken. |

Entfernte Pixel werden vollständig transparent, und gefüllte Pixel übernehmen ein nahes Pixel der Form, daher entstehen keine Mischfarben. Radius und Schalter werden auf diesem Gerät gespeichert. Kanten abrunden arbeitet auf dem zugrunde liegenden Bild, nicht auf nicht angewendeten Anpassungen, und zählt teilweise transparente Pixel zur Form.

## Einen Hintergrund entfernen

Es gibt keine automatische Motivauswahl oder KI-Hintergrundentfernung. Klicke bei einem einfarbigen Hintergrund unter Bildfarben auf dessen Farbfeld, wähle **Umfärben…**, mache es vollständig transparent und klicke auf Anwenden. Das entfernt jede exakte Übereinstimmung, einschließlich gleichfarbiger Motivpixel. Verwende den Radierer für lokale Entfernungen und das Schachbrett zur Konturprüfung.

**Zusammenführen mit…** verschiebt die Pixel in eine andere Farbe, statt sie transparent zu machen, es sei denn, du führst sie mit bereits im Bild vorhandenen transparenten Pixeln zusammen. Siehe [Bildfarben](reducing-colors#image-colors).

## Rückgängig, Herunterladen und Leeren

**Rückgängig** und **Wiederholen** durchlaufen übernommene Bildänderungen wie Zuschneiden, Skalieren, übernommene Anpassungen, Quantisierung, Rasterglättung, Farbfeldbearbeitungen und Retuschen. Sie sind kein Verlauf aller Einstellungen oder Reglerbewegungen. Eine neue Bildbearbeitung löscht den Wiederholen-Zweig, und ein neues Bild beginnt einen neuen Verlauf. Kromacut legt außerdem auf diesem Gerät eine Wiederherstellungskopie des Arbeitsbilds und bis zu seiner letzten 30 Rückgängig- und 30 Wiederholen-Schritte an, die nach einem Absturz oder Neuladen zurückkommen. Sehr große Bilder behalten weniger Schritte, und private Fenster behalten nur das aktuelle Bild. Die Kopie ist keine Sicherung und geht verloren, wenn App- oder Browserdaten gelöscht werden; lade das Bild herunter, wenn du es behalten willst. Die Schaltfläche **Verlauf** in der 2D-Werkzeugleiste listet jeden Schritt mit Namen auf; wähle einen aus, um dorthin zurück- oder vorzugehen.

**Bild herunterladen** speichert das zugrunde liegende Arbeitsbild als PNG in Bildpixelauflösung. Zoom, Schachbrett, Zuschnittgriffe und Textentwürfe werden nicht gespeichert. Übernimm Text und **Bildanpassungen** zuerst, damit sie enthalten sind. Die Desktop-App verwendet einen Speicherdialog; im Browser richtet sich der Speicherort nach dessen Download-Einstellungen. **Bild kopieren** im selben Menü legt dasselbe Bild in die Zwischenablage, damit du es in einer anderen App einfügen kannst.

**Bild entfernen** leert den Arbeitsbereich, nicht die Einstellungen, und zeigt wieder den Ablagebereich. Ein Hinweis bietet dann **Rückgängig** an und holt das Bild samt seinen Rückgängig-Schritten zurück. Sobald du den Hinweis schließt oder ein anderes Bild lädst, ist das entfernte Bild weg. Lade vorher eine Kopie herunter, wenn du es erhalten möchtest. Das Entfernen des Bilds löscht auch die Wiederherstellungskopie, sodass es beim nächsten Öffnen von Kromacut nicht zurückkommt.

## Projekte speichern und öffnen

Der Projektname steht oben im Fenster, auf Smartphones über den Bedienelementen. Klicke darauf, um das Projekt zu speichern, zu öffnen oder umzubenennen. Ein blauer Punkt markiert Bildänderungen, die noch in keiner Projektdatei sind. **Projekt speichern** bündelt Bild, Anpassungen, Quantisierung, ausgewählte Paletten, Druckeinstellungen und Arbeitsfilamente in einer `.kproj`-Datei. Bestätige **Projekt öffnen**, um die Sitzung zu ersetzen. Eine fehlende eigene Palette wird als Kopie hinzugefügt. Gespeicherte Druckvorgaben bleiben erhalten. Ergebnisse, die du zum [Vergleichen](auto-paint#compare-results) behältst, werden ebenfalls gespeichert; ältere Kromacut-Versionen öffnen das Projekt ohne sie.

**Neues Projekt** im selben Menü beginnt neu, ohne Bild und Rückgängig-Schritte; Filamente und Druckeinstellungen bleiben erhalten. Der blaue Punkt markiert auch geänderte Anpassungen, Filamente, Druckeinstellungen und behaltene Ergebnisse. Vor einem neuen Projekt fragt Kromacut nach ungespeicherten Änderungen.

Wähle in den **Einstellungen** einen **Projektordner**, damit **Projekt speichern** jedes Projekt dort als eigene Datei ablegt. Ein neues Projekt erhält seinen Projektnamen als Dateinamen, mit einer Nummer, wenn der Name vergeben ist. Benennst du ein Projekt um, wird seine Datei beim nächsten Speichern umbenannt. Hat ein anderes Programm die Datei geändert, fragt Kromacut, ob sie ersetzt oder eine Kopie gespeichert werden soll. **Speichern unter…** speichert weiterhin an jedem Ort. Das funktioniert in der Desktop-App und in Chrome, Edge und anderen Chromium-Browsern, die den Zugriff auf den Ordner erneut erfragen können. Firefox und Safari laden die Datei herunter. Wenn du den Ordner änderst oder vergessen lässt, werden keine Projekte verschoben oder gelöscht.

**Projekte** im selben Menü oder auf dem Startbildschirm zeigt alle Projekte im Projektordner mit Vorschaubild, Name und letzter Änderung. Klicke auf ein Projekt, um es zu öffnen; Kromacut fragt vorher nach ungespeicherten Änderungen. Du kannst suchen, nach Datum oder Name sortieren und über das Menü **⋯** einer Karte ein Projekt umbenennen, duplizieren oder löschen. Die Desktop-App zeigt Dateien auch in ihrem Ordner und verschiebt gelöschte Projekte in den Papierkorb. Im Browser werden sie endgültig gelöscht. Ohne Projektordner zeigt die Seite Kopien der zuletzt gespeicherten Projekte. Der Browser kann sie löschen, zum Beispiel Safari nach sieben Tagen ohne Besuch. Bewahre daher die heruntergeladenen Dateien auf.

Projekte speichern auch den 2D-Rückgängig-Verlauf: bis zu den letzten 30 Rückgängig- und 30 Wiederholen-Schritten. Die meisten Bearbeitungen werden als Bearbeitung mit ihren Einstellungen gespeichert statt als Kopie des Bildes und machen die Datei daher kaum größer. Der älteste behaltene Schritt wird als Bild gespeichert, und Retuschen speichern nur die Pixel, die sie geändert haben. Nach dem Öffnen bauen **Rückgängig** und **Wiederholen** jeden Schritt neu auf, indem sie seine Bearbeitung wiederholen. Das erste Rückgängig nach dem Öffnen wiederholt alle früheren Schritte, was bei großen Bildern eine Weile dauern kann; danach geht es sofort.

Jeder gespeicherte Schritt trägt eine Prüfsumme. Passt ein neu aufgebauter Schritt nicht dazu, etwa weil eine andere Kromacut-Version eine Bearbeitung geändert hat, bleibt der Schritt erhalten und ein Hinweis nennt die Version, die das Projekt gespeichert hat; öffne es in dieser Version, um die Schritte exakt zu sehen. Schritte, die diese Version nicht lesen oder nicht neu aufbauen kann, werden mit einem Hinweis ausgelassen. Projekte ohne Rückgängig-Verlauf öffnen mit einem neuen Verlauf, und ältere Kromacut-Versionen öffnen neuere Projekte ohne ihren Verlauf. Erstelle das 3D-Modell nach dem Öffnen neu. Bearbeitungen der Schichten pro Farbe und erzeugte Modelle werden nicht gespeichert. Projektbilder sind auf 16 Megapixel und die Datei auf 128 MiB begrenzt. Rückgängig-Schritte über 16 Megapixel, etwa ein großes Foto vor dem Skalieren, werden nicht gespeichert, und passen die Schritte nicht hinein, werden die am weitesten entfernten ausgelassen. Solange ein Projekt geöffnet ist, ersetzen seine Druckeinstellungen und Arbeitsfilamente deine gespeicherten Standardwerte nicht. Wenn du ein anderes Bild lädst oder das Bild entfernst, werden die aktuellen Einstellungen wieder als Standard gespeichert.

Weiter: [Bildanpassungen](image-adjustments).
