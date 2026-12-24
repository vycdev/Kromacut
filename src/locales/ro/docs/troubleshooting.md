---
title: Depanare
slug: troubleshooting
order: 90
description: Probleme frecvente și ce să încerci mai întâi.
---

# Depanare

Începe aici când un rezultat arată greșit sau o comandă este dezactivată.

## Colorarea automată este lentă pentru o fotografie mică

O fotografie mică necuantizată poate conține mii de culori distincte, evaluate pentru multe stive candidate. Redu culorile în **2D → Redu culorile → Aplică** (începe cu 16–32), dezactivează repetările sau alege **Rapid / Compactă**. De la 1.024 de culori țintă, potrivirea avansată afișează îndrumări și așteaptă **Pornește colorarea automată**. Folosește **Anulează colorarea automată** pentru a opri căutarea; repornește-o sau schimbă setările. Procentul nu estimează timpul rămas. **Păstrează umbrele** grupează culorile asemănătoare și pornește fără să aștepte. Vezi [Colorare automată](auto-paint).

## O Imagine Nu Se Deschide

**Imaginea nu a putut fi deschisă** înseamnă că fișierul nu a putut fi citit complet, de obicei pentru că este deteriorat sau descărcat doar parțial. Imaginea curentă este păstrată. Kromacut refuză un PNG deteriorat în orice browser și în aplicația desktop, chiar dacă un alt program afișează o parte din el sau o imagine goală. Descarcă sau exportă din nou fișierul, apoi importă noua copie. Vezi [Încărcarea imaginilor](loading-images). Fotografiile HEIC de pe iPhone, fișierele TIFF, PSD și formatele similare se deschid doar dacă browserul le poate decoda; altfel, eroarea numește formatul, așa că salvează fișierul ca PNG sau JPEG. Proiectele, profilurile de filamente și paletele se deschid cu propriile butoane **Deschide proiectul** și **Importă**.

## O Imagine Este Prea Mare Pentru A Fi Deschisă

Micșorează fișierul într-un editor de imagini înainte de a-l importa din nou. Eroarea arată dimensiunile imaginii și o dimensiune prudentă recomandată pentru dispozitivul tău. Imaginea curentă și istoricul Undo sunt păstrate. O imagine lungă și îngustă poate fi acceptată dacă browserul îi suportă dimensiunile; contează și numărul total de pixeli. Vezi [Încărcarea imaginilor](loading-images).

## Un link afișează „Pagina nu a fost găsită”

Adresa poate conține o greșeală sau poate indica o pagină care nu mai există. Folosește **Deschide Kromacut** pentru a ajunge la instrument, **Mergi la pagina principală** pentru pagina de prezentare sau **Răsfoiește documentația** pentru a găsi ghidul actual. O adresă necunoscută de documentație nu este înlocuită automat cu alt ghid.

## Generarea modelului 3D nu actualizează previzualizarea

Setările 3D nu se aplică până când nu apeși **Generează modelul 3D**. Modifică setările dorite, apoi generează din nou.

## Instrucțiunile de schimbare sunt dezactivate

În modul Manual, imaginile cu peste 64 de culori dezactivează instrucțiunile de schimbare. Revino la **2D**, folosește **Redu culorile** și redu imaginea la cel mult 64 de culori. Colorarea plană nu are intenționat o secvență de schimbări manuale, deoarece fiecare strat imprimat poate conține mai multe filamente.

## Modelul este prea înalt

Încearcă în această ordine:

1. În colorarea automată, micșorează **Înălțimea maximă** și urmărește zonele de tranziție comprimate.
2. În modul Manual, verifică numărul culorilor imaginii. Multe culori creează multe secțiuni suprapuse, astfel că modelul devine în mod natural mai înalt.
3. Redu culorile în **2D** dacă nu ai nevoie de fiecare culoare ca strat imprimat separat.
4. În modul Manual, micșorează grosimea uneia sau mai multor secțiuni de culoare.
5. Confirmă că **Înălțimea stratului** și **Primul strat** coincid cu setările reale din slicer.

## Modelul este prea mare pe X sau Y

Micșorează **Dimensiunea pixelului** pentru a micșora modelul. Decupează întâi imaginea dacă are margini sau fundal nefolosit.

