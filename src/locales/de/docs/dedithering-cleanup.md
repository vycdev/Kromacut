---
title: Rasterglättung und Bereinigung
slug: dedithering-cleanup
order: 50
description: Rasterglättung, Farbbereinigung und die Düsengrößen-Vorschau mit dem Verschmelzen schmaler Bereiche sowie ihre Auswirkungen auf Punkte, Kanten, Transparenz und druckbare Details.
---

# Rasterglättung und Bereinigung

**Raster glätten** ersetzt Pixel, deren Farbe in der unmittelbaren Umgebung nicht ausreichend vertreten ist, durch Nachbarfarben. Es ist ein eigener Schritt zur Bildbereinigung, kein Quantisierungsalgorithmus und keine Simulation dessen, was deine Düse drucken kann.

Nutze die Funktion bei Dither-Mustern aus wiederkehrenden Farben oder bei einem reduzierten Bild mit einzelnen Farbpunkten. Sie kann vor der Quantisierung helfen, wenn die Quelle bereits solche Muster enthält, oder danach bei reduzierten Farbbereichen. Sie ist kein Filter für fotografisches Bildrauschen: Benachbarte Fotopixel haben oft geringfügig unterschiedliche exakte Farben.

## Wie ein Pixel ausgewählt wird

![Die acht umgebenden Pixel stimmen nach exakter Farbe ab. Die Stärke legt fest, wie viele übereinstimmende Nachbarn den mittleren Pixel erhalten; weitere Durchläufe verwenden das vorherige Ergebnis.](36_dedither_neighbors.svg)

Jeder Pixel prüft seine acht unmittelbaren Nachbarn einschließlich der Diagonalen. Stimmen genügend Nachbarn in **RGB und Alpha exakt** überein, bleibt er erhalten. Andernfalls übernimmt er die häufigste abweichende Nachbarfarbe. Bei Gleichstand entscheidet ein festes Muster anhand der Pixelposition. Dasselbe Bild mit denselben Einstellungen ergibt daher immer dasselbe Ergebnis.

Es werden nur vorhandene Nachbarfarben einschließlich transparenter Pixel verwendet. Daraus wird kein neuer Farbton gemittelt.

## Stärke

**Stärke** ist die Zahl übereinstimmender Nachbarn, die zum Erhalt des ursprünglichen Pixels nötig ist. Bereich **1 bis 9**, Standard **4**.

| Beispiel | Ergebnis |
| ------------------------------------ | ------------------------------------------------------------ |
| Keine übereinstimmenden Nachbarn | Ändert sich auch bei Stärke 1, wenn eine andere Nachbarfarbe vorhanden ist. |
| Drei übereinstimmende Nachbarn | Bleibt bei Stärke 3 erhalten; kann bei Stärke 4 ersetzt werden. |
| Mitte und alle acht Nachbarn stimmen überein | Bleibt auch bei Stärke 9 erhalten, da keine andere Nachbarfarbe vorhanden ist. |

Niedrigere Werte erhalten eher Details; höhere Werte geben mehr Pixel zur Ersetzung frei. Bei nur acht Nachbarn kann Stärke 9 die Erhaltungsschwelle nie erreichen. Dies ist eine aggressive Grenzeinstellung, kein größerer Radius. Pixel am Bildrand haben außerdem weniger verfügbare Nachbarn.

## Durchläufe

**Durchläufe** wiederholt die Bereinigung **1 bis 10** Mal, standardmäßig **1** Mal. Jeder Durchlauf liest das vollständige vorherige Ergebnis. Zusätzliche Durchläufe können hartnäckige Punkte entfernen, aber auch Kanten verschieben, schmale Verbindungen trennen oder kleine Schrift entfernen.

Die einzelnen Rücksetz-Pfeile stellen Stärke 4 beziehungsweise 1 Durchlauf wieder her. Das Zurücksetzen des Bereichs setzt beide Werte zurück. Keine dieser Aktionen stellt das vorherige Bild wieder her; dafür dient Rückgängig.

## Anwenden und prüfen

Die Rasterglättung liest das angepasste Bild, übernimmt dann aktive Anpassungen und setzt deren Regler zurück, so wie **Anwenden** in den Bildanpassungen.

1. Beginne mit einem Durchlauf. Die Stärke ist standardmäßig 4; probiere niedrigere Werte, wenn feine Details wichtig sind. Die zwei Bilder unter den Reglern zeigen einen vergrößerten Ausschnitt deines Bildes, vorher und nachher, und folgen den Reglern.
2. Klicke auf **Anwenden** und prüfe anschließend Konturen, Schrift und transparente Kanten bei hoher Vergrößerung.
3. Mache die Änderung rückgängig, bevor du eine andere Einstellung am gleichen Ausgangsbild vergleichst. Rückgängig stellt die Regler nicht wieder her. Klicke deshalb zuerst auf **Anwenden** in den Bildanpassungen, falls du welche nutzt.

Wiederholtes Klicken auf Anwenden bereinigt das bereits bereinigte Bild weiter. Es sind keine unabhängigen Vergleiche mit dem Original.

