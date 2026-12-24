---
title: Modalità 3D
slug: 3d-mode
order: 60
description: Dimensioni fisiche, pile di colori manuali, mesh e controlli dell’anteprima.
---

# Modalità 3D

La modalità 3D trasforma i colori dell’immagine in strati fisici. Prepara l’immagine in 2D, scegli dimensioni e metodo di stampa, quindi fai clic su **Crea modello 3D**. Cambiare un’impostazione non rigenera automaticamente il modello visualizzato.

Usa **Pittura automatica** per prevedere le miscele dei tuoi filamenti reali e trovare una pila adatta all’immagine. Usa **Manuale** per scegliere personalmente l’ordine dei colori e gli spessori. A un avvio da zero il 3D si apre su **Pittura automatica**; in seguito Kromacut ricorda quello usato per ultimo. Nessun metodo aziona la stampante: esporta il modello e controllalo nello slicer.

## Impostazioni di stampa 3D

La scheda mostra **Dimensione pixel** e **Larghezza linea**, poi **Altezza dello strato** e **Primo strato**, in una griglia due per due con l’unità di misura dentro ciascun campo. In una barra laterale stretta i campi si dispongono in un’unica colonna. Passa il puntatore o tocca la ⓘ accanto a **Mesh levigata** per una breve spiegazione del suo effetto.

