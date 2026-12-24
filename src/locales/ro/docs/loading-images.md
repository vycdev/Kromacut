---
title: Încărcarea imaginilor
slug: loading-images
order: 30
description: Importă, decupează, redimensionează și retușează pixelii imaginii înainte de a deveni regiuni imprimate.
---

# Încărcarea imaginilor

În modul **2D**, pregătești imaginea pe care o va folosi modelul 3D. Modificările de culoare afectează culorile țintă; editările pixelilor afectează formele și detaliile imprimării.

## Alege o sursă

Când nu este încărcată nicio imagine, previzualizarea 2D afișează o zonă de plasare: trage o imagine pe ea sau apasă **Alege imaginea**. După ce o imagine este încărcată, apasă **Alege fișierul** în bara de instrumente a previzualizării sau trage altă imagine în previzualizarea 2D. Se încarcă doar primul fișier dintr-o tragere. Folosește un format de imagine pe care browserul sau componenta web a aplicației desktop îl poate decoda; PNG este util când contează transparența. Developează mai întâi fișierele RAW ale camerei și exportă-le într-un format obișnuit de imagine. Dacă un fișier nu poate fi citit ca imagine, de exemplu pentru că este deteriorat sau descărcat doar parțial, Kromacut afișează o eroare și păstrează imaginea curentă. Kromacut folosește limite prudente de import: 268 de milioane de pixeli (16384×16384) în total și 65535 de pixeli pe latură. Pe iPhone și iPad, inclusiv în modul de navigare desktop, limita totală este de 16 milioane de pixeli (4096×4096), pentru compatibilitate cu versiunile mai vechi de Safari. Browserul poate impune o limită mai mică pentru lățime sau înălțime. Dacă imaginea este refuzată, cea curentă este păstrată; micșorează fișierul într-un editor de imagini la dimensiunea sugerată în eroare și încearcă din nou.

Poți și să lipești o imagine cu **Ctrl+V** (**⌘V** pe Mac) cât timp nu folosești un câmp de text sau un dialog. Poți plasa un fișier oriunde în fereastră, în 2D și 3D: o imagine se deschide în 2D, un proiect `.kproj` întreabă înainte să îți înlocuiască lucrul, iar un profil de filamente `.kfil` se adaugă în Colorare automată. Fișierele sunt refuzate în timpul unei editări, generări sau exportări.

Kromacut pornește fără imagine, iar instrumentele pentru imagine apar după ce încarci una. **Încearcă un exemplu** încarcă sigla Kromacut ca să experimentezi. Exemplul în sine nu este salvat niciodată, așa că o reîncărcare cu exemplul needitat afișează din nou zona de plasare; după ce îl editezi, imaginea editată se salvează ca oricare alta. După o blocare sau o reîncărcare, Kromacut redeschide imaginea anterioară dacă copia ei salvată poate fi încă citită, iar altfel afișează zona de plasare. Încărcarea altei imagini sau a exemplului începe un proiect nou: înlocuiește imaginea de lucru și pornește un istoric de anulare nou. Dacă imaginea sau istoricul ei de anulare s-a schimbat de la ultima salvare sau deschidere a unui proiect, Kromacut te întreabă mai întâi dacă alegi **Salvează proiectul…**, **Nu salva** sau **Anulează**. Încărcarea unei imagini nu o publică și nu descarcă o sursă dintr-un link web lipit.

## Inspectează fără să schimbi imaginea

