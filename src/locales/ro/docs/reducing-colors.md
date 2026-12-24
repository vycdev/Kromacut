---
title: Reducerea culorilor
slug: reducing-colors
order: 40
description: Înțelege reducerea în două etape, paletele fixe și diferența dintre recolorare și transparență.
---

# Reducerea culorilor

Cuantizarea înlocuiește multe culori sursă cu un set mai mic, simplificând regiunile folosite de fluxurile 3D Manual și Colorare automată. O paletă 2D conține culori țintă ale imaginii, nu un profil de filamente pentru colorarea automată sau predicții măsurate de imprimare.

Decupează și redimensionează întâi; folosește metoda de redimensionare **Fin** înainte de cuantizare sau **Clar** ca să păstrezi culorile exacte după ea. Dacă ai schimbat [ajustările imaginii](image-adjustments), apasă Aplică în acel panou înainte de cuantizare.

## Procesul în două etape

![Prima etapă reduce la o paletă intermediară dimensionată pentru algoritm; Numărul de culori sau o paletă fixă selectată controlează a doua etapă.](34_quantization_pipeline.svg)

**Algoritmul** grupează mai întâi sursa într-o paletă intermediară a cărei mărime o alege Kromacut: K-means, Wu și Octree pornesc de la de patru ori **Numărul de culori**, dar cel puțin 64, Median-cut de la de patru ori mai multe, dar cel puțin 128 (toate până la 256), Posterizarea de la cel puțin 128, iar o paletă fixă de la 64 (128 cu Posterizare). Auto unește apoi rezultatul în cel mult Numărul de culori, sau o paletă fixă îl mapează la culorile ei. Auto unește întâi culorile care costă cel mai puțin să fie combinate, ținând cont atât de cât de asemănătoare sunt două culori, cât și de câți pixeli acoperă: tonurile intermediare rare, cum ar fi anti-aliasingul de-a lungul unei margini, se alătură întâi unei culori vecine, iar zonele mari și culorile clar diferite rămân separate. Un grup unit păstrează culoarea părții mai mari, deci Auto nu adaugă culori medii noi.

| Câmp sau acțiune | Semnificație |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paletă: Auto | Găsește culori dependente de imagine, apoi le limitează numărul. |
| Paletă: încorporată, de furnizor sau personalizată | Mapează imaginea intermediară la culorile activate ale tuturor paletelor bifate. Nu trebuie să apară fiecare culoare disponibilă. |
| Păstrează detaliile | Doar pentru palete fixe; dezactivat implicit. Păstrează separate culorile vecine când paleta permite, cu o mică pierdere de fidelitate a culorilor. |
| Număr de culori | În modul Auto, limita finală este între 2 și 256 de culori (implicit 16). Pentru palete fixe, câmpul este ascuns, iar selectorul de palete arată numărul de culori active. |
| Algoritm | Metoda de reducere din prima etapă. Implicit: K-means. |
| Aplică | Procesează imaginea de bază și creează un pas de anulare. Simpla schimbare a unei setări nu recolorează imaginea. |
| Săgeată de resetare | Restabilește Auto, 16 culori și K-means și dezactivează Păstrează detaliile. Nu restaurează o imagine anterioară. |

Rezultatul poate conține mai puține culori decât s-au cerut. Mărirea țintei după reducere nu poate recupera culorile eliminate: folosește întâi **Anulează** pentru a compara alternative pe aceeași sursă.

Cuantizarea păstrează pixelii complet transparenți, dar face **toți pixelii parțial transparenți complet opaci**. O margine alfa estompată nu reprezintă o margine imprimată parțial.

## Alege un algoritm

Aceste metode grupează culori. Niciuna nu adaugă un model spațial de dithering și nu garantează că un element mic va supraviețui lățimii liniei duzei.

