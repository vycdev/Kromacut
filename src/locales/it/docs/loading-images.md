---
title: Caricamento delle immagini
slug: loading-images
order: 30
description: Importa, ritaglia, ridimensiona e ritocca i pixel dell’immagine prima che diventino regioni stampate.
---

# Caricamento delle immagini

In **2D** prepari l’immagine usata dal modello 3D. Le modifiche cromatiche cambiano i colori obiettivo; i ritocchi ai pixel cambiano forme e dettagli stampati.

## Scegliere una sorgente

Senza un’immagine caricata, la vista 2D mostra un’area di rilascio: trascinaci un’immagine o fai clic su **Scegli immagine**. Con un’immagine caricata, fai clic su **Scegli file** nella barra dell’anteprima o trascina un’altra immagine nella vista 2D. Viene caricato solo il primo file trascinato. Usa un formato decodificabile dal browser o dalla webview desktop; PNG è utile con trasparenza. Sviluppa prima i RAW fotografici ed esporta un formato normale. Se un file non si può leggere come immagine, ad esempio perché danneggiato o scaricato solo in parte, Kromacut mostra un errore e mantiene l’immagine attuale. Kromacut usa limiti di importazione prudenziali di 268 milioni di pixel (16384×16384) e 65535 pixel per lato. Su iPhone e iPad, anche nella modalità di navigazione desktop, il limite è di 16 milioni di pixel (4096×4096) per la compatibilità con le versioni meno recenti di Safari. Il browser può imporre un limite inferiore di larghezza o altezza. Se un’immagine viene rifiutata, quella attuale viene mantenuta; ridimensiona il file in un editor di immagini secondo la dimensione suggerita nell’errore e riprova.

Puoi anche incollare un’immagine con **Ctrl+V** (**⌘V** su Mac) quando non usi un campo di testo o una finestra di dialogo. Puoi rilasciare un file in qualsiasi punto della finestra, in 2D e 3D: un’immagine si apre in 2D, un progetto `.kproj` chiede conferma prima di sostituire il tuo lavoro e un profilo di filamenti `.kfil` viene aggiunto a Pittura automatica. I file vengono rifiutati durante una modifica, una generazione o un’esportazione.

Kromacut parte senza immagine e gli strumenti per l’immagine compaiono dopo averne caricata una. **Prova un esempio** carica il logo di Kromacut per fare prove. L’esempio in sé non viene mai salvato, quindi ricaricando con l’esempio non modificato ricompare l’area di rilascio; dopo averlo modificato, l’immagine modificata viene salvata come qualsiasi altra. Dopo un arresto anomalo o un ricaricamento, Kromacut riapre l’immagine precedente se la sua copia salvata è ancora leggibile, altrimenti mostra l’area di rilascio. Caricare un’altra immagine, o l’esempio, avvia un nuovo progetto: sostituisce l’immagine di lavoro e fa ripartire da zero la cronologia di Annulla. Se l’immagine o la sua cronologia di Annulla è cambiata dall’ultimo salvataggio o apertura di un progetto, Kromacut chiede prima di scegliere tra **Salva progetto…**, **Non salvare** e **Annulla**. L’immagine caricata non viene pubblicata e non viene scaricata da un collegamento web incollato.

## Controllare senza modificare

| Controllo | Effetto |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Rotella | Ingrandisce attorno al puntatore. Cambia solo la vista, non risoluzione o dimensioni di stampa. Anche i pulsanti nell’angolo cambiano lo zoom, e **Adatta l’immagine alla vista** mostra di nuovo l’immagine intera. Sugli schermi touch, pizzica per ingrandire. |
| Trascinamento sinistro | Sposta senza strumento di ritocco attivo. |
| Trascinamento centrale, o con **Spazio** premuto | Sposta anche con uno strumento attivo. |
| Sfondo | Sceglie cosa si vede dietro l’immagine: scacchiera, bianco, nero o neutro. Non appartiene all’immagine né alla stampa. Le immagini con parti trasparenti ricevono la scacchiera da sole. |
| Istogramma | Mostra come si distribuiscono il rosso, il verde e il blu dell’immagine, dallo scuro a sinistra al chiaro a destra, con una linea bianca per la luminosità. Segue le regolazioni e ignora i pixel trasparenti. |
| Indicatore dimensioni | Mostra le dimensioni in pixel e la dimensione di stampa dell’area visibile con la **Dimensione pixel** attuale. Puntando l’immagine con il mouse si vedono anche il colore e la posizione di quel pixel. |
| Originale | Fai clic per un divisore da trascinare: a sinistra l’immagine aperta, a destra le tue modifiche. Fai di nuovo clic o premi Esc per chiuderlo. Tieni premuto per vedere l’immagine aperta al posto delle modifiche. Compare dopo la prima modifica e non cambia nulla. |
| Percentuale di zoom | Apre un menu con valori da 50% a 400%, **Adatta** e **Griglia dei pixel**, che traccia linee tra i pixel dall’800% di zoom. |
| Panoramica | Quando lo zoom è aumentato, mostra l’immagine intera con una cornice attorno alla parte visibile. Trascina la cornice o premi i tasti freccia per spostare la vista. |
| Schermo intero | Nasconde le impostazioni e lascia tutta la finestra all’area di lavoro. Premi di nuovo il pulsante o Esc per riportarle. |
| Altri strumenti | Sugli schermi stretti contiene gli strumenti che non entrano nella barra. |

