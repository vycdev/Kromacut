---
title: Riduzione dei colori
slug: reducing-colors
order: 40
description: Comprendi la riduzione in due fasi, le tavolozze fisse e la differenza tra ricolorazione e trasparenza.
---

# Riduzione dei colori

La quantizzazione sostituisce molti colori sorgente con un insieme minore, semplificando le regioni usate dai flussi 3D Manuale e Pittura automatica. Una tavolozza 2D contiene colori obiettivo, non un profilo filamenti né previsioni misurate di stampa.

Ritaglia e ridimensiona prima; usa il metodo di ridimensionamento **Morbido** prima di quantizzare, oppure **Nitido** per mantenere i colori esatti dopo. Se hai cambiato le [regolazioni dell’immagine](image-adjustments), fai Applica nel pannello prima di quantizzare.

## Il processo in due fasi

![La prima fase riduce a una tavolozza intermedia dimensionata per l’algoritmo; Numero di colori o una tavolozza fissa controlla la seconda fase.](34_quantization_pipeline.svg)

L’**Algoritmo** raggruppa prima in una tavolozza intermedia di cui Kromacut sceglie la dimensione: K-means, Wu e Octree partono dal quadruplo di **Numero di colori** ma almeno da 64, Median-cut dal quadruplo ma almeno da 128 (tutti fino a 256), Posterizza da almeno 128 e una tavolozza fissa da 64 (128 con Posterizza). Automatico fonde poi fino a Numero di colori, oppure una tavolozza fissa mappa sui suoi colori. Automatico fonde per primi i colori che costa meno unire, valutando sia quanto due colori si somigliano sia quanti pixel coprono: i toni intermedi rari, come l’anti-aliasing lungo un bordo, si uniscono prima a un vicino, mentre le aree grandi e i colori ben diversi restano separati. Un gruppo fuso mantiene il colore della parte più grande, quindi Automatico non aggiunge nuovi colori mediati.

| Campo o azione | Significato |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tavolozza: Automatico | Trova colori dipendenti dall’immagine, poi ne limita il numero. |
| Tavolozza: integrata, fornitore o personalizzata | Mappa l’intermedio sui colori abilitati di tutte le tavolozze spuntate. Non tutti quelli disponibili devono apparire. |
| Mantieni i dettagli | Solo tavolozze fisse; disattivato per impostazione predefinita. Mantiene distinti i colori vicini quando la tavolozza lo consente, con una lieve perdita di fedeltà cromatica. |
| Numero di colori | In Automatico, il limite finale va da 2 a 256 colori (16 per impostazione predefinita). Con le tavolozze fisse, il campo è nascosto e il selettore mostra il numero di colori attivi. |
| Algoritmo | Metodo della prima fase. Predefinito: K-means. |
| Applica | Elabora l’immagine sottostante e crea un passo Annulla. Cambiare un’impostazione da solo non ricolora. |
| Freccia di ripristino | Ripristina Automatico, 16 colori e K-means e disattiva Mantieni i dettagli. Non recupera un’immagine precedente. |

Il risultato può avere meno colori del richiesto. Aumentare il numero dopo la riduzione non recupera quelli scartati: **Annulla** prima di confrontare alternative dalla stessa sorgente.

La quantizzazione preserva trasparenza completa ma rende **completamente opachi tutti i pixel parzialmente trasparenti**. Un bordo alfa morbido non è un bordo stampato parzialmente.

## Scegliere un algoritmo

Questi metodi raggruppano colori. Nessuno aggiunge dithering spaziale né garantisce che un dettaglio sopravviva alla larghezza dell’ugello.

| Algoritmo | Cosa cambia | Confronto utile |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Nessuno (solo post-elaborazione) | Salta il quantizzatore iniziale. Riduzione finale o mappatura fissa avvengono comunque. | Mappare direttamente grafica pulita su tavolozza nota. Non è un’opzione universale per lasciare tutto invariato. |
| Posterizza | Divide i canali RGB in livelli discreti, poi riduce il risultato all’obiettivo. | Grafica volutamente a gradini; i livelli disponibili cambiano per salti. |
| Median-cut | Divide la distribuzione in gruppi rappresentati da medie. | Confrontare quando un altro metodo perde un gruppo tonale importante. |
| K-means | Trova gruppi pesati per numero di pixel da un punto di partenza fisso. | Partenza per foto e grafica mista. Stessa sorgente e stesse impostazioni danno sempre lo stesso risultato. |
| Wu | Usa statistiche cromatiche per divisioni con minore variazione interna. | Confrontare su gradienti e fotografie. |
| Octree | Raggruppa tramite suddivisioni RGB e unisce per rispettare il budget. | Confrontare su grafica con molte regioni distinte. |

