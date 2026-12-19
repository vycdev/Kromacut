---
title: Profiluri și palete ale comunității
slug: community-profiles
order: 66
description: Descarcă profiluri de filament și palete de la producători distribuite de alți utilizatori și află când să-ți faci propria calibrare.
---

# Profiluri și palete ale comunității

Utilizatorii Kromacut distribuie profiluri de filament măsurate și paletare de culori ale filamentelor prin depozitul GitHub al Kromacut. Le poți descărca direct din aplicație, în loc să pornești de la o listă goală. O descărcare devine un profil sau o paletă obișnuită pe dispozitivul tău: o poți edita, redenumi, exporta sau șterge și continuă să funcționeze offline.

## Descărcarea unui profil

1. În colorarea automată, deschide meniul **Importă profil** din bara de filamente și alege **Profiluri ale comunității…**. Când lista de filamente este goală, **Răsfoiește profilurile comunității** deschide aceeași listă.
2. Caută un profil după marcă, gamă de produse, culoare sau imprimantă.
3. Alege **Descarcă**. Kromacut îl salvează în profilurile tale și îl selectează.

Dacă descarci un profil pe care îl ai deja, este selectată copia ta salvată în loc să se adauge încă una. Dacă ai editat un profil descărcat, descărcarea lui din nou adaugă o copie separată, astfel că editările tale nu sunt niciodată suprascrise.

Fiecare intrare arată eticheta și imprimanta; deschide **Detalii** pentru rest:

| Detaliu | Ce îți spune |
| --- | --- |
| **Măsurat** | Datele provin din imprimări de calibrare Kromacut: pene pentru distanța de acoperire, Matrice de stive sau Probă de paletă. |
| **Estimat** | Culorile provin din paletarul unei mărci, iar distanțele de acoperire sunt estimate din culoare. Calibrează înainte de imprimare. |
| Imprimantă, duză | Mașina și diametrul duzei pe care au fost făcute imprimările de calibrare. |
| Straturi | Înălțimea stratului și înălțimea primului strat ale imprimărilor de calibrare. |
| Fundal | Culoarea din spatele imprimărilor în momentul măsurării. |
| Lumină, cameră | Cum au fost iluminate și fotografiate imprimările. Acestea schimbă culorile măsurate. |

Stivele măsurate sunt valabile doar la înălțimile de strat cu care au fost imprimate. Un profil măsurat cu straturi de 0,08 mm nu prezice nimic pentru o imprimare cu straturi de 0,12 mm, așa că setează aceeași **Înălțimea stratului** și **Înălțimea primului strat** în setările de imprimare înainte să te bazezi pe el.

## Descărcarea unei palete de la producător

Paletele de la producători enumeră după nume culorile unei game de filamente, din paletarul mărcii sau dintr-o bază de date comunitară de filamente. În cardul **Paletă**, deschide meniul **Importă paletă** și alege **Palete ale comunității…**, apoi **Descarcă** gamele pe care le ai. O paletă descărcată apare la **Palete de la producători** în lista **Paletă** și poate fi bifată ca orice altă paletă.

[Cele mai apropiate filamente](reducing-colors#closest-filaments) caută doar în paletele de la producători pe care le-ai descărcat, așa că descarcă mărcile pe care le poți cumpăra. Dezactivarea unei culori dintr-o paletă descărcată o elimină și din sugestii.

Dacă lipsește o paletă de la producător dintr-un proiect mai vechi sau dintr-o selecție salvată, aceasta rămâne bifată chiar și când salvezi fără conexiune la internet. Înainte de a reduce numărul de culori, descarcă fiecare paletă lipsă sau debifeaz-o în lista de palete. Descărcarea restabilește culorile fără să schimbe celelalte selecții.

## Când să-ți faci propria calibrare

Un profil al comunității este un bun punct de plecare, nu o garanție. Calibrează-ți propriile role când:

- Imprimanta, duza, înălțimea stratului sau înălțimea primului strat diferă de cele ale profilului.
- Rola ta provine din alt lot sau culoarea ei arată diferit de mostra profilului.
- Profilul este **Estimat**.
- O imprimare a ieșit vizibil mai deschisă, mai închisă sau mai transparentă decât în previzualizare.
- Culorile trebuie să se potrivească exact, de exemplu la un logo sau la un ton de piele.

[Fluxurile de calibrare](calibration-workflows) explică imprimările. Salvează rezultatele ca profil, apoi gândește-te să le distribui.

## Distribuirea măsurătorilor tale

Oricine poate adăuga un profil sau o paletă. Exportă profilul cu pictograma de descărcare din bara de filamente, apoi urmează [ghidul pentru contribuitori](https://github.com/vycdev/Kromacut/blob/develop/community/README.md): explică ce detalii de măsurare trebuie notate și cum deschizi un pull request. Dacă nu poți deschide un pull request, folosește formularul de issue **Community filament profile** de pe GitHub și atașează fișierul acolo.

Fiecare contribuție este verificată automat înainte de revizuire: fișier lizibil, detalii de măsurare complete, valori plauzibile și duplicate. După ce o contribuție este integrată, apare în aplicație fără o actualizare a aplicației.

## Conexiune și confidențialitate

Lista și fișierele sunt descărcate de pe GitHub doar când deschizi un dialog al comunității sau alegi **Descarcă**. GitHub primește informațiile obișnuite de conexiune, ca pentru orice site web. Nu se trimite nimic despre imaginile, profilurile sau proiectele tale. Fără conexiune, dialogul spune că nu a putut încărca lista, iar profilurile și paletele pe care le-ai descărcat deja continuă să funcționeze.
