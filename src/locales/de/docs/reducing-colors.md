---
title: Farben reduzieren
slug: reducing-colors
order: 40
description: Zweistufige Farbreduktion, feste Paletten und den Unterschied zwischen Umfärbung und Transparenz verstehen.
---

# Farben reduzieren

Die Quantisierung ersetzt viele Quellfarben durch eine kleinere Auswahl und vereinfacht damit die Bereiche für die manuellen und die auf der Autofärbung basierenden 3D-Abläufe. Eine 2D-Palette enthält Zielbildfarben, kein Filamentprofil der Autofärbung und keine gemessenen Druckvorhersagen.

Schneide das Bild zuerst zu und skaliere es; verwende vor der Quantisierung die Skalierungsmethode **Weich** oder danach **Scharf**, um exakte Farben zu erhalten. Hast du [Bildanpassungen](image-adjustments) geändert, klicke vor der Quantisierung in diesem Bereich auf Anwenden.

## Die zweistufige Verarbeitung

![Die erste Stufe reduziert auf eine für den Algorithmus bemessene Zwischenpalette; Anzahl der Farben oder eine gewählte feste Palette steuert die zweite Stufe.](34_quantization_pipeline.svg)

Der **Algorithmus** gruppiert die Quelle zunächst in eine Zwischenpalette, deren Größe Kromacut für dich wählt: K-Means, Wu und Octree beginnen mit dem Vierfachen von **Anzahl der Farben**, mindestens aber 64, Median-Cut mit dem Vierfachen, mindestens aber 128 (alle höchstens 256), Tontrennung mit mindestens 128 und eine feste Palette mit 64 (mit Tontrennung 128). Automatisch führt dieses Ergebnis anschließend auf höchstens Anzahl der Farben zusammen, oder eine feste Palette ordnet es ihren Farben zu. Automatisch führt zuerst die Farben zusammen, deren Zusammenlegung am wenigsten kostet, und berücksichtigt dabei, wie ähnlich zwei Farben sind und wie viele Pixel sie abdecken: seltene Zwischentöne, etwa Kantenglättung entlang einer Kante, gehen zuerst in einer Nachbarfarbe auf, während große Flächen und deutlich verschiedene Farben getrennt bleiben. Eine zusammengeführte Gruppe behält die Farbe ihres größeren Teils, daher fügt Automatisch keine neuen gemittelten Farben hinzu.

| Feld oder Aktion | Bedeutung |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Palette: Automatisch | Findet bildabhängige Farben und begrenzt anschließend ihre Anzahl. |
| Palette: integriert, Hersteller oder eigene | Ordnet das Zwischenbild den aktivierten Farben aller angehakten Paletten zu. Nicht jede verfügbare Farbe muss vorkommen. |
| Details erhalten | Nur für feste Paletten; standardmäßig aus. Hält benachbarte Farben getrennt, wenn die Palette es zulässt, bei etwas geringerer Farbtreue. |
| Anzahl der Farben | In Automatisch liegt die Obergrenze bei 2 bis 256 Farben (Standard 16). Bei festen Paletten wird das Feld ausgeblendet und die Palettenauswahl zeigt die Anzahl der aktivierten Farben. |
| Algorithmus | Reduktionsmethode der ersten Stufe. Standard: K-Means. |
| Anwenden | Verarbeitet das zugrunde liegende Bild und erzeugt einen Rückgängig-Schritt. Das Ändern einer Einstellung allein färbt es nicht um. |
| Rücksetz-Pfeil | Stellt Automatisch, 16 Farben und K-Means wieder her und schaltet Details erhalten aus. Ein früheres Bild wird damit nicht wiederhergestellt. |

Das Ergebnis kann weniger Farben enthalten als angefordert. Eine höhere Zielanzahl nach der Reduktion bringt entfernte Farben nicht zurück: Nutze zuerst **Rückgängig**, um Alternativen aus derselben Quelle zu vergleichen.

Die Quantisierung erhält vollständig transparente Pixel, macht jedoch **alle teiltransparenten Pixel vollständig undurchsichtig**. Eine weiche Alphakante ist keine teilweise gedruckte Kante.

## Einen Algorithmus wählen

Diese Methoden gruppieren Farben. Keine fügt ein räumliches Dither-Muster hinzu oder garantiert, dass ein kleines Detail die Linienbreite deiner Düse übersteht.