Non esiste un algoritmo universalmente migliore. Controlla soggetto, scritte piccole e accenti importanti alla dimensione fisica prevista.

Il pulsante **Confronta gli algoritmi**, accanto all’elenco, mostra fianco a fianco la tua immagine ridotta con ciascuno. Scegline uno e premi **Applica** per usarlo. Le anteprime usano una copia più piccola dell’immagine, quindi i colori possono differire leggermente dal risultato finale.

## Tavolozze fisse e dei fornitori

Una tavolozza fissa offre solo i colori scelti. Dopo l’eventuale prima riduzione, ogni pixel non trasparente va al colore disponibile più vicino in Lab. È corrispondenza d’immagine, non simulazione ottica dei filamenti.

Puoi spuntare più tavolozze nell’elenco **Tavolozza**, per esempio le tavolozze dei fornitori delle bobine che possiedi più una tavolozza personalizzata con colori extra. Applica mappa allora sui colori abilitati di tutte le tavolozze spuntate insieme; un colore presente in più di una conta una volta sola. Il campo mostra quante tavolozze sono spuntate e quanti colori contengono. Spuntare **Automatico** toglie la spunta alle altre, e togliere la spunta all’ultima tavolozza riporta ad Automatico. Mantieni i dettagli e la nota sui colori mancanti descritta sotto valgono per tutte le tavolozze spuntate.

Con **Mantieni i dettagli** attivo, Kromacut sceglie i colori della tavolozza per tutti i colori di origine insieme invece che uno alla volta. Bilancia quanto ogni colore resta vicino con i bordi tra colori che si toccano: quando due colori vicini finirebbero sullo stesso colore della tavolozza, può spostarne uno su un altro colore vicino perché il bordo resti visibile, e penalizza l’inversione del lato più chiaro. Pieghe e contorni che la corrispondenza al colore più vicino appiattisce possono così sopravvivere, con una differenza cromatica media leggermente maggiore. Sulle foto molto dettagliate può aggiungere puntini di un colore vicino della tavolozza e, accanto a un tono che manca alla tavolozza, può ombreggiare un bordo al contrario: confronta quindi il risultato con Annulla. La stessa immagine con le stesse impostazioni dà sempre lo stesso risultato. L’interruttore vale per la sessione, viene salvato nei file di progetto e si disattiva con la freccia di ripristino. Con l’algoritmo Nessuno (solo post-elaborazione) su una foto, solo i 1.024 colori più frequenti vengono scelti così; gli altri prendono il colore della tavolozza più vicino.

Dopo Applica con una tavolozza fissa, compare una nota quando almeno un quarto dell’immagine dista più di ΔE 20 da ogni colore attivo della tavolozza, per esempio: «Il 32% dell’immagine non ha un colore vicino in questa tavolozza, soprattutto toni scuri. Valuta di aggiungere un filamento scuro.» Nessuna corrispondenza può recuperare toni che mancano alla tavolozza; aggiungere o attivare un colore più vicino sì. La nota è solo informativa: non cambia nulla e scompare dopo Annulla, qualsiasi altra modifica dell’immagine o una modifica alle tavolozze spuntate o ai loro colori. La percentuale conta solo i pixel visibili, così come sono dopo il passaggio Algoritmo.

