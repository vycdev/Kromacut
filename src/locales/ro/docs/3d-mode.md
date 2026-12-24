---
title: Modul 3D
slug: 3d-mode
order: 60
description: Dimensiuni fizice, succesiuni manuale de culori, geometrie și comenzi de previzualizare.
---

# Modul 3D

Modul 3D transformă culorile imaginii în straturi fizice. Pregătește imaginea în 2D, alege dimensiunile și metoda de imprimare, apoi apasă **Generează modelul 3D**. Schimbarea unei setări nu regenerează automat modelul afișat.

Folosește **Colorare automată** pentru a prezice amestecurile filamentelor reale și a găsi o stivă pentru imagine. Folosește **Manual** pentru a alege singur ordinea culorilor și grosimea. La o pornire de la zero, 3D se deschide pe **Colorare automată**; după aceea, Kromacut reține ce ai folosit ultima dată. Niciuna dintre metode nu comandă imprimanta: exportă modelul și verifică-l în slicer.

## Setări de imprimare 3D

Cardul afișează **Dimensiunea pixelului** și **Lățimea liniei**, apoi **Înălțimea stratului** și **Primul strat**, într-o grilă de două pe două, cu unitatea fiecărui câmp afișată în interiorul lui. Într-o bară laterală îngustă, câmpurile se așază pe o singură coloană. Treci cursorul peste sau atinge ⓘ de lângă **Geometrie netezită** pentru o scurtă explicație a efectului său.

