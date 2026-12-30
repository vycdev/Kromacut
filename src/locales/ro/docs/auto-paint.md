---
title: Comenzi pentru colorarea automată
slug: auto-paint
order: 62
description: Datele filamentelor, detalii imprimabile, potrivire, limite de înălțime și încredere.
---

# Comenzi pentru colorarea automată

Colorarea automată prezice aspectul straturilor subțiri de filament suprapuse și alege înălțimi imprimabile pentru imaginea pregătită. Mai multe culori vizibile pot proveni din grosimi diferite ale aceluiași filament fizic. Douăzeci de culori ale imaginii nu necesită deci neapărat douăzeci de role.

Colorarea automată este prima filă din 3D, iar utilizatorii noi încep cu ea. Kromacut reține dacă ai folosit ultima dată **Colorare automată** sau **Manual**. Setează [dimensiunea fizică, înălțimile straturilor și lățimea efectivă a liniei](3d-mode#3d-print-settings), adaugă filamente pe care le poți încărca efectiv, așteaptă calculul, apoi **Generează modelul 3D**. Datele de intrare se recalculează automat; geometria afișată se actualizează doar la generare.

Cât timp nu ai încă filamente, alege **Răsfoiește profilurile comunității** pentru a descărca un [profil al comunității](#community-profiles) sau adaugă propriile role.

## Palete mari și anulare

Timpul de căutare depinde de numărul culorilor țintă distincte, nu doar de dimensiuni. De la 1.024 de culori țintă, potrivirea avansată afișează îndrumări și așteaptă **Pornește colorarea automată**. Pentru fotografii, încearcă mai întâi **2D → Redu culorile → Aplică** cu 16–32 de culori. Dezactivarea **Limitei totale de repetări** sau alegerea **Rapid** și **Compactă** reduce efortul de căutare; aceste opțiuni pot schimba rezultatul. Scurtătura setează toate cele trei opțiuni, apoi așteaptă pornirea. Culorile nu sunt reduse automat. Pragul este o avertizare bazată pe căutări Echilibrat cu repetări măsurate, nu o limită de timp; și paletele mai mici pot fi lente cu o căutare mai aprofundată sau mai multe filamente. Cu **Păstrează umbrele** la **Detalii**, opțiunea implicită pentru configurațiile noi, culorile asemănătoare sunt grupate pentru căutare, așa că aceasta pornește singură.

În timpul căutării filamentelor, **Anulează colorarea automată** oprește procesul din fundal. Căutarea rămâne oprită până alegi **Pornește colorarea automată** sau schimbi setările. Schimbarea setărilor sau trecerea la 2D anulează și ele lucrul activ. Progresul este aproximativ, nu o estimare de timp. Anularea nu creează un model nou; previzualizarea anterioară poate rămâne vizibilă. După calcul, alege **Generează modelul 3D**.

## Datele filamentelor

| Comandă | Ce introduci sau faci | Efect |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Adaugă filament** | Deschide [biblioteca de filamente](#filament-library) și bifează un filament sau creează unul nou. | Adaugă un material disponibil, nu un locaș fizic al imprimantei. |
| **Mostră de culoare / Hex** | Alege culoarea opacă a filamentului sau introdu codul hexazecimal. | Schimbă amestecurile și culoarea materialului exportat. Introdu culoarea rolei reale, nu culoarea rezultatului dorit. |
| **Nume** | Dă rolei o etichetă utilă. | O identifică. Un nume gol revine la o etichetă automată bazată pe culoare. |
| **HD** | Distanță de acoperire la iluminare frontală, 0,01–2 mm. | HD mai mic acoperă mai repede culorile inferioare. HD mai mare necesită mai multă grosime și transmite mai mult la aceeași grosime. |
| **Cip de stare** | Inspectează **Estimare** (pictograma cu baghetă magică pe telefoanele cu ecran îngust) sau eticheta de încredere calibrată; treci cursorul pentru valorile canalelor RGB. Dă clic pe el pentru a deschide meniul HD al rândului. | Descrie datele HD ale rândului, nu precizia întregii imagini. |
| **Folosește unul de-al meu…** | În meniul cipului de stare, compară planul cu un filament pe care îl ai. | Înlocuiește filamentul doar când accepți. Vezi [Folosește unul dintre filamentele tale](#use-one-of-your-own-filaments). |
| **Calibrează acest filament…** | În meniul cipului de stare, deschide **Calibrează** cu acest filament deja selectat. | Înregistrează date fizice doar pentru această rolă. |
| **Estimează HD din culoare** | În meniul cipului de stare, estimează HD din culoarea mostrei. | O presupunere inițială, nu o măsurătoare. |
| **Convertește din TD…** | În meniul cipului de stare, introdu Distanța de transmisie convențională pentru litofanie/retroiluminare și apasă **Convertește**. | Convertește aproximativ TD × 0,1, rotunjit la 0,01 mm și limitat la intervalul HD. Nu converti din nou o valoare HD. |
| **Elimină filamentul** | În meniul cipului de stare, elimină rândul. | Filamentul nu mai este disponibil. Profilurile salvate rămân neschimbate până la salvare. |
| **Calibrează** | Deschide Distanță de acoperire, Probă de paletă sau Matrice de stive. | Înregistrează date fizice folosind [Fluxuri de calibrare](calibration-workflows). |

Confirmarea unei valori HD, conversia TD sau folosirea **Estimează HD din culoare** șterge calibrarea HD stocată a acelui rând. Schimbarea culorii unui filament calibrat face calibrarea inactivă și folosește o estimare derivată din culoare. Revenirea la culoarea măsurată poate reactiva calibrarea păstrată, dacă nu a fost între timp ștearsă sau înlocuită. Schimbarea numelui nu este o măsurătoare. Numele, marca și culoarea se editează în [biblioteca de filamente](#filament-library); apasă pe numele filamentului.

Comportamentul măsurat al canalelor influențează atât culoarea prezisă, cât și grosimea tranziției. Dacă materialul sau procesul se schimbă, nu presupune că vechea previzualizare rămâne verificată.

## Biblioteca de filamente

Biblioteca arată fiecare filament o singură dată, pentru toate profilurile tale. Deschide-o cu **Adaugă filament**, din numele unui filament sau cu **Biblioteca de filamente…** din meniul **⋯**. Filamentele din profilurile salvate, importate și descărcate sunt adăugate automat. Cele dintr-un proiect deschis rămân în afară până când le apeși numele sau le salvezi într-un profil. Același nume, aceeași marcă și aceeași culoare înseamnă același filament.

- **Bifează** un filament ca să îl folosești în profilul curent.
- **Numele, marca și culoarea** aparțin filamentului. O modificare se aplică fiecărui profil salvat care îl folosește. O culoare nouă dezactivează măsurătorile făcute pentru cea veche.
- **HD inițial** este copiat când adaugi filamentul într-un profil. Apoi HD și calibrarea aparțin profilului: calibrarea într-un profil nu schimbă niciodată altul.
- **Importă…** adaugă filamentele dintr-un profil sau dintr-o listă de role HueForge fără să creeze un profil. **Exportă** salvează toată biblioteca într-un fișier `.kfil`.
- **Șterge** este disponibil când niciun profil nu mai folosește filamentul.

### Setări de slicer

Un filament poate avea setări opționale de slicer, scrise în 3MF pentru acel filament. Cu **Implicit** nu se scrie nimic.

- **Profil din slicer** numește un profil de filament pe care slicerul tău îl are deja. Fișierul 3MF se deschide cu acel profil și toate setările lui, deci este cel mai aproape de configurația ta obișnuită. Scrie numele exact așa cum apare în slicer.
- **Setează aici** scrie doar valorile introduse. O temperatură goală pentru primul strat urmează celelalte straturi, iar **Pat** se aplică tuturor tipurilor de placă.

Dacă slicerul nu are profilul numit, folosește valorile lui generice. La o imprimantă cu mai multe capete, fiecare cap primește setările filamentului cu care începe. Cu **Schimbări de filament** pe **Manual**, toată imprimarea folosește setările primului filament. Bambu Studio citește setările de filament doar împreună cu un [profil de imprimare](3d-mode#print-profiles) care îți numește imprimanta sau cu schimbări pe **Manual**. Printurile de calibrare nu conțin aceste setări. Verifică întotdeauna temperaturile în slicer înainte de imprimare. Filamentele care au aceeași culoare și același locaș au nevoie de aceleași setări, altfel nu se scrie niciuna.

## Folosește unul dintre filamentele tale

Ca să imprimi cu un filament pe care îl ai în locul unuia din listă, deschide meniul cipului său de stare și alege **Folosește unul de-al meu…**. După ce deschizi un proiect, o notă deasupra listei numără filamentele lui care nu sunt în biblioteca ta. **Folosește unul de-al meu…** începe de acolo cu primul.

- Cele mai apropiate filamente din biblioteca ta apar primele, după culoare și distanța de acoperire. **Apropiat** înseamnă o culoare asemănătoare și cel mult dublul sau jumătatea HD. O notă spune când niciunul nu este apropiat. **În uz** marchează un filament aflat deja în listă; dacă îl alegi, rămâne un filament mai puțin.
- Colorarea automată planifică straturi noi pentru filamentul ales. **Acum** și **Cu …** arată imaginea imprimată de fiecare plan, prezisă la fel ca modelul 3D, cu diferența medie de culoare față de imagine (ΔE, mai mic este mai bine), înălțimea și schimbările.
- Un filament necalibrat este marcat ca mai puțin sigur. [Calibrează-l](calibration-workflows) înainte să te bazezi pe imagine.
- Nimic nu se schimbă până nu apeși **Folosește …**. Filamentul ia atunci locul celui vechi, inclusiv ca strat de bază sau umplutură. Un profil salvat rămâne neschimbat până îl salvezi. **Anulează acțiunea** readuce vechiul filament și planul lui, până când modifici din nou lista.

Funcționează doar cu colorarea automată, pentru că modul Manual imprimă culorile imaginii și nu are listă de filamente. Pentru o imagine cu foarte multe culori, apasă **Pornește colorarea automată** ca să pornești planificarea.

## Profiluri de filamente

Încărcarea unui profil salvat înlocuiește setul de filamente de lucru. **Modificări nesalvate** înseamnă că setul curent diferă de profilul selectat. **Salvează** se află lângă meniul de profiluri; butonul **⋯** conține celelalte acțiuni.

| Acțiune | Rezultat |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Salvează**                                 | Suprascrie profilul selectat cu setul curent. Dezactivat dacă nu există modificări. Fără profil selectat, cere un nume și salvează unul nou. |
| **Salvează ca profil nou** | Introdu un nume nevid pentru a salva setul curent ca profil separat. |
| **Redenumește profilul**          | Schimbă eticheta fără a schimba filamentele. Indisponibil fără profil selectat. |
| **Importă profil → Din fișier…** | Citește `.kfil` nativ, `.kapp` vechi, JSON sau CSV/TSV de role HueForge acceptat. |
| **Importă profil → Profiluri ale comunității…** | Descarcă un profil distribuit de alți utilizatori. Consultă [Profiluri ale comunității](#community-profiles). |
| **Exportă ca fișier .kfil**                     | Exportă setul curent. Desktop deschide Salvează ca; browserul folosește fluxul său de descărcare. Anularea nu schimbă calibrarea. |
| **Șterge profilul**          | Elimină profilul salvat. Exportă mai întâi o copie de siguranță dacă este necesar. |

Dacă doar elimini filamente din profilul selectat, colorarea automată păstrează măsurătorile compatibile din matrice pentru rețetele care folosesc filamentele rămase atât pentru bază, cât și pentru straturi. Alte modificări nesalvate dezactivează datele de aspect ale profilului. Probele de paletă necesită profilul nemodificat. Exportarea editărilor creează un profil denumit separat, fără date de aspect incompatibile din vechiul set. Calibrarea HD activă pentru fiecare filament este separată de datele matricelor și probelor la nivel de profil. Consultă [compatibilitatea profilurilor și gestionarea importului](settings-and-controls#filament-profile-files).

### Profiluri ale comunității

**Importă profil → Profiluri ale comunității…** afișează profilurile de filament distribuite prin depozitul GitHub al Kromacut. **Descarcă** salvează unul ca profil propriu și îl selectează; apoi funcționează offline și poate fi editat ca orice alt profil. Fiecare intrare arată imprimanta, duza, înălțimile straturilor, fundalul și iluminarea cu care a fost măsurată.

Fostele șabloane încorporate se află tot acolo. **Snapmaker U1 · SnapSpeed PLA** include patru matrice măsurate pe un U1 cu PLA alb, negru, galben și roșu, cu straturi de 0,08 mm și primul strat de 0,2 mm; setează aceleași înălțimi de strat pentru a le folosi. **Bambu Lab PLA Basic (estimated)** folosește culori publicate și valori HD estimate: elimină culorile pe care nu le ai și calibrează-ți rolele.

Consultă [Profiluri și palete ale comunității](community-profiles) pentru semnificația detaliilor și pentru când să-ți faci propria calibrare.

## Potrivirea standard

Cu **Potrivire îmbunătățită a culorilor dezactivată**, Kromacut sortează filamentele de la întunecat la luminos după luminanță și calculează tranzițiile. Nu urmează ordinea adăugării rândurilor. Maparea imaginii la înălțime folosește tot luminanța: normalizează luminozitatea între cei mai întunecați și cei mai luminoși pixeli netransparenți, plasează acel interval între suprafața fundației și vârful stivei, apoi aliniază la straturi imprimabile. Cu un **Strat de bază**, cei mai întunecați pixeli ajung pe cea mai întunecată suprafață prezisă, nu pe baza neacoperită, care poate fi mai deschisă. Două nuanțe diferite cu aceeași luminozitate pot deci primi aceeași înălțime, indiferent de nuanță. Repetările și comenzile optimizatorului sunt inactive.

Folosește această variantă simplă de referință pentru relief bazat pe luminozitate. Potrivirea îmbunătățită ține cont de culoarea imaginii când alege atât secvența materialelor, cât și atribuirile de culori imprimabile, deci este modul potrivit când contează distincțiile de nuanță.

## Înălțimea maximă

Golește **Înălțime maximă** sau apasă **Auto** pentru înălțimea calculată a stivei, aliniată la straturi. Câmpul acceptă 0,5–20 mm. Limita este un plafon, nu o țintă, deci rezultatul poate fi mai scurt.

O limită între două granițe valide de strat se rotunjește în jos. Dacă tranzițiile normale sunt prea înalte, Kromacut le comprimă și afișează înălțimea automată pentru comparație.

![Stivele cu înălțime automată și limitată păstrează fundația opacă, în timp ce tranzițiile superioare devin mai scurte.](15_transition_height.svg)

_Schemă. Benzile colorate identifică secvențele materialelor, nu aspectul amestecat prezis._

Fără un **Strat de bază**, fundația trebuie să atingă în continuare aproximativ 95% opacitate în fiecare canal RGB modelat. O limită insuficientă respinge stiva, nu tratează un suport translucid drept opac. Mărește limita sau folosește un filament potrivit pentru fundație, cu HD mai mic. Cu o bază, prima culoare poate rămâne subțire și poate lăsa baza să se vadă prin ea, iar Înălțimea maximă include baza.

Comprimarea poate elimina culori intermediare utile. Nu este o scalare uniformă a unei imagini altfel identice. În **Colorare plană**, suportul transparent este geometrie suplimentară, iar aranjamentul primului strat diferă de relief. Verifică dimensiunile complete din **Model** și grosimea din slicer; Înălțimea maximă nu reprezintă grosimea plăcii inclusiv suportul.

## Detalii imprimabile

Setează [**Lățimea liniei** în **Setări de imprimare 3D**](3d-mode#effective-line-width) la lățimea de extrudare dorită în slicer, nu la diametrul duzei sau dimensiunea pixelului. Previzualizarea avertismentelor de lățime și curățarea opțională a punctelor izolate din colorarea automată folosesc aceeași setare; comenzile lor rămân aici.

Imaginează-ți o **dungă violet de doi pixeli** pe fundal albastru. La **0,10 mm/pixel**, dunga are **0,20 mm lățime**. Dacă linia de extrudare planificată are **0,40 mm lățime**, dunga este mai îngustă decât linia. Kromacut o poate marca **la risc**, dar păstrează dunga chiar cu curățarea activă. O regiune vizibilă îngustă poate face parte dintr-un strat de material mult mai lat de dedesubt, iar traseele slicerului pot păstra detalii semnalate de această verificare exclusiv a imaginii.

![O dungă violet de doi pixeli este mai îngustă decât lățimea de extrudare planificată. Chihlimbariul este avertisment de lățime, nu culoare de filament. Curățarea punctelor izolate păstrează dunga și înlocuiește doar un punct roz minuscul închis cu albastru.](13_printable_detail.svg)

_Este o estimare de lățime, nu un traseu exact de slicer. Barele colorate compară lățimile; pătratele arată imaginea exemplului._

**Omite punctele de culoare izolate** oferă două variante:

- **Oprit:** păstrează toți pixelii sursă la intrarea colorării automate, inclusiv fiecare regiune evidențiată.
- **Pornit:** înainte de potrivire și generare, înlocuiește numai culorile folosite exclusiv în puncte minuscule, compacte și închise cu culoarea mai lată din jur. Întreaga întindere a punctului trebuie să fie mai mică decât lățimea efectivă a liniei și trebuie să aibă o singură culoare înconjurătoare neambiguă, cu o regiune mai lată. Dacă acea culoare sursă este folosită și într-o linie sau regiune mai mare oriunde în imagine, este păstrată peste tot.

Liniile subțiri, conexiunile diagonale, ramurile atașate unor regiuni mai late, detaliile de la marginea imaginii și punctele lângă transparență sau mai multe culori sunt păstrate. Curățarea nu transformă niciodată un pixel într-o gaură și nu editează imaginea 2D originală. Este intenționat prudentă și poate lăsa puncte nedorite; folosește [curățarea 2D](dedithering-cleanup) pentru editare mai amplă.

Folosește **Previzualizare** pentru a inspecta:

- **La risc:** chihlimbariul marchează regiuni înguste de culoare sursă lângă culori mai late; rozul marchează regiuni înguste fără vecin mai lat. Ceilalți pixeli sunt estompați. Sunt avertismente, nu predicții că detaliul nu se poate imprima.
- **Rezultat:** pixelii primiți de colorarea automată după curățarea opțională. Nu este o previzualizare de slicer sau o garanție a imprimabilității.
- **Prea subțiri / eligibili / omiși:** partea din imagine care rămâne peste tot mai îngustă decât lățimea liniei, pixelii care respectă regulile punctelor izolate și numărul efectiv înlocuit. **Pixeli semnalați păstrați** numără explicit avertismentele care nu schimbă imaginea.

Când sunt omise culori de puncte eligibile, colorarea automată folosește imaginea curățată pentru a număra culorile țintă și a planifica stiva. Eliminarea unei culori țintă întregi poate schimba alegerile de potrivire în alte părți, deci inspectează rezultatul regenerat. Un procent nenul de avertismente cu **0 pixeli omiși** înseamnă că curățarea a păstrat toate detaliile sursă.

După schimbarea comutatorului, lasă colorarea automată să termine calculul și apasă din nou **Generează modelul 3D**. Analiza măsoară regiuni conectate de culoare sursă, nu straturi fizice de material, pereți, umplere sau extrudare cu lățime variabilă. Verifică întotdeauna traseele feliate. Dacă detaliile se pierd într-adevăr acolo, mărește dimensiunea XY a modelului, lățește-le în 2D sau alege o lățime de extrudare mai fină, acceptată de imprimantă și slicer.

## Potrivire îmbunătățită a culorilor

Potrivirea îmbunătățită caută secvențe de materiale pentru paleta 2D curentă. Poate omite filamente care nu adaugă acoperire utilă. Opt role disponibile nu trebuie să producă opt secvențe. În configurațiile noi este activată. Setările și proiectele salvate anterior își păstrează alegerea.

Optimizatorul nu reduce din nou paleta pregătită pe ascuns. Mai multe culori sursă necesită mai multă muncă. Pregătește imaginea în [Reducerea culorilor](reducing-colors), apoi evaluează aspectul realizabil în 3D.

Dezactivarea potrivirii îmbunătățite dezactivează și **Detalii**. Calculele noi le anulează pe cele vechi; progresul este aproximativ. Un calcul eșuat nu poate reveni la o stivă manuală fără legătură. Un model mai vechi poate rămâne vizibil până când generezi un rezultat nou valid.

### Limita totală de repetări

Alege **Oprit** sau până la **2, 4, 6, 8 ori 12 apariții suplimentare** pentru întreaga stivă. Nu este nici o limită per filament, nici un număr exact de schimbări. Negru → galben → negru folosește o apariție suplimentară a negrului. Revenirea la un material peste un substrat nou creează încă o cale posibilă de amestec.

![Un buget comun de repetări și atribuiri distincte ale țintelor, comparate cu unirea culorilor abandonate.](14_repeats_separation.svg)

_Secvențe și atribuiri conceptuale, nu predicții de materiale._

Mai multe repetări permit o căutare mai largă și, posibil, mai multe schimbări de material în timpul imprimării. Bugetul este un plafon. Secvențele inutile pot fi omise.

### Detalii

**Detalii** stabilește ce se întâmplă când mai multe culori ale imaginii s-ar tipări la fel.

| Opțiune | Ce face |
| --- | --- |
| **Păstrează umbrele** | Opțiunea implicită pentru configurațiile noi. Menține distincte culorile imaginii care se ating, astfel încât fețele și cerul își păstrează forma. Unele culori se potrivesc puțin mai slab. |
| **Cele mai apropiate culori** | Dă fiecărei culori a imaginii cea mai apropiată culoare imprimabilă. Nuanțele asemănătoare se pot tipări ca o singură zonă uniformă. |
| **Dithering** | La fel ca **Cele mai apropiate culori**, plus blocuri mici la înălțimi vecine. Vezi [Dithering de înălțime](#height-dithering). |
| **Separarea culorilor** | Dă fiecărei culori a imaginii o culoare imprimabilă proprie, într-o limită de eroare. Potrivită pentru logouri și litere. |

Filamentele și numărul de straturi limitează în continuare câte nuanțe se pot tipări. Cu două filamente, **Păstrează umbrele** tipărește de obicei întâi pe cel mai închis. Când o culoare exactă contează mai mult decât umbrele, compară cu **Cele mai apropiate culori**.

### Păstrează separarea culorilor

Potrivirea obișnuită poate mapa culori diferite ale imaginii la același rezultat. Alege **Separarea culorilor** la **Detalii** când contează aceste distincții, de exemplu pentru litere față de fundal sau tonuri vecine ale feței.

**Limita potrivirii unice (ΔE)** este diferența maximă strictă de culoare pentru ca o culoare a imaginii să aibă un rezultat imprimabil distinct. Interval: 1–100; implicit: 6. Valorile mai mici cer potriviri mai apropiate și sunt mai greu de satisfăcut. Valorile mai mari permit mai multă eroare, nu filamente fizice mai bune.

**Cere o potrivire unică pentru fiecare culoare** este activat implicit. Atribuirile incomplete eșuează. Dezactivează-l pentru o **paletă parțială**: culorile fără potrivire își pierd rezultatele distincte și se unesc cu mapările rămase. Imaginea rămâne umplută, dar pierde distincții. Dacă nicio culoare nu este eligibilă, chiar și modul parțial eșuează, deoarece nu rămâne nimic cu care să se unească.

După un calcul, un rând sub aceste setări arată câte culori au fost păstrate și cel mai mare ΔE păstrat. **Detalii** deschide detalierea completă în vizualizarea **Rezultate**.

Optimizatorul maximizează mai întâi culorile păstrate și acoperirea imaginii sursă. Apoi preferă mai puține apariții repetate, mai puține secvențe de material și mai puține straturi fizice, înaintea unei erori mai mici în limite. Bugetele de repetare sunt explorate progresiv, iar căutarea se poate opri când fiecare culoare este păstrată. O verificare finală de eliminare scoate secvențele individuale care nu îmbunătățesc aceste priorități.

La eșecul modului strict, ia în considerare mai puține culori 2D, mai multă înălțime sau repetări, alt filament potrivit, o limită ΔE mai mare ori unirea parțială. Alege compromisul pe care îl dorești cu adevărat, nu mări o limită doar ca să închizi eroarea.

**Detalii** permite o singură opțiune odată, deci separarea culorilor nu se combină cu **Păstrează umbrele** sau cu **Dithering**.

## Dithering de înălțime

Ditheringul de înălțime poate distribui eroarea de rotunjire între blocuri mici la înălțimi imprimabile vecine când intrarea conține înălțimi între limitele de strat disponibile. Aceste diferențe de înălțime pot sugera tonuri intermediare de la distanță. Necesită potrivire îmbunătățită și acționează asupra hărții de înălțime exportate, nu asupra imaginii sursă 2D. Pentru a-l folosi, alege **Dithering** la **Detalii**.

![Mecanismul ditheringului de înălțime când există înălțimi fracționare: aliniere directă comparată cu distribuirea erorii de rotunjire între înălțimi imprimabile vecine.](16_height_dithering.svg)

_Mecanism schematic, nu un rezultat înainte/după garantat. Înălțimi superioare diferite nu înseamnă culori suplimentare de role._

Cu ditheringul activat, colorarea automată caută o înălțime intermediară între stratul ales și un strat imprimabil vecin atunci când amestecul lor îmbunătățește potrivirea estimată. Potrivirile exacte de culoare și cele ale țintelor calibrate păstrează înălțimea aleasă; regiunile fără un amestec vecin util rămân neschimbate. Reconstruiește modelul după modificarea setării, apoi compară previzualizarea și rezultatul din slicer. Dezactivarea ditheringului restabilește potrivirea discretă obișnuită.

Dimensiunea punctelor urmează **Lățimea liniei** din **Setări de imprimare 3D** în raport cu **Dimensiunea pixelului**, rotunjită la un bloc de pixeli întregi. Este o aproximație, nu o garanție exactă a lățimii minime. Regiunile de margine evită același tratament de dithering pentru a reduce artefactele de contur. Verifică în slicer insulele minuscule și deplasările suplimentare.

Unde există eroare de înălțime fracționară, redistribuirea poate ajuta tonurile întinse, dar poate face grafica mică zgomotoasă sau geometria mai complexă. Nu poate adăuga o gamă cromatică lipsă ori valida o calibrare neacoperită de date. Când creează multe regiuni mici, combinarea cu colorarea plană poate fi deosebit de costisitoare, deoarece acele regiuni împart fiecare strat cu amprentă completă.

## Setările optimizatorului

![Prioritate uniformă, centrală și de margine pe aceeași imagine, cu detalierea crescândă a tranzițiilor reprezentată prin mai multe înălțimi potențiale.](18_optimizer_choices.svg)

_Ponderi și alegeri schematice, nu culori măsurate sau numere exacte de straturi. Regiunile estompate primesc prioritate mai mică; nu sunt eliminate din imagine._

| Comandă | Opțiuni și efect |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Algoritm** | **Rapid:** căutare mai restrânsă și mai rapidă. **Echilibrat:** opțiunea implicită generală. **Minuțios:** rafinare mai profundă cu porniri multiple. **Profund:** căutare mai largă și mai costisitoare. **Ordine de bază exactă:** enumeră ordinele aplicabile fără repetări. |
| **Prioritatea regiunilor** | **Uniformă:** pondere egală a pixelilor. **Accent pe centru:** favorizează culorile din apropierea centrului. **Accent pe margini:** favorizează culorile de lângă marginile imaginii. Schimbă prioritățile potrivirii, nu decupajul sau extrudarea. |
| **Zonă importantă** | **Marchează în 2D** deschide instrumentul cu care marchezi ce trebuie să se potrivească cel mai bine. Glisorul stabilește cât contează marcajele, implicit 50%. Vezi [Zonă importantă](#important-area). |
| **Detalierea tranzițiilor** | **Compact (80%)**, **Detaliat (90%, implicit)**, **Maxim (95%)** stabilesc punctele finale de opacitate ale tranziției. Valorile mai mari permit tranziții mai înalte și mai multe culori intermediare imprimabile, în limitele convergenței timpurii și ale înălțimii maxime. |
| **Sămânță aleatorie (opțional)** | **Automat** folosește o sămânță stabilă derivată din intrări. Introdu un întreg pentru a compara o altă căutare deterministă; golește pentru revenire la automat. Nu este un glisor de calitate. |

Detalierea tranzițiilor afectează tranzițiile materialelor superioare, nu cerința fundației opace. Nu mărește rezoluția imaginii și nu îngustează lățimea liniei. Culorile de tranziție suplimentare pot să nu ajute imaginea curentă.

Pentru aceeași sămânță, nivelurile euristice mai înalte păstrează cel mai bun rezultat al nivelului inferior, cu excepția opțiunii **Păstrează umbrele**. Rămâne tot o optimizare a predicțiilor. Ordinea de bază exactă verifică 109.600 de ordine nevide cu opt filamente și 986.409 cu nouă. Repetările folosesc o rafinare separată, nu o demonstrație exhaustivă pentru fiecare stivă repetată.

## Zonă importantă

Marchează o față sau un text [în 2D](loading-images#mark-the-important-area), iar colorarea automată favorizează culorile de acolo. Pixelii marcați împart procentul de pe glisor, iar întreaga imagine împarte restul, așa că un marcaj mic contează cât unul mare. Cu mai multe filamente, marcajele obțin mai mult; cu doar două, rareori schimbă ceva.

Cu **Potrivire îmbunătățită a culorilor** activată, colorarea automată planifică o dată fără marcaje și o dată cu ele. Folosește al doilea plan doar dacă zona marcată se apropie mai mult. **Rezultate** arată ambele valori pentru zona marcată și pentru restul imaginii, ca să vezi cât pierde restul. Marcajele contează pe culoare: un perete de aceeași culoare cu o față se schimbă odată cu ea. Cu **Păstrează umbrele**, marcajele întăresc și umbrele de acolo, așa că o față marcată iese mai puțin plată.

- Modelele obișnuite și **Colorare plană** au nevoie de **Potrivire îmbunătățită a culorilor**. Fără ea, luminozitatea stabilește straturile, iar marcajele nu schimbă nimic.
- **Stive pe regiune** și **Mod cu mai multe capete** folosesc marcajele cu sau fără ea. Acolo se compară modelele finalizate, așa că **Rezultate** arată zona marcată după ce construiești modelul.

## Vizualizarea rezultatelor

După ce colorarea automată termină calculul, panoul din dreapta afișează un comutator **Model 3D** / **Rezultate**. **Rezultate** se deschide prima dată când apar rezultatele, iar fiecare **Generează modelul 3D** revine la **Model 3D**. Recalcularea păstrează vizualizarea aleasă. Pe telefoane, **Rezultate** ocupă tot ecranul și se deschid doar când le alegi. Încep cu imaginea ta și imprimarea prezisă; trage de separator ca să le compari.

| Secțiune | Ce afișează |
| -------- | ----------- |
| **Rezumat** | Cât de bine se potrivesc culorile și dacă sunt calibrate, plus ΔE mediu, certitudinea și înălțimea stivei. |
| **Zonă importantă** | Apare când marcajele pot schimba modelul: ΔE mediu în zona marcată și în restul imaginii, fără marcaje și cu ele. |
| **Pasul următor** | Ce urmează: imprimă o probă de paletă pentru cele mai mari culori simulate, finalizează o probă de validare sau încearcă alt filament. **Sugerează următorul filament** se află tot aici. |
| **Culori** | Fiecare culoare a imaginii lângă culoarea de imprimare prezisă, ΔE-ul ei, sursa predicției și ponderea ei în imagine. Cea mai slabă culoare este marcată. Sortează lista după **Suprafața cea mai mare** sau **Cea mai slabă potrivire**. |
| **Tipic** / **Percentila 95** / **Cel mai slab** | **Tipic** este mediana ΔE după suprafața imaginii. Cel mult 5% din suprafața imaginii cu predicție iese mai rău decât **Percentila 95**. **Cel mai slab** este cea mai slabă culoare individuală. |
| **Zone de tranziție** și **Detalii** | Restrânse implicit, dar bara colorată a stivei de filamente rămâne mereu vizibilă. Detalii conține detalierea separării culorilor, factorii Încrederii rezultatului, modelul de aspect și statisticile optimizatorului descrise mai jos. |

Apasă pe o culoare din lista **Culori** ca să vezi unde se află în imagine.

ΔE compară o culoare țintă cu predicția Kromacut pentru ea. Un ΔE mic înseamnă doar că predicția este apropiată; o predicție simulată poate totuși să difere de imprimarea reală. Cu **Potrivire îmbunătățită a culorilor** dezactivată, un model standard stabilește înălțimile după luminanță, nu după aceste potriviri, așa că raportul arată că culorile listate sunt doar cele mai apropiate potriviri imprimabile. Cu **Mod cu mai multe capete** sau **Stive pe regiune**, imprimarea poate folosi alte stive decât secvența comună, așa că raportul marchează culorile listate și ΔE ca estimări.

Când o setare se schimbă după generarea modelului și acesta nu mai corespunde, fila **Model 3D** afișează un punct, iar vizualizarea 3D afișează o mică etichetă **Învechit**. Modelul vechi rămâne vizibil și îl poți în continuare roti, mări și exporta. Apasă **Regenerează** în etichetă sau **Generează modelul 3D** când vrei ca modelul să corespundă rezultatelor.

**Copiază**, de lângă titlul **Culori**, pune lista în clipboard ca tabel, gata de lipit într-o foaie de calcul.

## Compararea rezultatelor

Apasă **Păstrează-l** la un model generat ca să-l pui deoparte. Schimbă orice setări, generează din nou și deschide **Compară** ca să le vezi alăturat: imaginea pe care o imprimă fiecare, ΔE mediu, înălțimea, schimbările de filament și filamentele, plus o listă cu setările diferite. Verdele marchează valoarea mai bună. Imaginea și ΔE folosesc culorile pe care modelul le imprimă cu adevărat, deci pot diferi de cele mai apropiate potriviri din **Rezultate**.

**Folosește-l** readuce toate setările rezultatului păstrat, inclusiv filamentele și sămânța, și îl generează din nou. **Anulează**, lângă model, revine la setările de dinainte. Nu modifică [zona importantă](#important-area) din imagine. Dacă între timp s-a schimbat aceasta, calibrarea sau versiunea Kromacut, planul poate fi diferit, iar o notă îți spune asta.

Poți păstra până la patru modele de colorare automată; imaginile mici de deasupra cardurilor aleg pe care îl compari. După o editare a imaginii 2D, rezultatele păstrate rămân, dar sunt marcate ca fiind create din altă versiune. Ele se salvează în [fișierele de proiect](loading-images#save-and-open-projects). Încărcarea altei imagini le șterge, la fel și reîncărcarea paginii fără un proiect salvat.

## Zonele de tranziție și încrederea

Acești indicatori se află în vizualizarea rezultatelor: zonele la **Zone de tranziție**, restul la **Detalii**.

| Indicator | Interpretare |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zone de tranziție** | Secvențe fizice de material cu început, sfârșit și grosime. Etichetele de comprimare indică grosime sub cea ideală. |
| **Înălțime totală / straturi fizice** | Dimensiunile calculate ale stivei, nu numărul culorilor imaginii sau al rolelor. |
| **Starea separării culorilor** | Culori păstrate și unite, capacitate imprimabilă, cel mai mare ΔE păstrat și repetări. Țintele unite nu sunt potriviri reușite peste limită. |
| **Model de aspect** | Dacă predicția este susținută de simulare, comportament ajustat, comparații locale sau date din matricea de stive. Un număr de măsurători nu înseamnă că fiecare rezultat a fost măsurat. |
| **Încrederea predicției: medie / minimă** | Puterea datelor pentru culorile efectiv mapate. Media ponderată poate ascunde o regiune slabă dezvăluită de valoarea minimă. Numerele disting măsurători, interpolare, predicții ajustate și simulare. |
| **Încrederea rezultatului** | Indicatori combinați de calibrare HD, acoperire și comprimare. Nu este un procent măsurat al preciziei și nu este identic cu încrederea predicției. |
| **Calibrare / Acoperire / Comprimare** | Calitatea datelor HD, acoperirea culorilor sursă de filamente și impactul limitei de înălțime. Scorurile mari nu certifică imprimarea. |
| **Scor de calitate** | Comparație a optimizatorului, nu măsurătoare. La separare incompletă nestrictă, eticheta devine **Paletă parțială**. |
| **Iterații / Rezultat din cache** | Volumul căutării și reutilizarea rezultatului. Mai multe iterații nu dovedesc culori mai bune. |
| **Optim exact / Cel mai bun găsit** | Comparație exhaustivă aplicabilă fără repetări, față de rafinare euristică sau cu stive repetate. Niciuna nu dovedește precizia fizică. |
| **Nicio secvență eliminabilă** | Nicio eliminare a unei singure secvențe nu păstrează prioritățile selectate. O altă rearanjare cu mai multe secvențe ar putea fi totuși mai bună. |

Datele sunt mai puțin convingătoare departe de măsurători, când observațiile apropiate nu concordă sau când predicțiile pentru datele de validare ratează culorile măsurate. Potrivirea obișnuită poate include un cost limitat de incertitudine. Separarea folosește în continuare ΔE brut pentru eligibilitate, deci incertitudinea nu poate valida o culoare din afara limitei.

După schimbarea procesului sau a înălțimii stratului, inspectează acest rezumat al datelor. Un scor general de calibrare ridicat nu înseamnă că fiecare rețetă nouă este susținută. Consultă [Fluxuri de calibrare](calibration-workflows).

## Sugerează următorul filament

**Sugerează următorul filament** se află în secțiunea **Pasul următor** din vizualizarea rezultatelor. Caută o culoare ipotetică ce ar putea îmbunătăți acoperirea acestei imagini. Nu este o listă de produse sau o rolă deja încărcată în imprimantă.

| Câmp sau acțiune | Semnificație |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Mostră hexazecimală** | Culoarea opacă sugerată pentru filament. |
| **ΔE estimat +…%** | Reducerea estimată a erorii medii a imaginii, ținând cont de amestecuri, dacă este adăugat. Mai mare este mai bine; nu reprezintă încredere. |
| **HD** | Estimare inițială preluată de la cel mai apropiat filament existent după distanța perceptuală de culoare. Nu este măsurată pentru un produs. |
| **Acoperă** | Procentul pixelilor imaginii cu eroare estimată îmbunătățită. |
| **Izolare** | Distincția față de filamentele curente pe o scară de la 0 la 1. Mai mare indică un gol de acoperire mai separat. |
| **Adaugă la filamente** | Adaugă un rând de lucru numit `Kromacut-Suggestion-…` și recalculează cu el. |

Găsește o rolă reală dacă sugestia este utilă, apoi introdu culoarea și calibrarea sa reale. Nu imprima presupunând că rândul ipotetic este deja disponibil. Sugestiile se resetează când se schimbă culorile imaginii sau setul de filamente. Un rezultat fără candidat arată că setul curent acoperă deja bine imaginea în cadrul acestui test aproximativ.

## Stive pe regiune

Activează **Stive pe regiune** ca fiecare culoare din imagine să primească propria stivă de filamente. În mod normal, fiecare culoare tipărește primele straturi ale unei singure secvențe comune de filamente, așa că o culoare care are nevoie de o stivă neobișnuită obligă toate culorile de deasupra să tipărească și acele straturi. Cu această opțiune, fiecare culoare pornește de la fundația comună și continuă cu propria stivă scurtă, din orice filamente încărcate. O culoare se schimbă doar când propria stivă este estimată să arate la fel sau mai bine. Adesea este doar partea de sus vizibilă a vechii stive, pentru că, la câteva straturi adâncime, straturile de dedesubt nu mai schimbă culoarea.

- Mai multe filamente împart același strat tipărit, deci este nevoie de o imprimantă multimaterial (AMS, CFS sau schimbător de scule). Exportă ca 3MF și atribuie fiecare obiect de filament în slicer.
- **Număr maxim de filamente pe strat** (2–16, implicit 4) limitează câte filamente poate conține un strat. În colorarea plană toate culorile se termină pe același strat de față, așa că limita nu coboară niciodată sub ce are deja nevoie colorarea plană obișnuită.
- Tipăririle în relief au nevoie de mai multe schimbări de sculă decât secvența comună. Plăcile colorării plane sunt de obicei mai subțiri, cu aproximativ același număr de schimbări de sculă.
- Dithering-ul de înălțime nu se aplică, iar stivele pe regiune nu pot fi combinate cu modul cu mai multe capete. Cu păstrarea separării culorilor activă, culorile pe care le ține separate rămân separate și pe propriile stive, în limita setată. Sunt planificate cel mult 128 de culori din imagine, mai puține pentru imaginile foarte mari; peste această limită modelul folosește secvența comună, așa că reduce mai întâi paletele mari în 2D. **Păstrează umbrele** influențează doar secvența comună; stiva proprie a unei regiuni caută cea mai apropiată culoare.

## Strat de bază

**Strat de bază** adaugă un prim strat dintr-un filament din profilul tău sub tot modelul, de exemplu un spate negru sau alb uniform. Baza are grosimea unui prim strat, la înălțimea **Primul strat** cu care este construit modelul; la colorarea plană cu fața în jos, este rotunjită în sus la straturi obișnuite întregi. Colorarea automată își planifică propriile culori deasupra ei: prima culoare nu mai trebuie să fie o fundație opacă, așa că baza se poate vedea prin straturile subțiri, iar culorile prezise țin cont de asta. **Niciuna** nu adaugă bază, ca înainte. Dacă ștergi filamentul bazei din profil, alegerea revine la Niciuna.

- Alegerea filamentului cu care colorarea automată ar începe oricum nu schimbă nimic, pentru că acel filament este deja fundația.
- Baza funcționează cu fiecare metodă de imprimare a colorării automate. Cu secvența comună de schimbări, imprimarea începe cu filamentul bazei. La colorarea plană cu fața în sus este stratul de jos, iar la colorarea plană cu fața în jos este spatele plăcii, imprimat ultimul. Stivele pe regiune și modul cu mai multe capete o păstrează ca prim strat al fiecărei culori.
- Filamentul ascuns nu înlocuiește niciodată baza. Imprimă doar straturile ascunse de deasupra ei.
- **Înălțime maximă** include baza.

Schimbarea bazei rulează din nou colorarea automată, așa că rezultatele se actualizează și modelul este marcat ca învechit. Instrucțiunile de imprimare adaugă o casetă **Strat de bază** care numește filamentul bazei.

## Filament pentru materialul ascuns

În interiorul unui print, straturile de deasupra pot ascunde complet materialul. **Material ascuns** printează acel material cu alt filament din profilul tău, de exemplu unul ieftin sau din care ai mult. Kromacut consideră materialul ascuns doar dacă acel filament nu mută nicio culoare prezisă cu mai mult de ΔE 1, așa că o fundație subțire închisă peste un filament ascuns deschis rămâne neschimbată. **Auto** păstrează fundația și fondul ca înainte, la fel ca alegerea filamentului de fundație.

- În colorarea plană și cu stive pe regiune, filamentul ascuns printează straturile de jos ascunse ale fiecărei culori și fondul de sub coloanele mai scurte. Este încă un obiect de filament, numit Filler, cu excepția cazului în care același filament printează și straturi vizibile.
- Cu secvența comună de schimbări se pot schimba doar straturile ascunse sub toate culorile, așa că de obicei nu e nimic ascuns. Când este, printul începe cu filamentul ascuns, după stratul de bază dacă este setat unul, și trece apoi la fundație.
- În modul cu mai multe capete, filamentul ascuns merge pe un cap liber. Fără cap liber, merge pe un cap al cărui filament nu mai e necesar acelor straturi, iar programul capetelor adaugă un punct de schimbare după acele straturi. Dacă nu rămâne niciun cap liber, acele straturi își păstrează propriul filament, iar rândul de sub alegere spune asta.
- Rândul de sub alegere arată cât din model printează filamentul ascuns și câte schimbări sau schimbări de unealtă adaugă sau economisește. Spune și când un strat are mai multe filamente decât **Număr maxim de filamente pe strat**.

Schimbarea filamentului ascuns marchează modelul ca neactualizat fără să ruleze din nou colorarea automată, așa că reconstruiește-l ca să-l aplici. Previzualizarea 3D arată acele părți în culoarea lui, iar intervalul de straturi le arată în interiorul modelului. Instrucțiunile de printare adaugă o casetă **Filament ascuns** care spune ce să încarci, cu excepția secvenței comune de schimbări, unde planul de schimbări include filamentul ascuns.

## Imprimarea cu mai multe capete

Activează modul cu mai multe capete în colorarea automată și alege 2–8 capete și o profunzime de căutare. Construirea analizează ordinea filamentelor în fundal și atribuie fiecărei regiuni a imaginii propriul filament pe fiecare strat. Previzualizarea arată amestecul simulat; **Culorile filamentelor** arată filamentul real. Modul cu mai multe capete și colorarea plană se exclud reciproc.

Când activezi **Mod cu mai multe capete**, se dezactivează **Colorare plană** și **Stive pe regiune**, iar activarea oricăreia dintre acestea dezactivează **Mod cu mai multe capete**. O notă scurtă lângă comutator spune ce mod a fost dezactivat.

După o construire reușită, urmează programul capetelor din instrucțiunile de imprimare: încarcă filamentele indicate înainte de imprimare, lasă nefolosite capetele marcate GOL și schimbă filamentul doar în capetele semnalate la fiecare punct de control. Exportă în 3MF pentru a păstra atribuirile fizice ale capetelor, culorile filamentelor și marcajele de pauză M600 la aceleași straturi de schimbare. Folosește o imprimantă compatibilă cu mai multe capete și verifică atribuirile, înălțimile straturilor și pauzele în slicer.

Dacă analiza eșuează sau nu găsește o configurație utilizabilă care să îmbunătățească rezultatul, se construiește modelul normal pentru un singur cap și se afișează culoarea inițială, instrucțiunile de schimbare a culorii și o notificare. Schimbarea imaginii anulează analiza în curs; reconstruiește modelul pentru noua imagine.

Imprimările de calibrare folosesc același număr de capete cât timp modul cu mai multe capete este activ; consultă [Fluxuri de calibrare](calibration-workflows). Pentru secvențe, ferestre, profunzimea căutării și fluxul complet, consultă [Imprimare cu mai multe capete](multi-head-printing).

În continuare: [Colorare plană](flat-paint), [Fluxuri de calibrare](calibration-workflows) sau [Generarea și exportul rezultatului](generating-exporting-output).