Le **Tavolozze dei fornitori** sono riferimenti non ufficiali di nomi e colori esadecimali. Non sono integrate: apri il menu **Importa** nel riquadro **Tavolozza**, scegli **Tavolozze della community…** e scarica le linee che usi. Vedi [Profili e tavolozze della community](community-profiles#downloading-a-supplier-palette). I valori esadecimali provengono dalle fonti citate qui e possono differire dai colori sulle pagine dei produttori. Le tavolozze non garantiscono disponibilità attuale né colore stampato. Per esempio Bambu usa la [tabella esadecimale dei filamenti Bambu Lab](https://store.bblcdn.com/s7/default/1084369ef84345bbaa5d704a492954e0/Bambu_PLA_Basic_Hex_Code.pdf). Kromacut non è affiliato né approvato dai produttori.

Consulta le schede prodotto dei produttori. [Polymaker Panchroma Basic PLA](https://shop.polymaker.com/products/panchroma-pla) · [Prusament PLA](https://prusament.com/materials/pla/) · [Prusament PETG](https://prusament.com/materials/prusament-petg/) · [SUNLU PLA Classic](https://www.sunlu.com/products/pla-classic-filament) · [ELEGOO PLA (RFID)](https://www.elegoo.com/products/pla-filament-1-75mm-colored-1kg)

I valori di colore delle palette Polymaker, Prusament e SUNLU provengono dall'[Open Filament Database](https://github.com/OpenFilamentCollective/open-filament-database/tree/1c19d5088fbc19a434c426aae2006f7a3a4348d9). I valori di ELEGOO PLA (RFID) provengono da [Ganja Panda's community transcription of ELEGOO RFID color codes](https://github.com/Ganja-Panda/Elegoo-Centauri-Carbon-Series/blob/0290cfda6817c00e55c5f93b6de7d53dea42883f/README.md#-hueforge--elegoo-pla-filament-data). Entrambe le fonti sono sotto licenza MIT.

Le tavolozze integrate sono di sola lettura: clonale per personalizzarle. Una tavolozza dei fornitori scaricata è tua e puoi modificarla. Usa separatamente la [calibrazione dei filamenti](calibration-theory) per il comportamento reale di bobine e strati.

## Tavolozze personalizzate

| Controllo | Cosa fare |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Crea tavolozza | Assegna nome e almeno un colore valido abilitato. Diventa l’unica tavolozza spuntata. **Dall’immagine** aggiunge i colori di un’immagine con al massimo 256 colori, prima i più usati. **Incolla** aggiunge i codici esadecimali o il link coolors.co che hai copiato. |
| Modifica tavolozza | Cambia la tavolozza, non i pixel correnti. Applica poi quantizzazione. |
| Aggiungi | Aggiunge selettore, esadecimale e nome facoltativo. Validi `#RGB` o `#RRGGBB`; righe non valide escluse al salvataggio. |
| Nome facoltativo | Etichetta il colore, per esempio con la bobina. Non cambia la corrispondenza. |
| Occhio | Disabilita senza cancellare. Deve rimanere almeno un colore valido attivo. |
| Maniglia di trascinamento | Sposta il colore su o giù nella tavolozza. Da tastiera, premi Spazio, usa le frecce, poi premi di nuovo Spazio. |
| Rimuovi riga | Cancella la riga; non puoi rimuovere l’ultima. |
| Clona | Copia una tavolozza diversa da Automatico in una modificabile, preservando nomi e disabilitazioni. |
| Importa | **Da file…** legge `.kpal` e segnala importati, sovrascritti, duplicati o rinominati. Spunta solo la prima importata quando applicabile. **Tavolozze della community…** scarica una tavolozza dei fornitori. |
| Esporta | Salva la personalizzata in `.kpal`, con nomi e disabilitati. Clona prima le integrate per una copia modificabile. |
| Elimina tavolozza | Rimuove il salvataggio e toglie la spunta; se nient’altro è spuntato, Tavolozza torna ad Automatico. Non cancella pixel. |
| Salva / Annulla | Conferma o scarta la bozza. |

Modifica, Clona, Esporta ed Elimina agiscono su una sola tavolozza, quindi sono disponibili solo con esattamente una tavolozza spuntata. Modifica, Esporta ed Elimina sono nel menu **⋯**. **Le mie bobine (5/8)** significa cinque colori abilitati su otto. Partecipano solo gli abilitati. Tavolozze e spunte si salvano localmente: esporta copie prima di cancellare dati. Sono separate dai [profili filamenti](settings-and-controls#filament-profile-files).

## Colori dell’immagine

Descrive la sorgente, non regolazioni live non incorporate. Il contatore esclude trasparenza completa. Le descrizioni mostrano esadecimale, alfa e pixel. Alfa diversi possono creare voci separate con stesso RGB. Immagini molto colorate hanno una lista limitata, non ogni colore fotografico.

I colori sono elencati dai **Più usati**. La barra sotto ogni campione confronta il suo numero di pixel con il colore più usato su scala a radice quadrata, così i colori poco usati restano visibili. Passando sopra o mettendo a fuoco un campione compaiono sotto i colori il suo esadecimale, un nome semplice come Oliva e la sua percentuale dell’immagine; il suggerimento del campione aggiunge il numero di pixel. I pixel trasparenti non contano nella percentuale. **Tonalità** raggruppa invece i colori per tonalità. Il pulsante elenco mostra un elenco compatto con esadecimale, nome, barra e percentuale di ogni colore; lì la lunghezza della barra è proporzionale alla percentuale. Oltre 256 colori i nomi vengono omessi. Entrambe le scelte vengono ricordate.

Passare sopra, mettere a fuoco o aprire un campione attenua tutti gli altri colori nell’immagine, così vedi dove è usato quel colore. **Scegli dall'immagine** trasforma il puntatore in un contagocce: fai clic su un pixel per aprirne il colore. Premi Esc per smettere di scegliere.

Fai clic su un campione per aprire **Unisci a…** per quel colore, con la sua percentuale dell’immagine; passa sopra la percentuale per vedere il numero di pixel. Il pulsante accanto all’esadecimale lo copia. Suggerisce in un solo elenco dove potrebbero andare i pixel, con il colore più vicino per ΔE (CIEDE2000, più l’eventuale differenza di alfa) per primo. Il segno con due cerchi, **Confinanti nell'immagine**, indica i colori che condividono un bordo con esso (per un tono di sfocatura, le regioni tra cui si trova). Puoi anche fare clic sull’immagine per scegliere qualsiasi colore come destinazione. Mentre è scelta una destinazione, l’immagine mostra l’anteprima dell’unione, con un piccolo ingrandimento prima/dopo; nulla cambia finché non fai clic su **Unisci a #…**, che è un solo passo Annulla. Esc o il pulsante di chiusura la scartano.

Per unire più colori insieme, scegli **Unisci più colori** e selezionali, oppure tieni premuto Ctrl (⌘ su Mac) e fai clic su ciascuno. Maiusc+clic seleziona tutto ciò che sta tra due campioni. Poi scegli quale tenere: **Unisci a #…** vi sposta tutti gli altri in un solo passo Annulla.

**Ricolora…** apre **Modifica colore** per qualsiasi nuovo colore. Usa RGBA o esadecimale, poi Applica. Sei cifre cambiano RGB mantenendo l’alfa corrente; otto includono alfa esplicito. Usa il controllo trasparenza o un suffisso alfa quando l’opacità conta.

![Sostituzione opaca ricolora ogni corrispondenza esatta, alfa zero rimuove pixel e un’unione sposta i pixel di un colore in un altro senza tagliare fori.](35_swatch_operations.svg)

| Azione | Cosa cambia |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Applica colore opaco | Sostituisce tutte le corrispondenze RGB/alfa esatte, incluse regioni scollegate. |
| Applica alfa trasparente | Rimuove corrispondenze dall’immagine e sagoma. Scompaiono anche pixel uguali nel soggetto. |
| Applica al campione trasparente | Sostituisce tutti i pixel trasparenti, potendo creare sfondo o riempire fori. |
| Unisci a un altro colore | Sposta solo i pixel di quel colore al colore e all’alfa esatti della destinazione. Nulla viene riquantizzato, con qualsiasi numero di colori: gli altri colori, anche semitrasparenti, restano esattamente com’erano. Unire al campione trasparente rimuove i pixel. |
| Chiudi / Esc | Scarta la modifica non confermata. |

Ricolorare e unire cambiano ogni corrispondenza esatta nell’intera immagine. Usa [Riempimento o Gomma](loading-images#touch-up-pixels) per modifiche locali.

Le istruzioni manuali sono disattivate oltre 64 colori non trasparenti. Una tavolozza minore semplifica anche sotto tale limite, ma meno obiettivi non significa automaticamente meno cambi della pittura automatica.

### Filamenti più vicini

Fai clic su un campione opaco e scegli **Filamenti più vicini…** per elencare i dieci filamenti di riferimento più vicini a quel colore secondo il ΔE (CIEDE2000), dal più vicino. I colori semitrasparenti e trasparenti non lo offrono. I menu **Marca** e **Materiale** restringono l’elenco. I colori di riferimento sono i colori attivi delle tavolozze dei fornitori che hai scaricato, quindi scarica prima i marchi che puoi acquistare.

Fai clic su un suggerimento per sceglierlo per quel colore e fai di nuovo clic per annullare la scelta. Puoi scegliere filamenti per più colori; **Filamenti scelti** li elenca e l’immagine li mostra tutti in anteprima dal vivo. **Applica** sostituisce ogni pixel completamente opaco di ciascun colore scelto con il colore del suo filamento a piena risoluzione, in un unico passaggio annullabile; i pixel semitrasparenti con lo stesso RGB restano come sono. Finché è aperto uno strumento di ritocco o dei bordi, l’anteprima è nascosta e **Applica** attende che tu chiuda lo strumento. **Cancella** scarta le scelte, come qualsiasi altra modifica all’immagine. **Salva come tavolozza** salva i colori dei filamenti scelti, con i nomi di marca e colore, come tavolozza personalizzata; i filamenti con lo stesso colore esadecimale vengono salvati una sola volta. Le tavolozze selezionate e il numero di colori restano invariati: seleziona la nuova tavolozza nell’elenco **Tavolozza** quando vuoi usarla.

I colori di riferimento sono campioni sRGB approssimativi tratti dalle cartelle colori dei marchi, non previsioni di stampa calibrate. Lo schermo, lo spessore degli strati e i colori sottostanti cambiano l’aspetto di un filamento stampato. Usa i suggerimenti per una prima selezione di bobine, poi controlla un campione stampato. Per colori previsti dai tuoi filamenti misurati, usa [Pittura automatica](auto-paint).

## Soglie di luminosità in tempo reale

Nella scheda **Strumenti**, sotto **Colori dell'immagine**, apri **Soglie di colore** per assegnare la luminosità dell’immagine a 2–64 colori. Se l’immagine ha già 8 colori o meno, l’editor parte da quei colori, dal più scuro al più chiaro. Le immagini non ancora ridotte partono da nero, grigio e bianco.

Trascina i triangoli bicolore, sposta con i tasti freccia il triangolo selezionato oppure inserisci limiti da 1 a 255. Un pixel esattamente su un limite va nella fascia più chiara. Imposta ogni colore con il suo campione o il campo esadecimale, oppure scegli una tavolozza in **Tavolozze salvate / di marca** per usarne i colori dal più scuro al più chiaro. Aumentando il **Numero di colori** i tuoi colori restano e quelli nuovi vengono sfumati tra di essi. Diminuendolo resta il colore più chiaro e vengono eliminati i colori appena sotto di esso. Cambiare il numero, o scegliere una tavolozza con un numero di colori diverso, distribuisce di nuovo i limiti in modo uniforme. Un numero digitato si applica quando premi Invio o esci dal campo; le frecce del campo lo applicano subito. **Distribuisci le soglie in modo uniforme** reimposta i limiti, e a ogni apertura dell’editor ripartono distribuiti in modo uniforme. La curva sopra i triangoli mostra quanta parte dell’immagine ha ciascuna luminosità. Fai clic in un avvallamento per portarvi il triangolo più vicino.

L’anteprima ridotta si aggiorna mentre sposti un triangolo. **Mostra originale** confronta con l’immagine regolata prima dell’assegnazione delle fasce. **Applica soglie** rende effettivo il risultato a piena risoluzione, mantiene i pixel trasparenti e semitrasparenti e aggiunge un passaggio annullabile. Incorpora le regolazioni attive e azzera i loro cursori, come fa **Applica** nel pannello Regolazioni. **Annulla** o Esc scarta la bozza e interrompe un’applicazione in corso.

Successivo: [Rimozione dithering e pulizia](dedithering-cleanup).
