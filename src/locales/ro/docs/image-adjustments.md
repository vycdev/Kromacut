---
title: Ajustările imaginii
slug: image-adjustments
order: 35
description: Fiecare glisor de ton și culoare, efectul asupra culorilor țintă și când să aplici definitiv previzualizarea imaginii.
---

# Ajustările imaginii

Ajustările schimbă imaginea țintă înainte de reducerea culorilor. Nu calibrează filamentul, nu schimbă distanța de acoperire și nu garantează că o culoare afișată poate fi imprimată fizic.

Mișcă un glisor pentru a previzualiza efectul; previzualizarea se actualizează când închei interacțiunea. Toate pornesc de la zero. Săgeata de lângă un glisor sau un dublu clic pe numele lui îl resetează; resetarea panoului le readuce pe toate la valorile inițiale și dezactivează stilul. Apasă pe o valoare ca să o tastezi; Enter confirmă, iar Escape anulează. **Auto** setează expunerea și contrastul după imagine, astfel încât tonurile să se întindă mai mult între negru și alb; celelalte glisoare rămân neschimbate. Dacă imaginea folosește deja toată gama, ambele devin zero.

## Stiluri

Miniaturile de sub **Stil** arată șase aspecte pe propria ta imagine. Apasă pe unul ca să îl previzualizezi și apasă din nou ca să îl dezactivezi. **Intensitate** amestecă aspectul cu imaginea, de la 1% la 100%.

| Stil | Rezultat | Filamente de încercat |
| --- | --- | --- |
| Alb-negru | Nuanțe de gri. | Negru, gri, alb |
| Contrast ridicat | Mai ales alb și negru, cu puține griuri între ele. | Negru, alb |
| Sepia | De la maro închis la crem. | Negru, maro, bej |
| Cald | De la maro închis, prin portocaliu, la galben pal. | Negru, maro, portocaliu, bej |
| Rece | De la bleumarin, prin albastru, la albastru pal. | Albastru, cyan, alb |
| Două culori | De la o culoare închisă la una deschisă, alese de tine. | Cele două culori alese |

Un stil colorează fiecare pixel doar după luminozitate, așa că zonele care diferă numai prin culoare se pot contopi. Se aplică după glisoare: folosește **Expunere**, **Contrast** și celelalte glisoare de ton ca să alegi ce devine închis sau deschis. **Două culori** adaugă butoane pentru a alege culoarea **Închis** și culoarea **Deschis** și pentru a le inversa. Ultima pereche este reținută pe acest dispozitiv.

Un stil schimbă doar imaginea. Zonele transparente rămân transparente, iar filamentele, paletele și setările de imprimare rămân neschimbate. Nici nu reduce culorile: apasă pe **Aplică**, apoi redu culorile ca de obicei.

## Comenzi pentru ton și culoare

![Exemple ilustrative negative, neutre și pozitive pentru toate cele douăsprezece comenzi de ajustare.](32_adjustment_controls.svg)

_Sunt direcții schematice, nu predicții calibrate de imprimare. Efectele depind de sursă și de celelalte ajustări active._

### Ton

| Glisor | Interval | Valori negative | Valori pozitive | Consecință pentru pregătirea imprimării |
| ---------- | ------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Expunere | −3 până la +3 trepte, pas 0,01 | Întunecă valorile RGB. | Le luminează; +1 dublează valorile canalelor până la limitare. | Deplasează tonurile țintă generale. Această ajustare a imaginii randate nu poate recupera informații RAW pierdute prin limitare. |
| Contrast | −100% până la +100% | Apropie tonurile de griul mediu. −100% devine gri mediu înaintea celorlalte ajustări. | Îndepărtează tonurile de griul mediu, cu limitare la negru/alb. | Separă regiunile majore, dar poate uniformiza umbrele și zonele luminoase subtile. |
| Zone luminoase | −100% până la +100% | Întunecă regiunile luminoase. | Luminează regiunile luminoase. | Schimbă tonurile luminoase care concurează pentru paletă; nu poate recupera detalii absente. |
| Umbre | −100% până la +100% | Întunecă regiunile de umbră. | Luminează regiunile de umbră. | Poate dezvălui diferențe întunecate existente înaintea reducerii. |
| Alburi | −100% până la +100% | Întunecă regiunea cea mai luminoasă. | Luminează regiunea cea mai luminoasă. | Separă sau combină ținte aproape albe. Nu este o setare a balansului de alb. |
| Negruri | −100% până la +100% | Întunecă regiunea cea mai întunecată. | Luminează regiunea cea mai întunecată. | Schimbă țintele aproape negre; negrul pur rămâne negru, deoarece valorile sunt scalate. |

Zone luminoase/Umbre acoperă intervale mai largi decât Alburi/Negruri. Intervalele se suprapun: un pixel foarte întunecat poate răspunde atât la Negruri, cât și la Umbre. Intervalele tonale sunt evaluate după Expunere, Contrast, Temperatură/Tentă și ajustările HSL, deci comenzile pot interacționa.

