---
title: Eliminarea ditheringului și curățarea
slug: dedithering-cleanup
order: 50
description: Curățare în vecinătate după culoarea exactă, cu efecte asupra punctelor, marginilor, transparenței și insulelor imprimabile.
---

# Eliminarea ditheringului și curățarea

**Eliminare dithering** înlocuiește pixelii nesusținuți local cu culori vecine. Este o trecere separată de curățare a imaginii, nu un algoritm de cuantizare sau o simulare a ceea ce poate imprima duza.

Folosește-o pe modele de dithering cu culori repetate sau pe o imagine redusă cu puncte izolate. Poate funcționa înaintea cuantizării dacă sursa conține deja asemenea modele sau după cuantizare, pe regiunile reduse. Nu este un filtru de reducere a zgomotului fotografic: pixelii vecini din fotografii au adesea culori exacte ușor diferite.

## Cum este ales un pixel

![Cei opt pixeli din jur votează după culoarea exactă. Intensitatea stabilește câți vecini identici sunt necesari pentru păstrarea centrului; trecerile repetate folosesc fiecare rezultatul anterior.](36_dedither_neighbors.svg)

Fiecare pixel verifică cei opt vecini imediați, inclusiv diagonalele. Dacă suficienți au **exact același RGB și alfa**, rămâne neschimbat. Altfel, preia cea mai frecventă culoare diferită din vecinătate. Egalitățile sunt rezolvate după un model fix, bazat pe poziția fiecărui pixel, deci aceeași imagine cu aceleași setări dă mereu același rezultat.

Se folosesc numai culori vecine existente, inclusiv pixeli transparenți. Acestea nu sunt mediate într-o nuanță nouă.

## Intensitate

**Intensitate** reprezintă numărul de vecini identici necesar pentru a păstra pixelul original. Interval **1–9**; valoare implicită **4**.

| Exemplu | Rezultat |
| ------------------------------------ | ------------------------------------------------------------ |
| Niciun vecin identic | Se schimbă dacă există un vecin de altă culoare, chiar și la intensitatea 1. |
| Trei vecini identici | Rămâne la intensitatea 3; poate fi înlocuit la intensitatea 4. |
| Centrul și toți cei opt vecini sunt identici | Rămâne chiar și la intensitatea 9, deoarece nu există un vecin diferit. |

Valorile mici tind să păstreze detaliile; cele mari fac mai mulți pixeli eligibili pentru înlocuire. Cu doar opt vecini, intensitatea 9 nu poate atinge pragul de păstrare. Este o setare agresivă pentru margini, nu o rază mai mare. Pixelii de la marginea imaginii au și mai puțini vecini disponibili.

## Treceri

**Treceri** repetă curățarea de **1–10** ori, implicit **1**. Fiecare trecere citește întregul rezultat anterior. Trecerile suplimentare pot elimina puncte persistente, dar pot și deplasa marginile, rupe conexiuni înguste sau șterge text mic.

Săgețile de resetare ale câmpurilor readuc intensitatea la 4 sau trecerile la 1. Resetarea panoului le restabilește pe ambele. Niciuna nu restaurează imaginea anterioară; pentru aceasta folosește Anulează.

## Aplică și inspectează

1. Folosește întâi **Aplică** pentru toate ajustările active. Eliminarea ditheringului citește vederea ajustată, iar integrarea lor prealabilă evită să lași ajustări live active peste rezultatul curățat.
2. Începe cu o trecere. Intensitatea implicită este 4; încearcă valori mai mici dacă detaliile fine sunt importante.
3. Apasă **Aplică**, apoi inspectează contururile, literele și marginile transparente la zoom mare.
4. Anulează înainte de a compara altă setare pe aceeași imagine inițială.

Apăsările repetate pe Aplică continuă curățarea imaginii deja curățate. Nu sunt comparații independente cu originalul.

## Curățarea culorilor

Cardul **Culorile imaginii** are sub mostre un rând **Curăță culorile**. Ambele acțiuni lucrează pe imaginea redusă actuală, așa că folosește-le după **Setări de cuantizare** → **Aplică**. Au nevoie de cel mult 256 de culori și fiecare este un singur pas de **Anulează acțiunea**. Spre deosebire de eliminarea ditheringului, rulează după cuantizare.

- **Curăță marginile** atribuie tonurile de estompare și anti-aliasing zonei sau liniei din care fac parte, astfel încât un contur devine un ton continuu în loc de o trecere prin culori intermediare. Folosește doar culori care există deja în imagine, iar aceeași imagine dă mereu același rezultat. Nota de sub butoane arată câte culori rămân, împărțite în culori de zonă și culori de linie.
- **Unește culorile mici…** deschide un ajutor care unește fiecare culoare ce acoperă mai puțin decât procentul ales din imagine (implicit **0,5%**) cu cea mai apropiată culoare rămasă. Înainte de unire, arată câte culori sunt sub prag și câte vor rămâne. Procentul ia în calcul doar pixelii opaci; zonele transparente nu contează.

