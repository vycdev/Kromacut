---
title: Impostazioni e controlli
slug: settings-and-controls
order: 80
description: Azioni dell’intestazione, temi, salvataggio, tavolozze, profili e controlli dell’area di lavoro.
---

# Impostazioni e controlli

Questa pagina raccoglie controlli globali o facili da trascurare.

## Controlli dell’intestazione

| Controllo | Funzione |
| ------------- | ------------------------------------------------------------------------------ |
| Logo Kromacut | Torna all’app con documentazione aperta; altrimenti apre la home. |
| Torna all’app | Visibile con documentazione aperta; torna all’app. |
| Guide | Apre queste guide. **Torna all’app** ti riporta al tuo lavoro. |
| Impostazioni | Apre il dialogo con lingua, tema, risorse e aggiornamenti. |

Sugli schermi più grandi le impostazioni mostrano le sezioni a sinistra: **Generali**, **Avanzate**, **Informazioni** e, nell’app desktop, **Aggiornamenti**. Sui telefoni tutto è in un’unica pagina.

Il tema offre **Sistema**, **Scuro** e **Chiaro**. Sistema segue le preferenze cromatiche del sistema operativo o browser e ne segue i cambi. La scelta viene salvata.

**Lingua** cambia interfaccia, documentazione, diagrammi e pagine pubbliche. Scegli **Lingua di sistema** per seguire una lingua supportata o seleziona inglese, francese, tedesco, italiano, romeno, spagnolo, giapponese, cinese semplificato, hindi, portoghese europeo, ucraino o bengalese. La scelta è locale e non cambia immagini, profili, stampa o geometria. Traduzioni e font sono inclusi nell’app desktop; nessun servizio online riceve il lavoro.

Anche le pagine pubbliche hanno il selettore. La documentazione tradotta usa collegamenti condivisibili con prefisso, come `/ro/docs/overview`. Nomi di pagina e ancore restano stabili tra lingue. Estensioni, numeri del modello, nomi inseriti dall’utente e titoli originali delle opere comunitarie non vengono tradotti.

Le impostazioni includono documentazione, Discord, Reddit, GitHub, Patreon e versione corrente. Anche **Privacy e dati locali**, **Termini e condizioni** e **Premi** sono disponibili qui e si aprono nel browser nella lingua selezionata.