| Comandă | Efect |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Rotița mouse-ului | Mărește în jurul indicatorului. Schimbă doar vederea, nu rezoluția imaginii sau dimensiunea imprimării. Butoanele din colț schimbă și ele zoomul, iar **Încadrează imaginea** arată din nou toată imaginea. Pe ecrane tactile, apropie sau depărtează două degete. |
| Tragere cu butonul stâng | Deplasează vederea când nu este activ niciun instrument de retușare. |
| Tragere cu butonul mijlociu sau cu **Spațiu** apăsat | Deplasează vederea chiar și când este activ un instrument. |
| Fundal | Stabilește ce se vede în spatele imaginii: tablă de șah, alb, negru sau simplu. Nu face parte din imagine sau imprimare. Imaginile cu părți transparente primesc singure tabla de șah. |
| Histogramă | Arată cum sunt distribuite roșul, verdele și albastrul imaginii, de la întunecat în stânga la luminos în dreapta, cu o linie albă pentru luminozitate. Urmează ajustările și ignoră pixelii transparenți. |
| Indicatorul dimensiunii imaginii | Afișează dimensiunile în pixeli și dimensiunea de imprimare a zonei vizibile la **Dimensiunea pixelului** curentă. Când indici imaginea cu mouse-ul, apar și culoarea și poziția acelui pixel. |
| Original | Fă clic pentru un separator pe care îl poți trage: în stânga imaginea deschisă, în dreapta editările tale. Fă clic din nou sau apasă Escape pentru a-l închide. Ține apăsat pentru a vedea imaginea deschisă în locul editărilor tale. Apare după prima editare și nu schimbă nimic. |
| Procentul de zoom | Deschide un meniu cu 50% până la 400%, **Încadrează** și **Grilă de pixeli**, care trasează linii între pixeli de la zoom 800%. |
| Vedere de ansamblu | Când ai mărit imaginea, o arată întreagă, cu un cadru în jurul părții vizibile. Trage cadrul sau apasă tastele săgeți pentru a deplasa vederea. |
| Ecran complet | Ascunde setările, astfel încât pânza ocupă toată fereastra. Apasă din nou butonul sau Escape pentru a le readuce. |
| Mai multe instrumente | Pe ecranele înguste, conține instrumentele care nu încap în bară. |

Previzualizarea folosește margini clare ale pixelilor, fără netezire. Mărește pentru a găsi pixelii izolați și detaliile înguste.

## Decupare, redimensionare sau schimbarea dimensiunii de imprimare?

![Decuparea elimină o parte din imagine, redimensionarea reduce rezoluția în pixeli, iar Dimensiunea pixelului schimbă scara fizică a fiecărui pixel.](30_crop_resize_scale.svg)

_Dimensiunile schematice ilustrează relația, nu o dimensiune recomandată de imprimare._

### Decupare

Apasă **Decupează**, alege o formă (**Liber**, **1:1**, **4:3**, **16:9** sau **3:4**) și trage selecția sau mânerele colțurilor și marginilor. Dimensiunea de lângă selecție este cea pe care o vei obține. Scrie acolo o lățime sau o înălțime pentru o dimensiune exactă în pixeli și folosește tastele săgeți pentru a muta selecția cu un pixel, sau cu zece cu **Shift**. Apoi alege **Aplică decupajul**. **Anulează** sau **Escape** lasă imaginea neschimbată. Decuparea păstrează dreptunghiul selectat la rezoluția pixelilor imaginii. **Ajustează** apare când imaginea are margini transparente. Potrivește selecția la pixelii vizibili.

Decupează marginile nedorite înainte de reducerea culorilor, ca să nu concureze cu subiectul pentru paletă. Decuparea este dreptunghiulară; pentru un fundal neregulat folosește transparența.

**Rotește sau oglindește**, lângă **Decupează**, rotește imaginea un sfert de tură la stânga sau la dreapta ori o oglindește. Niciun pixel nu este amestecat, iar fiecare rotire este un pas de anulare. Meniul rămâne deschis, deci dă clic de două ori pentru o jumătate de tură.

### Redimensionarea imaginii

**Scară** variază de la **1% la 100%** și pornește de la **100%**, care nu schimbă nimic. Butoanele de alături trec direct la **25%**, **50%** sau **75%**. Poți introduce și o **Lățime** sau o **Înălțime** în pixeli; cealaltă latură se adaptează. Liniile de deasupra butonului **Aplică** arată dimensiunea înainte și după, precum și cât de mare devine printul la **Dimensiunea pixelului** actuală. Apasă **Aplică** pentru micșorare. Săgeata de resetare revine la 100%, nu restabilește imaginea.

