---
title: Generarea și exportul rezultatului
slug: generating-exporting-output
order: 70
description: Generează modelul, inspectează-l, exportă fișiere și copiază instrucțiunile de imprimare.
---

# Generarea și exportul rezultatului

Fluxul de export începe după ce imaginea 2D și comenzile 3D sunt pregătite.

![Pregătește imaginea și setările, generează un model fixat, inspectează-l, apoi exportă stiva completă. Schimbarea unei setări necesită o nouă generare; limitarea previzualizării nu limitează exportul.](40_build_export_snapshot.svg)

## Înainte de export

Verifică următoarele:

1. În modul 2D, redu imaginea la un număr practic de culori.
2. În **Setări de imprimare 3D**, alege dimensiunile fizice cu **Dimensiunea pixelului**. Potrivește **Înălțimea stratului** și **Primul strat** cu slicerul, iar **Lățimea liniei** cu lățimea de extrudare planificată pentru verificările detaliilor imprimabile și ditheringul de înălțime din colorarea automată.
3. Alege **Manual** sau **Colorare automată**.
4. Apasă **Generează modelul 3D**.
5. Inspectează modelul și **Previzualizarea straturilor**.

Dacă Kromacut afișează un **Avertisment privind performanța**, generarea poate fi lentă din cauza dimensiunii imaginii, numărului de pixeli, numărului de straturi sau a unui volum de lucru similar. Poți continua cu **Generează oricum** sau poți anula și simplifica proiectul.

## Generarea modelului 3D

Apasă **Generează modelul 3D** ori de câte ori vrei ca previzualizarea și geometria exportată să reflecte setările 3D curente.

În timpul generării, Kromacut afișează progresul: citirea straturilor de culoare ale imaginii, maparea culorilor imaginii sau construirea straturilor colorate. Comenzile de export redevin utilizabile după dispariția suprapunerii de progres și când modelul actualizat este gata de inspecție. **Anulează**, pe cardul de progres, oprește generarea și readuce modelul anterior, dacă nu era prea mare pentru a rămâne în memorie. Și fila browserului arată procentul, iar la final afișează **Gata** dacă erai în altă fereastră.

Calcularea unei stive noi în colorarea automată nu este același lucru cu generarea unei geometrii noi. Exportul folosește ultimul model generat, iar Instrucțiunile de imprimare rămân legate de acea generare. După editarea imaginii, schimbarea unui profil, salvarea calibrării sau modificarea setărilor de imprimare, așteaptă calculul curent și generează din nou înainte de export. O previzualizare anterioară poate rămâne vizibilă cât timp noile setări sunt calculate sau respinse; prezența ei nu dovedește că noile setări au reușit.

## Alege STL sau 3MF

Deschide meniul de descărcare 3D și alege:

| Format | Când îl folosești |
| ------ | ------------------------------------------------------------------------------------------ |
| STL | Vrei un model cu geometrie unică, acceptat pe scară largă, și vei gestiona manual schimbările de filament. |
| 3MF | Vrei un rezultat cu informații de culoare pentru slicere care pot păstra mai multe obiecte colorate. |

Exportul 3MF păstrează, când este posibil, culorile filamentelor fizice din colorarea automată. Verifică totuși atribuirile din slicer înainte de imprimare.

O previzualizare de colorare automată poate arăta zeci de culori amestecate produse din doar câteva role reale. 3MF atribuie aceste filamente reale straturilor fizice, nu câte un material pentru fiecare amestec prezis. Vederea obișnuită a culorilor filamentelor din slicer poate deci arăta diferit de vederea **Culori amestecate** din Kromacut, fără ca atribuirile materialelor să fie greșite. Compară cu **Culorile filamentelor** când verifici atribuirile.

STL nu conține culori de filament sau atribuiri automate de role. Folosește planul de schimbări copiat cu comenzile de schimbare a culorii din slicer. Un 3MF este tot un model, nu G-code gata de rulare: alege imprimanta, duza, profilurile de filament, temperaturile și vitezele proprii, apoi feliază-l. Un model foarte detaliat, cum ar fi o fotografie mare cu multe culori, poate fi prea detaliat pentru STL; descarcă 3MF în schimb.

