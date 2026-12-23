---
title: Ghid rapid
slug: quick-start
order: 20
description: O primă utilizare practică, de la imagine la export.
---

# Ghid rapid

Acest ghid parcurge un proiect obișnuit, de la încărcarea imaginii până la export.

## Încarcă sau importă o imagine

Când nu este încărcată nicio imagine, previzualizarea 2D afișează o zonă de plasare. Trage o imagine pe ea sau apasă **Alege imaginea**. Ca să explorezi mai întâi, apasă **Încearcă un exemplu** pentru a încărca sigla Kromacut. Ulterior, butonul **Alege fișierul** din bara de instrumente a previzualizării pornește un proiect nou cu altă imagine. Dacă imaginea curentă sau istoricul ei de anulare are modificări nesalvate, Kromacut te întreabă mai întâi, cu variantele **Salvează proiectul…**, **Nu salva** sau **Anulează**.

După încărcare, folosește rotița mouse-ului pentru zoom și trage previzualizarea pentru deplasare. Dacă imaginea are transparență, în spatele ei apare un model de tablă de șah. Butonul de fundal îl schimbă în alb, negru sau simplu.

## Ajustează imaginea

În **2D**, folosește **Ajustări** înainte de reducerea culorilor. Expunerea, contrastul, zonele luminoase, umbrele, alburile, negrurile, saturația, vibranța, nuanța, temperatura, tenta și claritatea pot schimba culorile identificate de instrumentele pentru paletă. Un **Stil** din partea de sus, cum ar fi **Sepia**, recolorează toată imaginea dintr-un clic.

Apasă **Aplică** în panoul Ajustări pentru a integra ajustările curente în imagine înainte de reducerea culorilor, generarea geometriei 3D sau descărcare. Ajustările live sunt doar o previzualizare, nu o imagine sursă actualizată. Consultă [Ajustările imaginii](image-adjustments) pentru exemple înainte/după și comportamentul resetării.

## Redimensionează dacă este necesar

Dacă imaginea este mult mai mare decât detaliile pe care vrei să le imprimi, folosește **Redimensionează imaginea** pentru a o micșora procentual înainte de reducerea culorilor. Astfel scad dimensiunile reale în pixeli, ceea ce poate accelera generarea ulterioară a modelului 3D și simplifica stabilirea dimensiunilor fizice. Folosește metoda implicită **Fin** pentru fotografii înainte de reducerea culorilor; **Clar** nu adaugă niciodată o culoare, așa că se potrivește unei imagini ale cărei culori sunt deja reduse.

## Redu culorile

În **Redu culorile**:

1. Lasă **Paletă** pe **Auto**, dacă nu ai deja în vedere o anumită paletă.
2. Începe cu **Număr de culori** la **16**. Micșorează-l pentru mai puține regiuni de culoare sursă sau mărește-l dacă previzualizarea are nevoie de mai multe detalii. În colorarea automată, acest număr nu reprezintă numărul de role sau de schimbări.
3. Lasă **Algoritm** pe opțiunea implicită **K-means**. Este algoritmul recomandat pentru început la majoritatea imaginilor.
4. Apasă **Aplică**.

Folosește panoul **Culorile imaginii** pentru a inspecta rezultatul. Treci cursorul peste o mostră pentru a vedea unde este folosită culoarea ei sau apasă una pentru a o îmbina cu o culoare vecină sau similară, de exemplu un ton rătăcit de estompare cu conturul. **Recolorează…** o schimbă în orice culoare; folosește Radiera sau setează alfa la zero (complet transparent) pentru a elimina pixeli din siluetă.

## Elimină ditheringul sau curăță

Dacă reducerea culorilor lasă puncte izolate, folosește **Eliminare dithering** ca trecere de curățare a zgomotului. Este deosebit de utilă deoarece pixelii rătăciți individuali din imaginea 2D pot deveni bucăți individuale de geometrie în modelul 3D.

Începe cu valorile implicite pentru **Intensitate** și **Treceri**, apoi apasă **Aplică**. Mărește numărul de treceri doar dacă imaginea are încă prea mulți pixeli izolați după prima trecere.