## Farben bereinigen

Die Karte **Bildfarben** hat unter den Farbfeldern eine Zeile **Farben bereinigen**. Beide Aktionen arbeiten mit dem aktuellen reduzierten Bild, also nach **Farben reduzieren** → **Anwenden**. Sie brauchen höchstens 256 Farben, und jede ist ein einzelner Schritt für **Rückgängig**. Anders als Raster glätten laufen sie nach der Quantisierung.

- **Kanten bereinigen** ordnet Unschärfe- und Kantenglättungstöne der Fläche oder Linie zu, zu der sie gehören. Eine Kontur wird so zu einem durchgehenden Ton statt zu einem Verlauf aus Zwischenfarben. Es verwendet nur Farben, die schon im Bild sind, und dasselbe Bild ergibt immer dasselbe Ergebnis. Der Hinweis unter den Schaltflächen zeigt, wie viele Farben übrig bleiben, aufgeteilt in Flächen- und Linienfarben.
- **Kleine Farben zusammenführen…** öffnet eine Hilfe, die jede Farbe mit weniger als dem gewählten Bildanteil (Standard **0,5 %**) mit der ähnlichsten verbleibenden Farbe zusammenführt. Vor dem Zusammenführen zeigt sie, wie viele Farben übrig bleiben, und die Schaltfläche, wie viele zusammengeführt werden. Das ⓘ neben „Dünne Linien behalten“ zeigt, warum eine kleine Farbe bleibt: Es gibt nichts Ähnliches, sie ist eine dünne Linie, oder sie hat kleinere Farben aufgenommen und ist über den Schwellenwert gewachsen. Escape schließt die Hilfe. Der Anteil zählt nur deckende Pixel; transparente Bereiche zählen nicht.

Mit **Dünne Linien behalten** (standardmäßig an) bleiben Farben, die dünne Linien bilden, auch dann erhalten, wenn sie klein sind, sodass Konturen und Strähnen bestehen bleiben. Eine kleine Farbe ohne ähnliche Farbe im Bild, etwa ein kleines Auge oder ein Glanzlicht, bleibt ebenfalls. Schalte Dünne Linien behalten aus, um auch Linientöne zusammenzuführen.

Prüfe die Konturen danach mit starker Vergrößerung. Kanten bereinigen schiebt jedes gemischte Pixel auf eine Seite seiner Kante, daher können dicke Konturen etwas kräftiger werden und winzige Details zwischen zwei Farben sich ändern. Vergleiche mit Rückgängig.

## Düsengrößen-Vorschau