| Comandă | Efect asupra modelului | Ce verifici |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Dimensiunea pixelului** | Milimetri pe pixel al imaginii în ambele direcții orizontale. | Rândul **Model** de sub câmpuri estimează lățimea, înălțimea și adâncimea fizică înainte de generare. |
| **Înălțimea stratului** | Pasul vertical normal folosit pentru înălțimi și schimbări. | Potrivește-l cu slicerul. Straturile mai mici oferă înălțimi mai fine, nu linii de extrudare mai înguste. |
| **Primul strat** | Primul pas deasupra plăcii. | Potrivește-l separat. Prima culoare trebuie să aibă cel puțin valoarea mai mare dintre înălțimea normală și cea a primului strat. |
| **Lățimea liniei** | Lățimea de extrudare folosită pentru verificările detaliilor imprimabile și ditheringul de înălțime din colorarea automată. | Potrivește-o cu lățimea de linie dorită în slicer, nu cu diametrul duzei sau dimensiunea pixelului. Nu schimbă profilul imprimantei. |
| **Geometrie netezită** | Transformă limitele în trepte de pixeli în contururi conectate netezite. | Schimbă geometria exportată, nu doar iluminarea. Nu adaugă detalii imaginii și nu calcă suprafața. |
| **Schimbări de filament** | Arată cum schimbă imprimanta filamentul. Cu **Manual**, fișierul 3MF face o pauză la fiecare schimbare. | Modifică fișierul 3MF, nu modelul, deci nu este nevoie de reconstruire. Vezi [Pauze pentru schimbări manuale](generating-exporting-output#pauses-for-swaps-by-hand). |
| **Resetează** | Restabilește 0,1 mm/pixel, straturi normale de 0,12 mm, primul strat de 0,2 mm, lățimea liniei de 0,42 mm și netezirea dezactivată. | Resetează și grosimile manuale la minime, păstrând ordinea curentă a culorilor. Schimbările de filament revin la **Automat**. |

### Dimensiunea pixelului nu este dimensiunea duzei

O imagine lată de 1000 de pixeli la **0,1 mm/pixel** produce un model lat de aproximativ **100 mm**. La **0,2 mm/pixel**, ajunge la aproximativ **200 mm** cu exact aceiași pixeli. Marginile exterioare transparente sunt excluse din limitele modelului.

![Aceeași grilă de imagine devine fizic mai mare când crește dimensiunea pixelului; redimensionarea imaginii schimbă în schimb numărul de pixeli.](10_physical_size.svg)

_Schemă. Dimensiunea XY, rezoluția imaginii și lățimea de extrudare sunt comenzi separate._

Pentru a păstra lățimea de 100 mm cu 2000 de pixeli, folosește **0,05 mm/pixel**. Mai mulți pixeli pot descrie margini mai fine, dar imprimanta are în continuare o limită de lățime a extrudării. Setează **Lățimea liniei** în **Setări de imprimare 3D**, apoi folosește [previzualizarea detaliilor imprimabile](auto-paint#printable-detail) din colorarea automată pentru a inspecta această limitare.

Mărirea dimensiunii pixelului nu reduce numărul de pixeli și nu face geometria în mod inerent mai ușor de generat. Pentru o generare mai ușoară, redimensionează sau decupează în [modul 2D](loading-images) ori simplifică paleta.

### Lățimea efectivă a liniei

Copiază lățimea de extrudare dorită din slicer în **Lățimea liniei**. Acceptă 0,1–2 mm. Resetarea **Setărilor de imprimare 3D** o readuce la 0,42 mm, împreună cu celelalte valori implicite ale secțiunii. Editarea acestui câmp nu schimbă profilul imprimantei.

Colorarea automată folosește lățimea pentru previzualizarea avertismentelor, curățarea opțională a punctelor de culoare izolate și dimensiunea blocurilor de dithering de înălțime. Comenzile de inspectare a avertismentelor sau de omitere a punctelor izolate rămân în [Colorare automată](auto-paint#printable-detail). Avertismentele nu înseamnă că un element va fi eliminat sau că nu poate fi imprimat.

### Înălțimile straturilor și limitele valide

Cu **primul strat de 0,20 mm** și **straturi normale de 0,08 mm**, suprafețele straturilor se află la 0,20, 0,28, 0,36 și 0,44 mm. Nu la 0,08, 0,16, 0,24 și 0,32 mm. Kromacut reconciliază grosimile culorilor cu această grilă.

Dacă **Primul strat** este mai mic decât **Înălțimea stratului**, Kromacut folosește în schimb un strat normal ca prim strat, iar o notă sub câmpuri spune acest lucru. Cu un prim strat de 0,10 mm și straturi normale de 0,30 mm, vârfurile straturilor sunt la 0,30, 0,60 și 0,90 mm. Modelul, instrucțiunile de imprimare și setările slicerului din 3MF folosesc toate acest prim strat, așa că fiecare schimbare de culoare începe pe un strat al slicerului. Pentru un STL, setează primul strat din slicer la aceeași valoare.

Schimbarea **Înălțimii stratului** resetează grosimile manuale la noul pas normal, apoi aplică minimul primei culori. Schimbarea valorii **Primul strat** resetează prima culoare la noul minim. Stabilește-le înainte de reglarea glisoarelor și verifică din nou planul dacă se schimbă.

Câmpurile acceptă intervale largi ale aplicației: 0,01–10 mm/pixel pentru Dimensiunea pixelului, 0,01–10 mm pentru Înălțimea stratului și 0–10 mm pentru Primul strat. Acestea sunt limite de intrare, nu setări recomandate de imprimare; prima culoare este în continuare reconciliată cu minimul său fizic. Folosește valori acceptate de duză, material și slicer. O înălțime mai fină schimbă rețetele disponibile în colorarea automată; nu face automat compatibilă calibrarea existentă.

### Profiluri de imprimare

Un **profil de imprimare** salvează o singură dată setările slicerului tău și le scrie în fiecare 3MF. Fără el, slicerul deschide fișierul cu o imprimantă **Kromacut** generică și valori din fabrică în locul setărilor tale obișnuite.

1. În slicer, pregătește orice proiect cu imprimanta și procesul tău obișnuite și salvează-l ca 3MF.
2. În **Setări de imprimare 3D**, apasă **Salvează** lângă **Fără profil de imprimare**.
3. Apasă **Citește din proiectul slicerului** și alege acel fișier. Dă-i profilului un nume și salvează-l.

Fișierul 3MF se deschide apoi cu presetările tale de imprimantă și proces și se schimbă doar setările completate aici. Fiecare setare este opțională: una goală arată **Din slicer** și păstrează valoarea presetării tale. Profilurile noi încep cu 1 contur de perete și umplere 100%, ca straturile de culoare să fie pline. Filamentele fără presetare proprie o folosesc pe cea a primului filament din acel proiect.

Funcționează în Bambu Studio, OrcaSlicer și Snapmaker Orca, dacă presetările sunt instalate în slicerul care deschide fișierul. Bambu Studio ignoră un profil care nu indică presetări. Fișierele STL, imprimările de calibrare și PrusaSlicer nu folosesc profiluri de imprimare.

Alegerea unui profil setează și **Înălțimea stratului**, **Primul strat** și **Lățimea liniei**, dacă profilul le conține. Le poți edita în continuare; **Salvează** păstrează modificarea în profil. Meniul **⋯** editează, duplică și șterge profiluri și le partajează ca fișiere `.kprint`. Un proiect păstrează profilul cu care a fost salvat.

Un profil poate avea și **Pat**, citit din același fișier sau introdus manual. Previzualizarea 3D îl desenează în jurul printului și anunță când printul nu încape, nici rotit cu 90°. Descărcările nu se schimbă.

## Modul Manual

**Înălțimile straturilor de culoare** listează **Culorile imaginii** netransparente. Fiecare rând are un mâner de tragere, o mostră de culoare, un glisor de grosime și grosimea în straturi și milimetri. Valoarea reprezintă grosimea secvenței de culoare, nu înălțimea sa superioară absolută. O secvență poate acoperi mai multe straturi de slicer.

![Trei secvențe manuale formează înălțimi cumulative; mărirea unei secvențe inferioare ridică fiecare suprafață ulterioară.](11_manual_layers.svg)

_Secțiune schematică. Suprafața unei culori ulterioare conține dedesubt secvențele anterioare._

De exemplu, setează negrul la **0,20 mm**, roșul la **0,16 mm** și albul la **0,08 mm**, cu straturi normale de 0,08 mm. Regiunile negre se opresc la 0,20 mm, cele roșii la 0,36 mm, iar cele albe la 0,44 mm. Roșul începe la stratul 2 al slicerului; albul la stratul 4. Confirmă instrucțiunile generate și interpretarea slicerului înainte de imprimare.

### Reordonează culorile

Trage rândurile de sus în jos în ordinea imprimării. Rândul de sus începe pe placă. Rândurile ulterioare se imprimă peste cele anterioare doar unde imaginea are nevoie de ele, formând relief în trepte. Mutarea unei culori îi schimbă materialul de dedesubt, înălțimea suprafeței și secvența de schimbări. Un rând mutat primul este ridicat la minimul primului strat, dacă este necesar. Butonul de sortare pune toate culorile de la închis la deschis, de la deschis la închis sau după utilizare și păstrează numărul de straturi al fiecăreia.

Previzualizarea și exportul Manual folosesc culorile imaginii, nu modelul HD al colorării automate. Un strat subțire de roșu peste negru se poate imprima mai întunecat decât mostra, chiar dacă previzualizarea manuală pare roșie. Alege materialele și grosimile în consecință.

### Ajustează și resetează grosimile

Trage un glisor și eliberează-l pentru confirmare. Sau apasă pe înălțime și scrie-o: se aliniază la straturi întregi. Secvențele ulterioare avansează în pași de **Înălțimea stratului**. Prima începe de la minim și adaugă pași normali. Mărirea unei secvențe inferioare ridică toate suprafețele ulterioare și mută schimbările lor, nu doar regiunile unde culoarea inferioară rămâne vizibilă. **Straturi per culoare**, sus, dă fiecărei culori același număr de straturi.

Resetarea **Înălțimilor straturilor de culoare** sortează de la întunecat la luminos după luminanță și atribuie grosimi minime. Diferă de resetarea **Setărilor de imprimare 3D**, care schimbă și parametrii fizici, dar păstrează ordinea.

Comenzile Manual și instrucțiunile de schimbare acceptă **64 de culori**. Redu paletele mai mari în 2D. Pixelii complet transparenți nu creează material, nici suport alb. Insulele opace deconectate rămân piese separate dacă imaginea nu le conectează.

## Geometrie netezită

Cu netezirea oprită, contururile urmează grila pătrată de pixeli. Cu ea pornită, limitele conectate sunt netezite într-o geometrie sudată. Diferența se exportă, nu este un filtru de previzualizare.

Netezește contururile modelului în previzualizare și exporturi. Medie păstrează netezirea originală. Reconstruiește pentru aplicare.

| Intensitate | Utilizare |
| --- | --- |
| **Fără** | Pixel art, margini exacte pe grilă sau generarea cea mai rapidă. |
| **Minimă** | Netezire ușoară a colțurilor zimțate. |
| **Medie** | Rezultatul familiar al setării activate anterior. |
| **Intensă** | Netezire mai puternică de-a lungul contururilor, inclusiv a treptelor rămase, cu aceeași limită de deplasare ca Medie. |

Deplasarea rămâne sub jumătate de pixel. Reconstruiește modelul și verifică previzualizarea în slicer. Setările vechi activat/dezactivat devin Medie/Fără.

![Contururi diagonale în trepte de pixeli și netezite, comparate pe aceeași grilă sursă.](12_smooth_boundaries.svg)

_Comparație schematică de contururi, nu simulare de slicer._

Folosește-o pentru contururi curbe sau diagonale care par prea treptate. Las-o oprită pentru pixel art intenționat sau margini exacte de grilă. Niciuna dintre opțiuni nu repară detalii prea mici pentru imprimare și nu inventează rezoluție sursă lipsă.

Geometria netezită funcționează și cu [Colorare plană](flat-paint). Ambele orientări păstrează o placă plană și granițe comune între culori; alege o intensitate și reconstruiește pentru a o aplica.

## Colorare automată

Colorarea automată primește culori reale de filament și **Distanța de acoperire (HD)**, prezice amestecuri și mapează culorile imaginii la înălțimi imprimabile. Citește [Comenzi pentru colorarea automată](auto-paint) pentru toate comenzile de filament, potrivire, detaliu și încredere.

Cardul își grupează setările în **Filamente**, **Dimensiune**, **Potrivirea culorilor**, **Metodă de imprimare** și **Optimizare**. **Strat de bază** și **Material ascuns** apar împreună deasupra secțiunii **Optimizare**. Treci cu mouse-ul peste ⓘ de lângă o setare sau atinge-l pentru o scurtă explicație. **Află mai multe** deschide de acolo secțiunea corespunzătoare din ghid.

## Calibrarea distanței de acoperire a filamentului

**Calibrează**, sub lista de filamente, deschide **Distanță de acoperire**, **Probă de paletă** și **Matrice de stive**. Urmează [Fluxuri de calibrare](calibration-workflows) pentru imprimarea și înregistrarea rezultatelor sau [Teoria calibrării](calibration-theory) pentru modelul optic.

## Profiluri de filamente

Profilurile stochează seturi denumite de filamente și date compatibile. Editările nesalvate nu sunt scrise automat în profilul selectat. Consultă [Filamente și profiluri](auto-paint#filament-profiles) și [fișiere de profil](settings-and-controls#filament-profile-files).

### Profiluri ale comunității

**Importă profil → Profiluri ale comunității…** descarcă profiluri de filament distribuite de alți utilizatori, de exemplu **Snapmaker U1 · SnapSpeed PLA** cu stive măsurate la 0,08 mm. Consultă [Profiluri ale comunității](auto-paint#community-profiles).

## Înălțimea maximă

Limita scurtează tranzițiile colorării automate pe limite valide de strat, dar nu poate elimina fundația opacă decât dacă este setat un **Strat de bază**. Citește [Înălțimea maximă](auto-paint#max-height), inclusiv observația despre suportul colorării plane.

## Detalii imprimabile

Setează **Lățimea liniei** în **Setări de imprimare 3D**, apoi folosește **Previzualizare** în colorarea automată pentru a inspecta regiunile înguste de culoare sursă. **Omite punctele de culoare izolate** înlocuiește opțional culorile folosite doar în puncte minuscule închise, păstrând liniile subțiri și detaliile conectate. Avertismentele și numărul efectiv de pixeli omiși sunt afișate separat. Consultă [Detalii imprimabile](auto-paint#printable-detail).

## Potrivire îmbunătățită a culorilor

Caută ordini ale materialelor cu repetări și alege la **Detalii** cum sunt tratate umbrele: **Păstrează umbrele**, **Cele mai apropiate culori**, **Dithering** sau **Separarea culorilor**. Consultă [Potrivire îmbunătățită a culorilor](auto-paint#enhanced-color-matching).

## Colorare plană

Creează o placă multimaterial în locul reliefului în trepte, fie cu fața în jos și suport transparent, fie cu fața în sus fără suport. Citește [Colorare plană](flat-paint) înainte de export, deoarece direcția de vizualizare și atribuirea obiectelor contează.

## Setările optimizatorului

**Algoritm**, **Prioritatea regiunilor**, **Zonă importantă**, **Detalierea tranzițiilor** și **Sămânța aleatorie** reglează potrivirea, nu viteza imprimantei. Consultă [Setările optimizatorului](auto-paint#optimizer-settings).

## Zonele de tranziție și încrederea

După ce colorarea automată termină calculul, comută panoul din dreapta între **Model 3D** și **Rezultate**. O mică etichetă **Învechit** marchează un model care nu mai corespunde setărilor și spune ce s-a schimbat; nu blochează niciodată modelul. Zonele descriu secvențe fizice; încrederea descrie datele și limitele modelării, nu precizia măsurată a imprimării. Consultă [Vizualizarea rezultatelor](auto-paint#results-view) și [Interpretarea rezultatului](auto-paint#transition-zones-and-confidence).

## Probă de paletă

Compară o probă imprimată cu culori selectate ale imaginii și înregistrează candidații care se potrivesc. Consultă [Fluxuri de calibrare](calibration-workflows#palette-proof-compare-artwork-colors).

## Matrice de stive

Fotografiază o placă de rețete salvată, verifică alinierea și salvează culorile măsurate pentru stive compatibile. Consultă [Fluxuri de calibrare](calibration-workflows#stack-matrix-photograph-known-recipes).

## Comenzi de previzualizare

Trage cu butonul principal al mouse-ului pentru orbitare, folosește rotița pentru zoom și trage cu butonul secundar pentru deplasare. Mișcarea camerei nu schimbă niciodată dimensiunile fizice. Grila de sub model are pătrate de 10 mm la imprimări de până la 400 mm. Lângă model se află o versiune mică a imaginii 2D; închide-o cu **✕** și readu-o din același colț. Ține mouse-ul pe imprimare pentru a vedea stratul, înălțimea și filamentul din acel punct.

**Înclinat**, **De sus**, **Din față** și **De jos** trec direct la o vedere. **De jos** arată imaginea unei imprimări cu colorare plană și fața în jos. Tragerea în lateral rotește imprimarea pe patul ei. **Încadrează modelul** încadrează ultima vedere aleasă. Lățimea și adâncimea sunt scrise de-a lungul marginilor imprimării. **Ecran complet** ascunde setările; apasă Escape ca să revină. Dă clic pe imaginea mică pentru a vedea imaginea 2D mare peste model. Dă dublu clic pe un punct al modelului pentru a-l centra și a te apropia; dă dublu clic lângă model pentru a-l încadra din nou.

Camera rămâne imediat în afara modelului în ambele proiecții. Zoomul ortografic este limitat astfel încât camera să rămână în exterior și la trecerea în perspectivă.

| Comandă din bară | Utilizare | Efect asupra imprimării |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Culori exacte** | Compară mostrele selectate fără iluminarea scenei sau mapare tonală cinematografică. | Doar previzualizare. Depinde în continuare de model și ecran; nu validează calibrarea. |
| **Umbrire** | Inspectează relieful și forma iluminate. | Doar previzualizare; iluminarea schimbă culoarea aparentă. |
| **Transparent** | Vezi straturile suprapuse. | Doar previzualizare; nu face filamentul transparent. |
| **Schelet** | Inspectează muchiile elementelor colorate pe straturi. | Doar previzualizare; nu sunt trasee de extrudare. |
| **Înălțime** | Vezi mai clar un relief jos, în meniul de vedere. | Doar previzualizare. Exporturile păstrează înălțimea reală. |
| **Culori de previzualizare** | Alege între **Culori amestecate**, simulate de colorarea automată, și **Culorile filamentelor** reale. | Doar previzualizare. Exporturile păstrează atribuirile reale de material. |
| **Comutator cameră** | Adâncime în perspectivă sau aliniere ortografică fără scurtare perspectivă. | Doar previzualizare. Unghiul de vizualizare și zoomul se păstrează între moduri. |
| **Anulează / Refă** | Parcurge istoricul comun al editării imaginii. | Nu este un istoric de anulare pentru câmpuri 3D sau editări de filament. Regenerează după schimbarea imaginii. |
| **Salvează o imagine** | Descarcă modelul așa cum îl vezi, ca PNG cu fundal transparent, decupat la mărimea lui. Poți păstra fundalul, adăuga patul și dimensiunile sau dubla rezoluția. | Niciunul. |
| **Descarcă** | Exportă STL sau 3MF generat. | Folosește ultimul model generat, nu setări laterale neaplicate. |

Modul de vizualizare și alegerea **Culori amestecate** / **Culorile filamentelor** sunt memorate. **Culori de previzualizare** apare doar pentru un model de colorare automată generat.

## Previzualizarea straturilor

Trage mânerele inferior și superior ale barei de jos pentru a izola un interval de înălțime. Pozițiile se aliniază la grila straturilor. Treci cursorul peste segmentele de material pentru informații despre început sau schimbare. **Redă straturile** construiește imprimarea strat cu strat, iar bara arată stratul curent și filamentul lui. Numerele de sub bară sunt straturile la care se schimbă filamentul. Săgețile de lângă redare mută cu un strat. Numărul de lângă ele este viteza de redare: 1×, 2× sau 4×. **Arată un singur strat**, la capătul barei, ascunde toate celelalte straturi; redarea, săgețile și mânerele le parcurg apoi pe rând.

Selectează un mâner și folosește săgețile pentru a avansa câte un strat imprimat. Shift+săgeată sau Page Up/Down mută zece straturi; Home/End duce la limita intervalului. Mânerele nu se pot intersecta.

![Mânerele limitelor ascund straturi pentru inspecție, dar exportul conține în continuare modelul complet.](19_preview_only.svg)

_Schemă. Ascunderea unui strat pe ecran nu îl șterge niciodată din export._

Colorarea plană are o bară simplă, deoarece mai multe materiale pot ocupa un strat imprimat. Rotește camera sub aranjamentul implicit cu fața în jos pentru a-i vedea imaginea.

Un calcul de colorare automată eșuat poate lăsa vizibil ultimul model generat cu succes. Nu îl considera dovada că noile setări au funcționat. Instrucțiunile de imprimare folosesc modelul fixat la generare când există. Rezolvă eroarea, generează din nou, apoi inspectează și exportă.

În continuare: [Comenzi pentru colorarea automată](auto-paint), [Colorare plană](flat-paint) sau [Generarea și exportul rezultatului](generating-exporting-output).