L’anteprima mantiene i bordi netti dei pixel, senza sfumarli. Ingrandisci per trovare pixel isolati e dettagli stretti.

## Ritagliare, ridimensionare o cambiare dimensione di stampa?

![Ritagliare elimina parte dell’immagine, ridimensionare cambia il numero di pixel e Dimensione pixel cambia la scala fisica.](30_crop_resize_scale.svg)

_Dimensioni schematiche per illustrare la relazione, non consigli di dimensione._

### Ritagliare

Fai clic su **Ritaglia**, scegli una forma (**Libero**, **1:1**, **4:3**, **16:9** o **3:4**) e trascina la selezione o le maniglie di angoli e bordi. La dimensione accanto alla selezione è quella che otterrai. Digita lì una larghezza o un’altezza per una dimensione esatta in pixel e usa i tasti freccia per spostare la selezione di un pixel, o di dieci con **Maiusc**. Poi scegli **Applica ritaglio**. **Annulla** o **Esc** lascia tutto invariato. Il ritaglio mantiene il rettangolo selezionato alla risoluzione dell’immagine. **Rifila** compare quando l’immagine ha bordi trasparenti. Adatta la selezione ai pixel visibili.

Elimina margini inutili prima di ridurre colori, affinché non competano col soggetto. Il ritaglio è rettangolare; usa trasparenza per uno sfondo irregolare.

**Ruota o capovolgi**, accanto a **Ritaglia**, ruota l’immagine di un quarto di giro a sinistra o a destra, oppure la specchia. Nessun pixel viene mescolato e ogni rotazione è un passaggio di annullamento. Il menu resta aperto: fai clic due volte per mezzo giro.

### Ridimensionare l’immagine

**Scala** va da **1% a 100%** e parte da **100%**, che non cambia nulla. I pulsanti accanto passano subito a **25%**, **50%** o **75%**. Puoi anche digitare **Larghezza** o **Altezza** in pixel: l’altro lato si adegua. Le righe sopra **Applica** mostrano le dimensioni prima e dopo e quanto sarà grande la stampa con la **Dimensione pixel** attuale. **Applica** riduce. La freccia torna a 100%, non ripristina l’immagine.