| Algoritm | Ce se schimbă | Comparație utilă |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Niciunul (doar postprocesare) | Omite cuantizatorul primei etape. Reducerea numărului final sau maparea la paleta fixă se execută în continuare. | Mapează direct o imagine curată la o paletă cunoscută. Nu este un comutator universal „lasă imaginea neschimbată”. |
| Posterizare | Împarte canalele RGB în trepte discrete, apoi reduce rezultatul la țintă. | Grafică intenționat în trepte; nivelurile disponibile ale canalelor se schimbă prin salturi discrete. |
| Median-cut | Împarte distribuția culorilor în grupuri reprezentate de culori medii. | Compară când altă metodă pierde un grup tonal important. |
| K-means | Găsește grupuri de culori ponderate cu numărul de pixeli, pornind de la un punct de start fix. | Un punct de pornire pentru fotografii și imagini mixte. Aceeași sursă cu aceleași setări dă mereu același rezultat. |
| Wu | Folosește statisticile distribuției culorilor pentru a alege divizări cu variație internă mai mică. | Compară pe degradeuri și fotografii. |
| Octree | Grupează culorile prin subdiviziuni RGB și combină grupurile pentru a se încadra în buget. | Compară pe imagini cu multe regiuni distincte. |

Nu există un algoritm universal optim. Inspectează subiectul, literele mici și accentele importante la dimensiunea fizică dorită.

Butonul **Compară algoritmii**, de lângă listă, arată alăturat imaginea ta redusă cu fiecare dintre ei. Alege unul și apasă **Aplică** pentru a-l folosi. Previzualizările folosesc o copie mai mică a imaginii, așa că nuanțele pot diferi puțin de rezultatul final.

## Palete fixe și de furnizor

O paletă fixă oferă numai culorile sale selectate. După orice reducere din prima etapă, fiecare pixel netransparent este mapat la cea mai apropiată culoare disponibilă în spațiul de culoare Lab. Este potrivirea culorilor imaginii, nu simularea optică a filamentelor.

Poți bifa mai multe palete în lista **Paletă**, de exemplu paletele furnizorilor pentru rolele pe care le ai, plus o paletă personalizată cu culori suplimentare. Aplică mapează apoi la culorile activate ale tuturor paletelor bifate împreună; o culoare prezentă în mai multe dintre ele contează o singură dată. Câmpul arată câte palete sunt bifate și câte culori conțin. Bifarea **Automat** le debifează pe celelalte, iar debifarea ultimei palete revine la Automat. Păstrează detaliile și nota despre culorile lipsă de mai jos țin cont de toate paletele bifate.

Cu **Păstrează detaliile** activat, Kromacut alege culorile din paletă pentru toate culorile sursă împreună, nu pe rând. Cântărește cât de aproape rămâne fiecare culoare față de marginile dintre culorile care se ating: când două culori vecine s-ar contopi într-o singură culoare din paletă, poate muta una dintre ele pe altă culoare apropiată ca marginea să rămână vizibilă și penalizează inversarea părții mai deschise. Faldurile și contururile pe care potrivirea cu cea mai apropiată culoare le aplatizează pot astfel rămâne, cu o diferență medie de culoare puțin mai mare. Pe fotografiile aglomerate poate adăuga puncte dintr-o culoare apropiată din paletă, iar lângă un ton care lipsește din paletă poate umbri o margine invers, așa că compară rezultatul cu Anulează. Aceeași imagine cu aceleași setări dă mereu același rezultat. Comutatorul rămâne pe durata sesiunii, se salvează în fișierele de proiect și se dezactivează cu săgeata de resetare. Cu algoritmul Niciunul (doar postprocesare) pe o fotografie, doar cele mai frecvente 1.024 de culori sunt alese astfel; restul primesc cea mai apropiată culoare din paletă.

După Aplică cu o paletă fixă apare o notă când cel puțin un sfert din imagine se află la mai mult de ΔE 20 de fiecare culoare activată din paletă, de exemplu: „32% din imagine nu are nicio culoare apropiată în această paletă, mai ales tonuri închise. Ia în calcul adăugarea unui filament închis.” Nicio potrivire nu poate recupera tonuri care lipsesc din paletă; adăugarea sau activarea unei culori mai apropiate poate. Nota este doar informativă: nu schimbă nimic și dispare după Anulează, orice altă editare a imaginii sau o schimbare a paletelor bifate ori a culorilor lor. Procentul numără doar pixelii vizibili, așa cum sunt după pasul Algoritm.