| Controllo | Effetto sul modello | Cosa controllare |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Dimensione pixel** | Millimetri per pixel dell’immagine in entrambe le direzioni orizzontali. | La riga **Modello** sotto i campi stima larghezza, altezza e profondità fisiche prima della generazione. |
| **Altezza dello strato** | Il passo verticale regolare usato per altezze e cambi. | Deve corrispondere allo slicer. Strati più sottili offrono altezze più precise, non linee di estrusione più strette. |
| **Primo strato** | Il primo passo sopra il piatto. | Va impostata separatamente. Il primo colore deve essere spesso almeno quanto il maggiore tra altezza regolare e altezza del primo strato. |
| **Larghezza linea** | Larghezza di estrusione usata dai controlli dei dettagli stampabili e dal dithering dell’altezza della pittura automatica. | Usa la larghezza di linea prevista dallo slicer, non il diametro dell’ugello o la dimensione pixel. Non modifica il profilo della stampante. |
| **Mesh levigata** | Trasforma i bordi a gradini dei pixel in contorni connessi levigati. | Modifica la geometria esportata, non solo l’illuminazione. Non aggiunge dettagli all’immagine e non stira la superficie. |
| **Cambi filamento** | Indica come la stampante cambia filamento. Con **A mano** il 3MF fa una pausa a ogni cambio. | Cambia il 3MF, non il modello, quindi non serve ricostruire. Vedi [Pause per i cambi a mano](generating-exporting-output#pauses-for-swaps-by-hand). |
| **Reimposta** | Ripristina 0,1 mm/pixel, strati regolari da 0,12 mm, primo strato da 0,2 mm, larghezza della linea da 0,42 mm e levigatura disattivata. | Riporta anche gli spessori manuali al minimo, mantenendo l’ordine attuale dei colori. I cambi filamento tornano su **Automatico**. |

### La dimensione pixel non è la dimensione dell’ugello

Un’immagine larga 1.000 pixel a **0,1 mm/pixel** produce un modello largo circa **100 mm**. A **0,2 mm/pixel**, diventa largo circa **200 mm** mantenendo esattamente gli stessi pixel. I margini esterni trasparenti sono esclusi dai limiti del modello.

![La stessa griglia di immagine diventa fisicamente più grande aumentando la dimensione pixel; ridimensionare l’immagine modifica invece il numero di pixel.](10_physical_size.svg)

_Schema. Dimensioni XY, risoluzione dell’immagine e larghezza di estrusione sono controlli separati._

Per mantenere una larghezza di 100 mm con 2.000 pixel, usa **0,05 mm/pixel**. Più pixel possono descrivere bordi più fini, ma la stampante conserva il limite della larghezza di estrusione. Imposta **Larghezza linea** nelle **Impostazioni di stampa 3D**, quindi usa l’[anteprima dei dettagli stampabili](auto-paint#printable-detail) della pittura automatica per esaminare questo limite.

Aumentare la dimensione pixel non riduce il numero di pixel né rende intrinsecamente più economica la generazione della mesh. Per una generazione più leggera, ridimensiona o ritaglia in [modalità 2D](loading-images), oppure semplifica la tavolozza.

### Larghezza effettiva della linea

Copia la larghezza di estrusione prevista dallo slicer in **Larghezza linea**. Accetta valori da 0,1 a 2 mm. Reimpostare le **Impostazioni di stampa 3D** la riporta a 0,42 mm insieme agli altri valori predefiniti della sezione. Modificare questo campo non cambia il profilo della stampante.

La pittura automatica usa questa larghezza per l’anteprima degli avvisi di larghezza, la pulizia facoltativa dei puntini di colore isolati e la dimensione dei blocchi del dithering dell’altezza. I controlli per esaminare gli avvisi o escludere i puntini isolati restano in [Pittura automatica](auto-paint#printable-detail). Un avviso non significa che un dettaglio verrà rimosso o non sia stampabile.

### Altezze degli strati e limiti validi

Con un **primo strato da 0,20 mm** e **strati regolari da 0,08 mm**, le sommità degli strati si trovano a 0,20, 0,28, 0,36 e 0,44 mm. Non a 0,08, 0,16, 0,24 e 0,32 mm. Kromacut allinea gli spessori dei colori a questa griglia.

Se il **Primo strato** è più sottile dell'**Altezza dello strato**, Kromacut usa invece uno strato normale come primo strato, e una nota sotto i campi lo segnala. Con un primo strato di 0,10 mm e strati normali di 0,30 mm, le sommità degli strati sono a 0,30, 0,60 e 0,90 mm. Il modello, le istruzioni di stampa e le impostazioni dello slicer nel 3MF usano tutti questo primo strato, quindi ogni cambio di colore inizia su uno strato dello slicer. Per un STL, imposta il primo strato dello slicer sullo stesso valore.

Cambiare **Altezza dello strato** reimposta gli spessori manuali al nuovo passo regolare, poi applica il minimo del primo colore. Cambiare **Primo strato** reimposta il primo colore al nuovo minimo. Imposta questi valori prima di regolare i cursori e ricontrolla il piano se cambiano.

I campi accettano intervalli ampi: 0,01–10 mm/pixel per la dimensione pixel, 0,01–10 mm per l’altezza dello strato e 0–10 mm per il primo strato. Sono limiti di immissione, non impostazioni consigliate per la stampante; il primo colore viene comunque allineato al minimo fisico. Usa valori supportati da ugello, materiale e slicer. Un’altezza più fine modifica le ricette disponibili nella pittura automatica; non rende automaticamente compatibile la calibrazione esistente.

### Profili di stampa

Un **profilo di stampa** salva una volta le impostazioni del tuo slicer e le scrive in ogni 3MF. Senza, lo slicer apre il file con una stampante **Kromacut** generica e valori di fabbrica al posto delle tue impostazioni abituali.

1. Nel tuo slicer, prepara un progetto qualsiasi con la stampante e il processo che usi di solito e salvalo come 3MF.
2. In **Impostazioni di stampa 3D**, fai clic su **Salva** accanto a **Nessun profilo di stampa**.
3. Fai clic su **Leggi da un progetto dello slicer** e scegli quel file. Dai un nome al profilo e salvalo.

Il 3MF si apre quindi con i tuoi preset di stampante e processo, e cambiano solo le impostazioni compilate qui. Ogni impostazione è facoltativa: se vuota mostra **Dallo slicer** e mantiene il valore del tuo preset. I nuovi profili partono da 1 perimetro e riempimento al 100%, che rendono pieni gli strati di colore. I filamenti senza un preset proprio usano quello del primo filamento di quel progetto.

Funziona in Bambu Studio, OrcaSlicer e Snapmaker Orca, se i preset sono installati nello slicer che apre il file. Bambu Studio ignora un profilo che non indica preset. File STL, stampe di calibrazione e PrusaSlicer non usano i profili di stampa.

Scegliere un profilo imposta anche **Altezza dello strato**, **Primo strato** e **Larghezza linea**, se il profilo li contiene. Puoi ancora modificarli; **Salva** mantiene la modifica nel profilo. Il menu **⋯** modifica, duplica ed elimina i profili e li condivide come file `.kprint`. Un progetto mantiene il profilo con cui è stato salvato.

Un profilo può contenere anche il tuo **Piano**, letto dallo stesso file o inserito a mano. L’anteprima 3D lo disegna intorno alla stampa e avvisa quando la stampa è troppo grande, anche ruotata di 90°. I download non cambiano.

## Modalità manuale

**Altezze degli strati colore** elenca i **Colori dell’immagine** non trasparenti. Ogni riga contiene una maniglia di trascinamento, un campione colore, un cursore dello spessore e lo spessore in strati e millimetri. Questo valore è lo spessore della sequenza di quel colore, non l’altezza assoluta della sua sommità. Una sequenza può occupare più strati dello slicer.

![Tre sequenze manuali formano altezze cumulative; aumentare una sequenza inferiore alza ogni superficie successiva.](11_manual_layers.svg)

_Sezione schematica. Una superficie di un colore successivo contiene sotto di sé le sequenze precedenti._

Per esempio, imposta il nero a **0,20 mm**, il rosso a **0,16 mm** e il bianco a **0,08 mm**, con strati regolari da 0,08 mm. Le regioni nere terminano a 0,20 mm, quelle rosse a 0,36 mm e quelle bianche a 0,44 mm. Il rosso inizia allo strato 2 dello slicer; il bianco allo strato 4. Verifica le istruzioni generate e l’interpretazione dello slicer prima di stampare.

### Riordinare i colori

Trascina le righe dall’alto verso il basso nell’ordine di stampa. La prima riga parte dal piatto. Le righe successive si stampano sopra le precedenti solo dove l’immagine lo richiede, formando un rilievo a gradini. Spostare un colore cambia il materiale sottostante, l’altezza della superficie e la sequenza dei cambi. Una riga spostata al primo posto viene alzata al minimo del primo strato quando necessario. Il pulsante di ordinamento dispone tutti i colori dal più scuro al più chiaro, dal più chiaro al più scuro o per uso, e mantiene il numero di strati di ciascuno.

L’anteprima e l’esportazione manuali usano i colori dell’immagine, non il modello HD della pittura automatica. Uno strato sottile di rosso sul nero può risultare più scuro del campione anche se l’anteprima manuale appare rossa. Scegli materiali e spessori di conseguenza.

### Regolare e reimpostare gli spessori

Trascina un cursore e rilascialo per confermare. Oppure fai clic sull’altezza e digitala: si allinea a strati interi. Le sequenze successive avanzano per passi pari a **Altezza dello strato**. La prima parte dal proprio minimo e aggiunge passi regolari. Aumentare una sequenza inferiore alza tutte le superfici successive e sposta i loro cambi, non solo le regioni dove il colore inferiore resta visibile. **Strati per colore**, in alto, assegna a ogni colore lo stesso numero di strati.

La reimpostazione di **Altezze degli strati colore** ordina dal più scuro al più chiaro per luminanza e assegna gli spessori minimi. È diversa dalla reimpostazione delle **Impostazioni di stampa 3D**, che modifica anche i parametri fisici di stampa ma conserva l’ordine.

I controlli manuali e le istruzioni di cambio supportano **64 colori**. Riduci le tavolozze più grandi in 2D. I pixel completamente trasparenti non creano materiale, non un fondo bianco. Le isole opache scollegate restano pezzi separati se l’immagine non le collega.

## Mesh levigata

Con la levigatura disattivata, i contorni seguono la griglia quadrata dei pixel. Attivandola, i bordi connessi vengono levigati in una geometria saldata. La differenza viene esportata: non è un filtro dell’anteprima.

Ammorbidisce i contorni del modello nell’anteprima e nelle esportazioni. Media mantiene la levigatura originale. Ricostruisci per applicare.

| Intensità | Utilizzo |
| --- | --- |
| **Nessuna** | Pixel art, bordi esatti della griglia o generazione più rapida. |
| **Minima** | Pulizia leggera degli angoli frastagliati. |
| **Media** | Il risultato familiare della precedente impostazione attiva. |
| **Intensa** | Levigatura più intensa lungo i contorni, compresi i gradini residui, con lo stesso limite di spostamento di Media. |

Lo spostamento rimane inferiore a mezzo pixel. Ricostruisci il modello e controlla l’anteprima nello slicer. Le impostazioni attiva/disattiva diventano Media/Nessuna.

![Confronto tra contorni diagonali a gradini e levigati sulla stessa griglia sorgente.](12_smooth_boundaries.svg)

_Confronto schematico dei contorni, non una simulazione dello slicer._

Usala per contorni curvi o diagonali che appaiono troppo scalettati. Lasciala disattivata per pixel art intenzionale o bordi esatti sulla griglia. Nessuna delle due scelte ripara dettagli troppo piccoli da stampare o inventa risoluzione assente nella sorgente.

Mesh levigata funziona anche con [Pittura piatta](flat-paint). Entrambi gli orientamenti mantengono una lastra piatta e confini condivisi tra colori; scegli un’intensità e ricrea il modello.

## Pittura automatica

La pittura automatica accetta colori reali dei filamenti e **Distanza di copertura (HD)**, prevede le miscele e associa i colori dell’immagine ad altezze stampabili. Leggi [Controlli della pittura automatica](auto-paint) per tutti i controlli di filamenti, corrispondenza, dettagli e affidabilità.

La scheda raggruppa le impostazioni in **Filamenti**, **Dimensioni**, **Corrispondenza colori**, **Metodo di stampa** e **Ottimizzatore**. **Strato di base** e **Materiale nascosto** si trovano insieme sopra **Ottimizzatore**. Passa il puntatore sull’ⓘ accanto a un’impostazione o toccalo per una breve spiegazione. Al suo interno, **Scopri di più** apre la sezione corrispondente della guida.

## Calibrare la distanza di copertura del filamento

**Calibra**, sotto l’elenco dei filamenti, apre **Distanza di copertura**, **Prova di tavolozza** e **Matrice di pile**. Segui [Flussi di calibrazione](calibration-workflows) per stampare e registrare i risultati, oppure [Teoria della calibrazione](calibration-theory) per il modello ottico.

## Profili filamenti

I profili salvano set di filamenti con nome e dati compatibili. Le modifiche non salvate non vengono scritte automaticamente nel profilo selezionato. Vedi [Filamenti e profili](auto-paint#filament-profiles) e [file dei profili](settings-and-controls#filament-profile-files).

### Profili della community

**Importa → Profili della community…** scarica profili filamento condivisi da altri utenti, come **Snapmaker U1 · SnapSpeed PLA** con pile misurate a 0,08 mm. Vedi [Profili della community](auto-paint#community-profiles).

## Altezza massima

Il limite accorcia le transizioni della pittura automatica su confini validi degli strati, ma non può rimuovere la base opaca, a meno che non sia impostato uno **Strato di base**. Leggi [Altezza massima](auto-paint#max-height), compresa l’avvertenza sul supporto trasparente della pittura piatta.

## Dettagli stampabili

Imposta **Larghezza linea** nelle **Impostazioni di stampa 3D**, quindi usa **Anteprima** nella pittura automatica per esaminare le regioni sottili dei colori sorgente. **Escludi puntini di colore isolati** sostituisce facoltativamente i colori usati solo in minuscoli puntini circondati da un altro colore, mantenendo linee sottili e dettagli collegati. Gli avvisi e i conteggi dei pixel effettivamente esclusi sono mostrati separatamente. Vedi [Dettagli stampabili](auto-paint#printable-detail).

## Corrispondenza colori avanzata

Cerca ordini dei materiali con ripetizioni e scegli in **Dettaglio** come trattare le sfumature: **Mantieni sfumature**, **Colori più vicini**, **Dithering** o **Separazione dei colori**. Vedi [Corrispondenza colori avanzata](auto-paint#enhanced-color-matching).

## Pittura piatta

Crea una lastra multimateriale anziché un rilievo a gradini, con la faccia in giù su un supporto trasparente oppure con la faccia in su senza supporto. Leggi [Pittura piatta](flat-paint) prima di esportare, perché direzione di osservazione e assegnazioni degli oggetti sono importanti.

## Impostazioni ottimizzatore

**Algoritmo**, **Priorità delle regioni**, **Area importante**, **Dettaglio delle transizioni** e **Seme** regolano la corrispondenza, non la velocità della stampante. Vedi [Impostazioni ottimizzatore](auto-paint#optimizer-settings).

## Zone di transizione e affidabilità

Dopo il calcolo della pittura automatica, alterna il riquadro destro tra **Modello 3D** e **Risultati**. Una piccola etichetta **Obsoleto** segnala un modello che non corrisponde più alle impostazioni e indica che cosa è cambiato; non blocca mai il modello. Le zone descrivono sequenze fisiche; l’affidabilità descrive dati disponibili e limiti del modello, non la precisione di stampa misurata. Vedi [Vista dei risultati](auto-paint#results-view) e [Leggere il risultato](auto-paint#transition-zones-and-confidence).

## Prova di tavolozza

Confronta un provino stampato con colori selezionati dell’immagine e registra quali candidati corrispondono. Vedi [Flussi di calibrazione](calibration-workflows#palette-proof-compare-artwork-colors).

## Matrice di pile

Fotografa una tavola di ricette salvata, verifica l’allineamento e salva i colori misurati per pile compatibili. Vedi [Flussi di calibrazione](calibration-workflows#stack-matrix-photograph-known-recipes).

## Controlli dell’anteprima

Trascina con il pulsante principale del mouse per orbitare, usa la rotellina per lo zoom e trascina con il pulsante secondario per spostare la vista. Muovere la camera non cambia mai le dimensioni fisiche. La griglia sotto il modello ha quadretti di 10 mm per stampe fino a 400 mm. Accanto al modello c’è una piccola copia dell’immagine 2D; chiudila con la **✕** e riaprila dallo stesso angolo. Tieni il mouse fermo sulla stampa per vedere strato, altezza e filamento in quel punto.

**Inclinata**, **Dall'alto**, **Frontale** e **Dal basso** passano a una vista. **Dal basso** mostra il disegno di una stampa di pittura piatta con la faccia in giù. Trascinando di lato, la stampa ruota sul suo piatto. **Adatta il modello alla vista** adatta l’ultima vista scelta. Larghezza e profondità sono scritte lungo i bordi della stampa. **Schermo intero** nasconde le impostazioni; premi Esc per farle tornare. Fai clic sulla piccola immagine per vedere l’immagine 2D in grande sopra il modello. Fai doppio clic su un punto del modello per centrarlo e avvicinarti; fai doppio clic accanto al modello per adattarlo di nuovo.

La fotocamera rimane appena fuori dal modello in entrambe le proiezioni. Lo zoom ortografico è limitato affinché la fotocamera rimanga fuori anche passando alla prospettiva.

| Controllo della barra | A cosa serve | Effetto sulla stampa |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Colori fedeli** | Confrontare i campioni selezionati senza illuminazione di scena o mappatura tonale cinematografica. | Solo anteprima. Dipende comunque dal modello e dallo schermo; non convalida la calibrazione. |
| **Ombreggiato** | Esaminare rilievo e forma illuminati. | Solo anteprima; l’illuminazione cambia il colore apparente. |
| **Trasparente** | Vedere gli strati sovrapposti. | Solo anteprima; non rende trasparente il filamento. |
| **Reticolo** | Esaminare i bordi dei dettagli colorati per strato. | Solo anteprima; non sono percorsi di estrusione. |
| **Altezza** | Vedere meglio un rilievo basso, nel menu della vista. | Solo anteprima. Le esportazioni mantengono l’altezza reale. |
| **Colori anteprima** | Scegliere tra i **Colori fusi** simulati dalla pittura automatica e i **Colori dei filamenti** reali. | Solo anteprima. Le esportazioni mantengono le assegnazioni reali dei materiali. |
| **Cambio camera** | Passare dalla profondità prospettica all’allineamento ortografico senza scorcio. | Solo anteprima. Angolo di vista e zoom vengono mantenuti tra le modalità. |
| **Annulla / Ripeti** | Percorrere la cronologia condivisa delle modifiche all’immagine. | Non annulla i campi 3D o le modifiche ai filamenti. Rigenera dopo una modifica all’immagine. |
| **Salva un’immagine** | Scaricare il modello così come lo vedi in un PNG con sfondo trasparente, ritagliato alle sue dimensioni. Puoi tenere lo sfondo, aggiungere il piano e le misure o raddoppiare la risoluzione. | Nessuno. |
| **Scarica** | Esportare lo STL o il 3MF generato. | Usa l’ultimo modello generato, non le impostazioni della barra laterale non applicate. |

La modalità di visualizzazione e la scelta tra **Colori fusi** e **Colori dei filamenti** vengono ricordate. **Colori anteprima** appare solo per un modello della pittura automatica già generato.

## Anteprima degli strati

Trascina le maniglie inferiore e superiore della barra in basso per isolare un intervallo di altezze. Le posizioni si agganciano alla griglia degli strati. Passa sopra i segmenti dei materiali per informazioni sull’inizio o sui cambi. **Riproduci gli strati** impila la stampa uno strato alla volta, e la barra indica lo strato attuale e il suo filamento. I numeri sotto la barra sono gli strati in cui cambia il filamento. Le frecce accanto alla riproduzione spostano di uno strato. Il numero accanto è la velocità di riproduzione: 1×, 2× o 4×. **Mostra un solo strato**, alla fine della barra, nasconde tutti gli altri; la riproduzione, le frecce e le maniglie li scorrono uno a uno.

Porta il focus su una maniglia e usa le frecce per spostarti di uno strato stampato alla volta. Maiusc+freccia o Pag Su/Giù sposta di dieci strati; Home/Fine raggiunge un limite dell’intervallo. Le maniglie non possono incrociarsi.

![Le maniglie di taglio nascondono strati per esaminarli, ma l’esportazione contiene comunque il modello completo.](19_preview_only.svg)

_Schema. Nascondere uno strato sullo schermo non lo elimina mai dall’esportazione._

La pittura piatta ha una traccia semplice perché più materiali possono occupare lo stesso strato stampato. Orbita sotto la disposizione predefinita a faccia in giù per vedere l’immagine.

Un calcolo della pittura automatica fallito può lasciare visibile l’ultima generazione riuscita. Non considerarla una prova che le nuove impostazioni abbiano funzionato. Le istruzioni di stampa usano l’istantanea generata, quando esiste. Risolvi l’errore, genera nuovamente, poi esamina ed esporta.

Prosegui con: [Controlli della pittura automatica](auto-paint), [Pittura piatta](flat-paint) o [Generazione ed esportazione](generating-exporting-output).