**Ugello** sceglie la dimensione in cui un pixel è largo quanto una linea stampata, la **Larghezza linea** nelle [impostazioni di stampa 3D](3d-mode#effective-line-width). L’ugello non può stampare pixel più fini, quindi si perde poco dettaglio visibile e il modello è più leggero. La stampa si riduce con i pixel: dopo **Applica**, imposta **Dimensione pixel** in 3D sul valore indicato per mantenerne le dimensioni.

Scegli come combinare i pixel. **Morbido**, il predefinito, fonde i pixel vicini. È adatto alle foto, ma può introdurre colori misti sui bordi e trasparenza parziale: ridimensiona prima della quantizzazione o riduci di nuovo dopo. **Nitido** dà a ogni nuovo pixel il colore esatto più frequente nell’area che copre, quindi non aggiunge mai colori. Usalo su immagini con colori già ridotti; le foto risultano più seghettate. Kromacut ricorda la scelta su questo dispositivo, ed entrambi funzionano allo stesso modo in ogni browser. Due applicazioni al 50% lasciano il 25% di larghezza e altezza originali perché ogni volta si lavora sul risultato precedente. Usa Annulla per recuperare dettagli, invece di tentare un ingrandimento qui.

### Dimensioni fisiche in 3D

**Dimensione pixel** è millimetri per pixel, non risoluzione. Un’immagine opaca larga 1000 pixel a 0,1 mm/pixel misura 100 mm. A 500 pixel con stessa impostazione misura 50 mm. Passare a 0,2 mm/pixel recupera 100 mm, non i dettagli scartati. Margini esterni completamente trasparenti sono esclusi dall’impronta.

Ridurre pixel diminuisce elaborazione e geometria. Cambiare solo Dimensione pixel non ne rimuove. Vedi [Modalità 3D](3d-mode) per la scala fisica.

## Ritoccare i pixel

**Pennello**, **Gomma**, **Riempimento**, **Testo** e **Preleva colore dall’immagine** usano bordi netti senza antialiasing. Un colore personalizzato può aggiungere un colore alla tavolozza; bordi netti evitano miscele indesiderate.

![Pennello aggiunge pixel esatti, Gomma crea trasparenza, Riempimento cambia una regione collegata e Testo diventa pixel netti.](31_pixel_tools.svg)

| Strumento o campo | Funzionamento | Effetto sulla stampa |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Pennello | Trascina per pixel opachi. Diametro 1–64 pixel, predefinito 4. Digita la dimensione, oppure premi **[** e **]** per cambiarla. Tieni premuto **Maiusc** e fai clic per tracciare una linea retta dalla fine dell’ultimo tratto, anche con Gomma. | Ripara contorni, unisce regioni o ispessisce dettagli. Il cursore mostra l’impronta. |
| Gomma | Stessa dimensione, ma scrive trasparenza completa. | Toglie materiale, potenzialmente creando fori o pezzi separati. |
| Riempimento | Sostituisce la regione cliccata con RGB e alfa esatti. **Colori simili** prende anche quelli vicini: 0 solo il colore esatto, 50 l’intervallo più ampio. Connessioni per bordi, non diagonali. | Ricolora una regione, non tutte le occorrenze. Aumenta **Colori simili** per foto e sfumature. |
| Preleva colore dall’immagine | Campiona un pixel sorgente non trasparente e passa al Pennello. | Riusa il colore sottostante, non una regolazione non incorporata. |
| Misura | Trascina sull’immagine per leggere una distanza in millimetri con la **Dimensione pixel** attuale, e in pixel. Tieni premuto Maiusc per una linea retta o diagonale. | Nessuno; misura soltanto. |
| Colore strumento | Scegli dai Colori dell’immagine, usa contagocce o sei cifre esadecimali. Chiudere conferma. I colori più usati dell’immagine sono accanto, per sceglierli con un clic. | Imposta il colore opaco di Pennello, Riempimento o Testo. |
| Dimensione testo | Font da 6 a 128 pixel, predefinito 24. | Testo maggiore lascia dettagli maggiori alla stessa scala; non è in millimetri. |
| Carattere | Sans, Serif, Mono o Oxanium, con o senza grassetto. Sans è il carattere standard del dispositivo. | I tratti in grassetto si stampano meglio. Il testo inserito è fatto di pixel, quindi con Annulla e nei progetti salvati resta uguale su ogni dispositivo. |

Ogni selettore di colore mostra anche, in **Recenti**, gli ultimi otto colori usati.

### Posizionare testo

Seleziona Testo, fai clic e scrivi. Invio aggiunge una riga. Trascina la maniglia superiore per spostare o quella destra per cambiare il ritorno a capo. Dimensione e colore aggiornano la bozza.

Fai clic sulla spunta o **Ctrl+Invio** (**Command+Invio** su macOS) per applicare. Cliccare altrove, cambiare strumento o aprire **Modello 3D** conferma. X o **Esc** scarta una bozza aperta; un altro Esc esce. Il testo applicato diventa pixel, non un oggetto modificabile.

Ogni tratto modificato, riempimento o testo è un passo nello storico. Un tratto di un pixel a 0,1 mm/pixel è largo solo 0,1 mm, anche se ingrandito sembra enorme. Controlla lettere strette nello slicer.

## Segnare l’area importante

Scegli il pulsante evidenziatore dopo gli strumenti di ritaglio e contorno, oppure premi **M**, e trascina su ciò che deve corrispondere meglio, come un volto o una scritta. La [pittura automatica](auto-paint#important-area) cura allora di più i colori in quel punto. **Cancella** toglie i segni e **Rimuovi** li toglie tutti. La dimensione va da 1 a 256 pixel dell’immagine, 32 come impostazione predefinita.

I segni stanno sopra l’immagine e non ne cambiano mai i pixel. Si vedono solo mentre lo strumento è aperto. Ogni segno è un passaggio annullabile. I segni seguono ritagli, contorni, ridimensionamenti, rotazioni e capovolgimenti e vengono salvati nel progetto.

## Aggiungere un contorno

**Contorno**, accanto a **Ritaglia** nella barra degli strumenti dell’anteprima, disegna un contorno di un solo colore lungo il bordo della forma: ovunque un pixel colorato tocchi un pixel completamente trasparente. Segue sagome irregolari e le sagome dei buchi. Tutto ciò che sta fuori dall’immagine conta come trasparente, quindi un’immagine senza trasparenza riceve una cornice.

Finché Contorno è aperto, l’immagine mostra l’anteprima del risultato e non cambia ancora nulla. **Applica** applica il contorno come un unico passaggio di annullamento e chiude lo strumento; **Annulla** o **Esc** lo chiude senza modifiche. Contorno, Ritaglia e gli strumenti di ritocco si usano uno alla volta.

| Impostazione | Come funziona | Effetto sulla stampa |
| --- | --- | --- |
| Spessore | Da 1 a 64 pixel dell’immagine, predefinito 4. | A 0,1 mm/pixel, il contorno predefinito è largo 0,4 mm, circa una linea di estrusione. Controlla i contorni più sottili nello slicer. |
| Colore | Parte dal più scuro dei colori più usati dell’immagine. Scegli un campione, preleva un colore dall’immagine con il contagocce o usa **Altro colore**. | Un colore dell’immagine non aggiunge colori alla palette. Un colore non ancora presente mostra una nota, perché ne aggiunge uno. |
| Posizione | **Esterno** cresce nell’area trasparente, **Interno** copre i pixel di bordo della forma stessa e **Centrato** divide lo spessore, con il pixel in più all’esterno se lo spessore è dispari. | Esterno ingrandisce la forma. Interno ne mantiene la dimensione ma copre i dettagli del bordo. |
| Angoli | **Arrotondati** arrotonda tutti gli angoli del contorno, dentro e fuori, come una cornice arrotondata: il bordo interno segue un raggio pari allo spessore e quello esterno gli gira intorno. Con **Interno**, la sagoma della forma mantiene i suoi angoli. Le parti troppo sottili per quella curva, come linee sottili, ponti corti, piccoli buchi e punte aguzze, mantengono la loro forma. **Squadrati** mantiene angoli netti. | Arrotondati copre con il colore del contorno i pixel dell’immagine negli angoli e sulle piccole sporgenze, anche con **Esterno**. |
| Contorna anche i buchi | Attivo per impostazione predefinita. Disattivalo per lasciare intatte le sagome dei buchi. | Un buco è un’area trasparente che non raggiunge il bordo dell’immagine. |

Quando un contorno Esterno o Centrato raggiunge il limite dell’immagine, la tela cresce su quel lato, solo quanto serve al contorno. Il pannello mostra la nuova dimensione prima di applicare. Spessore, posizione, angoli e impostazione dei buchi vengono ricordati su questo dispositivo. Il colore non viene salvato tra le sessioni; parte dal più scuro dei colori più usati dell’immagine.

Contorno lavora sull’immagine di base, non sulle regolazioni non applicate, e considera i pixel parzialmente trasparenti parte della forma. Applica prima le regolazioni se devono influire sui pixel sotto il contorno.
## Arrotondare i bordi

**Arrotonda i bordi**, nella barra degli strumenti dell'anteprima dopo **Contorno**, arrotonda gli angoli e i gradini lungo il bordo della forma: ovunque un pixel colorato incontra un pixel completamente trasparente. Tutto ciò che sta fuori dall'immagine conta come trasparente, quindi un'immagine senza trasparenza ha i quattro angoli arrotondati, e una forma che tocca il bordo dell'immagine si arrotonda dove lo incontra. La tela non si ingrandisce mai.

Mentre Arrotonda i bordi è aperto, l'immagine mostra l'anteprima del risultato e non cambia ancora nulla. **Applica** lo applica come un solo passo di Annulla e chiude lo strumento; **Annulla** o **Esc** lo chiude senza modifiche. Arrotonda i bordi, Contorno, Ritaglia e gli strumenti di ritocco si usano uno alla volta.

| Impostazione | Come funziona | Effetto sulla stampa |
| --- | --- | --- |
| Raggio degli angoli | Da 1 a 64 pixel dell'immagine, predefinito 4. | A 0,1 mm/pixel, un raggio di 4 pixel misura 0,4 mm. |
| Riempi gli angoli interni | Attivo per impostazione predefinita: gli angoli interni vengono riempiti mentre quelli esterni vengono smussati. Un pixel riempito copia il colore più vicino della forma. | Disattivalo per rimuovere soltanto pixel. |
| Arrotonda anche i buchi | Attivo per impostazione predefinita. Disattivalo per lasciare invariati i contorni dei buchi; un buco proprio su un angolo smussato può comunque aprirsi. | Un buco è un'area trasparente che non raggiunge il bordo dell'immagine. |
| Proteggi le parti sottili | Attivo per impostazione predefinita. Linee, punti e spazi più sottili del doppio del raggio mantengono la loro larghezza, e le loro estremità si arrotondano su misura. Gli angoli retti e più aperti si arrotondano del tutto; le punte acute contano come parti sottili e mantengono la punta. Un buco vicino a un angolo mantiene la sua parete, quindi quell'angolo si arrotonda meno. | Se disattivato, il raggio cancella le parti sottili e chiude gli spazi stretti. |

I pixel rimossi diventano completamente trasparenti e quelli riempiti copiano un pixel vicino della forma, quindi non compaiono colori mescolati. Il raggio e gli interruttori vengono ricordati su questo dispositivo. Arrotonda i bordi lavora sull'immagine sottostante, non sulle regolazioni non applicate, e considera parte della forma i pixel parzialmente trasparenti.

## Rimuovere uno sfondo

Non c’è selezione automatica del soggetto o rimozione AI. Per sfondo uniforme, fai clic sul campione nei Colori dell’immagine, scegli **Ricolora…**, rendilo trasparente e Applica. Rimuove tutte le corrispondenze esatte, anche nel soggetto. Usa Gomma localmente e scacchiera per verificare il contorno.

**Unisci a…** sposta i pixel in un altro colore anziché renderli trasparenti, a meno che tu non li unisca a pixel trasparenti già presenti nell’immagine. Vedi [Colori dell’immagine](reducing-colors#image-colors).

## Annullare, scaricare e svuotare

**Annulla** e **Ripeti** percorrono modifiche confermate: ritaglio, ridimensionamento, regolazioni incorporate, quantizzazione, pulizia, campioni e ritocchi. Non registrano ogni impostazione o movimento. Una nuova modifica cancella il percorso di ripetizione, e una nuova immagine avvia una cronologia nuova. Kromacut conserva anche su questo dispositivo una copia di recupero dell’immagine di lavoro e fino ai suoi ultimi 30 passi di Annulla e 30 di Ripeti, che tornano dopo un arresto anomalo o un ricaricamento. Le immagini molto grandi conservano meno passi, e le finestre private solo l’immagine attuale. La copia non è un backup e si perde se cancelli i dati dell’app o del browser; scarica l’immagine per conservarla. Il pulsante **Cronologia** nella barra degli strumenti 2D elenca ogni passaggio per nome; scegline uno per tornare indietro o avanti fino a lì.

**Scarica immagine** salva la sorgente di lavoro come PNG alla risoluzione dei pixel. Esclude zoom, scacchiera, maniglie e bozze di testo. Conferma testo e **Applica regolazioni** prima. Desktop apre una finestra di salvataggio; browser segue le sue impostazioni. **Copia immagine**, nello stesso menu, mette la stessa immagine negli appunti per incollarla in un’altra app.

**Rimuovi immagine** svuota l’area, non le impostazioni, e mostra di nuovo l’area di rilascio. Un avviso offre poi **Annulla azione**, che riporta l’immagine con i suoi passi di annullamento. Quando chiudi l’avviso o carichi un’altra immagine, quella rimossa è persa. Scarica prima una copia se serve conservarla. Rimuovere l’immagine elimina anche la copia di recupero, quindi non ricompare alla successiva apertura di Kromacut.

## Salvare e aprire progetti

Il nome del progetto è in alto nella finestra o, sui telefoni, sopra i controlli. Fai clic per salvare, aprire o rinominare il progetto. Un punto blu segnala modifiche all’immagine non ancora presenti in un file di progetto. **Salva progetto** raccoglie immagine, regolazioni, quantizzazione, tavolozze selezionate, impostazioni di stampa e filamenti di lavoro in un file `.kproj`. Conferma **Apri progetto** per sostituire la sessione. Una tavolozza personalizzata mancante viene copiata. Le impostazioni di stampa salvate restano disponibili. Vengono salvati anche i risultati che conservi per il [confronto](auto-paint#compare-results); le versioni precedenti di Kromacut aprono il progetto senza di essi.

**Nuovo progetto**, nello stesso menu, ricomincia senza immagine né passaggi di annullamento; filamenti e impostazioni di stampa restano. Il punto blu segnala anche regolazioni, filamenti, impostazioni di stampa e risultati conservati modificati. Kromacut chiede delle modifiche non salvate prima di iniziare un nuovo progetto.

Scegli una **Cartella dei progetti** nelle **Impostazioni** perché **Salva progetto** metta lì ogni progetto, un file ciascuno. Un nuovo progetto usa il proprio nome come nome del file, con un numero se è già occupato. Rinominare un progetto rinomina il suo file al salvataggio successivo. Se un altro programma ha modificato il file, Kromacut chiede se sostituirlo o salvare una copia. **Salva con nome…** salva comunque dove vuoi. Funziona nell’app desktop e in Chrome, Edge e altri browser Chromium, che possono chiedere di nuovo l’accesso alla cartella. Firefox e Safari scaricano il file. Cambiare o dimenticare la cartella non sposta né elimina mai i progetti.

**Progetti**, nello stesso menu o nella schermata iniziale, mostra tutti i progetti della cartella dei progetti con anteprima, nome e ultima modifica. Fai clic su un progetto per aprirlo; Kromacut chiede prima delle modifiche non salvate. Puoi cercare, ordinare per data o nome e usare il menu **⋯** di una scheda per rinominare, duplicare o eliminare un progetto. L’app desktop mostra anche i file nella loro cartella e sposta i progetti eliminati nel cestino. In un browser vengono eliminati definitivamente. Senza una cartella dei progetti, la pagina mostra copie degli ultimi progetti salvati. Il browser può cancellarle, ad esempio Safari dopo sette giorni senza visite, quindi conserva i file scaricati.

I progetti conservano anche la cronologia di Annulla 2D: fino agli ultimi 30 passi di Annulla e 30 di Ripeti. La maggior parte delle modifiche viene salvata come operazione con le sue impostazioni anziché come copia dell’immagine, quindi pesa poco sul file. Il passo più vecchio conservato viene salvato come immagine, e i ritocchi salvano solo i pixel modificati. Dopo l’apertura, **Annulla** e **Ripeti** ricostruiscono ogni passo ripetendone la modifica. Il primo Annulla dopo l’apertura ripete tutti i passi precedenti e può richiedere tempo sulle immagini grandi; i successivi sono immediati.

Ogni passo salvato ha un checksum. Se un passo ricostruito non corrisponde, per esempio perché un’altra versione di Kromacut ha cambiato una modifica, il passo viene mantenuto e un avviso indica la versione che ha salvato il progetto; aprilo in quella versione per vedere i passi esatti. I passi che questa versione non sa leggere, o che non si possono ricostruire, vengono omessi, con un avviso. I progetti senza cronologia di Annulla si aprono con una cronologia nuova, e le versioni precedenti di Kromacut aprono i progetti più recenti senza la loro. Ricrea il modello 3D dopo l’apertura. Le modifiche alle sezioni per colore e i modelli generati non vengono salvati. Limite di 16 megapixel e 128 MiB. I passi di Annulla oltre i 16 megapixel, come una foto grande prima del ridimensionamento, non vengono salvati, e se i passi non ci stanno, i più lontani vengono omessi. Finché un progetto è aperto, le sue impostazioni di stampa e i suoi filamenti di lavoro non sostituiscono i predefiniti salvati. Quando carichi un’altra immagine o rimuovi l’immagine, le impostazioni in uso tornano a essere salvate come predefinite.

Successivo: [Regolazioni dell’immagine](image-adjustments).