Pentru modelele **Colorare plană**, meniul de descărcare oferă doar 3MF: modelul conține câte un obiect pentru fiecare filament fizic și, în aranjamentul implicit cu fața în jos, un obiect de suport transparent. Aranjamentul opțional cu fața în sus omite suportul. Un STL necolorat cu geometrie unică al oricăreia dintre aceste plăci ar fi inutil. Ambele orientări acceptă toate intensitățile pentru **Geometrie netezită**. Reconstruiește modelul după schimbarea intensității pentru a o aplica previzualizării și geometriei exportate.

Modelele **cu mai multe capete** construite cu succes oferă și ele doar 3MF, deoarece STL nu poate păstra atribuirile capetelor. Dacă se construiește în schimb un model normal cu un singur cap, STL rămâne disponibil.

Modelele în relief cu **Stive pe regiune** oferă și ele doar 3MF, deoarece fiecare culoare are propria stivă, iar modelul conține câte un obiect pentru fiecare filament. Dacă o construire în relief a revenit la secvența comună de filamente, STL rămâne disponibil.

Când exporți o imagine în format 3MF, Kromacut încearcă să salveze imaginea 2D editată, cu numărul de culori redus, ca PNG fără pierderi, la dimensiune completă, în `Metadata/kromacut-source.png`. Dacă imaginea nu poate fi citită sau inclusă, poți exporta în continuare modelul fără PNG. Un 3MF este o arhivă ZIP: deschide-l cu un program de arhive sau copiază-l și redenumește copia astfel încât să se termine cu `.zip`, ca să scoți imaginea. O copie micșorată a imaginii servește drept previzualizare a fișierului, așa că exploratoarele de fișiere care afișează miniaturi 3MF și slicerele precum Bambu Studio și cele bazate pe Orca pot arăta imaginea în locul unui model gol. Un slicer care salvează din nou proiectul poate înlocui previzualizarea cu propria randare și poate omite PNG-ul, așa că păstrează 3MF-ul exportat de Kromacut dacă vrei imaginea.

## Instrucțiuni de imprimare

Panoul **Instrucțiuni de imprimare** oferă:

