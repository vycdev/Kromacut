---
title: Community-Profile und -Paletten
slug: community-profiles
order: 66
description: Von anderen Nutzern geteilte Filamentprofile und Herstellerpaletten herunterladen und erkennen, wann du selbst kalibrieren solltest.
---

# Community-Profile und -Paletten

Kromacut-Nutzer teilen gemessene Filamentprofile und Filament-Farbkarten über das GitHub-Repository von Kromacut. Du kannst sie direkt in der App herunterladen, statt mit einer leeren Liste zu beginnen. Ein Download wird zu einem gewöhnlichen Profil oder einer gewöhnlichen Palette auf deinem Gerät: Du kannst ihn bearbeiten, umbenennen, exportieren oder löschen, und er funktioniert auch offline.

## Ein Profil herunterladen

1. Öffne in der Autofärbung das Menü **Importieren** in der Filamentwerkzeugleiste und wähle **Community-Profile…**. Bei leerer Filamentliste öffnet **Community-Profile durchsuchen** dieselbe Liste.
2. Suche ein Profil nach Marke, Produktlinie, Farbe oder Drucker.
3. Wähle **Herunterladen**. Kromacut speichert es in deinen Profilen und wählt es aus.

Lädst du ein Profil herunter, das du bereits hast, wird deine gespeicherte Kopie ausgewählt, statt eine weitere hinzuzufügen. Hast du ein heruntergeladenes Profil bearbeitet, fügt ein erneuter Download eine separate Kopie hinzu, sodass deine Änderungen nie überschrieben werden.

Jeder Eintrag zeigt sein Abzeichen und den Drucker; der Rest steht unter **Details**:

| Angabe          | Bedeutung                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Gemessen**    | Die Daten stammen aus Kromacut-Kalibrierdrucken: Deckdistanz-Keile, Stapelmatrix oder Palettenprobe.                            |
| **Geschätzt**   | Die Farben stammen aus der Farbkarte einer Marke, die Deckdistanzen sind aus der Farbe geschätzt. Vor dem Drucken kalibrieren. |
| Drucker, Düse   | Die Maschine und der Düsendurchmesser, auf denen die Kalibrierdrucke entstanden sind.                                           |
| Schichten       | Schichthöhe und Höhe der ersten Schicht der Kalibrierdrucke.                                                                    |
| Hintergrund     | Die Farbe hinter den Drucken während der Messung.                                                                               |
| Licht, Kamera   | Wie die Drucke beleuchtet und fotografiert wurden. Beides verändert die gemessenen Farben.                                      |

Gemessene Stapel gelten nur für die Schichthöhen, mit denen sie gedruckt wurden. Ein bei 0,08 mm Schichthöhe gemessenes Profil sagt für einen Druck mit 0,12 mm nichts voraus. Stelle daher in den Druckeinstellungen dieselbe **Schichthöhe** und **Erste Schicht** ein, bevor du dich darauf verlässt.

## Eine Herstellerpalette herunterladen

Herstellerpaletten listen die Farben einer Filamentlinie mit Namen auf, entweder aus der Farbkarte der Marke oder aus einer Community-Filamentdatenbank. Öffne im Feld **Palette** das Menü **Importieren**, wähle **Community-Paletten…** und lade die Linien, die du besitzt, mit **Herunterladen** herunter. Eine heruntergeladene Palette erscheint in der Liste **Palette** unter **Herstellerpaletten** und lässt sich wie jede andere Palette anhaken.

[Ähnlichste Filamente](reducing-colors#closest-filaments) durchsucht nur die Herstellerpaletten, die du heruntergeladen hast. Lade also die Marken herunter, die du kaufen kannst. Deaktivierst du eine Farbe in einer heruntergeladenen Palette, verschwindet sie auch aus den Vorschlägen.

Fehlt eine Herstellerpalette aus einem älteren Projekt oder einer gespeicherten Auswahl, bleibt sie auch beim Speichern ohne Internetverbindung ausgewählt. Lade vor der Farbreduktion jede fehlende Palette herunter oder wähle sie in der Palettenliste ab. Beim Herunterladen werden die Farben wiederhergestellt, ohne die übrige Auswahl zu ändern.

## Wann du selbst kalibrieren solltest

Ein Community-Profil ist ein guter Anfang, aber keine Garantie. Kalibriere deine eigenen Spulen, wenn:

- dein Drucker, deine Düse, deine Schichthöhe oder die Höhe der ersten Schicht vom Profil abweicht.
- deine Spule aus einer anderen Charge stammt oder ihre Farbe anders aussieht als das Farbfeld des Profils.
- das Profil **Geschätzt** ist.
- ein Druck deutlich heller, dunkler oder durchscheinender ausgefallen ist als die Vorschau.
- Farben genau übereinstimmen müssen, etwa bei einem Logo oder einem Hautton.

[Kalibrierabläufe](calibration-workflows) erklärt die Drucke. Speichere deine Ergebnisse als Profil und überlege dann, sie zu teilen.

## Eigene Messungen teilen

Jeder kann ein Profil oder eine Palette beitragen. Exportiere das Profil mit dem Herunterladen-Symbol in der Filamentwerkzeugleiste und folge dann dem [Leitfaden für Beitragende](https://github.com/vycdev/Kromacut/blob/develop/community/README.md): Er erklärt, welche Messdetails du festhalten solltest und wie du einen Pull Request öffnest. Kannst du keinen Pull Request öffnen, verwende auf GitHub das Issue-Formular **Community filament profile** und hänge die Datei dort an.

Jede Einreichung wird vor der Prüfung automatisch auf eine lesbare Datei, vollständige Messdetails, plausible Werte und Duplikate kontrolliert. Sobald eine Einreichung übernommen wurde, erscheint sie ohne App-Update in der App.

## Verbindung und Datenschutz

Die Liste und die Dateien werden nur dann von GitHub heruntergeladen, wenn du einen Community-Dialog öffnest oder **Herunterladen** wählst. GitHub erhält wie bei jeder Website die üblichen Verbindungsdaten. Über deine Bilder, Profile oder Projekte wird nichts gesendet. Ohne Verbindung meldet der Dialog, dass die Liste nicht geladen werden konnte, und bereits heruntergeladene Profile und Paletten funktionieren weiter.