### Culoare și detaliu local

| Glisor | Interval | Valori negative | Valori pozitive | Consecință pentru pregătirea imprimării |
| ----------- | -------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Saturație | −100% până la +100% | Reduce intensitatea; −100% desaturează. | Mărește intensitatea. | Schimbă diferențele dintre culorile imaginii, nu gama fizică a filamentelor. |
| Vibranță | −100% până la +100% | Reduce mai mult saturația culorilor relativ nesaturate. | Mărește mai mult saturația culorilor relativ nesaturate. | Mai puțin uniformă decât Saturația, dar nu recunoaște tonurile pielii. Griul pur rămâne gri. |
| Nuanță | −180° până la +180° | Rotește nuanțele într-un sens. | Le rotește în celălalt sens. | Recolorează întreaga imagine; pentru o singură culoare exactă, editează o mostră. |
| Temperatură | −100 până la +100 | Mai rece: mai puțin roșu, mai mult albastru. | Mai cald: mai mult roșu, mai puțin albastru. | O ajustare aproximativă a dominantei de culoare, **nu în Kelvin**. |
| Tentă | −100 până la +100 | Adaugă verde. | Adaugă magenta, mărind roșul/albastrul și reducând verdele. | Corectează sau introduce o dominantă; nu este un profil măsurat al camerei. |
| Claritate | −100 până la +100 | Atenuează contrastul local. | Accentuează contrastul local și marginile. | Poate crea culori de margine/halouri care necesită cuantizare. Nu recuperează detalii și nu lățește liniile subțiri. |

În afară de Expunere, care se modifică în pași de 0,01, glisoarele folosesc pași întregi. Alfa rămâne neschimbat. Cuantizarea are alt comportament pentru alfa: face complet opaci pixelii parțial transparenți.

## Previzualizare față de aplicare

![Previzualizarea live pornește separat de la sursă. Aplică integrează acel aspect și resetează glisoarele; cuantizarea, exportul PNG și 3D folosesc apoi pixelii modificați.](33_adjustment_bake.svg)

**Aplică** integrează aspectul curent în imaginea de bază, resetează glisoarele la zero, dezactivează stilul și creează un pas în istoricul imaginii. Nu reduce culorile, nu generează modelul și nu schimbă setările de imprimare. Rămâne dezactivat până alegi un stil sau muți un glisor.

Previzualizarea și Aplică rulează în fundal acolo unde este posibil. Cât timp rulează Aplică, controalele de ajustare așteaptă. Dacă o previzualizare eșuează, **Reîncearcă previzualizarea** recalculează setările curente. Dacă Aplică eșuează, imaginea curentă și valorile glisoarelor rămân neschimbate, ca să poți încerca din nou.

Distincția este importantă:

- **Cuantizarea, Redimensionează imaginea, Descarcă imaginea și generarea 3D folosesc imaginea de lucru de bază**, nu ajustările de previzualizare neaplicate.
- **Culorile imaginii** descrie pixelii de bază, deci mostrele sale nu urmăresc ajustările live.
- Instrumentele de retușare editează imaginea de bază; ajustările active se reaplică peste ea.
- Eliminarea ditheringului citește imaginea ajustată. Aplică definitiv ajustările mai întâi pentru a nu le lăsa active peste rezultatul procesat.
- **Aplică pragurile** și **Unește zonele înguste** citesc și ele imaginea ajustată, apoi aplică definitiv ajustările și resetează glisoarele, așa cum face **Aplică**.

Secvența sigură este **previzualizează ajustările → Aplică ajustările → cuantizează → inspectează/curăță → generează 3D**. Când este posibil, decupează și redimensionează înaintea acestor pași.

## Resetarea și anularea sunt diferite

Resetarea elimină o ajustare live, nu o editare deja integrată în imagine. După Aplică, valorile zero ale glisoarelor sunt normale, deoarece efectul lor anterior se află acum în imagine. Folosește **Anulează** pentru a restaura imaginea anterioară.

Operațiile Aplică repetate lucrează pe imaginea deja editată, astfel că limitarea valorilor și pierderea detaliilor tonale se pot acumula. Anulează întâi când compari alternative.

## Comenzi rapide pentru istoricul 2D

Folosește **Ctrl+Z** (**Cmd+Z** pe macOS) pentru a anula o editare și **Ctrl+Shift+Z** (**Cmd+Shift+Z**) pentru a o reface. Pe Windows și Linux, o reface și **Ctrl+Y**. Comenzile funcționează în modul 2D, în afara câmpurilor de text, a câmpurilor numerice, a dialogurilor și a meniurilor sau listelor deschise. Sunt dezactivate în timpul decupării sau procesării și nu modifică imaginea din fila 3D.

Așteaptă finalizarea cuantizării sau a eliminării ditheringului înainte de a importa ori edita altă imagine. Rezultatele editărilor mai vechi sunt ignorate dacă imaginea s-a schimbat sau a început o altă procesare.

În continuare: [Reducerea culorilor](reducing-colors).