**Paletele furnizorilor** sunt seturi de referință neoficiale cu nume de filamente și culori hexazecimale. Nu sunt încorporate: deschide meniul **Importă paletă** din cardul **Paletă**, alege **Palete ale comunității…** și descarcă gamele pe care le folosești. Consultă [Profiluri și palete ale comunității](community-profiles#downloading-a-supplier-palette). Valorile hexazecimale provin din sursele menționate aici și pot diferi de culorile de pe paginile producătorilor. Paletele nu garantează disponibilitatea actuală a produselor sau precizia culorilor imprimate. De exemplu, culorile de referință Bambu folosesc [tabelul hexazecimal de filamente Bambu Lab](https://store.bblcdn.com/s7/default/1084369ef84345bbaa5d704a492954e0/Bambu_PLA_Basic_Hex_Code.pdf). Kromacut nu este afiliat și nu este susținut de producători.

Consultă paginile de produs ale producătorilor. [Polymaker Panchroma Basic PLA](https://shop.polymaker.com/products/panchroma-pla) · [Prusament PLA](https://prusament.com/materials/pla/) · [Prusament PETG](https://prusament.com/materials/prusament-petg/) · [SUNLU PLA Classic](https://www.sunlu.com/products/pla-classic-filament) · [ELEGOO PLA (RFID)](https://www.elegoo.com/products/pla-filament-1-75mm-colored-1kg)

Valorile de culoare ale paletelor Polymaker, Prusament și SUNLU provin din [Open Filament Database](https://github.com/OpenFilamentCollective/open-filament-database/tree/1c19d5088fbc19a434c426aae2006f7a3a4348d9). Valorile ELEGOO PLA (RFID) provin din [Ganja Panda's community transcription of ELEGOO RFID color codes](https://github.com/Ganja-Panda/Elegoo-Centauri-Carbon-Series/blob/0290cfda6817c00e55c5f93b6de7d53dea42883f/README.md#-hueforge--elegoo-pla-filament-data). Ambele surse au licență MIT.

Paletele încorporate sunt doar pentru citire; clonează una pentru a o personaliza. O paletă de la producător descărcată este a ta și o poți edita. Folosește separat [calibrarea filamentelor](calibration-theory) pentru comportamentul real al rolelor și straturilor.

## Palete personalizate

| Comandă | Ce faci |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Creează paletă nouă | Denumește-o și adaugă cel puțin o culoare validă activată. Va deveni singura paletă bifată. **Din imagine** adaugă culorile unei imagini cu cel mult 256 de culori, mai întâi cele mai folosite. **Lipește** adaugă codurile hex sau linkul coolors.co copiat. |
| Editează paleta | Schimbă o paletă personalizată, nu pixelii imaginii curente. Aplică apoi cuantizarea. |
| Adaugă | Adaugă un selector, un câmp hexazecimal și un nume opțional. Intrările valide folosesc `#RGB` sau `#RRGGBB`; rândurile nevalide sunt omise la Salvare. |
| Nume opțional al culorii | Etichetează o culoare, de exemplu cu numele rolei. Nu schimbă potrivirea. |
| Comutatorul cu ochi | Dezactivează o culoare salvată fără să o șteargă. Trebuie să rămână activată cel puțin o culoare validă. |
| Mâner de tragere | Mută culoarea în sus sau în jos în paletă. De la tastatură, apasă Spațiu, folosește săgețile, apoi apasă din nou Spațiu. |
| Elimină rândul | Șterge rândul; nu poți elimina ultimul rând. |
| Clonează | Copiază o paletă diferită de Auto într-o paletă personalizată editabilă, păstrând numele și stările dezactivate. |
| Importă | **Din fișier…** citește un fișier `.kpal` și raportează intrările importate, suprascrise, duplicate sau redenumite. Bifează doar prima paletă importată când este cazul. **Palete ale comunității…** descarcă o paletă de la producător. |
| Exportă | Salvează paleta personalizată selectată ca `.kpal`, inclusiv numele și culorile dezactivate. Clonează întâi paletele încorporate pentru a exporta o copie editabilă. |
| Șterge paleta | Elimină paleta salvată și o debifează; dacă nu mai este bifat nimic altceva, Paletă revine la Auto. Nu șterge pixelii imaginii. |
| Salvează / Anulează | Confirmă sau abandonează ciorna editorului. |

Editează, Clonează, Exportă și Șterge acționează asupra unei singure palete, deci sunt disponibile cât timp este bifată exact o paletă. Editează, Exportă și Șterge se află în meniul **⋯**. O etichetă precum **Rolele mele (5/8)** în selector înseamnă cinci culori activate din opt intrări salvate. Participă doar culorile activate. Paletele și starea lor de bifare sunt salvate local; exportă copii de siguranță înainte de ștergerea datelor aplicației/browserului. Sunt separate de [profilurile de filamente](settings-and-controls#filament-profile-files).

## Culorile imaginii

Culorile imaginii descrie imaginea de bază, nu ajustările live neaplicate. Indicatorul său exclude pixelii complet transparenți. Indiciile afișează codul hexazecimal, alfa și numărul de pixeli. Valori alfa diferite pot crea intrări separate cu același RGB. Imaginile foarte colorate au o listă afișată limitată, nu fiecare culoare fotografică.

Culorile sunt afișate începând cu **Cele mai folosite**. Bara de sub fiecare mostră compară numărul ei de pixeli cu cel al celei mai folosite culori, pe o scară cu rădăcină pătrată, ca să rămână vizibile și culorile cu pondere mică. Trecerea cu mouse-ul peste o mostră sau focalizarea ei afișează sub culori codul hex, un nume simplu precum Măsliniu și ponderea în imagine; indiciul mostrei adaugă numărul de pixeli. Pixelii transparenți nu intră în pondere. **Nuanță** grupează în schimb culorile după nuanță. Butonul de listă afișează o listă compactă cu codul hex, numele, bara și procentul fiecărei culori; acolo, lungimea barei este proporțională cu procentul. Peste 256 de culori, numele sunt omise. Ambele alegeri sunt memorate.

Trecerea cursorului peste o mostră, focalizarea sau deschiderea ei estompează toate celelalte culori din imagine, ca să vezi unde este folosită acea culoare. **Alege din imagine** transformă cursorul într-o pipetă: apasă pe un pixel pentru a-i deschide culoarea. Apasă Escape pentru a opri alegerea.

Apasă o mostră pentru a deschide **Îmbină cu…** pentru acea culoare, cu ponderea ei în imagine; ține cursorul pe pondere pentru numărul de pixeli. Butonul de lângă codul hex îl copiază. Sugerează într-o singură listă unde ar putea merge pixelii, cu cea mai apropiată culoare după ΔE (CIEDE2000, plus orice diferență de alfa) prima. Semnul cu două cercuri, **Vecine în imagine**, arată culorile care au o margine comună cu ea (pentru un ton de estompare, regiunile între care se află). Poți apăsa și pe imagine pentru a alege orice culoare drept țintă. Cât timp este aleasă o țintă, imaginea previzualizează îmbinarea, cu un mic prim-plan înainte/după; nimic nu se schimbă până nu apeși **Îmbină cu #…**, care este un singur pas de anulare. Escape sau butonul de închidere o abandonează.

Pentru a îmbina mai multe culori deodată, alege **Îmbină mai multe culori** și selectează-le sau ține apăsat Ctrl (⌘ pe Mac) și dă clic pe fiecare. Shift+clic selectează tot ce se află între două mostre. Apoi alege care rămâne, iar **Îmbină cu #…** le mută acolo pe toate celelalte într-un singur pas de anulare.

**Recolorează…** deschide **Editează culoarea** pentru orice culoare nouă. Folosește selectorul RGBA sau câmpul hexazecimal, apoi Aplică. Codul cu șase cifre schimbă RGB păstrând alfa curent al selectorului; cel cu opt cifre include explicit alfa. Folosește comanda de transparență sau un sufix alfa explicit când contează opacitatea.

![Înlocuirea opacă recolorează fiecare potrivire exactă, alfa zero elimină acei pixeli, iar o îmbinare mută pixelii unei culori în alta fără să decupeze găuri.](35_swatch_operations.svg)

| Acțiune | Ce se schimbă |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Aplică o culoare opacă | Înlocuiește fiecare potrivire exactă RGB și alfa din întreaga imagine, inclusiv regiunile deconectate. |
| Aplică alfa complet transparent | Elimină pixelii identici din imaginea vizibilă și silueta imprimabilă. Dispar și pixelii identici ai subiectului. |
| Aplică mostrei transparente | Înlocuiește toți pixelii complet transparenți, putând adăuga un fundal sau umple găuri. |
| Îmbină cu altă culoare | Mută doar pixelii acelei culori la culoarea și alfa exacte ale țintei. Nu se recuantizează nimic, indiferent de numărul de culori: celelalte culori, inclusiv cele parțial transparente, rămân exact cum erau. Îmbinarea cu mostra transparentă elimină pixelii. |
| Închide / Escape | Abandonează editarea neconfirmată. |

Recolorarea și îmbinarea schimbă fiecare potrivire exactă din întreaga imagine. Folosește [Umplere sau Radieră](loading-images#touch-up-pixels) pentru o schimbare locală.

Instrucțiunile de schimbare manuală sunt dezactivate peste 64 de culori netransparente. O paletă mai mică poate simplifica stiva chiar sub această limită, dar mai puține ținte nu înseamnă automat mai puține schimbări de filament în colorarea automată.

### Cele mai apropiate filamente

Dă clic pe o mostră opacă și alege **Cele mai apropiate filamente…** pentru a afișa cele zece filamente de referință cele mai apropiate de acea culoare după ΔE (CIEDE2000), începând cu cel mai apropiat. Culorile semitransparente și transparente nu oferă această opțiune. Meniurile **Marcă** și **Material** restrâng lista. Culorile de referință sunt culorile activate ale paletelor de la producători pe care le-ai descărcat, așa că descarcă mai întâi mărcile pe care le poți cumpăra.

Dă clic pe o sugestie pentru a o alege pentru acea culoare și dă clic din nou pentru a renunța la ea. Poți alege filamente pentru mai multe culori; **Filamente alese** le enumeră, iar imaginea le previzualizează pe toate în timp real. **Aplică** înlocuiește fiecare pixel complet opac al fiecărei culori alese cu culoarea filamentului ei, la rezoluție completă, într-un singur pas de anulare; pixelii semitransparenți cu același RGB rămân neschimbați. Cât timp o unealtă de retușare sau de margini e deschisă, previzualizarea e ascunsă, iar **Aplică** așteaptă până închizi unealta. **Golește** renunță la alegeri, la fel ca orice altă modificare a imaginii. **Salvează ca paletă** salvează culorile filamentelor alese, cu numele mărcii și al culorii, ca paletă personalizată; filamentele cu aceeași culoare hex sunt salvate o singură dată. Paletele bifate și numărul de culori rămân neschimbate, așa că bifează noua paletă în lista **Paletă** când vrei s-o folosești.

Culorile de referință sunt mostre sRGB aproximative din paletarele producătorilor, nu predicții de imprimare calibrate. Ecranul, grosimea straturilor și culorile de dedesubt schimbă felul în care arată un filament imprimat. Folosește sugestiile pentru a restrânge lista de bobine, apoi verifică o mostră imprimată. Pentru culori prezise din propriile filamente măsurate, folosește [Colorare automată](auto-paint).

## Praguri de luminozitate în timp real

În cardul **Instrumente**, sub **Culorile imaginii**, deschide **Praguri de culoare** pentru a atribui luminozitatea imaginii la 2–64 de culori. Dacă imaginea are deja cel mult 8 culori, editorul pornește de la acele culori, de la cea mai închisă la cea mai deschisă. Imaginile încă nereduse pornesc de la negru, gri și alb.

Trage triunghiurile bicolore, mută triunghiul selectat cu tastele săgeți sau introdu limite de la 1 la 255. Un pixel aflat exact pe o limită intră în banda mai deschisă. Setează fiecare culoare din mostra ei sau din câmpul hex ori alege o paletă din **Palete salvate / de marcă** pentru a-i folosi culorile de la cea mai închisă la cea mai deschisă. Dacă mărești **Număr de culori**, culorile tale rămân, iar cele noi sunt amestecate între ele. Dacă îl micșorezi, culoarea cea mai deschisă rămâne, iar culorile de imediat sub ea sunt eliminate. Schimbarea numărului sau alegerea unei palete cu alt număr de culori distribuie din nou limitele uniform. Un număr tastat se aplică când apeși Enter sau părăsești câmpul; săgețile câmpului îl aplică imediat. **Distribuie pragurile uniform** resetează limitele, iar la fiecare deschidere a editorului ele pornesc distribuite uniform. Curba de deasupra triunghiurilor arată cât din imagine are fiecare luminozitate. Dă clic într-o adâncitură ca să muți acolo cel mai apropiat triunghi.

Previzualizarea redusă se actualizează cât timp muți un triunghi. **Arată originalul** compară cu sursa ajustată înainte de atribuirea benzilor. **Aplică pragurile** validează rezultatul la rezoluție completă, păstrează pixelii transparenți și parțial transparenți și creează un pas reversibil. Integrează ajustările live și le resetează glisoarele, așa cum face **Aplică** din panoul de ajustări. **Anulează** sau Esc renunță la schiță și oprește o aplicare în curs.

În continuare: [Eliminarea ditheringului și curățarea](dedithering-cleanup).