| Algorithmus | Was sich ändert | Sinnvoller Vergleich |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Keiner (nur Nachbearbeitung) | Überspringt die erste Quantisierungsstufe. Die abschließende Anzahlreduktion oder Zuordnung zur festen Palette läuft weiterhin. | Saubere Grafiken direkt einer bekannten Palette zuordnen. Kein allgemeiner Schalter für „Bild unverändert lassen“. |
| Tontrennung | Teilt RGB-Kanäle in diskrete Stufen und reduziert das Ergebnis danach auf das Ziel. | Bewusst abgestufte Grafiken; verfügbare Kanalstufen ändern sich sprunghaft. |
| Median-Cut | Teilt die Farbverteilung in Gruppen, die durch Durchschnittsfarben repräsentiert werden. | Vergleichen, wenn eine andere Methode eine wichtige Tonwertgruppe verliert. |
| K-Means | Findet nach Pixelanzahl gewichtete Farbcluster von einem festen Startpunkt aus. | Ein Ausgangspunkt für Fotos und gemischte Motive. Dieselbe Quelle mit denselben Einstellungen ergibt immer dasselbe Ergebnis. |
| Wu | Nutzt Statistiken der Farbverteilung für Aufteilungen mit geringerer Variation innerhalb der Gruppen. | Bei Verläufen und Fotografien vergleichen. |
| Octree | Gruppiert Farben durch RGB-Unterteilungen und führt Gruppen passend zum Budget zusammen. | Bei Motiven mit vielen eigenständigen Bereichen vergleichen. |

Es gibt keinen allgemein besten Algorithmus. Prüfe Motiv, kleine Schrift und wichtige Akzente in der vorgesehenen physischen Größe.

Die Schaltfläche **Algorithmen vergleichen** neben der Liste zeigt dein Bild nebeneinander, mit jedem Algorithmus reduziert. Wähle einen aus und klicke auf **Anwenden**, um ihn zu verwenden. Die Vorschau nutzt eine kleinere Kopie des Bildes, daher können die Farben leicht vom Endergebnis abweichen.

## Feste Paletten und Herstellerpaletten

Eine feste Palette bietet nur ihre ausgewählten Farben. Nach einer eventuellen ersten Reduktionsstufe wird jeder nichttransparente Pixel der nächstgelegenen verfügbaren Farbe im Lab-Farbraum zugeordnet. Dies ist eine Bildfarbabstimmung, keine optische Filamentsimulation.

Du kannst in der Liste **Palette** mehrere Paletten anhaken, zum Beispiel die Herstellerpaletten deiner vorhandenen Spulen plus eine eigene Palette mit zusätzlichen Farben. Anwenden ordnet dann den aktivierten Farben aller angehakten Paletten gemeinsam zu; eine Farbe, die in mehreren davon vorkommt, zählt nur einmal. Das Feld zeigt, wie viele Paletten angehakt sind und wie viele Farben sie umfassen. Wenn du **Automatisch** anhakst, werden die übrigen Häkchen entfernt, und wenn du das Häkchen der letzten Palette entfernst, kehrt die Auswahl zu Automatisch zurück. Details erhalten und der unten beschriebene Hinweis auf fehlende Farben berücksichtigen alle angehakten Paletten.

Mit **Details erhalten** wählt Kromacut die Palettenfarben für alle Quellfarben gemeinsam statt einzeln. Es wägt ab, wie nah jede Farbe bleibt, gegenüber den Kanten zwischen Farben, die sich berühren: Würden zwei benachbarte Farben zu einer Palettenfarbe verschmelzen, kann es eine davon auf eine andere nahe Palettenfarbe legen, damit die Kante sichtbar bleibt, und es bestraft das Vertauschen der helleren Seite. Falten und Konturen, die die Zuordnung zur nächsten Farbe einebnet, können so erhalten bleiben, bei etwas größerer mittlerer Farbabweichung. Bei unruhigen Fotos können Sprenkel einer nahen Palettenfarbe entstehen, und neben einem Ton, der der Palette fehlt, kann eine Kante umgekehrt schattiert werden; vergleiche das Ergebnis daher mit Rückgängig. Dasselbe Bild mit denselben Einstellungen ergibt immer dasselbe Ergebnis. Der Schalter gilt für die Sitzung, wird in Projektdateien gespeichert und wird mit dem Rücksetz-Pfeil ausgeschaltet. Mit dem Algorithmus Keiner (nur Nachbearbeitung) werden bei einem Foto nur die 1.024 häufigsten Farben so gewählt; die übrigen erhalten ihre nächste Palettenfarbe.

