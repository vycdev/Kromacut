---
title: Controlli della pittura automatica
slug: auto-paint
order: 62
description: Dati dei filamenti, dettagli stampabili, corrispondenza, limiti di altezza e affidabilità.
---

# Controlli della pittura automatica

La pittura automatica prevede l’effetto di strati sottili di filamento sovrapposti e sceglie altezze stampabili per l’immagine preparata. Più colori visibili possono derivare da spessori diversi dello stesso filamento fisico. Venti colori nell’immagine, quindi, non richiedono necessariamente venti bobine.

La pittura automatica è la prima scheda del 3D e i nuovi utenti partono da qui. Kromacut ricorda se hai usato per ultimo **Pittura automatica** o **Manuale**. Imposta [dimensioni fisiche, altezze degli strati e larghezza effettiva della linea](3d-mode#3d-print-settings), aggiungi i filamenti che puoi effettivamente caricare, attendi il calcolo, quindi fai clic su **Crea modello 3D**. Le modifiche avviano automaticamente un nuovo calcolo; la geometria visualizzata si aggiorna solo quando generi il modello.

Se non hai ancora filamenti, scegli **Sfoglia i profili della community** per scaricare un [profilo della community](#community-profiles), oppure aggiungi le tue bobine.

## Palette grandi e annullamento

Il tempo di ricerca dipende dai colori di destinazione distinti, non solo dalle dimensioni. Da 1.024 colori, la corrispondenza avanzata mostra indicazioni e attende **Avvia pittura automatica**. Per le foto, prova prima **2D → Riduci i colori → Applica** con 16–32 colori. Disattivare il **Limite totale di ripetizioni** o scegliere **Veloce** e **Compatto** riduce anche il lavoro; queste scelte possono cambiare il risultato. La scorciatoia imposta tutte e tre le opzioni, poi attende l’avvio. Nessun colore viene ridotto automaticamente. La soglia è un avviso basato su ricerche Bilanciato con ripetizioni, non un limite di tempo; anche palette più piccole possono essere lente con ricerche più approfondite o più filamenti. Con **Mantieni sfumature** in **Dettaglio**, il valore predefinito delle nuove configurazioni, i colori simili vengono raggruppati per la ricerca, che quindi parte da sola.

Durante la ricerca dei filamenti, **Annulla pittura automatica** interrompe il processo in background. La ricerca resta ferma fino a **Avvia pittura automatica** o a una modifica delle impostazioni. Anche modificare le impostazioni o passare a 2D annulla il lavoro attivo. La percentuale è approssimativa, non una stima del tempo. L’annullamento non crea un nuovo modello; l’anteprima precedente può restare visibile. Al termine del calcolo, scegli **Crea modello 3D**.

## Dati dei filamenti

| Controllo | Cosa inserire o fare | Effetto |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Aggiungi filamento** | Apri la [libreria filamenti](#filament-library) e seleziona un filamento, oppure creane uno nuovo. | Aggiunge un materiale disponibile, non uno slot fisico della stampante. |
| **Campione colore / Esadecimale** | Scegli il colore opaco del filamento o inserisci il codice esadecimale. | Modifica le miscele e il colore del materiale esportato. Inserisci il colore reale della bobina, non un colore finale desiderato. |
| **Nome** | Assegna alla bobina un’etichetta utile. | La identifica. Un nome vuoto ripristina l’etichetta automatica basata sul colore. |
| **HD** | Distanza di copertura con luce frontale, da 0,01 a 2 mm. | Una HD più corta nasconde prima i colori sottostanti. Una HD più lunga richiede più spessore e trasmette più luce a parità di spessore. |
| **Chip di stato** | Esamina **Stima** (icona della bacchetta magica sui telefoni con schermo stretto) o il livello di affidabilità calibrato; passa sopra per i valori dei canali RGB. Fai clic per aprire il menu HD della riga. | Descrive i dati HD di questa riga, non la precisione dell’intera immagine. |
| **Usa uno dei miei…** | Nel menu del chip di stato, confronta il piano con un filamento che possiedi. | Sostituisce il filamento solo quando accetti. Vedi [Usa uno dei tuoi filamenti](#use-one-of-your-own-filaments). |
| **Calibra questo filamento…** | Nel menu del chip di stato, apri **Calibra** con questo filamento già selezionato. | Registra dati fisici solo per questa bobina. |
| **Stima HD dal colore** | Nel menu del chip di stato, stima la HD dal colore del campione. | È un’ipotesi iniziale, non una misura. |
| **Converti da TD…** | Nel menu del chip di stato, inserisci una distanza di trasmissione convenzionale per litofanie/retroilluminazione e premi **Converti**. | Converte approssimativamente TD × 0,1, arrotonda a 0,01 mm e limita all’intervallo HD. Non convertire nuovamente un valore già espresso in HD. |
| **Rimuovi filamento** | Nel menu del chip di stato, rimuovi la riga. | Quel filamento non è più disponibile. I profili salvati restano invariati fino al salvataggio. |
| **Calibra** | Apri Distanza di copertura, Prova di tavolozza o Matrice di pile. | Registra dati fisici seguendo i [Flussi di calibrazione](calibration-workflows). |

Confermare un valore HD, convertire TD o usare **Stima HD dal colore** cancella la calibrazione HD memorizzata per quella riga. Cambiare il colore di un filamento calibrato rende inattiva la calibrazione e usa una stima ricavata dal colore. Tornare al colore misurato può riattivare la calibrazione conservata, purché nel frattempo non sia stata cancellata o sostituita. Cambiare il nome non costituisce una misura. Nome, marca e colore si modificano nella [libreria filamenti](#filament-library); fai clic sul nome del filamento.

Il comportamento misurato dei canali influenza sia il colore previsto sia lo spessore delle transizioni. Se cambiano materiale o processo, non dare per verificata la vecchia anteprima.

## Libreria filamenti

La libreria elenca ogni filamento una sola volta, per tutti i tuoi profili. Aprila con **Aggiungi filamento**, dal nome di un filamento o con **Libreria filamenti…** nel menu **⋯**. I filamenti dei profili salvati, importati e scaricati vengono aggiunti automaticamente. Quelli di un progetto aperto restano fuori finché non fai clic sul loro nome o non li salvi in un profilo. Stesso nome, stessa marca e stesso colore indicano lo stesso filamento.

- **Seleziona** un filamento per usarlo nel profilo attuale.
- **Nome, marca e colore** appartengono al filamento. Una modifica vale per ogni profilo salvato che lo usa. Un nuovo colore disattiva le misure fatte per quello precedente.
- L’**HD iniziale** viene copiata quando aggiungi il filamento a un profilo. Poi HD e calibrazione appartengono al profilo: calibrare in uno non cambia mai un altro.
- **Importa…** aggiunge i filamenti di un profilo o di un elenco di bobine HueForge senza creare un profilo. **Esporta** salva l’intera libreria come file `.kfil`.
- **Elimina** è disponibile quando nessun profilo usa più il filamento.

### Impostazioni dello slicer

Un filamento può avere impostazioni facoltative dello slicer, scritte nel 3MF per quel filamento. Con **Predefinite** non viene scritto nulla.

- **Profilo dello slicer** indica un profilo filamento che il tuo slicer ha già. Il 3MF si apre con quel profilo e tutte le sue impostazioni, quindi è la scelta più vicina alla tua configurazione abituale. Scrivi il nome esattamente come appare nello slicer.
- **Imposta qui** scrive solo i valori inseriti. Una temperatura del primo strato vuota segue gli altri strati e **Piatto** vale per ogni tipo di piatto.

Se lo slicer non ha il profilo indicato, usa i suoi valori generici. Su una stampante multi-testina ogni testina riceve le impostazioni del filamento con cui inizia. Con **Cambi filamento** su **A mano**, tutta la stampa usa le impostazioni del primo filamento. Bambu Studio legge le impostazioni del filamento solo insieme a un [profilo di stampa](3d-mode#print-profiles) che indica la tua stampante, oppure con i cambi **A mano**. Le stampe di calibrazione non contengono queste impostazioni. Controlla sempre le temperature nello slicer prima di stampare. I filamenti che condividono colore e slot devono avere le stesse impostazioni, altrimenti non ne viene scritta nessuna.

## Usa uno dei tuoi filamenti

Per stampare con un filamento che possiedi al posto di uno della lista, apri il menu del suo chip di stato e scegli **Usa uno dei miei…**. Dopo l’apertura di un progetto, una nota sopra la lista conta i suoi filamenti che non sono nella tua libreria. **Usa il mio…** parte dal primo.

- I filamenti più simili della tua libreria sono in cima, per colore e distanza di copertura. **Simile** significa un colore simile e al massimo il doppio o la metà della HD. Una nota avvisa quando nessuno è simile. **In uso** indica un filamento già nella lista; se lo scegli, resta un filamento in meno.
- La pittura automatica pianifica nuovi strati per il filamento scelto. **Ora** e **Con …** mostrano l’immagine stampata da ciascun piano, prevista come il modello 3D, con la differenza media di colore dall’immagine (ΔE, più basso è meglio), l’altezza e i cambi.
- Un filamento non calibrato è segnalato come meno certo. [Calibralo](calibration-workflows) prima di fidarti dell’immagine.
- Nulla cambia finché non premi **Usa …**. Il filamento prende allora il posto del precedente, anche come strato di base o riempitivo. Un profilo salvato resta com’è finché non lo salvi. **Annulla azione** ripristina il vecchio filamento e il suo piano, finché non modifichi di nuovo la lista.

Funziona solo con la pittura automatica, perché la modalità Manuale stampa i colori dell’immagine e non ha una lista di filamenti. Per un’immagine con moltissimi colori, premi **Avvia pittura automatica** per avviare la pianificazione.

## Profili filamenti

Caricare un profilo salvato sostituisce il set di filamenti di lavoro. **Modifiche non salvate** significa che il set attuale differisce dal profilo selezionato. **Salva** si trova accanto al menu dei profili; il pulsante **⋯** contiene le altre azioni.

| Azione | Risultato |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Salva**                                  | Sovrascrive il profilo selezionato con il set attuale. Disabilitato se non ci sono modifiche. Senza un profilo selezionato, chiede un nome e ne salva uno nuovo. |
| **Salva come nuovo profilo** | Inserisci un nome non vuoto per salvare il set attuale come profilo separato. |
| **Rinomina profilo**                | Cambia l’etichetta senza modificare i filamenti. Non disponibile senza un profilo selezionato. |
| **Importa → Da file…** | Legge `.kfil` nativi, `.kapp` precedenti, JSON o CSV/TSV di bobine HueForge supportati. |
| **Importa → Profili della community…** | Scarica un profilo condiviso da altri utenti. Vedi [Profili della community](#community-profiles). |
| **Esporta come file .kfil**                     | Esporta il set attuale. La versione desktop apre Salva con nome; il browser usa il proprio flusso di download. Annullare non modifica la calibrazione. |
| **Elimina profilo**                | Rimuove il profilo salvato. Esporta prima una copia di sicurezza, se necessaria. |

Se rimuovi soltanto dei filamenti dal profilo selezionato, la pittura automatica mantiene le misure di matrice compatibili per le ricette che usano i filamenti rimasti sia per la base sia per gli strati. Altre modifiche non salvate disattivano i dati di aspetto del profilo. Le prove della tavolozza richiedono il profilo invariato. Esportare queste modifiche crea un profilo con un nome separato, senza i dati di aspetto incompatibili del vecchio set. La calibrazione HD attiva per singolo filamento è distinta dai dati di matrici e prove a livello di profilo. Vedi [compatibilità dei profili e gestione dell’importazione](settings-and-controls#filament-profile-files).

### Profili della community

**Importa → Profili della community…** elenca i profili filamento condivisi tramite il repository GitHub di Kromacut. **Scarica** ne salva uno come tuo profilo e lo seleziona; da quel momento funziona offline e si modifica come qualsiasi altro profilo. Ogni voce indica stampante, ugello, altezze degli strati, sfondo e illuminazione con cui è stata misurata.

Qui trovi anche i vecchi modelli integrati. **Snapmaker U1 · SnapSpeed PLA** include quattro matrici misurate su una U1 con PLA bianco, nero, giallo e rosso, strati da 0,08 mm e primo strato da 0,2 mm; imposta le stesse altezze degli strati per usarle. **Bambu Lab PLA Basic (estimated)** usa colori dichiarati e valori HD stimati: rimuovi i colori che non possiedi e calibra le tue bobine.

Vedi [Profili e tavolozze della community](community-profiles) per il significato dei dettagli e per sapere quando calibrare i tuoi.

## Corrispondenza standard

Con **Corrispondenza colori avanzata disattivata**, Kromacut ordina i filamenti dal più scuro al più chiaro per luminanza e ne calcola le transizioni. Non segue l’ordine di aggiunta delle righe. Anche la mappatura dall’immagine all’altezza usa la luminanza: normalizza la luminosità tra i pixel non trasparenti più scuri e più chiari, colloca quell’intervallo tra la superficie della base e la sommità della pila, poi lo allinea agli strati stampabili. Con uno **Strato di base**, i pixel più scuri vanno alla superficie prevista più scura anziché alla base scoperta, che può essere più chiara. Due tinte diverse con la stessa luminosità possono quindi ricevere la stessa altezza, indipendentemente dalla tinta. Ripetizioni e controlli dell’ottimizzatore sono inattivi.

Usa questa base più semplice per un rilievo guidato dalla luminosità. La corrispondenza avanzata considera il colore dell’immagine sia nella scelta della sequenza dei materiali sia nell’assegnazione dei colori stampabili, quindi è la modalità adatta quando le differenze di tinta sono importanti.

## Altezza massima

Svuota **Altezza massima** o premi **Auto** per usare l’altezza della pila calcolata e allineata agli strati. Il campo accetta da 0,5 a 20 mm. Un limite è un tetto, non un obiettivo, quindi il risultato può essere più basso.

Un limite tra due confini validi degli strati viene arrotondato per difetto. Se le transizioni normali sono troppo alte, Kromacut le comprime e mostra l’altezza automatica per il confronto.

![Le pile automatiche e quelle con altezza limitata mantengono la base opaca mentre le transizioni superiori diventano più corte.](15_transition_height.svg)

_Schema. Le bande colorate identificano sequenze di materiale, non l’aspetto previsto delle miscele._

Senza uno **Strato di base**, la fondazione deve comunque raggiungere circa il 95% di opacità in ogni canale RGB modellato. Un limite insufficiente fa rifiutare la pila, anziché trattare un fondo traslucido come opaco. Aumenta il limite o usa per la fondazione un filamento adatto con HD più corta. Con una base, il primo colore può restare sottile e lasciar trasparire la base, e l’Altezza massima include la base.

La compressione può eliminare colori intermedi utili. Non è un ridimensionamento uniforme di un’immagine altrimenti identica. In **Pittura piatta**, il supporto trasparente è una geometria aggiuntiva e la disposizione del primo strato differisce dal rilievo. Controlla le dimensioni complete del **Modello** e lo spessore nello slicer; Altezza massima non indica lo spessore della lastra comprensivo del supporto.

## Dettagli stampabili

Imposta [**Larghezza linea** nelle **Impostazioni di stampa 3D**](3d-mode#effective-line-width) sulla larghezza di estrusione prevista dallo slicer, non sul diametro dell’ugello o sulla dimensione pixel. L’anteprima degli avvisi di larghezza e la pulizia facoltativa dei puntini isolati della pittura automatica usano la stessa impostazione; i loro controlli restano qui.

Immagina una **striscia viola larga due pixel** su uno sfondo blu. A **0,10 mm/pixel**, la striscia è **larga 0,20 mm**. Se la linea di estrusione prevista è **larga 0,40 mm**, la striscia è più stretta della linea. Kromacut può segnalarla come **a rischio**, ma la mantiene anche con la pulizia attiva. Una regione sottile visibile nell’immagine può far parte di uno strato sottostante di materiale molto più ampio, e i percorsi dello slicer possono conservare dettagli segnalati da questo controllo basato solo sull’immagine.

![Una striscia viola di due pixel è più stretta della larghezza di estrusione prevista. L’ambra è un avviso di larghezza, non un colore di filamento. La pulizia dei puntini isolati mantiene la striscia e sostituisce soltanto un minuscolo puntino rosa circondato dal blu.](13_printable_detail.svg)

_È una stima della larghezza, non un percorso esatto dello slicer. Le barre colorate confrontano le larghezze; i quadrati mostrano l’immagine di esempio._

**Escludi puntini di colore isolati** offre due scelte:

- **Disattivato:** conserva tutti i pixel sorgente nell’ingresso della pittura automatica, comprese tutte le regioni evidenziate.
- **Attivato:** prima della corrispondenza e della generazione del modello, sostituisce solo i colori usati esclusivamente in minuscoli puntini compatti e racchiusi con il colore più ampio che li circonda. L’intera estensione di un puntino deve essere minore della larghezza effettiva della linea e deve esserci un unico colore circostante inequivocabile con una regione più ampia. Se lo stesso colore sorgente compare anche in una linea o in una regione più grande in qualsiasi punto dell’immagine, viene mantenuto ovunque.

Linee sottili, collegamenti diagonali, ramificazioni attaccate a regioni più ampie, dettagli sul bordo dell’immagine e puntini accanto alla trasparenza o a più colori vengono mantenuti. La pulizia non trasforma mai un pixel in un foro e non modifica l’immagine 2D originale. È deliberatamente prudente e può lasciare puntini indesiderati; usa la [pulizia 2D](dedithering-cleanup) per modifiche più estese all’immagine.

Usa **Anteprima** per esaminare:

- **A rischio:** l’ambra indica regioni sottili dei colori sorgente vicine a colori più ampi; il rosa indica regioni sottili senza un vicino più ampio. Gli altri pixel sono attenuati. Sono avvisi, non previsioni che il dettaglio non possa essere stampato.
- **Risultato:** i pixel ricevuti dalla pittura automatica dopo la pulizia facoltativa. Non è un’anteprima dello slicer né una garanzia di stampabilità.
- **Troppo sottili / idonei / esclusi:** la quota dell’immagine che resta ovunque più stretta della larghezza della linea, i pixel che soddisfano le regole dei puntini isolati e il numero effettivamente sostituito. **Pixel segnalati mantenuti** conta esplicitamente gli avvisi che non modificano l’immagine.

Quando vengono esclusi colori di puntini idonei, la pittura automatica usa l’immagine ripulita per contare i colori obiettivo e pianificare la pila. Rimuovere un intero colore obiettivo può cambiare le scelte di corrispondenza altrove, quindi esamina il risultato rigenerato. Una percentuale di avvisi non nulla con **0 pixel esclusi** significa che la pulizia ha conservato tutti i dettagli sorgente.

Dopo aver cambiato l’interruttore, lascia che la pittura automatica completi il calcolo e fai nuovamente clic su **Crea modello 3D**. L’analisi misura regioni connesse dei colori sorgente, non strati fisici di materiale, pareti, riempimento o estrusione a larghezza variabile. Controlla sempre i percorsi generati dallo slicer. Se lì il dettaglio viene davvero perso, aumenta le dimensioni XY del modello, allargalo in 2D oppure scegli una larghezza di estrusione più fine supportata da stampante e slicer.

## Corrispondenza colori avanzata

La corrispondenza avanzata cerca sequenze di materiali per la tavolozza 2D attuale. Può escludere filamenti che non aggiungono copertura utile. Otto bobine disponibili non devono necessariamente produrre otto sequenze. Nelle nuove configurazioni è attiva. Le impostazioni e i progetti già salvati mantengono la loro scelta.

L’ottimizzatore non riduce di nuovo la tavolozza preparata senza dirtelo. Più colori sorgente richiedono più lavoro. Prepara l’immagine in [Riduzione dei colori](reducing-colors), poi valuta in 3D l’aspetto ottenibile.

Disattivare la corrispondenza avanzata disattiva anche **Dettaglio**. I nuovi calcoli annullano quelli precedenti; l’avanzamento è approssimativo. Un calcolo fallito non può ripiegare su una pila manuale non correlata. Un vecchio modello generato può rimanere visibile finché non generi un nuovo risultato valido.

### Limite totale di ripetizioni

Scegli **Disattivato**, oppure fino a **2, 4, 6, 8 o 12 occorrenze aggiuntive** per l’intera pila. Non è un limite per singolo filamento né un numero esatto di cambi. Nero → giallo → nero usa un’occorrenza aggiuntiva del nero. Tornare a un materiale sopra un nuovo fondo crea un’altra possibile sequenza di miscelazione.

![Un limite condiviso di ripetizioni e assegnazioni distinte degli obiettivi, confrontati con l’unione dei colori eliminati.](14_repeats_separation.svg)

_Sequenze e assegnazioni concettuali, non previsioni dei materiali._

Più ripetizioni consentono una ricerca più ampia e potenzialmente più cambi di materiale durante la stampa. Il limite è un tetto. Le sequenze non necessarie possono essere escluse.

### Dettaglio

**Dettaglio** decide cosa succede quando più colori dell’immagine verrebbero stampati uguali.

| Scelta | Effetto |
| --- | --- |
| **Mantieni sfumature** | Il valore predefinito delle nuove configurazioni. Tiene distinti i colori dell’immagine che si toccano, così volti e cieli mantengono la forma. Alcuni colori corrispondono un po’ meno. |
| **Colori più vicini** | Dà a ogni colore dell’immagine il colore stampabile più vicino. Tonalità simili possono diventare un’unica area piatta. |
| **Dithering** | Come **Colori più vicini**, più piccoli blocchi ad altezze vicine. Vedi [Dithering dell’altezza](#height-dithering). |
| **Separazione dei colori** | Dà a ogni colore dell’immagine un colore stampabile proprio, entro un limite di errore. Adatta a loghi e scritte. |

I filamenti e il numero di strati limitano comunque quante tonalità si possono stampare. Con due filamenti, **Mantieni sfumature** di solito stampa prima il più scuro. Quando un colore esatto conta più delle sfumature, confronta con **Colori più vicini**.

### Mantieni la separazione dei colori

La corrispondenza ordinaria può associare colori diversi dell’immagine alla stessa uscita. Scegli **Separazione dei colori** in **Dettaglio** quando queste distinzioni contano, per esempio per scritte rispetto allo sfondo o tonalità adiacenti di un volto.

**Limite di corrispondenza univoca (ΔE)** è una differenza cromatica massima rigida affinché un colore dell’immagine abbia una propria uscita stampabile distinta. Intervallo: da 1 a 100; valore predefinito: 6. Valori inferiori richiedono corrispondenze più vicine e sono più difficili da soddisfare. Valori superiori consentono più errore, non migliorano i filamenti fisici.

**Richiedi una corrispondenza univoca per ogni colore** è attivo per impostazione predefinita. Le assegnazioni incomplete falliscono. Disattivalo per una **tavolozza parziale**: i colori senza corrispondenza perdono le proprie uscite distinte e si uniscono alle associazioni rimaste. L’immagine resta piena, ma perde distinzioni. Se nessun colore è idoneo, anche la modalità parziale fallisce, perché non resta nulla a cui unirli.

Dopo un calcolo, una riga sotto queste impostazioni mostra quanti colori sono stati mantenuti e il ΔE peggiore tra quelli mantenuti. **Dettagli** apre il dettaglio completo nella vista **Risultati**.

L’ottimizzatore massimizza prima i colori mantenuti e la copertura dell’immagine sorgente. Poi preferisce meno occorrenze ripetute, meno sequenze di materiale e meno strati fisici, prima di ridurre l’errore entro il limite. I limiti di ripetizione vengono esplorati progressivamente e la ricerca può terminare quando tutti i colori sono mantenuti. Un controllo finale di eliminazione rimuove singole sequenze che non migliorano queste priorità.

In caso di errore nella modalità rigorosa, valuta meno colori 2D, più altezza o ripetizioni, un altro filamento adatto, un limite ΔE maggiore o un’unione parziale. Scegli il compromesso che desideri davvero, anziché alzare un limite solo per far sparire l’errore.

**Dettaglio** ammette una sola scelta alla volta, quindi la separazione dei colori non si combina con **Mantieni sfumature** né con **Dithering**.

## Dithering dell’altezza

Il dithering dell’altezza può distribuire l’errore di arrotondamento su piccoli blocchi ad altezze stampabili vicine quando i dati in ingresso contengono altezze intermedie tra i confini disponibili degli strati. Queste differenze di altezza possono suggerire toni intermedi osservando da una certa distanza. Richiede la corrispondenza avanzata e agisce sulla mappa delle altezze esportata, non sull’immagine 2D sorgente. Per usarlo, scegli **Dithering** in **Dettaglio**.

![Meccanismo del dithering dell’altezza in presenza di altezze frazionarie: allineamento diretto confrontato con la distribuzione dell’errore di arrotondamento tra altezze stampabili vicine.](16_height_dithering.svg)

_Meccanismo schematico, non un risultato prima/dopo garantito. Altezze superiori diverse non significano colori aggiuntivi delle bobine._

Con il dithering attivo, la pittura automatica cerca un’altezza intermedia tra lo strato selezionato e uno strato stampabile adiacente quando la loro miscela migliora la corrispondenza prevista. Le corrispondenze esatte e quelle dei target calibrati mantengono l’altezza selezionata; le regioni senza una miscela adiacente utile restano invariate. Rigenera il modello dopo aver cambiato l’opzione, quindi confronta anteprima e risultato nello slicer. Disattivando il dithering si ripristina la normale corrispondenza discreta.

La dimensione dei puntini segue **Larghezza linea** nelle **Impostazioni di stampa 3D** in rapporto a **Dimensione pixel**, arrotondata a blocchi di pixel interi. È un’approssimazione, non una garanzia esatta della larghezza minima. Le regioni di bordo evitano lo stesso trattamento di dithering per ridurre gli artefatti sui confini. Controlla nello slicer la presenza di minuscole isole e spostamenti aggiuntivi.

Dove esiste un errore di altezza frazionaria, ridistribuirlo può aiutare i toni ampi, ma rendere rumorosa la grafica piccola o più pesante la geometria. Non può aggiungere colori fuori gamma né convalidare una calibrazione non supportata. Quando crea molte regioni piccole, combinarlo con la pittura piatta può essere particolarmente costoso perché quelle regioni condividono ogni strato esteso sull’intera sagoma.

## Impostazioni ottimizzatore

![Priorità uniforme, centrale e ai bordi sulla stessa immagine, con l’aumento del dettaglio delle transizioni rappresentato da più possibili scelte di altezza.](18_optimizer_choices.svg)

_Pesi e scelte schematici, non colori misurati o conteggi esatti degli strati. Le regioni attenuate ricevono meno priorità; non vengono rimosse dall’immagine._

| Controllo | Scelte ed effetto |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Algoritmo** | **Veloce:** ricerca più limitata e veloce. **Bilanciato:** predefinito per uso generale. **Accurato:** affinamento più profondo con più punti di partenza. **Approfondito:** ricerca più ampia e costosa. **Ordine base esatto:** enumera gli ordini applicabili senza ripetizioni. |
| **Priorità delle regioni** | **Uniforme:** uguale peso per tutti i pixel. **Ponderata al centro:** favorisce i colori vicino al centro. **Ponderata ai bordi:** favorisce i colori vicino ai bordi dell’immagine. Modifica le priorità della corrispondenza, non il ritaglio o l’estrusione. |
| **Area importante** | **Segna in 2D** apre lo strumento che segna ciò che deve corrispondere meglio. Il cursore imposta quanto contano i segni, 50% come impostazione predefinita. Vedi [Area importante](#important-area). |
| **Dettaglio delle transizioni** | **Compatto (80%)**, **Dettagliato (90%, predefinito)**, **Massimo (95%)** impostano i punti finali di opacità delle transizioni. Valori superiori consentono transizioni più alte e più colori intermedi stampabili, salvo convergenza anticipata e limite di altezza. |
| **Seme (facoltativo)** | **Automatico** usa un seme stabile ricavato dai dati in ingresso. Inserisci un intero per confrontare una ricerca deterministica diversa; svuota il campo per ripristinare Automatico. Non è un cursore della qualità. |

Il dettaglio delle transizioni influenza le transizioni superiori dei materiali, non il requisito della base opaca. Non aumenta la risoluzione dell’immagine e non restringe la larghezza della linea. I colori di transizione aggiunti potrebbero non aiutare l’immagine attuale.

A parità di seme, i livelli euristici superiori conservano il risultato migliore del livello inferiore, tranne con **Mantieni sfumature**. Resta comunque un’ottimizzazione di previsioni. Ordine base esatto controlla 109.600 ordini non vuoti con otto filamenti e 986.409 con nove. Le ripetizioni usano un affinamento separato, non una verifica esaustiva di ogni pila con ripetizioni.

## Area importante

Segna un volto o una scritta [in 2D](loading-images#mark-the-important-area) e la pittura automatica favorisce i colori in quel punto. I pixel segnati si dividono la percentuale del cursore e tutta l’immagine si divide il resto, quindi un segno piccolo conta quanto uno grande. Con più filamenti i segni ottengono di più; con soli due cambiano raramente qualcosa.

Con **Corrispondenza colori avanzata** attiva, la pittura automatica pianifica una volta senza i segni e una volta con i segni. Usa il secondo piano solo se l’area segnata si avvicina di più. **Risultati** mostra entrambi i valori per l’area segnata e per il resto dell’immagine, così vedi quanto perde il resto. I segni contano per colore: una parete dello stesso colore di un volto cambia insieme a esso. Con **Mantieni sfumature** i segni rafforzano anche le sfumature in quel punto, così un volto segnato risulta meno piatto.

- I modelli normali e **Pittura piatta** richiedono **Corrispondenza colori avanzata**. Senza, è la luminosità a decidere gli strati e i segni non cambiano nulla.
- **Pile per regione** e **Modalità multi-testa** usano i segni con o senza di essa. Lì si confrontano i modelli finiti, quindi **Risultati** mostra l’area segnata dopo che hai creato il modello.

## Vista dei risultati

Dopo il calcolo della pittura automatica, il riquadro destro mostra un selettore **Modello 3D** / **Risultati**. **Risultati** si apre la prima volta che compaiono dei risultati e ogni **Crea modello 3D** torna a **Modello 3D**. Un nuovo calcolo mantiene la vista scelta. Sui telefoni i **Risultati** occupano tutto lo schermo e si aprono solo quando li scegli. Iniziano con la tua immagine e la stampa prevista; trascina il divisore per confrontarle.

| Sezione | Contenuto |
| ------- | --------- |
| **Riepilogo** | Quanto corrispondono i colori e se sono calibrati, oltre a ΔE medio, certezza e altezza della pila. |
| **Area importante** | Compare quando i segni possono cambiare il modello: ΔE medio nell’area segnata e nel resto dell’immagine, senza e con i segni. |
| **Passo successivo** | Cosa fare dopo: stampare una prova di tavolozza per i colori simulati più estesi, completare una prova di convalida o provare un altro filamento. Qui si trova anche **Suggerisci il prossimo filamento**. |
| **Colori** | Ogni colore dell’immagine accanto al colore di stampa previsto, con il suo ΔE, l’origine della previsione e la sua quota dell’immagine. Il colore peggiore è contrassegnato. Ordina l’elenco per **Area maggiore** o **Scarto maggiore**. |
| **Tipico** / **95° percentile** / **Peggiore** | **Tipico** è il ΔE mediano ponderato per area dell’immagine. Al massimo il 5% dell’area dell’immagine con una previsione è peggiore del **95° percentile**. **Peggiore** è il singolo colore peggiore. |
| **Zone di transizione** e **Dettagli** | Comprimate per impostazione predefinita, ma la barra colorata della pila di filamenti resta sempre visibile. Dettagli contiene il dettaglio della separazione dei colori, i fattori dell’affidabilità del risultato, il modello di aspetto e le statistiche dell’ottimizzatore descritti sotto. |

Fai clic su un colore nell’elenco **Colori** per vedere dove si trova nell’immagine.

Il ΔE confronta un colore obiettivo con la previsione di Kromacut per quel colore. Un ΔE basso significa solo che la previsione è vicina; una previsione simulata può comunque differire dalla stampa reale. Con **Corrispondenza colori avanzata** disattivata, un modello standard imposta le altezze in base alla luminanza anziché a queste corrispondenze, quindi il report indica che i colori elencati sono solo le corrispondenze stampabili più vicine. Con **Modalità multi-testa** o **Pile per regione**, la stampa può usare pile diverse dalla sequenza condivisa, quindi il report contrassegna i colori elencati e i ΔE come stime.

Quando un’impostazione cambia dopo la creazione del modello e questo non corrisponde più, la scheda **Modello 3D** mostra un punto e la vista mostra una piccola etichetta **Obsoleto**. Il vecchio modello resta visibile e puoi ancora ruotarlo, ingrandirlo ed esportarlo. Fai clic su **Ricrea** nell’etichetta, o su **Crea modello 3D**, quando vuoi che il modello corrisponda ai risultati.

**Copia**, accanto al titolo **Colori**, copia l’elenco negli appunti come tabella, pronta da incollare in un foglio di calcolo.

## Confrontare i risultati

Fai clic su **Conserva questo** su un modello creato per metterlo da parte. Cambia le impostazioni che vuoi, crea di nuovo il modello e apri **Confronta** per vederli fianco a fianco: l’immagine che ciascuno stampa, il ΔE medio, l’altezza, i cambi di filamento e i filamenti, e un elenco delle impostazioni diverse. Il verde indica il valore migliore. L’immagine e il ΔE usano i colori che il modello stampa davvero, quindi possono differire dalle corrispondenze più vicine in **Risultati**.

**Usa questo** ripristina tutte le impostazioni del risultato conservato, compresi filamenti e seme, e lo crea di nuovo. **Annulla** accanto al modello torna alle impostazioni precedenti. Non cambia l’[area importante](#important-area) dell’immagine. Se nel frattempo è cambiata quest’ultima, la calibrazione o la versione di Kromacut, il piano può essere diverso e una nota lo segnala.

Puoi conservare fino a quattro modelli di pittura automatica; le piccole immagini sopra le schede scelgono quale confrontare. Dopo una modifica all’immagine 2D i risultati conservati restano, ma sono segnalati come creati da un’altra versione. Vengono salvati nei [file di progetto](loading-images#save-and-open-projects). Caricare un’altra immagine li cancella, e così anche ricaricare la pagina senza aver salvato un progetto.

## Zone di transizione e affidabilità

Questi indicatori si trovano nella vista dei risultati: le zone in **Zone di transizione**, il resto in **Dettagli**.

| Indicatore | Interpretazione |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zone di transizione** | Sequenze fisiche di materiale con inizio, fine e spessore. Le etichette «compresso» indicano uno spessore inferiore a quello ideale. |
| **Altezza totale / strati fisici** | Dimensioni calcolate della pila, non numero di colori dell’immagine o di bobine. |
| **Stato della separazione dei colori** | Colori mantenuti e uniti, capacità stampabile, peggior ΔE mantenuto e ripetizioni. Gli obiettivi uniti non sono corrispondenze riuscite oltre il limite. |
| **Modello di aspetto** | Indica se la previsione è supportata da simulazione, comportamento adattato, confronti locali o dati della matrice di pile. Un conteggio di misure non significa che ogni uscita sia stata misurata. |
| **Affidabilità della previsione: media / minima** | Solidità dei dati per i colori effettivamente associati. La media ponderata può nascondere una regione debole rivelata dal valore minimo. I conteggi distinguono misure, interpolazione, previsioni adattate e simulazione. |
| **Affidabilità del risultato** | Indicatori combinati di calibrazione HD, copertura e compressione. Non è una percentuale di precisione misurata e non coincide con l’affidabilità della previsione. |
| **Calibrazione / Copertura / Compressione** | Qualità dei dati HD, copertura dei colori sorgente da parte dei filamenti e impatto del limite di altezza. Punteggi elevati non certificano la stampa. |
| **Punteggio di qualità** | Confronto dell’ottimizzatore, non misura. Con una separazione incompleta non rigorosa, l’etichetta diventa **Tavolozza parziale**. |
| **Iterazioni / Risultato dalla cache** | Lavoro di ricerca e riutilizzo dei risultati. Più iterazioni non dimostrano un colore migliore. |
| **Ottimo esatto / Migliore trovato** | Confronto esaustivo applicabile senza ripetizioni, rispetto ad affinamento euristico o di pile ripetute. Nessuno dei due dimostra precisione fisica. |
| **Nessuna sequenza eliminabile** | Nessuna eliminazione di una singola sequenza conserva le priorità selezionate. Una diversa riorganizzazione di più sequenze potrebbe comunque essere migliore. |

Il supporto dei dati si indebolisce allontanandosi dalle misure, quando osservazioni vicine non concordano o quando previsioni su dati riservati non riproducono i colori misurati. La corrispondenza ordinaria può includere una penalità limitata per l’incertezza. La separazione usa comunque il ΔE grezzo per l’idoneità, quindi l’incertezza non può rendere valido un colore oltre il limite.

Dopo aver cambiato processo o altezza dello strato, esamina questo riepilogo dei dati. Un punteggio generale di calibrazione elevato non significa che ogni nuova ricetta sia supportata. Vedi [Flussi di calibrazione](calibration-workflows).

## Suggerisci il prossimo filamento

**Suggerisci il prossimo filamento** si trova nella sezione **Passo successivo** della vista dei risultati. Cerca un colore ipotetico che potrebbe migliorare la copertura di questa immagine. Non è una proposta commerciale né una bobina già caricata nella stampante.

| Campo o azione | Significato |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Campione esadecimale** | Colore opaco suggerito per il filamento. |
| **ΔE stimato +…%** | Riduzione stimata dell’errore medio dell’immagine, considerando le miscele, se viene aggiunto. Un valore maggiore è migliore; non è affidabilità. |
| **HD** | Stima iniziale ricavata dal filamento esistente più vicino per distanza cromatica percettiva. Non misurata per un prodotto. |
| **Copertura** | Percentuale dei pixel dell’immagine con un errore stimato migliorato. |
| **Isolamento** | Distinzione dai filamenti attuali su una scala da 0 a 1. Un valore superiore indica una lacuna di copertura più separata. |
| **Aggiungi ai filamenti** | Aggiunge una riga di lavoro denominata `Kromacut-Suggestion-…` e ricalcola includendola. |

Se il suggerimento è utile, trova una bobina reale, poi inserisci il suo colore e la sua calibrazione effettivi. Non stampare presumendo che la riga ipotetica sia già disponibile. I suggerimenti si azzerano quando cambiano i colori dell’immagine o il set di filamenti. Un risultato senza candidati indica che il set attuale copre già bene l’immagine secondo questo test approssimativo.

## Pile per regione

Attiva **Pile per regione** per dare a ogni colore dell’immagine la propria pila di filamenti. Normalmente ogni colore stampa i primi strati di un’unica sequenza di filamenti condivisa, quindi un colore che richiede una pila insolita costringe tutti i colori sopra di esso a stampare anche quegli strati. Con questa opzione, ogni colore parte dalla base condivisa e prosegue con la propria pila corta, composta da qualsiasi filamento caricato. Un colore cambia solo quando la sua pila promette un aspetto uguale o migliore. Spesso si tratta semplicemente della parte superiore visibile della sua vecchia pila, perché pochi strati più in basso gli strati profondi non cambiano più il colore.

- Più filamenti condividono uno stesso strato stampato, quindi serve una stampante multimateriale (AMS, CFS o cambio utensile). Esporta in 3MF e assegna ogni oggetto filamento nello slicer.
- **Filamenti max per strato** (2–16, predefinito 4) limita quanti filamenti può contenere uno strato. Nella pittura piatta tutti i colori terminano sullo stesso strato di faccia, quindi il limite non scende mai sotto quanto già richiesto dalla normale pittura piatta.
- Le stampe in rilievo richiedono più cambi utensile rispetto alla sequenza condivisa. Le lastre della pittura piatta risultano di solito più sottili, con circa lo stesso numero di cambi utensile.
- Il dithering dell’altezza non si applica, e le pile per regione non si possono combinare con la modalità multi-testa. Con la preservazione della separazione dei colori attiva, i colori che tiene separati restano separati anche sulle proprie pile, entro il suo limite. Vengono pianificati fino a 128 colori dell’immagine, meno per immagini molto grandi; oltre questo limite il modello usa la sequenza condivisa, quindi riduci prima le palette grandi in 2D. **Mantieni sfumature** agisce solo sulla sequenza condivisa; la pila propria di una regione punta al suo colore più vicino.

## Strato di base

**Strato di base** aggiunge un primo strato di un filamento del tuo profilo sotto tutto il modello, ad esempio un retro nero o bianco uniforme. La base è spessa un primo strato, con l’altezza **Primo strato** con cui viene creato il modello; la pittura piatta a faccia in giù la arrotonda per eccesso a strati regolari interi. La pittura automatica pianifica i propri colori sopra di essa: il primo colore non deve più essere una fondazione opaca, quindi la base può trasparire dagli strati sottili, e i colori previsti ne tengono conto. **Nessuna** non aggiunge alcuna base, come prima. Se elimini il filamento della base dal profilo, la scelta torna a Nessuna.

- Scegliere il filamento con cui la pittura automatica inizierebbe comunque non cambia nulla, perché quel filamento è già la fondazione.
- La base funziona con tutti i metodi di stampa della pittura automatica. Con la sequenza di cambi condivisa, la stampa inizia nel filamento della base. Nella pittura piatta a faccia in su è lo strato inferiore, nella pittura piatta a faccia in giù è il retro della lastra, stampato per ultimo. Le pile per regione e la modalità multi-testa la mantengono come primo strato di ogni colore.
- Il filamento nascosto non sostituisce mai la base. Stampa solo strati nascosti sopra di essa.
- **Altezza massima** include la base.

Cambiare la base esegue di nuovo la pittura automatica, quindi i risultati si aggiornano e il modello viene segnato come non aggiornato. Le istruzioni di stampa aggiungono un riquadro **Strato di base** che indica il filamento della base.

## Filamento per il materiale nascosto

In profondità nella stampa, gli strati sopra possono nascondere del tutto il materiale. **Materiale nascosto** stampa quel materiale con un altro filamento del tuo profilo, per esempio uno economico o abbondante. Kromacut considera nascosto il materiale solo se quel filamento non sposta alcun colore previsto di oltre ΔE 1, quindi una base scura sottile sopra un filamento nascosto chiaro resta com’è. **Auto** mantiene la base e il fondo come prima, e lo stesso vale se scegli il filamento della base.

- Nella pittura piatta e con le pile per regione, il filamento nascosto stampa gli strati inferiori nascosti di ogni colore e il fondo sotto le colonne più corte. È un oggetto filamento in più, chiamato Filler, a meno che lo stesso filamento stampi anche strati visibili.
- Con la sequenza di cambi condivisa possono cambiare solo gli strati nascosti sotto ogni colore, quindi di solito non c’è nulla di nascosto. Se c’è, la stampa inizia con il filamento nascosto, dopo lo strato di base se impostato, e poi passa alla fondazione.
- In modalità multi-testa il filamento nascosto va su una testa libera. Senza teste libere va su una testa il cui filamento non serve più a quegli strati, e il programma delle teste aggiunge un punto di cambio dopo quegli strati. Se non resta alcuna testa libera, quegli strati mantengono il proprio filamento, e la riga sotto la scelta lo indica.
- La riga sotto la scelta mostra quanta parte del modello stampa il filamento nascosto e quanti cambi o cambi utensile aggiunge o risparmia. Segnala anche quando uno strato contiene più filamenti di **Filamenti max per strato**.

Cambiare il filamento nascosto segna il modello come non aggiornato senza rieseguire la pittura automatica: rigeneralo per applicarlo. L’anteprima 3D mostra quelle parti nel suo colore, e l’intervallo di strati le mostra dentro il modello. Le istruzioni di stampa aggiungono un riquadro **Filamento nascosto** che indica cosa caricare, tranne con la sequenza di cambi condivisa, dove il piano dei cambi include il filamento nascosto.

## Stampa multi-testa

Attiva la modalità multi-testa nella pittura automatica e scegli 2–8 teste e una profondità di ricerca. Durante la creazione, l’ordine dei filamenti viene analizzato in background e a ogni regione dell’immagine viene assegnato il proprio filamento per ciascuno strato. L’anteprima mostra la miscela simulata; **Colori dei filamenti** mostra il filamento reale. La modalità multi-testa e la pittura piatta si escludono a vicenda.

Attivare **Modalità multi-testa** disattiva **Pittura piatta** e **Pile per regione**, e attivare una di queste due opzioni disattiva **Modalità multi-testa**. Una breve nota accanto all’interruttore indica quale modalità è stata disattivata.

Dopo una creazione riuscita, segui il programma delle teste nelle istruzioni di stampa: carica i filamenti indicati prima di stampare, lascia inutilizzate le teste contrassegnate come VUOTA e ricarica solo quelle segnalate a ogni punto di controllo. Esporta in 3MF per conservare le assegnazioni fisiche delle teste, i colori dei filamenti e i marcatori di pausa M600 agli stessi strati di cambio. Usa una stampante multi-testa compatibile e verifica assegnazioni, altezze degli strati e pause nello slicer.

Se l’analisi non riesce o non trova una disposizione utilizzabile che migliori il risultato, viene creato il normale modello a testa singola con il colore iniziale, le istruzioni di cambio colore e un avviso. Cambiare immagine annulla l’analisi in corso: crea di nuovo il modello per la nuova immagine.

Le stampe di calibrazione usano lo stesso numero di teste mentre la modalità multi-testa è attiva; vedi [Flussi di calibrazione](calibration-workflows). Per sequenze, finestre, profondità di ricerca e procedura completa, vedi [Stampa multitesta](multi-head-printing).

Prosegui con: [Pittura piatta](flat-paint), [Flussi di calibrazione](calibration-workflows) o [Generazione ed esportazione](generating-exporting-output).