Ca să verifici dacă liniile subțiri și zonele mici sunt suficient de late pentru imprimare, deschide **Previzualizare după diametrul duzei**. Acolo, **Unește zonele înguste** dă zonelor prea înguste pentru lățimea liniei o culoare vecină. Consultă [Previzualizare după diametrul duzei](dedithering-cleanup#nozzle-size-preview).

## Activează modul 3D

Apasă **Model 3D**. Stabilește întâi parametrii de bază ai imprimării:

- **Dimensiunea pixelului** controlează lățimea și adâncimea fizică a fiecărui pixel al imaginii.
- **Înălțimea stratului** trebuie să coincidă cu înălțimea pe care intenționezi să o folosești în slicer.
- **Primul strat** trebuie să coincidă cu setarea primului strat din slicer.
- **Geometrie netezită** poate netezi limitele de culoare conectate pentru o geometrie mai lină.

## Alege Colorare automată sau Manual

La o pornire de la zero, 3D se deschide pe **Colorare automată**. Kromacut reține dacă ai folosit ultima dată **Colorare automată** sau **Manual**. Versiunile anterioare salvau **Manual** imediat ce se deschideau, așa că, dacă ai mai folosit Kromacut, 3D se poate deschide pe **Manual** până alegi o dată **Colorare automată**.

Folosește **Colorare automată** când vrei ca Kromacut să planifice stiva fizică de filamente. Colorarea automată pornește de la filamentele tale reale, nu de la mostrele imaginii reduse, apoi folosește culoarea și **Distanța de acoperire (HD)** a fiecărui filament — adâncimea la care acoperă ce se află dedesubt — pentru a estima aspectul straturilor suprapuse.

Folosește **Manual** când vrei control direct asupra culorilor imaginii reduse. Modul Manual folosește mostrele din **Culorile imaginii**: trage culorile în ordinea de imprimare dorită, apoi folosește glisorul fiecărui rând pentru a stabili contribuția acelei culori la înălțime. Este o alegere bună dacă știi deja ordinea straturilor sau lucrezi cu o paletă mică și simplă.

Pentru prima utilizare de colorare automată:

1. Adaugă filamentele cu care intenționezi efectiv să imprimi. Dacă lista este goală, poți descărca în schimb din ea un profil al comunității, apoi să elimini culorile pe care nu le ai. **Adaugă filamente pentru a genera**, din partea de sus a barei laterale, deschide aceeași listă. Vezi [Profiluri ale comunității](auto-paint#community-profiles).
2. Setează cât mai precis culoarea fiecărui filament.
3. Setează **HD** pentru fiecare filament. Dă clic pe cipul de stare al filamentului: **Estimează HD din culoare** este potrivită pentru experimente, iar **Convertește din TD…** convertește o valoare TD convențională (≈10× HD); distanțele de acoperire calibrate dau de obicei cele mai bune rezultate.
4. Lasă inițial **Înălțime maximă** pe **Auto**.
5. Lasă **Potrivire îmbunătățită a culorilor** activată, cu **Detalii** pe **Păstrează umbrele**. Încearcă **Cele mai apropiate culori** dacă exactitatea culorilor contează mai mult decât umbrele sau **Separarea culorilor** pentru logouri și litere.

După ce colorarea automată calculează o stivă, verifică zonele de tranziție și detaliile de încredere înainte de export. Încrederea redusă înseamnă de obicei că setului de filamente îi lipsește o culoare utilă, distanțele de acoperire necesită calibrare sau înălțimea maximă este prea restrictivă.

## Generează și exportă

Apasă **Generează modelul 3D**. Când apare modelul, folosește glisorul **Previzualizarea straturilor** pentru a inspecta construirea imprimării de jos în sus.

După generare, **Descarcă 3MF** ia locul butonului **Generează modelul 3D** până când schimbi o setare. Pentru un STL, deschide meniul de descărcare din bara de previzualizare și alege **Descarcă STL**. Apoi copiază **Instrucțiunile de imprimare**, ca să ai culoarea de început, straturile de schimbare și setările recomandate pentru slicer.

În aplicația desktop, **Deschide în slicer** din același meniu exportă fișierul 3MF și îl deschide direct în slicer. Dacă salvezi un anumit slicer în loc de **Implicit în sistem**, elementul din meniu îi afișează numele, de exemplu **Deschide în Bambu Studio**. Consultă [Salvare și anulare](generating-exporting-output#saving-and-cancelling).

În continuare: [Modul 3D](3d-mode), [Colorare automată](auto-paint) sau [Generarea și exportul rezultatului](generating-exporting-output#before-you-export).