Nell’app desktop, le Impostazioni contengono anche una riga **Apri nello slicer** che mostra lo slicer usato da **Apri nello slicer**: **Chiedi ogni volta**, **Predefinita di sistema** oppure nome e percorso dello slicer salvato. **Cambia** apre il selettore dello slicer e salva quello che scegli senza aprire file. **Dimentica** compare quando una scelta è salvata e fa sì che Kromacut chieda di nuovo. Vedi [Salvare e annullare](generating-exporting-output#saving-and-cancelling).

L’editor web e quello desktop cercano avvisi su GitHub all’apertura e ogni 15 minuti mentre sono visibili. L’opzione è attiva per impostazione predefinita. GitHub riceve i normali dati di connessione. Gli identificativi degli avvisi già mostrati restano sul dispositivo. Disattiva **Avvisi nell’app** nelle impostazioni per interrompere queste richieste.

Ogni annuncio appare una sola volta in questo profilo del browser o nell’app desktop e scompare alla scadenza. Chiudilo con ×. Disattivare gli annunci non modifica la verifica degli aggiornamenti dell’app desktop.

Gli avvisi possono includere testo formattato, link e immagini. Quando viene caricata un’immagine, il server che la ospita riceve i normali dati di connessione. I link si aprono in una nuova scheda o nel browser predefinito.

## Modalità dell’area di lavoro

Usa **Immagine 2D** e **Modello 3D** per passare dalla preparazione dell’immagine alla generazione del modello. Sui telefoni sono abbreviati in **2D** e **3D**. Sui telefoni, trascina la maniglia sotto l’immagine per renderla più alta o più bassa. Toccala due volte per tornare all’altezza iniziale.

Il separatore verticale è trascinabile. Allarga il pannello sinistro per dettagli o l’anteprima per l’ispezione.

La documentazione usa collegamenti condivisibili `/docs/...`, che aprono direttamente la guida corrispondente.

Premi **Ctrl+K** (**Cmd+K** su macOS), o la lente nell’intestazione, per cercare per nome qualsiasi strumento, vista, scheda, impostazione o guida. Le frecce scelgono un risultato e **Invio** lo apre. Un’impostazione viene mostrata, mai modificata. Uno strumento o una vista già attivi si disattivano.

Su schermi piccoli espandi **Contenuti** per scegliere guida o **In questa pagina** per una sezione. Entrambi si chiudono dopo la scelta per lasciare spazio. Apri illustrazioni intere con clic o mettendo a fuoco il collegamento e premendo Invio.

Molte sezioni laterali si comprimono dal titolo. Nascondere controlli non disattiva effetti: regolazioni, stampa e ottimizzatore restano attivi. Riepiloghi e indicatori aiutano a vedere cambiamenti. Lo stato aperto/chiuso è ricordato. Espandere non ripristina.

**Annulla / Ripeti** condivide lo storico immagine tra 2D e 3D. Non registra filamenti, calibrazione, altezze o ottimizzatore. Usa ripristini dei pannelli quando disponibili e rigenera dopo aver restaurato un’immagine.

In 2D, **Ctrl+Z** (**Cmd+Z** su macOS) annulla una modifica all’immagine e **Ctrl+Maiusc+Z** (**Cmd+Maiusc+Z**) la ripristina. Su Windows e Linux anche **Ctrl+Y** la ripristina. Le scorciatoie vengono ignorate nei campi modificabili, nelle finestre di dialogo, nei popover, nei menu e negli elenchi aperti, durante il ritaglio o l’elaborazione e in 3D. Vedi [Scorciatoie della cronologia 2D](image-adjustments#2d-history-shortcuts).

In 2D funzionano anche i tasti singoli: **B** per Pennello, **E** per Gomma, **G** per Riempimento, **T** per Testo, **I** per prelevare un colore, **R** per misurare, **C** per Ritaglia, **M** per segnare l’area importante, **[** e **]** per la dimensione dello strumento, **+** e **-** per lo zoom, **1** per il 100% e **0** per adattare l’immagine. Premi **?**, o il pulsante con il punto interrogativo nell’intestazione, per l’elenco di tutte le scorciatoie. Tieni premuto **Spazio** e trascina per spostare l’immagine con uno strumento attivo.

In 3D, **Spazio** riproduce gli strati, **←** e **→** spostano di uno strato, **F** adatta il modello alla vista, e **1**, **2**, **3** e **4** lo mostrano inclinato, dall’alto, di fronte e dal basso.

## Accelerazione WebAssembly sperimentale

L’interruttore **Accelerazione WebAssembly** nelle Impostazioni esegue la **Rimozione dithering** e la riduzione dei colori di **Applica** in **Riduci i colori** con versioni WebAssembly più veloci degli stessi passaggi. Esegue anche **Ripulisci i bordi** e **Unisci i colori piccoli** sulle immagini da circa 512 × 512 pixel in su. Anche **Scarica 3MF** scrive e comprime il modello più in fretta, e il file contiene lo stesso modello. La riduzione dei colori guadagna di più sulle foto grandi. È acceso per impostazione predefinita. Il risultato è identico pixel per pixel, quindi puoi attivarlo o disattivarlo in qualsiasi momento. Se la versione WebAssembly non si carica o non funziona, subentra la versione standard e il passaggio termina comunque. Gli altri strumenti non cambiano ancora.

## Impostazioni di stampa salvate

Kromacut ricorda nel browser **Dimensione pixel**, **Altezza dello strato**, **Primo strato**, **Larghezza linea** e **Mesh levigata**.

Usa ripristino nelle **Impostazioni di stampa 3D** per i valori predefiniti, inclusi 0,42 mm di larghezza effettiva.

Le impostazioni sono locali al browser/sito o all’app. Non sono backup dell’immagine o progetto completo e ambienti diversi non necessariamente le condividono. Esporta tavolozze e profili importanti prima di cancellare dati. Un profilo ripristina filamenti ed evidenze, non immagine o mesh pronta.

I profili filamento, con i dati di calibrazione e di aspetto, sono conservati nello spazio IndexedDB del browser, molto più ampio dei pochi megabyte dello spazio ordinario del sito. I profili salvati da versioni precedenti vi vengono spostati automaticamente, senza modifiche, alla prima apertura di questa versione. Se IndexedDB non è disponibile, come in alcune finestre private, i profili restano nello spazio ordinario del sito, dove set di calibrazione molto grandi potrebbero non essere salvati. Anche la copia di recupero dell’immagine di lavoro è in IndexedDB; vedi [Annullare, scaricare e svuotare](loading-images#undo-download-and-clear). La [libreria filamenti](auto-paint#filament-library) viene salvata insieme a loro.

**I tuoi dati**, nelle impostazioni, mostra all’incirca quanto Kromacut salva in questo browser o nell’app desktop. **Elimina…** rimuove tutto: l’immagine aperta con i passaggi annullabili, la libreria filamenti, i profili filamenti con la calibrazione, le tavolozze personalizzate, i profili di stampa, le copie dei progetti nel browser, i filamenti attuali e tutte le impostazioni. Prima puoi salvare progetto, libreria, tutti i profili e tavolozze in file e importarli in seguito. Chiudi le altre schede di Kromacut prima di eliminare, perché una scheda aperta può salvare di nuovo il suo lavoro. I file salvati o esportati restano, come la scelta dello slicer e i file di diagnostica dell’app desktop.

Il sito conserva inoltre nel browser una copia dei propri file, così la volta successiva Kromacut si apre più in fretta e funziona senza connessione. La copia non contiene i tuoi dati e non è compresa nella dimensione mostrata qui. **Elimina…** rimuove anche questa, e aprendo Kromacut se ne crea una nuova. Dopo un aggiornamento, una connessione lenta può aprire ancora una volta la versione precedente mentre scarica quella nuova.

## Stato salvato della pittura automatica

Tra le impostazioni conservate:

- Filamenti.
- Modalità di pittura.
- Altezza massima e altezza strato del cuneo.
- Corrispondenza colori avanzata e la sua scelta di **Dettaglio**.
- Il limite ΔE unico della separazione dei colori e il requisito di unicità per tutti.
- Limite totale di ripetizioni condiviso per apparizioni extra.
- Dettaglio delle transizioni.
- Larghezza linea dalle **Impostazioni di stampa 3D**, per avvisi, pulizia e dithering, più **Escludi puntini di colore isolati**. La pulizia non rimuove tutti gli avvisi né controlla dithering.
- Pittura piatta e preferenza a faccia in su senza trasparente.
- Modalità multi-testa, numero di teste, profondità di ricerca e raggruppamento dei colori.
- Pile per regione e Filamenti max per strato.
- Strato di base e Filamento nascosto. Un filamento della base eliminato torna a Nessuna, un filamento nascosto eliminato torna ad Auto.
- Algoritmo e seme dell’ottimizzatore.
- Priorità delle regioni.
- Intensità dell’area importante. I segni appartengono all’immagine e al suo progetto.

I profili sono separati dallo stato ricordato. Usali per insiemi nominati da caricare, importare o esportare.

## File di tavolozza

Le tavolozze personalizzate servono per riduzione 2D e usano `.kpal`. Nell’app desktop, l’esportazione della tavolozza apre **Salva con nome**: scegli una posizione scrivibile oppure annulla per continuare. Nel browser viene usato il normale download.

La versione 2 aggiunge `disabledColors`, colori conservati ma esclusi dalla quantizzazione, e `colorNames`, nomi facoltativi. Entrambi passano da export a import. I v1 si caricano invariati con tutto abilitato e senza nome; un v2 aperto in una vecchia versione considera tutti abilitati.

Usale per adattare l’immagine a filamenti noti o a un insieme fisso.

## File di profili filamenti

I profili della pittura automatica sono insiemi nominati salvabili, caricabili, importabili ed esportabili. Usano `.kfil` e conservano colori, nomi, HD, calibrazione, prove di tavolozza e giudizi, nonché piani limitati della matrice di pile e misure se disponibili. I vecchi `.kapp` restano importabili. I profili antichi salvavano valori non calibrati in scala TD: vengono convertiti automaticamente (×0,1) al caricamento/importazione. Ogni file contiene copie complete dei suoi filamenti, quindi funziona anche senza la tua libreria filamenti.

Apri il menu **⋯** accanto al profilo e scegli **Da file…** per importare un file, oppure **Profili della community…** per [scaricare un profilo condiviso](community-profiles). Un vecchio file con stesso ID senza aspetto viene importato come copia rinominata, senza cancellare evidenze più recenti; un errore di memoria mantiene la lista e mostra un messaggio. **Esporta come file .kfil**, nello stesso menu, esporta l’insieme corrente in `.kfil` predefinito. Se ci sono modifiche non salvate, crea un nuovo profilo «modifiche non salvate» senza evidenze legate alle vecchie identità.

### Formati d’importazione supportati

| Formato | Estensione | Note |
| ----------------------- | -------------- | ------------------------------------------------------------------------------ |
| Profilo Kromacut | `.kfil` | Nativo. Supporta profilo singolo o array di profili in un file. |
| Profilo Kromacut precedente | `.kapp` | Vecchio formato, ancora interamente supportato in import. |
| JSON grezzo | `.json` | Accettato se contiene un oggetto profilo o array di oggetti. |
| CSV/TSV bobine HueForge | `.csv`, `.tsv` | Vedi sotto. |

### Gestione duplicati

Durante l’importazione ogni profilo viene confrontato con quelli esistenti:

- **Stesso ID:** normalmente sovrascrive. Se sostituirebbe evidenze con un file privo di dati utili, importa una copia separata.
- **Stesso contenuto, ID diverso:** saltato solo se filamenti ed evidenze coincidono.
- **Stesso nome, contenuto diverso:** importa con suffisso numerico, per esempio `Le mie bobine (2)`.

Alla fine appare un riepilogo di importati, sovrascritti, saltati e rinominati.

### Importazione da HueForge

Le librerie bobine `.csv` o `.tsv` si importano direttamente. Usa **Export Spools** in HueForge, poi apri il menu **⋯** accanto al profilo della pittura automatica e scegli **Da file…**. Il separatore, virgola o tabulazione, è rilevato dall’intestazione. Ogni bobina diventa `<Brand>-<Color Name>-<Hex>`, per esempio `Inland Basic-Light Brown-#BF9C81`. Gli UUID sono mantenuti come ID per evitare duplicati reimportando. TD HueForge viene trattata come convenzionale retroilluminata/da litofania e convertita in HD frontale.

## Avvisi di aggiornamento desktop

L’app desktop può avvisare di una nuova versione e permette di aprire la pagina di download o chiudere il promemoria.

Apri **Impostazioni** per verifiche manuali. **Controlla all’avvio** decide se controllare aprendo l’app, attivo per impostazione predefinita. La verifica manuale funziona anche se spento.

Su Linux, le AppImage con informazioni di aggiornamento incorporate possono essere aggiornate con strumenti compatibili come AppImageUpdate. Questi strumenti usano il file `.AppImage.zsync` della versione per scaricare le parti modificate. Le vecchie AppImage prive di queste informazioni richiedono un primo download manuale di una versione compatibile. Il file `.zsync` non è un programma di installazione e l’avviso di aggiornamento di Kromacut non installa automaticamente gli aggiornamenti.

## Diagnostica desktop della pittura automatica

L’app può registrare dati strutturati sui nuovi calcoli. Attiva **Registra la diagnostica della pittura automatica** nelle **Impostazioni** prima di iniziare. Non riavvia né registra un risultato già calcolato.

Ogni calcolo crea un `.jsonl` nella cartella diagnostica. Usa **Apri cartella** accanto all’opzione. Ogni riga è un evento JSON completo, quindi progressi, errori e annullamenti restano leggibili anche senza completamento.

Una traccia completa include dati di esecuzione, istantanea di filamenti e calibrazione, impostazioni, campioni limitati di progresso, stato dell’adattamento, decisioni progressive sui livelli di ripetizione, strati finali, tutti i candidati stampabili finali, Delta E tra obiettivi e candidati, affidabilità e misure che contribuiscono a colori interpolati o corretti localmente. Registra colori elaborati e pesi, non l’immagine caricata. Dati di profilo e calibrazione possono essere sensibili: controlla prima di condividere pubblicamente.

La registrazione è per indagini e può produrre file grandi. Lasciala spenta per stampa normale senza necessità diagnostiche.

## Aprire file dal desktop

Le installazioni desktop associano i file `.kfil` e i precedenti `.kapp` ai profili dei filamenti, e i file `.kpal` alle tavolozze. Fai doppio clic su un file per importarlo e selezionarlo in Kromacut. Se l’app è già aperta, viene usata la finestra esistente. Si applicano le normali regole di convalida, migrazione, gestione dei duplicati e conservazione della calibrazione.

I file aperti dal desktop restano in attesa mentre è aperto l’editor delle tavolozze, la finestra di calibrazione o il modulo per rinominare o salvare un nuovo profilo. Completa o annulla la sessione per proseguire con le importazioni in attesa; i nomi digitati e il profilo in modifica restano invariati fino ad allora.

Le importazioni attendono anche mentre modifichi il nome o il campo HD di un filamento, oppure mentre il suo selettore di colore o il pannello **Converti da TD** è aperto. Esci dal campo o chiudi il selettore o il pannello per riprendere le importazioni in attesa; le modifiche ai filamenti non salvate richiedono comunque la tua scelta prima che un altro profilo le sostituisca.

Prima di sostituire modifiche ai filamenti non salvate, Kromacut offre **Mantieni le modifiche** o **Apri profilo**. Mantieni le modifiche per salvarle prima; aprire il profilo le scarta. I file aperti in questo modo devono essere inferiori a 32 MiB. File JSON generici, immagini e modelli mantengono i consueti flussi di importazione.

Su Linux, le AppImage portabili richiedono l’integrazione desktop per le associazioni dei file. Se Kromacut non è l’app predefinita, usa **Apri con** nel gestore dei file.

Successivo: [Risoluzione dei problemi](troubleshooting).
