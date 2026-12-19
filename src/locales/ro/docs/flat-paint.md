---
title: Colorare plană
slug: flat-paint
order: 64
description: Relief în trepte, suporturi transparente cu fața în jos și plăci expuse cu fața în sus.
---

# Colorare plană

**Colorare plană** este un aranjament de colorare automată disponibil cu potrivire standard sau îmbunătățită. Creează o placă de grosime constantă în locul unui relief în trepte. Fiecare strat imprimat acoperă amprenta modelului, iar materiale diferite pot ocupa același strat, unul lângă altul.

Folosește un flux multimaterial, precum AMS, CFS sau un schimbător de scule, cu suport adecvat în slicer. O schimbare manuală de filament la o anumită înălțime nu poate furniza mai multe materiale alăturate pe acel strat.

![Secțiunile compară relieful normal, colorarea plană cu suport transparent și fața în jos, respectiv colorarea plană fără suport și cu fața în sus.](17_flat_paint_orientation.svg)

_Secțiuni conceptuale. Culorile identifică materialele; etichetele identifică fața de vizualizare._

Progresul generării numără părțile plasei, nu straturile imprimate: mai multe părți colorate pot ocupa același strat. Indicatorul Model arată numărul straturilor fizice, inclusiv suportul transparent când este utilizat. Previzualizarea straturilor taie placa strat cu strat; ambele mânere taie și regiunile unite de fundație și culoare. Exportul include întotdeauna modelul complet. Butonul Generează modelul 3D regenerează întotdeauna modelul, chiar dacă setările nu s-au schimbat, și restabilește întregul interval de straturi și vederea inițială a camerei.

Dacă o construire eșuează, Kromacut elimină modelul incomplet și afișează eroarea în previzualizare. Apasă Generează modelul 3D pentru a reîncerca; după o construire reușită, dimensiunile modelului și previzualizarea straturilor reapar.

## Implicit: fața în jos, cu suport transparent

Activează **Colorare plană** și lasă **Fața în sus, fără strat transparent** dezactivat.

1. Suportul transparent se imprimă primul și devine fața netedă de vizualizare, lipită de placă. Atribuie obiectului său filament transparent.
2. Coloanele imaginii își inversează ordinea normală a materialelor pentru vizualizarea de dedesubt. Materialul fundației umple spațiul din spatele coloanelor mai scurte.
3. Exportă **3MF** și păstrează orientarea. Imaginea este deja oglindită; nu o oglindi din nou în slicer.
4. După imprimare, întoarce piesa pentru a o privi prin suport.

Textul poate părea inversat când este privit din spate în slicer. Verifică în schimb fața destinată vizualizării. Rotește camera sub previzualizarea Kromacut pentru a inspecta acea față.

Suportul este geometrie suplimentară care necesită filament transparent real. Transparența de pe ecran nu măsoară claritatea filamentului sau finisajul plăcii de imprimare. Verifică grosimea totală în indicatorul **Model** și în slicer, nu doar **Înălțimea maximă** din colorarea automată.

## Fața în sus, fără strat transparent

Activează acest comutator pentru a elimina suportul transparent:

- Fiecare coloană își păstrează ordinea normală a materialelor de jos în sus.
- Materialul fundației umple spațiul de sub coloanele mai scurte, aliniind culorile vizibile la o suprafață superioară plană.
- Nu există obiect de suport și nu este necesar filament transparent.
- Imprimă cu fața în sus, conform exportului, fără oglindire, și privește suprafața superioară expusă fără a întoarce piesa.

Aceste aranjamente au geometrii diferite. Folosește din nou **Generează modelul 3D** după schimbarea comutatorului. Întoarcerea unui export vechi nu îl transformă dintr-un aranjament în celălalt.

Cu un **Strat de bază**, baza este stratul de jos la imprimarea cu fața în sus și spatele plăcii la imprimarea cu fața în jos, imprimat ultimul. Cu un **Filament ascuns**, straturile de jos ascunse ale fiecărei culori și fondul din spatele coloanelor mai scurte se pot imprima cu filamentul ascuns, ca încă un obiect numit Filler, cu excepția cazului în care acel filament imprimă și straturi vizibile. Consultă [Strat de bază](auto-paint#base-layer) și [Filament pentru materialul ascuns](auto-paint#filler-for-hidden-material).

## Compararea fluxurilor

| Flux | Fața de vizualizare | Geometrie | Atribuire în slicer |
| ------------------- | ---------------------------- | --------------------------------------------------- | ---------------------------------- |
| Colorare automată normală | Suprafață superioară în trepte | Coloanele mai scurte se opresc mai devreme. | Secvențe de material fizic pe înălțime. |
| Colorare plană, implicit | Partea de jos, prin suportul transparent | Coloane oglindite și inversate, cu fundația în spate. | Obiecte pentru fiecare filament, plus suport. |
| Colorare plană, fața în sus | Suprafață superioară plană expusă | Ordine normală, cu fundație sub coloanele mai scurte. | Obiecte pentru fiecare filament, fără suport. |

**Geometrie netezită** funcționează în ambele orientări de colorare plană. Alege o intensitate și reconstruiește modelul. Netezirea atenuează conturul exterior și granițele comune dintre culori, păstrând placa plană, înălțimile straturilor și stivele de materiale. Contactele diagonale folosesc îmbinări comune mici pentru a închide regiunile fără suprapuneri. Instrucțiunile de imprimare și 3MF înregistrează intensitatea folosită.

## Exportă și verifică

Este disponibil doar **3MF**. Un STL fără culori ar pierde aranjamentul semnificativ al materialelor și ar păstra doar o placă. Obiectele sunt grupate după filamentul real, nu după fiecare culoare amestecată prezisă.

1. Potrivește înălțimea straturilor normale și a primului strat cu Kromacut.
2. Păstrează scara și orientarea exportată. Nu adăuga încă o oglindire.
3. Atribuie corect fiecare obiect, inclusiv filamentul transparent al suportului implicit.
4. Inspectează straturile individuale din slicer pentru regiuni alăturate și o placă completă.
5. Confirmă direcția textului dinspre fața de vizualizare, apoi verifică schimbările și timpul de imprimare.

**Instrucțiunile de imprimare** înlocuiesc lista de schimbări manuale cu indicații multimaterial specifice aranjamentului. **Previzualizarea straturilor** are o bară simplă, deoarece fiecare strat poate conține mai multe materiale. Limitele sale afectează în continuare doar inspecția, niciodată exportul complet.

## Compromisuri de cost și detaliu

O față plană nu înseamnă neapărat o imprimare mai simplă. Umplerea amprentei pe fiecare strat adaugă material și geometrie mai complexă față de relief. Straturile subțiri, stivele înalte și **Ditheringul de înălțime** pot produce multe regiuni mici, mai multe deplasări și generare, export sau feliere mai lente.

Kromacut avertizează înainte de generarea proiectelor mari de colorare plană. **Generează oricum** acceptă volumul de lucru; nu certifică adecvarea imprimantei. Testează o piesă mică dacă materialul sau finisajul nu este verificat. Colorarea plană păstrează aranjamentul optic intenționat al coloanelor, dar depinde în continuare de materiale calibrate și de un proces de imprimare corespunzător.

În continuare: [Generarea și exportul rezultatului](generating-exporting-output).