**Duză** alege dimensiunea la care un pixel este la fel de lat ca o linie imprimată, **Lățimea liniei** din [setările de imprimare 3D](3d-mode#effective-line-width). Duza nu poate imprima pixeli mai fini, așa că se pierd puține detalii vizibile, iar modelul devine mai ușor. Printul se micșorează odată cu pixelii: după **Aplică**, setează **Dimensiunea pixelului** în 3D la valoarea afișată ca să-i păstrezi mărimea.

Alege cum se combină pixelii. **Fin**, opțiunea implicită, amestecă pixelii vecini. Se potrivește fotografiilor, dar poate introduce culori amestecate pe margini și transparență parțială, așa că redimensionează înainte de cuantizare sau redu din nou culorile după aceea. **Clar** dă fiecărui pixel nou cea mai frecventă culoare exactă din zona pe care o acoperă, deci nu adaugă niciodată o culoare. Folosește-l pentru imagini cu culorile deja reduse; fotografiile ies mai zimțate. Kromacut ține minte alegerea pe acest dispozitiv, iar ambele metode funcționează la fel în orice browser. Aplicările repetate redimensionează imaginea deja redimensionată: două aplicări de 50% păstrează 25% din lățimea și înălțimea originale. Folosește Anulează pentru a recupera detaliile, nu încerca să mărești imaginea aici.

### Dimensiunea fizică în 3D

**Dimensiunea pixelului** reprezintă milimetri pe pixel al imaginii, nu rezoluția imaginii. O imagine complet opacă, lată de 1000 de pixeli, la 0,1 mm/pixel are lățimea de 100 mm. Redimensionarea la 500 de pixeli cu aceeași setare dă 50 mm. Schimbarea la 0,2 mm/pixel restaurează lățimea de 100 mm, dar nu detaliile eliminate. Marginile exterioare complet transparente nu intră în amprenta modelului.

Reducerea dimensiunilor în pixeli reduce volumul de procesare și geometrie. Schimbarea exclusivă a dimensiunii pixelului nu elimină pixeli. Consultă [Modul 3D](3d-mode) pentru comenzile scării fizice.

## Retușează pixelii

**Pensulă**, **Radieră**, **Umplere**, **Text** și **Alege culoarea din imagine** folosesc pixeli cu margini dure, fără antialiasing. O culoare personalizată poate totuși adăuga o culoare în paletă; marginile dure împiedică apariția nedorită a culorilor amestecate pe contur.

![Pensula adaugă pixeli de culoare exactă, radiera elimină pixeli prin transparență, umplerea schimbă o regiune conectată, iar textul devine pixeli ai imaginii cu margini dure.](31_pixel_tools.svg)

| Instrument sau câmp | Cum funcționează | Efect asupra imprimării |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Pensulă | Trage pentru a picta pixeli opaci. Dimensiunea este un diametru de 1–64 pixeli ai imaginii, implicit 4. Tastează dimensiunea sau apasă **[** și **]** pentru a o schimba. Ține apăsat **Shift** și fă clic pentru a trasa o linie dreaptă de la capătul ultimei linii, și cu Radiera. | Repară contururi, unește regiuni sau îngroașă detalii. Cursorul îi arată amprenta. |
| Radieră | Folosește aceeași comandă de dimensiune, dar scrie pixeli complet transparenți. | Elimină material din formă, putând crea găuri sau separa piese. |
| Umplere | Înlocuiește regiunea apăsată care are exact același RGB și alfa. **Culori similare** ia și culorile apropiate: 0 doar culoarea exactă, 50 intervalul cel mai larg. Conexiunile sunt prin muchii, nu diagonale. | Recolorează o regiune conectată, nu toate aparițiile culorii. Mărește **Culori similare** pentru fotografii și umbre. |
| Alege culoarea din imagine | Preia un pixel sursă netransparent și trece la Pensulă. | Refolosește o culoare din imaginea de bază, nu un efect de ajustare neaplicat. |
| Măsoară | Trage peste imagine pentru a citi o distanță în milimetri la **Dimensiunea pixelului** curentă și în pixeli. Ține apăsat Shift pentru o linie dreaptă sau diagonală. | Niciunul; doar măsoară. |
| Culoarea instrumentului | Alege din Culorile imaginii, folosește selectorul sau introdu un cod hexazecimal de șase cifre. Închiderea ferestrei confirmă selecția. Cele mai folosite culori ale imaginii sunt alături, pentru alegere rapidă. | Stabilește culoarea opacă pentru Pensulă, Umplere sau Text. |
| Dimensiunea textului | Mărimea fontului de la 6 la 128 de pixeli ai imaginii, implicit 24. | Textul mai mare produce elemente mai mari la aceeași scară fizică; valoarea nu este în milimetri. |
| Font | Sans, Serif, Mono sau Oxanium, cu sau fără aldin. Sans este fontul standard al dispozitivului. | Liniile aldine se tipăresc mai sigur. Textul plasat este format din pixeli, deci arată la fel pe orice dispozitiv după anulare și în proiectele salvate. |

Fiecare selector de culoare arată și ultimele opt culori folosite, la **Recente**.

### Plasează textul

Selectează Text, apasă pe imagine și scrie. Enter adaugă un rând. Trage mânerul de deplasare de deasupra casetei pentru repoziționare sau mânerul din dreapta pentru ajustarea încadrării cuvintelor. Dimensiunea și culoarea actualizează ciorna.

Apasă butonul de confirmare sau **Ctrl+Enter** (**Command+Enter** pe macOS) pentru aplicare. Apăsarea în alt loc al imaginii, schimbarea instrumentului sau deschiderea **Model 3D** confirmă de asemenea textul. X sau **Escape** renunță la ciorna deschisă; încă un Escape iese din instrument. Textul aplicat devine pixeli, nu un obiect text editabil.

Fiecare trasare, umplere sau plasare de text care schimbă imaginea este un pas în istoricul imaginii. O linie de 1 pixel la 0,1 mm/pixel are doar 0,1 mm lățime, oricât de mare pare la zoom. Inspectează literele înguste în slicer.

## Marchează zona importantă

Alege butonul marker, după instrumentele de decupare și contur, sau apasă **M** și trage peste ce trebuie să se potrivească cel mai bine, cum ar fi o față sau un text. [Colorarea automată](auto-paint#important-area) lucrează apoi mai atent la culorile de acolo. **Șterge** îndepărtează marcaje, iar **Elimină** le îndepărtează pe toate. Dimensiunea este între 1 și 256 de pixeli ai imaginii, implicit 32.

Marcajele stau peste imagine și nu îi schimbă niciodată pixelii. Se văd doar cât timp instrumentul este deschis. Fiecare marcaj este un pas care poate fi anulat. Marcajele urmează decupările, contururile, redimensionările, rotirile și oglindirile și se salvează în proiect.

## Adaugă un contur

**Contur**, lângă **Decupează** în bara de instrumente a previzualizării, desenează un contur de o singură culoare de-a lungul marginii formei: oriunde un pixel colorat întâlnește unul complet transparent. Urmează contururi neregulate și contururile găurilor. Tot ce se află în afara imaginii contează ca transparent, așa că o imagine fără transparență primește o ramă.

Cât timp Contur este deschis, imaginea arată o previzualizare a rezultatului și încă nu se schimbă nimic. **Aplică** aplică conturul ca un singur pas de anulare și închide instrumentul; **Anulează** sau **Escape** îl închide fără modificări. Contur, Decupează și instrumentele de retuș se folosesc pe rând.

| Setare | Cum funcționează | Efect asupra printului |
| --- | --- | --- |
| Grosime | Între 1 și 64 de pixeli de imagine, implicit 4. | La 0,1 mm/pixel, conturul implicit are 0,4 mm, cam o linie de extrudare. Verifică în slicer contururile mai subțiri. |
| Culoare | Pornește de la cea mai închisă dintre culorile cele mai folosite din imagine. Alege o mostră, ia o culoare din imagine cu pipeta sau folosește **Altă culoare**. | O culoare din imagine nu adaugă nicio culoare nouă în paletă. O culoare care nu e încă în imagine afișează o notă, pentru că adaugă una. |
| Poziție | **În exterior** crește în zona transparentă, **În interior** acoperă pixelii de margine ai formei, iar **Centrat** împarte grosimea, cu un eventual pixel în plus în exterior. | În exterior mărește forma. În interior îi păstrează dimensiunea, dar acoperă detaliile de margine. |
| Colțuri | **Rotunde** rotunjește toate colțurile conturului, pe interior și pe exterior, ca o ramă rotunjită: marginea interioară urmează o rază egală cu grosimea, iar cea exterioară o înconjoară. Cu poziția **În interior**, conturul propriu al formei își păstrează colțurile. Părțile prea subțiri pentru această curbă, cum ar fi liniile subțiri, punțile scurte, găurile mici și vârfurile ascuțite, își păstrează forma. **Pătrate** păstrează colțurile ascuțite. | Rotunde acoperă cu culoarea conturului pixelii imaginii din colțuri și de pe micile proeminențe, chiar și cu poziția **În exterior**. |
| Contur și în jurul găurilor | Activat implicit. Dezactivează-l ca să lași neatinse contururile găurilor. | O gaură este o zonă transparentă care nu ajunge la marginea imaginii. |

Când un contur În exterior sau Centrat ajunge la marginea imaginii, pânza crește pe acea parte, exact cât are nevoie conturul. Panoul arată noua dimensiune înainte să aplici. Grosimea, poziția, colțurile și setarea pentru găuri sunt memorate pe acest dispozitiv. Culoarea nu se păstrează între sesiuni; pornește de la cea mai închisă dintre culorile cele mai folosite din imagine.

Contur lucrează pe imaginea de bază, nu pe ajustările neaplicate, și consideră pixelii parțial transparenți parte din formă. Aplică mai întâi ajustările dacă trebuie să afecteze pixelii de sub contur.
## Rotunjește marginile

**Rotunjește marginile**, în bara de instrumente a previzualizării după **Contur**, rotunjește colțurile și treptele de-a lungul marginii formei: oriunde un pixel colorat întâlnește unul complet transparent. Tot ce se află în afara imaginii contează ca transparent, așa că o imagine fără transparență își rotunjește cele patru colțuri, iar o formă care atinge marginea imaginii se rotunjește acolo unde o întâlnește. Pânza nu crește niciodată.

Cât timp Rotunjește marginile este deschis, imaginea previzualizează rezultatul și încă nu se schimbă nimic. **Aplică** îl aplică drept un singur pas de Anulare și închide instrumentul; **Anulează** sau **Escape** îl închide fără modificări. Rotunjește marginile, Contur, Decupează și instrumentele de retușare se folosesc pe rând.

| Setare | Cum funcționează | Efect asupra printului |
| --- | --- | --- |
| Raza colțurilor | Între 1 și 64 de pixeli de imagine, implicit 4. | La 0,1 mm/pixel, o rază de 4 pixeli înseamnă 0,4 mm. |
| Umple colțurile interioare | Activat implicit: colțurile interioare se umplu în timp ce cele exterioare se taie. Un pixel umplut preia cea mai apropiată culoare a formei. | Dezactivează-l ca să elimini doar pixeli. |
| Rotunjește și găurile | Activat implicit. Dezactivează-l ca să lași neschimbat conturul găurilor; o gaură chiar la un colț tăiat se poate totuși deschide. | O gaură este o zonă transparentă care nu ajunge la marginea imaginii. |
| Protejează părțile subțiri | Activat implicit. Liniile, punctele și spațiile mai subțiri decât dublul razei își păstrează lățimea, iar capetele lor se rotunjesc pe măsură. Unghiurile drepte și cele mai deschise se rotunjesc complet; vârfurile ascuțite contează ca părți subțiri și își păstrează vârful. O gaură aproape de un colț își păstrează peretele, așa că acel colț se rotunjește mai puțin. | Dezactivat, raza șterge părțile subțiri și închide spațiile înguste. |

Pixelii eliminați devin complet transparenți, iar cei umpluți preiau un pixel apropiat al formei, deci nu apar culori amestecate. Raza și comutatoarele sunt memorate pe acest dispozitiv. Rotunjește marginile lucrează pe imaginea de bază, nu pe ajustările neaplicate, și consideră pixelii parțial transparenți parte din formă.

## Elimină un fundal

Nu există selecție automată a subiectului sau comandă AI de eliminare a fundalului. Pentru un fundal uniform, apasă mostra sa din Culorile imaginii, alege **Recolorează…**, fă-o complet transparentă și aplică. Se elimină fiecare potrivire exactă, inclusiv pixelii similari ai subiectului. Folosește Radiera pentru eliminare locală și tabla de șah pentru inspectarea conturului.

**Îmbină cu…** mută pixelii la altă culoare în loc să-i facă transparenți, cu excepția cazului în care îi îmbini cu pixeli transparenți deja existenți în imagine. Consultă [Culorile imaginii](reducing-colors#image-colors).

## Anulare, descărcare și golire

**Anulează** și **Refă** parcurg modificările confirmate ale imaginii: decupare, redimensionare, integrarea ajustărilor, cuantizare, eliminarea ditheringului, editarea mostrelor și retușuri. Nu reprezintă istoricul fiecărei setări sau mișcări de glisor. O editare nouă șterge calea de refacere, iar o imagine nouă pornește un istoric nou. Kromacut păstrează și o copie de recuperare a imaginii de lucru și a până la ultimii 30 de pași de anulare și 30 de refacere pe acest dispozitiv, care revin după o blocare sau o reîncărcare. Imaginile foarte mari păstrează mai puțini pași, iar ferestrele private doar imaginea curentă. Copia nu este o copie de siguranță și se pierde când datele aplicației sau ale browserului sunt șterse; descarcă imaginea dacă vrei să o păstrezi. Butonul **Istoric** din bara de instrumente 2D listează fiecare pas după nume; alege unul pentru a merge înapoi sau înainte la el.

**Descarcă imaginea** salvează imaginea de lucru de bază ca PNG, la rezoluția pixelilor imaginii. Nu include zoomul, tabla de șah, mânerele de decupare sau ciornele de text. Aplică textul și folosește **Aplică ajustările** înainte, pentru a le include. Aplicația desktop folosește un dialog de salvare; în browser, locația urmează setările sale de descărcare. **Copiază imaginea**, din același meniu, pune aceeași imagine în clipboard, gata de lipit în altă aplicație.

**Elimină imaginea** golește spațiul de lucru, nu setările, și afișează din nou zona de plasare. O notă oferă apoi **Anulează acțiunea**, care readuce imaginea împreună cu pașii ei de anulare. După ce închizi nota sau încarci altă imagine, cea eliminată se pierde. Descarcă întâi o copie dacă trebuie să o păstrezi. Eliminarea imaginii șterge și copia de recuperare, deci nu reapare la următoarea deschidere a Kromacut.

## Salvarea și deschiderea proiectelor

Numele proiectului se află în partea de sus a ferestrei sau, pe telefoane, deasupra comenzilor. Apasă pe el pentru a salva, a deschide sau a redenumi proiectul. Un punct albastru marchează modificări ale imaginii care nu sunt încă într-un fișier de proiect. **Salvează proiectul** include imaginea, ajustările, cuantizarea, paletele bifate, setările de imprimare și filamentele de lucru într-un fișier `.kproj`. Confirmă **Deschide proiectul** pentru a înlocui sesiunea. O paletă personalizată absentă este copiată. Setările de imprimare salvate se păstrează. Se salvează și rezultatele pe care le păstrezi pentru a le [compara](auto-paint#compare-results); versiunile mai vechi de Kromacut deschid proiectul fără ele.

**Proiect nou**, din același meniu, o ia de la capăt fără imagine și fără pași de anulare; filamentele și setările de imprimare rămân. Punctul albastru marchează și ajustările, filamentele, setările de imprimare sau rezultatele păstrate modificate. Kromacut te întreabă despre modificările nesalvate înainte de a începe un proiect nou.

Alege un **Dosar de proiecte** în **Setări** pentru ca **Salvează proiectul** să pună acolo fiecare proiect, câte un fișier fiecare. Un proiect nou își folosește numele ca nume de fișier, cu un număr dacă numele este ocupat. Redenumirea unui proiect îi redenumește fișierul la următoarea salvare. Dacă alt program a modificat fișierul, Kromacut întreabă dacă să îl înlocuiască sau să salveze o copie. **Salvează ca…** salvează în continuare oriunde. Funcționează în aplicația desktop și în Chrome, Edge și alte browsere Chromium, care pot cere din nou acces la dosar. Firefox și Safari descarcă fișierul. Schimbarea sau uitarea dosarului nu mută și nu șterge niciodată proiecte.

**Proiecte**, în același meniu sau pe ecranul de start, arată toate proiectele din dosarul de proiecte, cu previzualizare, nume și ultima modificare. Apasă pe un proiect pentru a-l deschide; Kromacut întreabă mai întâi despre modificările nesalvate. Poți căuta, sorta după dată sau nume și folosi meniul **⋯** al unui card pentru a redenumi, duplica sau șterge un proiect. Aplicația desktop arată și fișierele în dosarul lor și mută proiectele șterse la gunoi. Într-un browser sunt șterse definitiv. Fără un dosar de proiecte, pagina arată copii ale ultimelor proiecte salvate. Browserul le poate șterge, de exemplu Safari după șapte zile fără vizite, așa că păstrează fișierele descărcate.

Proiectele păstrează și istoricul de anulare 2D: până la ultimii 30 de pași de anulare și 30 de refacere. Majoritatea editărilor se salvează ca editare cu setările ei, nu ca o copie a imaginii, deci adaugă puțin la fișier. Cel mai vechi pas păstrat se salvează ca imagine, iar retușurile salvează doar pixelii pe care i-au schimbat. După deschidere, **Anulează** și **Refă** reconstruiesc fiecare pas repetând editarea lui. Prima anulare după deschidere repetă toți pașii anteriori, ceea ce poate dura pe imagini mari; următoarele sunt imediate.

Fiecare pas salvat are o sumă de control. Dacă un pas reconstruit nu se potrivește cu ea, de exemplu pentru că altă versiune Kromacut a schimbat o editare, pasul se păstrează și o notificare numește versiunea care a salvat proiectul; deschide-l în acea versiune ca să vezi pașii exact. Pașii pe care această versiune nu îi poate citi sau reconstrui sunt omiși, cu o notificare. Proiectele fără istoric de anulare se deschid cu un istoric nou, iar versiunile Kromacut mai vechi deschid proiectele mai noi fără istoricul lor. Reconstruiește modelul 3D după deschidere. Editările de feliere pe culoare și modelele generate nu se salvează. Limita este de 16 megapixeli și 128 MiB. Pașii de anulare de peste 16 megapixeli, cum ar fi o fotografie mare înainte de redimensionare, nu se salvează, iar când pașii nu încap, cei mai îndepărtați sunt omiși. Cât timp un proiect este deschis, setările lui de imprimare și filamentele de lucru nu înlocuiesc valorile implicite salvate. Când încarci altă imagine sau elimini imaginea, setările folosite devin din nou valorile implicite.

În continuare: [Ajustările imaginii](image-adjustments).