## Imaginea are puncte sau insule minuscule

Folosește **Eliminare dithering** după reducerea culorilor. Dacă imaginea are încă prea mulți pixeli izolați, încearcă mai puține culori sau alt algoritm de cuantizare.

## Colorarea automată pare inexactă

Cauze frecvente:

- Distanțele de acoperire ale filamentelor sunt estimări, nu valori calibrate.
- Setul de filamente nu acoperă bine culorile imaginii.
- **Înălțimea maximă** comprimă prea mult zonele de tranziție.
- Optimizatorul are nevoie de **Potrivire îmbunătățită a culorilor** activată.
- Subiectul important se află în centru sau la margini, dar **Prioritatea regiunilor** este **Uniformă**.
- Subiectul important ocupă puțin din imagine. [Marchează-l](loading-images#mark-the-important-area) ca să conteze mai mult culorile lui.

Calibrează filamentele și deschide **Rezultate** pentru indicii: lista **Culori** arată ce culori nu se potrivesc, iar **Pasul următor** spune ce să imprimi sau să adaugi.

Verifică separat rândul **Model de aspect**. Un scor general ridicat nu garantează precizia fizică. **Doar estimare** sau zero rețete active din matrice înseamnă că rezultatul curent nu are măsurători de matrice aplicabile. Salvarea unui profil calibrat nu face datele sale compatibile cu orice înălțime de strat sau set modificat de filamente. Consultă [Fluxuri de calibrare](calibration-workflows).

## Un comutator l-a dezactivat pe altul

**Colorare plană** și **Mod cu mai multe capete** se dezactivează reciproc, la fel ca **Mod cu mai multe capete** și **Stive pe regiune**. Dezactivarea opțiunii **Potrivire îmbunătățită a culorilor** ascunde și **Detalii**; dacă o reactivezi înainte de reîncărcare, alegerea ta revine. **Geometrie netezită** și **Colorare plană** pot fi folosite împreună; reconstruiește după schimbarea oricărei setări. Consultă [Colorare plană](flat-paint) și [Colorare automată](auto-paint).

## Separarea culorilor nu găsește un rezultat

**Limita potrivirii unice** este o limită strictă a erorii de culoare prezise. Cu **Cere o potrivire unică pentru fiecare culoare** activat, o singură culoare fără potrivire respinge rezultatul. Poți reduce paleta 2D, adăuga un filament util, permite mai multă înălțime de tranziție sau repetări ori relaxa limita. Dezactivează potrivirea strictă numai dacă accepți renunțarea la culori distincte și unirea regiunilor lor. După respingere, pe ecran poate rămâne o previzualizare generată anterior; nu este o generare reușită cu setările respinse.

## Ajustările dispar în 3D sau în fișierul descărcat

Apasă **Aplică** în Ajustări pentru a integra aspectul live în imaginea sursă înainte de cuantizare, generare sau descărcare. Previzualizarea ajustărilor și sursa sunt separate. Consultă [Ajustările imaginii](image-adjustments).

## Îmbinarea unei culori nu i-a eliminat pixelii

**Îmbină cu…** mută pixelii unei culori la altă culoare. Nu este o radieră decât dacă ținta este mostra transparentă. Pentru un decupaj, îmbină cu mostra transparentă, setează transparența culorii la zero cu **Recolorează…** sau folosește instrumentul Radieră. Cuantizarea poate face opaci pixelii parțial transparenți, așa că inspectează din nou silueta după aceea.

## Colectează o înregistrare de diagnostic de colorare automată

Pentru un rezultat care necesită investigații mai amănunțite în aplicația desktop, activează **Înregistrează datele de diagnosticare pentru colorarea automată** în **Setări**, rulează un calcul nou de colorare automată și folosește **Deschide dosarul** pentru a găsi înregistrarea `.jsonl` rezultată. Activează înregistrarea înainte să înceapă calculul. Generarea geometriei dintr-un rezultat deja calculat nu înregistrează acel calcul anterior. Consultă [Diagnostice de colorare automată pe desktop](settings-and-controls#desktop-auto-paint-diagnostics) înainte de a partaja o înregistrare.

## Generarea 3D este lentă

Imaginile mari, multe culori, multe straturi și geometria netezită măresc timpul de generare. Încearcă:

- Decuparea imaginii.
- Reducerea numărului de culori.
- Dezactivarea **Geometriei netezite**.
- Reducerea rezoluției cu **Redimensionează imaginea**. Simpla micșorare a dimensiunii pixelului face aceeași geometrie mai mică, nu mai simplă.
- Simplificarea opțiunilor colorării automate.

## Fișierul exportat se deschide cu culori neașteptate

Pentru 3MF, verifică atribuirile materialelor sau filamentelor în slicer. Kromacut păstrează informațiile de culoare când este posibil, dar slicerele pot mapa diferit culorile la extrudoare.

Pentru STL, fișierul nu conține atribuiri de culori ale filamentelor. Folosește **Instrucțiunile de imprimare** pentru schimbările de filament.

Vederea **Culori amestecate** din colorarea automată arată amestecuri estimate; slicerele afișează de obicei culorile fizice ale filamentelor. Comută Kromacut pe **Culorile filamentelor** pentru verificarea atribuirilor, apoi inspectează maparea reală a rolelor. Niciuna dintre vederi nu dovedește culoarea imprimată finală.

## Slicerul nu se deschide

**Deschide în slicer** este disponibil doar în aplicația desktop. În browser, folosește **Descarcă 3MF** și deschide fișierul în slicer.

Dacă Kromacut raportează că nu a putut deschide fișierul 3MF, folosește **Descarcă 3MF** pentru a salva fișierul și deschide-l din slicer. Dacă fișierul se deschide într-un vizualizator 3D sau în altă aplicație, probabil a fost deschis cu **Implicit în sistem**. Folosește **Schimbă** din **Setări** pentru a selecta chiar slicerul tău; după ce o alegere este salvată, o poți schimba și cu **Alege slicerul** din meniul de descărcare. Dacă un slicer salvat a fost mutat sau dezinstalat, Kromacut îți cere să alegi din nou. Consultă [Salvare și anulare](generating-exporting-output#saving-and-cancelling).

## Modul cu mai multe capete a generat un model cu un singur cap

Un mesaj care spune că s-a generat un model normal cu un singur cap înseamnă că analiza pentru mai multe capete nu s-a încheiat sau nu a găsit o configurație care să îmbunătățească suficient stiva normală. Panoul **Instrucțiuni de imprimare** afișează atunci culoarea de început și planul de schimbări obișnuite în locul unui program al capetelor, iar fișierul exportat nu are atribuiri de capete sau pauze, așa că configurează schimbările de culoare în slicer ca pentru orice imprimare cu un singur cap. Încearcă alte filamente, alt număr de capete sau altă profunzime a căutării, apoi apasă din nou **Generează modelul 3D**. Dacă analiza nu s-a încheiat, încearcă mai întâi cu mai puține capete. Consultă [Imprimare cu mai multe capete](multi-head-printing#fallback-and-rebuilding).

## Decuparea sau editările imaginii au mers prea departe

Folosește **Anulează**. Refacerea este disponibilă dacă anulezi prea mult. Anularea nu trece dincolo de încărcarea unei imagini noi sau a exemplului, deoarece aceasta pornește un proiect nou; ca să recuperezi lucrul anterior, deschide proiectul `.kproj` pe care l-ai salvat.

## Aplicația s-a blocat sau s-a reîncărcat

Dacă Kromacut afișează **Ceva nu a funcționat**, apasă **Reîncarcă**. Dacă o construire sau un export indică **Memorie insuficientă**, închide alte file sau redimensionează imaginea ori redu-i culorile, apoi încearcă din nou. Deschide din nou Kromacut în același browser sau în aceeași aplicație desktop. Ultima imagine de lucru revine cu până la 30 de pași de anulare și 30 de refacere, numele proiectului și ajustările; un proiect deschis își păstrează și setările. Selecțiile de decupare, textele nefinalizate, rezultatele păstrate pentru comparare și modelele 3D construite nu revin, așa că reconstruiește modelul. Nu se restaurează nimic după **Elimină imaginea**, într-o fereastră privată care renunță la datele site-ului sau după ștergerea datelor aplicației ori ale browserului. Vezi [Anulare, descărcare și golire](loading-images#undo-download-and-clear).

În continuare: [Întrebări frecvente](faq).