- Recomandări pentru contururile de perete, umplere, înălțimea stratului și a primului strat.
- **Începe cu această culoare**.
- **Plan de schimbare a culorilor**, cu numere de strat și înălțimi aproximative. După generare, bifează fiecare schimbare în timp ce imprimi; bifele dispar când se schimbă planul. Dă clic pe o schimbare ca să vezi modelul până la acel strat.
- Un buton **Copiază** pentru întregul plan în text simplu.
- O casetă **Strat de bază** care numește filamentul bazei, când colorarea automată folosește un [strat de bază](auto-paint#base-layer).
- O casetă **Filament ascuns** care numește filamentul ascuns, când colorarea automată folosește un [filament ascuns](auto-paint#filler-for-hidden-material). În colorarea plană și cu stive pe regiune, obiectul său 3MF se numește Filler sau împarte un obiect cu un filament vizibil de același fel. Cu secvența comună de schimbări nu există casetă: planul de schimbări include filamentul ascuns.
- O **Estimare filament** după generare: grame și metri pentru fiecare filament la umplere de 100%, pentru PLA de 1,75 mm. Purjarea, schimbările de filament și suporturile nu sunt incluse.

Folosește planul copiat lângă previzualizarea slicerului. Numerele straturilor depind de **Înălțimea stratului** și **Primul strat**, așa că păstrează aceste valori consecvente. După descărcarea unui 3MF, o notă scurtă enumeră primii pași, iar **Vezi instrucțiunile** deschide acest panou.

![Un prim strat de 0,10 mm urmat de straturi de 0,04 mm. O schimbare înainte de stratul 4 se află la limita de material de 0,18 mm, iar stratul nou se termină la 0,22 mm.](41_swap_layers.svg)

**Schimbă la stratul N** înseamnă că noul filament imprimă stratul N. De exemplu, cu primul strat de 0,10 mm și straturi normale de 0,04 mm, straturile 1, 2 și 3 se termină la 0,10, 0,14 și 0,18 mm. Pentru a începe filamentul următor la stratul 4, schimbă-l după stratul 3, înainte de extrudarea stratului 4. Stratul nou se termină la 0,22 mm.

Înălțimea aproximativă din plan necesită atenție: modul Manual afișează Z-ul superior al stratului nou, iar colorarea automată afișează limita schimbării materialului. Folosește numărul stratului și inspectează tranziția reală a materialelor din feliere, nu doar un număr Z care pare să coincidă. Slicerele pot eticheta diferit stratul selectat și punctul de inserare.

În modul de colorare plană nu există plan de schimbări manuale. Panoul rezumă în schimb fluxul multimaterial selectat: atribuie fiecărui obiect 3MF filamentul său, apoi fie folosește filament transparent și întoarce imprimarea implicită cu fața în jos, fie imprimă aranjamentul fără suport cu fața în sus. Niciun aranjament nu trebuie oglindit în slicer.

Nici un relief cu **Stive pe regiune** nu are plan de schimbări: exportă 3MF, atribuie fiecărui obiect filamentul său (este necesar un AMS sau un schimbător de unelte) și imprimă modelul cu fața în sus, fără oglindire. Stivele pe regiune în colorarea plană urmează instrucțiunile colorării plane de mai sus.

Cu opțiunea **Mod cu mai multe capete** activată, o generare reușită afișează **Programul capetelor** în locul culorii de început și al planului de schimbări: înainte de imprimare, încarcă filamentele indicate în capetele numerotate corespunzătoare, lasă neutilizate capetele marcate **GOL** și, la fiecare punct de control de strat, reîncarcă doar capetele marcate. Dacă generarea a revenit la un model cu un singur cap, apar în schimb culoarea de început și planul de schimbări obișnuite. Consultă [Imprimare cu mai multe capete](multi-head-printing#head-schedule-and-export).

## Pauze pentru schimbări manuale

Dacă imprimanta are o singură duză și nu are AMS sau schimbător de unelte, setează **Schimbări de filament** la **Manual** în **Setări de imprimare 3D**. Fișierul 3MF face atunci o pauză la fiecare schimbare din **Instrucțiuni de imprimare**, fără să adaugi pauze în slicer. Se aplică modelelor manuale și colorării automate obișnuite. Colorarea plană, stivele pe regiune și modelele cu mai multe capete rămân pe **Automat**. Fișierele STL nu au pauze.

1. Descarcă fișierul 3MF și deschide-l ca proiect. Dacă PrusaSlicer întreabă, păstrează **Open as project**.
2. Alege imprimanta și filamentul tău. Bambu Studio și slicerele bazate pe Orca folosesc comanda de pauză a imprimantei. PrusaSlicer folosește comanda de schimbare a culorii, de obicei `M600`.
3. Setează înălțimea primului strat din **Instrucțiuni de imprimare**. Înălțimea normală a stratului este salvată cu modelul.
4. Feliază, apoi verifică opririle pe cursorul de straturi din previzualizare.

Încarcă filamentul de început înainte de imprimare, apoi filamentul indicat la fiecare oprire. Fișierul are un singur filament, deci slicerul poate afișa tot modelul într-o singură culoare. Dacă nu apar opriri, profilul imprimantei nu are o comandă de pauză: adaug-o pe cea acceptată de imprimanta ta, de exemplu `M600` sau `M25`.

## Configurația recomandată pentru slicer

Kromacut recomandă:

- Contururi de perete: `1`
- Umplere: `100%`
- Înălțimea stratului: valoarea afișată în **Instrucțiuni de imprimare**
- Înălțimea primului strat: valoarea afișată în **Instrucțiuni de imprimare**

Un [profil de imprimare](3d-mode#print-profiles) scrie în 3MF valorile tale și presetările slicerului tău.

Inspectează întotdeauna previzualizarea slicerului înainte de imprimare. Înălțimile sunt aproximative, iar slicerele pot afișa diferit schimbările de strat în funcție de setările primului strat.

Păstrează exportul la **scară Z de 100%** și folosește o înălțime constantă a stratului, identică modelului. Schimbarea scării Z sau activarea înălțimii variabile a straturilor deplasează tranzițiile fizice și invalidează planul copiat. Dacă ai nevoie de altă înălțime de strat, seteaz-o în Kromacut și regenerează. Schimbarea scării XY modifică și detaliile imprimabile față de duză; setează dimensiunea dorită în Kromacut pentru ca verificarea lățimii liniei să folosească acea dimensiune.

Verifică în slicer insulele mici, textul, decupajele transparente deconectate, fundațiile și aranjamentul de purjare/amorsare. Netezirea contururilor nu poate face imprimabilă orice linie îngustă. Aplicația nu calibrează debitul, retragerea, temperatura sau configurația mecanică a imprimantei.

## Salvare și anulare

Exporturile din aplicația desktop deschid un dialog **Salvează ca**. În browser folosesc setările sale de descărcare, deci afișarea unei solicitări de locație depinde de browser. Anularea unui dialog de fișier nu trimite nimic imprimantei. În timpul exportului, scrierea geometriei și comprimarea arhivei pot dura; așteaptă finalizarea salvării înainte de a închide aplicația.

În aplicația desktop, **Deschide în slicer** din meniul de descărcare 3D creează același 3MF ca **Descarcă 3MF** și îl deschide în slicerul tău, fără dialogul **Salvează ca**. Prima dată, Kromacut întreabă ce aplicație să folosească. Afișează Bambu Studio, Orca Slicer, Snapmaker Orca, PrusaSlicer și UltiMaker Cura dacă sunt instalate în locațiile obișnuite, plus **Implicit în sistem**, aplicația implicită a sistemului pentru fișiere `.3mf`. Folosește **Răsfoiește** pentru a alege un slicer instalat în altă parte sau care nu apare în listă. Activează **Folosește mereu acest slicer** ca să nu mai fii întrebat: elementul din meniu afișează apoi numele slicerului, iar **Alege slicerul** din același meniu îl schimbă sau îl uită. **Setări** afișează și slicerul salvat, chiar înainte de a crea un model: **Schimbă** salvează altul fără să deschidă nimic, iar după **Uită** Kromacut întreabă din nou. Dacă slicerul salvat a fost mutat sau dezinstalat, Kromacut întreabă din nou. Cu **Implicit în sistem**, setează mai întâi slicerul ca aplicație implicită pentru fișiere `.3mf`; altfel fișierul se poate deschide într-un vizualizator 3D. Dacă slicerul nu poate fi pornit, Kromacut afișează o eroare; folosește **Descarcă 3MF** și deschide manual fișierul salvat. Kromacut păstrează această copie în folderul său de cache și o poate șterge după o zi, așa că salvează proiectul în slicer dacă vrei să-l păstrezi. În browser, folosește **Descarcă 3MF** și deschide fișierul descărcat în slicer.

## Sfaturi pentru export

- Generează modelul după schimbarea setărilor 3D.
- Nu te baza doar pe intervalul vizibil din previzualizarea straturilor; exportul include modelul complet.
- Dacă geometria este prea complexă pentru generare sau feliere, decupează sau micșorează rezoluția sursei în 2D și redu regiunile de culoare inutile. Mărirea **Dimensiunii pixelului** mărește aceiași pixeli; nu le reduce numărul și nu simplifică geometria.
- Dacă instrucțiunile de schimbare sunt dezactivate din cauza prea multor culori, revino la [Reducerea culorilor](reducing-colors#image-colors).

În continuare: [Setări și comenzi](settings-and-controls).