Öffne im 2D-Modus in der Karte **Werkzeuge** die **Düsengrößen-Vorschau**. Sie zeigt zwei Vorschauen des Bildes in seiner Druckgröße nebeneinander, zu Beginn mit einer Linienbreite von **0,42 mm** und **0,21 mm**. Die Startgröße ist die sichtbare Bildbreite mal **Pixelgröße** aus den [3D-Druckeinstellungen](3d-mode). Die Vorschau ändert nie das Bild, seinen Rückgängig-Verlauf oder die Druckeinstellungen; nur **Schmale Bereiche verschmelzen** (siehe unten) bearbeitet das Bild. Legt das gewählte [Druckprofil](3d-mode#print-profiles) eine Linienbreite fest, beginnt die erste Vorschau damit.

Sie ist eine **geometrische Schätzung**, kein geslicter Werkzeugpfad. Sie berücksichtigt nur die Farbbereiche des Bildes, die Druckgröße und die Linienbreite. Extrusion, Wände, Füllung und das Mischen von Farben werden nicht modelliert, prüfe das Ergebnis also in deinem Slicer.

- **Geschätzter Druck** behält die Teile jedes Farbbereichs, die mindestens so breit wie die Linie sind, und lässt sie dann wieder wachsen, bis sie das Bild füllen. Bereiche, die schmaler als die Linie sind, nehmen die Farbe eines breiteren Nachbarn an, und spitze Ecken werden abgerundet. Eine Farbe springt nie über eine transparente Lücke, und schmale Bereiche ohne breiteren Nachbarn (rosa in **Zu schmal**) werden blass dargestellt. Ist nichts breit genug, sagt die Vorschau das, statt zu raten.
- **Original** zeigt das aktuelle Bild zum Vergleich.
- **Zu schmal** dunkelt alles ab, was breit genug ist, und markiert den Rest. **Bernsteinfarbene** Bereiche liegen neben einer breiteren Farbe, die sie wahrscheinlich übernimmt. **Rosa** Bereiche haben keinen breiteren Nachbarn und drucken eventuell dünn, unterbrochen oder gar nicht. Die Prozentwerte zählen sichtbare Pixel, nicht die Wahrscheinlichkeit eines Fehldrucks.
- **Verschmolzen** zeigt das Bild so, wie **Schmale Bereiche verschmelzen** es mit der gewählten **Verschmelzungsregel** hinterlassen würde.

Beide Vorschauen nutzen dieselbe **Breite** und **Höhe**, dieselbe Ansicht und dieselbe Verschmelzungsregel; Breite und Höhe behalten das Seitenverhältnis des Bildes. Jede Vorschau hat ihre eigene **Linienbreite**. **3D-Druckgröße verwenden** stellt die Startgröße wieder her.

Die Größe wird am sichtbaren Teil des Bildes gemessen. Transparente Ränder fallen weg, schwach halbtransparente Randpixel zählen aber mit. Große Bilder werden mit etwa einer Million quadratischer Pixel dargestellt, damit die Vorschau flüssig bleibt; Linien, die dünner als ein Vorschaupixel sind, bleiben ein Vorschaupixel breit und erscheinen so weiterhin als zu schmal. Ist ein Vorschaupixel mindestens halb so breit wie die Linie, weist ein Hinweis darauf hin, dass die feinsten Details fehlen können.

### Schmale Bereiche verschmelzen

**Schmale Bereiche verschmelzen** bearbeitet das Bild so, dass Bereiche, die für die Linie zu schmal sind, eine Nachbarfarbe annehmen. Ein Bereich ist eine zusammenhängende Fläche einer exakten Farbe. Er ist zu schmal, wenn keine Stelle darin Platz für die ganze Linie hat – derselbe Test wie bei **Zu schmal**. Klicke auf die Vorschau, deren Linienbreite du verwenden willst, prüfe ihre Ansicht **Verschmolzen** und klicke dann unten im Dialog auf **Schmale Bereiche verschmelzen (… mm)**.

Wähle eine **Verschmelzungsregel**:

- **Nächste Farbe**: Jedes schmale Pixel nimmt die nächstgelegene breitere Farbe an, die es berührt, gemessen durch den schmalen Bereich hindurch. Eine dünne Linie zwischen zwei Farben wird zwischen beiden aufgeteilt, ähnlich wie bei **Geschätzter Druck**.
- **Ähnlichste Farbe**: Jeder schmale Bereich nimmt als Ganzes die angrenzende breitere Farbe an, die ihm am ähnlichsten sieht. Bei Gleichstand gewinnt die Farbe mit der längsten gemeinsamen Kante.

Nur bernsteinfarbene Bereiche ändern sich. Rosa Bereiche berühren keine breitere Farbe und bleiben unverändert. Farben springen nie über eine transparente Lücke, und die Transparenz selbst ändert sich nie. Das Verschmelzen läuft einmal: Ein schmaler Bereich, der nur andere schmale Bereiche berührt, bleibt bestehen, auch wenn sein Nachbar verschmolzen wurde; ein weiterer Durchlauf kann also noch etwas mehr verschmelzen. Dasselbe Bild mit denselben Einstellungen ergibt immer dasselbe Ergebnis.

Das Verschmelzen arbeitet mit jedem Pixel des Bildes und rechnet aktive Anpassungen ein, so wie **Anwenden** in den Bildanpassungen. Es ist ein einzelner Schritt für **Rückgängig** und wartet, bis Quantisierung, Raster glätten oder eine andere Bildbearbeitung abgeschlossen ist. Große Bilder werden in der Vorschau verkleinert dargestellt, daher kann das Ergebnis leicht von der Ansicht **Verschmolzen** abweichen. Bilder über 16,8 Megapixel (4096 × 4096), transparente Ränder eingeschlossen, können nicht verschmolzen werden: Verkleinere sie zuerst mit **Bild skalieren**, mit der Methode **Scharf**, wenn die Farben bereits reduziert sind.

## Auswirkungen auf den Druck

Das Entfernen vereinzelter andersfarbiger Pixel kann winzige Farbinseln beseitigen, aber auch gewünschte Details entfernen. Alpha nimmt an der Abstimmung teil. Die Rasterglättung kann deshalb die Silhouette vergrößern oder verkleinern und Löcher öffnen oder schließen.

Sie arbeitet in **Bildpixeln**, nicht in Millimetern. Ein drei Pixel breites Detail bei 0,1 mm/Pixel misst 0,3 mm, bevor spätere Entscheidungen bei Vernetzung oder Slicing hinzukommen. Die Rasterglättung kennt keinen Düsendurchmesser. Prüfe physische Details mit der [Düsengrößen-Vorschau](#nozzle-size-preview), den [Steuerelementen für druckbare Details in 3D](3d-mode#printable-detail) und deiner Slicer-Vorschau.

## Rasterglättung und Höhen-Dithering

| Werkzeug | Bereich | Was sich ändert |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Raster glätten | 2D | Bereiche exakter Farben und möglicherweise die transparente Kontur des Quellbilds. |
| Höhen-Dithering | Autofärbung in 3D | Das erzeugte Oberflächenhöhenmuster zur Annäherung an Zielfarben. |

Die Verwendung des einen aktiviert das andere nicht. Wende die Rasterglättung nicht an, wenn absichtliche Pixelkunst oder Punktmuster erhalten bleiben sollen.

Weiter: [3D-Modus](3d-mode).