Cu **Păstrează liniile subțiri** activat (implicit), culorile care formează linii subțiri rămân chiar dacă sunt mici, așa că se păstrează contururile și șuvițele. Rămâne și o culoare mică fără nimic asemănător în imagine, cum ar fi un ochi mic sau o lumină. Dezactivează Păstrează liniile subțiri ca să unești și tonurile liniilor.

Verifică apoi contururile la zoom mare. Curăță marginile mută fiecare pixel amestecat pe o parte a marginii sale, deci contururile groase pot deveni puțin mai pronunțate, iar detaliile foarte mici dintre două culori se pot schimba. Folosește Anulează acțiunea ca să compari.

## Previzualizare după diametrul duzei

Cardul **Previzualizare după diametrul duzei** din 2D are butonul **Compară lățimile de linie**. Arată două previzualizări ale imaginii la dimensiunea de imprimare, alăturate, pornind de la o lățime de linie de **0,42 mm** și de **0,21 mm**. Dimensiunea de pornire este lățimea vizibilă a imaginii înmulțită cu **Dimensiunea pixelului** din [Setări de imprimare 3D](3d-mode). Previzualizarea este doar pentru citire: nu modifică niciodată imaginea, istoricul de anulare sau setările de imprimare.

Este o **estimare geometrică**, nu un traseu generat de slicer. Ține cont doar de zonele de culoare ale imaginii, de dimensiunea de imprimare și de lățimea liniei. Extrudarea, pereții, umplerea și amestecul culorilor nu sunt modelate, așa că verifică rezultatul în slicer.

- **Imprimare estimată** păstrează părțile fiecărei zone de culoare cel puțin la fel de late ca linia, apoi le lasă să crească la loc până umplu imaginea. Zonele mai înguste decât linia preiau culoarea unei vecine mai late, iar colțurile ascuțite se rotunjesc. O culoare nu sare niciodată peste un spațiu transparent, iar zonele înguste fără o vecină mai lată (roz în **Prea îngust**) sunt afișate estompat. Dacă nimic nu este destul de lat, previzualizarea spune asta în loc să ghicească.
- **Original** arată imaginea așa cum este acum, pentru comparație.
- **Prea îngust** estompează tot ce este destul de lat și marchează restul. Zonele **chihlimbarii** sunt lângă o culoare mai lată care probabil le va acoperi. Zonele **roz** nu au o vecină mai lată și se pot imprima subțiri, întrerupte sau deloc. Procentele numără pixelii vizibili, nu șansa ca imprimarea să eșueze.

Fiecare previzualizare are propriile valori pentru **Lățimea liniei**, **Lățime** și **Înălțime**; lățimea și înălțimea păstrează proporțiile imaginii. Cu **Leagă dimensiunile de imprimare** activat, ambele previzualizări folosesc aceeași dimensiune. Dezactivează-l ca să compari două dimensiuni. **Folosește dimensiunea de imprimare 3D** readuce dimensiunea de pornire.

Dimensiunea se măsoară pe partea vizibilă a imaginii. Marginile transparente sunt excluse, dar pixelii de margine slab semitransparenți contează. Imaginile mari sunt previzualizate cu aproximativ un milion de pixeli pătrați, ca previzualizarea să rămână fluidă; liniile mai subțiri decât un pixel al previzualizării rămân late de un pixel, așa că apar în continuare ca prea înguste. Când un pixel al previzualizării are cel puțin jumătate din linie, o notă avertizează că cele mai fine detalii pot lipsi.

## Efectul asupra imprimării

Eliminarea pixelilor izolați de altă culoare poate înlătura insule minuscule de culoare, dar și detalii dorite. Alfa participă la vot, așa că eliminarea ditheringului poate extinde sau micșora silueta și deschide sau închide găuri.

Operația lucrează în **pixelii imaginii**, nu în milimetri. Un detaliu de trei pixeli la 0,1 mm/pixel ocupă 0,3 mm înainte de deciziile ulterioare ale geometriei sau slicerului. Eliminarea ditheringului nu primește diametrul duzei. Folosește [comenzile pentru detalii imprimabile 3D](3d-mode) și previzualizarea slicerului pentru a verifica elementele fizice.

## Eliminarea ditheringului față de ditheringul de înălțime

| Instrument | Unde | Ce se schimbă |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Eliminare dithering | 2D | Regiunile cu culoare exactă și, posibil, conturul transparent al imaginii sursă. |
| Dithering de înălțime | Auto-paint în 3D | Modelul generat al înălțimii suprafeței, folosit pentru a aproxima culorile țintă. |

Folosirea unuia nu îl activează pe celălalt. Nu aplica eliminarea ditheringului dacă vrei să păstrezi pixel art-ul intenționat sau punctarea artistică.

În continuare: [Modul 3D](3d-mode).