Nach Anwenden mit einer festen Palette erscheint ein Hinweis, wenn mindestens ein Viertel des Bildes mehr als ΔE 20 von jeder aktivierten Palettenfarbe entfernt ist, zum Beispiel: „32 % des Bildes haben keine ähnliche Farbe in dieser Palette, vor allem dunkle Töne. Erwäge, ein dunkles Filament hinzuzufügen.“ Keine Zuordnung kann Töne zurückholen, die der Palette fehlen; eine nähere Farbe hinzuzufügen oder zu aktivieren schon. Der Hinweis informiert nur: Er ändert nichts und verschwindet nach Rückgängig, jeder anderen Bildbearbeitung oder einer Änderung an den angehakten Paletten oder ihren Farben. Der Prozentwert zählt nur sichtbare Pixel, so wie sie nach dem Algorithmus-Schritt sind.

**Herstellerpaletten** sind inoffizielle Referenzsets aus Filamentnamen und Hex-Farben. Sie sind nicht integriert: Öffne das Menü **Importieren** im Feld **Palette**, wähle **Community-Paletten…** und lade die Linien herunter, die du verwendest. Siehe [Community-Profile und -Paletten](community-profiles#downloading-a-supplier-palette). Die Hex-Werte stammen aus den hier genannten Quellen und können von den Farben auf den Herstellerseiten abweichen. Die Paletten garantieren weder aktuelle Produktverfügbarkeit noch Genauigkeit der Druckfarben. Die Bambu-Referenzfarben verwenden beispielsweise [Bambu Labs Filament-Hex-Tabelle](https://store.bblcdn.com/s7/default/1084369ef84345bbaa5d704a492954e0/Bambu_PLA_Basic_Hex_Code.pdf). Kromacut ist weder mit Herstellern verbunden noch wird es von ihnen unterstützt oder empfohlen.

Die Hersteller führen diese Produktreihen auf ihren eigenen Seiten. [Polymaker Panchroma Basic PLA](https://shop.polymaker.com/products/panchroma-pla) · [Prusament PLA](https://prusament.com/materials/pla/) · [Prusament PETG](https://prusament.com/materials/prusament-petg/) · [SUNLU PLA Classic](https://www.sunlu.com/products/pla-classic-filament) · [ELEGOO PLA (RFID)](https://www.elegoo.com/products/pla-filament-1-75mm-colored-1kg)

Die Farbwerte der Paletten von Polymaker, Prusament und SUNLU stammen aus der [Open Filament Database](https://github.com/OpenFilamentCollective/open-filament-database/tree/1c19d5088fbc19a434c426aae2006f7a3a4348d9). Die Werte für ELEGOO PLA (RFID) stammen aus [Ganja Panda's community transcription of ELEGOO RFID color codes](https://github.com/Ganja-Panda/Elegoo-Centauri-Carbon-Series/blob/0290cfda6817c00e55c5f93b6de7d53dea42883f/README.md#-hueforge--elegoo-pla-filament-data). Beide Quellen stehen unter der MIT-Lizenz.

Integrierte Paletten sind schreibgeschützt; klone eine, um sie anzupassen. Eine heruntergeladene Herstellerpalette kannst du frei bearbeiten. Verwende die [Filamentkalibrierung](calibration-theory) getrennt davon für das tatsächliche Verhalten von Spulen und Schichten.

## Eigene Paletten

| Steuerelement | Vorgehen |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Neue Palette erstellen | Benenne sie und füge mindestens eine aktivierte gültige Farbe hinzu. Sie wird zur einzigen angehakten Palette. **Aus Bild** fügt die Farben eines Bildes mit höchstens 256 Farben hinzu, die häufigsten zuerst. **Einfügen** übernimmt die kopierten Hex-Werte oder den kopierten coolors.co-Link. |
| Palette bearbeiten | Ändert eine eigene Palette, nicht die aktuellen Bildpixel. Wende danach die Quantisierung an. |
| Hinzufügen | Fügt Farbwähler, Hex-Feld und optionalen Namen hinzu. Gültig sind `#RGB` oder `#RRGGBB`; ungültige Zeilen werden beim Speichern ausgelassen. |
| Optionaler Farbname | Beschriftet eine Farbe, etwa mit einem Spulennamen. Beeinflusst die Zuordnung nicht. |
| Augenschalter | Deaktiviert eine gespeicherte Farbe, ohne sie zu löschen. Mindestens eine gültige Farbe muss aktiviert bleiben. |
| Ziehgriff | Verschiebt die Farbe in der Palette nach oben oder unten. Mit der Tastatur: Leertaste drücken, Pfeiltasten verwenden, dann erneut die Leertaste drücken. |
| Zeile entfernen | Löscht die Zeile; die letzte Zeile lässt sich nicht entfernen. |
| Klonen | Kopiert eine andere Palette als Automatisch in eine bearbeitbare eigene Palette und erhält Namen sowie Deaktivierungskennzeichen. |
| Importieren | **Aus Datei…** liest eine `.kpal`-Datei und meldet importierte, überschriebene, doppelte oder umbenannte Einträge. Hakt gegebenenfalls nur die erste importierte Palette an. **Community-Paletten…** lädt eine Herstellerpalette herunter. |
| Exportieren | Speichert die ausgewählte eigene Palette als `.kpal`, einschließlich Namen und deaktivierter Farben. Klone integrierte Paletten zuerst, um eine bearbeitbare Kopie zu exportieren. |
| Palette löschen | Entfernt die gespeicherte Palette und ihr Häkchen; ist sonst nichts angehakt, kehrt Palette zu Automatisch zurück. Löscht keine Bildpixel. |
| Speichern / Abbrechen | Übernimmt oder verwirft den Bearbeitungsentwurf. |

Bearbeiten, Klonen, Exportieren und Löschen wirken auf eine einzelne Palette und stehen daher nur zur Verfügung, solange genau eine Palette angehakt ist. Bearbeiten, Exportieren und Löschen findest du im Menü **⋯**. Eine Auswahlbeschriftung wie **Meine Spulen (5/8)** bedeutet fünf aktivierte Farben aus acht gespeicherten Einträgen. Nur aktivierte Farben nehmen teil. Paletten und welche davon angehakt sind, werden lokal gespeichert; exportiere Sicherungen, bevor du App- oder Browserspeicher löschst. Sie sind von [Filamentprofilen](settings-and-controls#filament-profile-files) getrennt.

## Bildfarben

Bildfarben beschreibt das zugrunde liegende Bild, nicht laufende, noch nicht übernommene Anpassungen. Die Anzahl schließt vollständig transparente Pixel aus. Tooltips zeigen Hex-Wert, Alpha und Pixelanzahl. Verschiedene Alphawerte können separate Einträge mit demselben RGB erzeugen. Bei sehr farbreichen Bildern wird nur eine begrenzte Liste angezeigt, nicht jede Fotofarbe.

Farben werden nach **Häufigste** sortiert angezeigt. Der Balken unter jedem Farbfeld vergleicht seine Pixelanzahl mit der häufigsten Farbe auf einer Wurzelskala, damit selten genutzte Farben sichtbar bleiben. Beim Überfahren oder Fokussieren eines Farbfelds erscheinen unter den Farben sein Hex-Wert, ein einfacher Farbname wie Oliv und sein Anteil am Bild; der Tooltip des Farbfelds nennt auch die Pixelanzahl. Transparente Pixel zählen nicht zum Anteil. **Farbton** gruppiert die Farben stattdessen nach Farbton. Die Listen-Schaltfläche zeigt eine kompakte Liste mit Hex-Wert, Name, Balken und Prozentsatz jeder Farbe; dort entspricht die Balkenlänge dem Prozentsatz. Ab 257 Farben entfallen die Namen. Beide Einstellungen werden gespeichert.

Beim Überfahren, Fokussieren oder Öffnen eines Farbfelds werden alle anderen Farben im Bild abgedunkelt, sodass du siehst, wo diese Farbe verwendet wird. **Aus Bild wählen** macht den Zeiger zur Pipette: Klicke auf ein Pixel, um seine Farbe zu öffnen. Drücke Escape, um das Auswählen zu beenden.

Klicke auf ein Farbfeld, um **Zusammenführen mit…** für diese Farbe zu öffnen, mit ihrem Anteil am Bild; zeige auf den Anteil, um die Pixelanzahl zu sehen. Die Schaltfläche neben dem Hex-Wert kopiert ihn. Es schlägt in einer Liste vor, wohin die Pixel gehen könnten, die ähnlichste Farbe nach ΔE (CIEDE2000, zuzüglich eines etwaigen Alpha-Unterschieds) zuerst. Das Zeichen mit zwei Kreisen, **Grenzt im Bild daran**, markiert die Farben, die eine Kante mit ihr teilen (bei einem Unschärfeton die Bereiche, zwischen denen er liegt). Du kannst auch auf das Bild klicken, um eine beliebige Farbe als Ziel zu wählen. Solange ein Ziel gewählt ist, zeigt das Bild eine Vorschau der Zusammenführung mit einer kleinen Vorher-nachher-Nahansicht; nichts ändert sich, bis du auf **Mit #… zusammenführen** klickst, was ein einziger Rückgängig-Schritt ist. Escape oder die Schließen-Schaltfläche verwirft sie.

Um mehrere Farben auf einmal zusammenzuführen, wähle **Mehrere Farben zusammenführen** und dann die Farben aus, oder halte Strg (⌘ auf dem Mac) gedrückt und klicke jede an. Umschalt+Klick wählt alles zwischen zwei Farbfeldern aus. Bestimme danach, welche Farbe bleibt; **Mit #… zusammenführen** verschiebt alle anderen in einem einzigen Rückgängig-Schritt dorthin.

**Umfärben…** öffnet **Farbe bearbeiten** für eine beliebige neue Farbe. Nutze den RGBA-Farbwähler oder das Hex-Feld und anschließend Anwenden. Sechsstellige Hex-Werte ändern RGB und erhalten den aktuellen Alphawert des Farbwählers; achtstellige Hex-Werte enthalten Alpha ausdrücklich. Verwende die Transparenzsteuerung oder ein explizites Alpha-Suffix, wenn die Deckkraft wichtig ist.

![Ein undurchsichtiger Ersatz färbt jede exakte Übereinstimmung um, Alpha null entfernt diese Pixel, und eine Zusammenführung verschiebt die Pixel einer Farbe in eine andere, ohne Löcher auszuschneiden.](35_swatch_operations.svg)

| Aktion | Was sich ändert |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Undurchsichtige Farbe anwenden | Ersetzt jede exakte RGB-und-Alpha-Übereinstimmung im gesamten Bild, einschließlich unverbundener Bereiche. |
| Vollständig transparentes Alpha anwenden | Entfernt exakt passende Pixel aus dem sichtbaren Bild und der druckbaren Silhouette. Passende Motivpixel verschwinden ebenfalls. |
| Auf das transparente Farbfeld anwenden | Ersetzt alle vollständig transparenten Pixel und kann damit einen Hintergrund hinzufügen oder Löcher füllen. |
| Mit einer anderen Farbe zusammenführen | Verschiebt nur die Pixel dieser Farbe auf die exakte Farbe und das Alpha des Ziels. Bei keiner Farbanzahl wird neu quantisiert: Andere Farben, auch teiltransparente, bleiben genau so, wie sie waren. Zusammenführen mit dem transparenten Farbfeld entfernt die Pixel. |
| Schließen / Escape | Verwirft die noch nicht übernommene Bearbeitung. |

Umfärben und Zusammenführen ändern jede exakte Übereinstimmung im gesamten Bild. Verwende [Füllen oder Radierer](loading-images#touch-up-pixels) für lokale Änderungen.

Manuelle Wechselanweisungen sind oberhalb von 64 nichttransparenten Farben deaktiviert. Auch unterhalb dieser Grenze kann eine kleinere Palette den Stapel vereinfachen. Weniger Zielfarben bedeuten aber nicht automatisch weniger Filamentwechsel in der Autofärbung.

### Ähnlichste Filamente

Klicke auf ein deckendes Farbfeld und wähle **Ähnlichste Filamente…**, um die zehn Referenzfilamente aufzulisten, die dieser Farbe nach ΔE (CIEDE2000) am nächsten kommen, das ähnlichste zuerst. Halbtransparente und transparente Farben bieten das nicht an. Die Menüs **Marke** und **Material** grenzen die Liste ein. Die Referenzfarben sind die aktivierten Farben der Herstellerpaletten, die du heruntergeladen hast. Lade also zuerst die Marken herunter, die du kaufen kannst.

Klicke auf einen Vorschlag, um ihn für diese Farbe zu wählen, und klicke erneut, um die Wahl aufzuheben. Du kannst Filamente für mehrere Farben wählen; **Gewählte Filamente** listet sie auf, und das Bild zeigt alle live in der Vorschau. **Anwenden** ersetzt jedes vollständig deckende Pixel jeder gewählten Farbe in voller Auflösung durch die Farbe ihres Filaments, als ein einziger Rückgängig-Schritt; halbtransparente Pixel mit demselben RGB bleiben, wie sie sind. Solange ein Ausbesserungs- oder Kantenwerkzeug offen ist, ist die Vorschau ausgeblendet, und **Anwenden** wartet, bis du das Werkzeug schließt. **Leeren** verwirft die Auswahl, ebenso jede andere Änderung am Bild. **Als Palette speichern** speichert die gewählten Filamentfarben mit Marken- und Farbnamen als eigene Palette; Filamente mit demselben Hex-Wert werden nur einmal gespeichert. Deine angehakten Paletten und die Farbanzahl bleiben, wie sie sind; hake die neue Palette in der Liste **Palette** an, wenn du sie verwenden willst.

Referenzfarben sind ungefähre sRGB-Muster aus den Farbkarten der Hersteller, keine kalibrierten Druckvorhersagen. Bildschirm, Schichtdicke und die darunterliegenden Farben verändern, wie ein gedrucktes Filament aussieht. Nutze die Vorschläge, um Spulen in die engere Wahl zu nehmen, und prüfe dann ein gedrucktes Muster. Für Farben, die aus deinen eigenen gemessenen Filamenten vorhergesagt werden, verwende die [Autofärbung](auto-paint).

## Live-Helligkeitsschwellen

Öffne in der Karte **Werkzeuge** unter **Bildfarben** die **Farbschwellen**, um die Bildhelligkeit 2–64 Farben zuzuordnen. Damit ordnest du die Bildhelligkeit 2–64 Farben zu. Hat das Bild bereits höchstens 8 Farben, beginnt der Editor mit diesen Farben von dunkel nach hell. Noch nicht reduzierte Bilder beginnen mit Schwarz, Grau und Weiß.

Ziehe die zweifarbigen Dreiecke, verschiebe ein fokussiertes Dreieck mit den Pfeiltasten oder gib Grenzwerte von 1 bis 255 ein. Ein Pixel genau auf einer Grenze gehört zum helleren Band. Lege jede Farbe über ihr Farbfeld oder ihren Hex-Wert fest oder wähle unter **Gespeicherte / Marken-Paletten** eine Palette, deren Farben von dunkel nach hell übernommen werden. Erhöhst du die **Anzahl der Farben**, bleiben deine Farben erhalten und neue werden dazwischen gemischt. Verringerst du sie, bleibt die hellste Farbe erhalten und die Farben direkt darunter fallen weg. Eine Änderung der Anzahl oder die Wahl einer Palette mit einer anderen Farbanzahl verteilt die Grenzen wieder gleichmäßig. Eine eingetippte Anzahl wird übernommen, wenn du Enter drückst oder das Feld verlässt; die Pfeile des Felds wirken sofort. **Schwellen gleichmäßig verteilen** setzt die Grenzen zurück, und bei jedem Öffnen des Editors beginnen sie gleichmäßig verteilt. Die Kurve über den Dreiecken zeigt, wie viel vom Bild welche Helligkeit hat. Klicke in eine Senke, um das nächste Dreieck dorthin zu verschieben.

Die verkleinerte Vorschau aktualisiert sich, während du ein Dreieck bewegst. **Original anzeigen** vergleicht mit der angepassten Quelle vor der Zuordnung. **Schwellen anwenden** übernimmt das Ergebnis in voller Auflösung, erhält transparente und teiltransparente Pixel und fügt einen Rückgängig-Schritt hinzu. Es übernimmt aktive Anpassungen und setzt ihre Regler zurück, so wie **Anwenden** in den Bildanpassungen. **Abbrechen** oder Esc verwirft den Entwurf und stoppt ein laufendes Anwenden.

Weiter: [Rasterglättung und Bereinigung](dedithering-cleanup).
