---
title: Risoluzione dei problemi
slug: troubleshooting
order: 90
description: Problemi comuni e prime soluzioni da provare.
---

# Risoluzione dei problemi

Parti da qui se un risultato è errato o un controllo disattivato.

## La pittura automatica è lenta con una piccola foto

Una piccola foto non quantizzata può contenere migliaia di colori distinti, valutati per molte pile candidate. Riduci i colori in **2D → Riduci i colori → Applica** (inizia con 16–32), disattiva le ripetizioni o scegli **Veloce / Compatto**. Da 1.024 colori di destinazione, la corrispondenza avanzata mostra indicazioni e attende **Avvia pittura automatica**. Usa **Annulla pittura automatica** per interrompere la ricerca; riavvia o modifica le impostazioni. La percentuale non indica il tempo restante. **Mantieni sfumature** raggruppa i colori simili e parte senza attendere. Vedi [Pittura automatica](auto-paint).

## Un’Immagine Non Si Apre

**Impossibile aprire l’immagine** significa che il file non è stato letto per intero, di solito perché è danneggiato o scaricato solo in parte. L’immagine attuale viene mantenuta. Kromacut rifiuta un PNG danneggiato in ogni browser e nella versione desktop, anche se un altro visualizzatore ne mostra una parte o un’immagine vuota. Scarica o esporta di nuovo il file, poi importa la nuova copia. Vedi [Caricamento delle immagini](loading-images). Le foto HEIC degli iPhone, i file TIFF, PSD e formati simili si aprono solo se il browser sa decodificarli; altrimenti l'errore indica il formato, quindi salva il file come PNG o JPEG. Progetti, profili di filamenti e tavolozze si aprono con i propri pulsanti **Apri progetto** e **Importa**.

## Un’Immagine È Troppo Grande Per Essere Aperta

Ridimensiona il file in un editor di immagini prima di importarlo di nuovo. L’errore mostra le dimensioni e una misura prudenziale per il dispositivo. L’immagine attuale e la cronologia di annullamento vengono mantenute. Un’immagine lunga e stretta può rientrare nei limiti se il browser ne supporta le dimensioni; conta anche il numero totale di pixel. Vedi [Caricamento delle immagini](loading-images).

## Un collegamento mostra pagina non trovata

L’indirizzo può contenere un errore o riferirsi a pagina rimossa. Usa **Apri Kromacut**, **Vai alla pagina iniziale** o **Esplora documentazione** per raggiungere strumento, home o guida corrente. Un indirizzo sconosciuto non viene sostituito automaticamente con un’altra guida.

## Crea modello 3D non aggiorna la vista

Le impostazioni vengono applicate solo facendo clic su **Crea modello 3D**. Modificale e genera di nuovo.

## Istruzioni cambi disattivate

In Manuale, oltre 64 colori disattivano le istruzioni. Torna a **2D**, usa **Riduci i colori** e riduci a 64 o meno. La pittura piatta non ha cambi manuali perché uno strato può contenere diversi filamenti.

## Il modello è troppo alto

Prova nell’ordine:

1. Nella pittura automatica riduci **Altezza massima**, osservando compressione delle transizioni.
2. In Manuale verifica i colori. Molti colori creano molti spessori sovrapposti e quindi altezza.
3. Riduci in **2D** se non serve ogni colore come strato distinto.
4. In Manuale riduci uno o più spessori.
5. Conferma che **Altezza dello strato** e **Primo strato** coincidano con lo slicer.

## Il modello è troppo grande in X o Y

Riduci **Dimensione pixel**. Ritaglia prima bordi o sfondo inutilizzati.

## L’immagine ha puntini o isole minuscole

Usa **Rimozione dithering** dopo la riduzione. Se restano troppi pixel isolati, prova meno colori o un altro algoritmo.

## La pittura automatica sembra imprecisa

Cause comuni:

- HD stimate invece che calibrate.
- Filamenti che non coprono bene i colori.
- **Altezza massima** comprime troppo.
- Serve **Corrispondenza colori avanzata**.
- Il soggetto importante è al centro o ai bordi, ma **Priorità delle regioni** è **Uniforme**.
- Il soggetto importante occupa poco spazio nell’immagine. [Segnalo](loading-images#mark-the-important-area) perché i suoi colori contino di più.

Calibra e apri **Risultati** per trovare indizi: l’elenco **Colori** mostra quali colori non corrispondono e **Passo successivo** indica cosa stampare o aggiungere.

Verifica separatamente **Modello di aspetto**. Un punteggio alto non garantisce accuratezza fisica. **Solo stime** o zero ricette Matrix attive significa assenza di misure applicabili. Salvare un profilo calibrato non rende evidenze valide con qualsiasi altezza o set modificato. Vedi [Flussi di calibrazione](calibration-workflows).

## Un interruttore ne ha spento un altro

**Pittura piatta** e **Modalità multi-testa** si disattivano a vicenda, come **Modalità multi-testa** e **Pile per regione**. Disattivare **Corrispondenza colori avanzata** nasconde anche **Dettaglio**; riattivandola prima di ricaricare ritrovi la tua scelta. **Mesh levigata** e **Pittura piatta** possono essere usati insieme; ricrea il modello dopo ogni modifica. Vedi [Pittura piatta](flat-paint) e [Pittura automatica](auto-paint).

## La separazione colori non trova risultati

Il **Limite corrispondenza unica** è un limite rigido di errore previsto. Con **Richiedi una corrispondenza unica per ogni colore**, un solo colore mancante fa fallire. Considera meno colori, altro filamento utile, più altezza o ripetizioni, oppure limite più permissivo. Disattiva la rigidità solo se accetti fusione e perdita di distinzioni. Una vecchia anteprima può restare dopo il rifiuto: non è successo delle impostazioni rifiutate.

## Le regolazioni scompaiono in 3D o nel download

Fai **Applica** in Regolazioni per incorporare l’aspetto prima di quantizzare, generare o scaricare. Anteprima e sorgente sono separate. Vedi [Regolazioni dell’immagine](image-adjustments).

## Unire un colore non ha rimosso i pixel

**Unisci a…** sposta i pixel di un colore in un altro colore. Non è una gomma, a meno che la destinazione sia il campione trasparente. Per ritagliare, unisci al campione trasparente, imposta alfa zero con **Ricolora…** o usa Gomma. La quantizzazione può rendere opachi pixel semitrasparenti: ricontrolla la sagoma.

## Raccogliere una traccia diagnostica della pittura automatica

Per indagare nella versione desktop, attiva **Registra la diagnostica della pittura automatica** in **Impostazioni**, avvia un nuovo calcolo e usa **Apri cartella** per il `.jsonl`. Attiva prima dell’avvio. Generare una mesh da risultato già calcolato non registra quel calcolo. Vedi [Diagnostica desktop della pittura automatica](settings-and-controls#desktop-auto-paint-diagnostics) prima di condividere.

## La generazione 3D è lenta

Immagini grandi, tanti colori, strati e levigatura aumentano i tempi. Prova:

- Ritagliare l’immagine.
- Ridurre colori.
- Disattivare **Mesh levigata**.
- Ridurre risoluzione con **Ridimensiona immagine**. Abbassare solo Dimensione pixel rimpicciolisce la stessa mesh, non la semplifica.
- Semplificare la pittura automatica.

## Il file esportato ha colori inattesi

Con 3MF verifica materiali o filamenti nello slicer. Kromacut conserva le informazioni quando possibile, ma gli slicer possono mappare estrusori diversamente.

STL non contiene assegnazioni cromatiche. Usa le **Istruzioni di stampa** per i cambi.

La vista **Colori fusi** mostra miscele stimate; gli slicer mostrano normalmente colori fisici. Passa a **Colori dei filamenti** per confrontare e verifica bobine reali. Nessuna vista prova il colore finale.

## Lo slicer non si apre

**Apri nello slicer** è disponibile solo nell’app desktop. Nel browser usa **Scarica 3MF** e apri il file nello slicer.

Se Kromacut segnala di non essere riuscito ad aprire il 3MF, usa **Scarica 3MF** per salvare il file e aprilo dallo slicer. Se il file si apre in un visualizzatore 3D o in un’altra app, probabilmente è stato aperto con **Predefinita di sistema**. Usa **Cambia** nelle **Impostazioni** per selezionare direttamente il tuo slicer; quando una scelta è salvata, puoi cambiarla anche con **Scegli slicer** nel menu di download. Se uno slicer salvato è stato spostato o disinstallato, Kromacut ti chiede di sceglierne di nuovo uno. Vedi [Salvare e annullare](generating-exporting-output#saving-and-cancelling).

## La modalità multi-testa ha creato un modello a testa singola

Un avviso che indica la creazione di un normale modello a testa singola significa che l’analisi multitesta non è terminata o non ha trovato una disposizione che migliori abbastanza la pila normale. Le **Istruzioni di stampa** mostrano allora il normale colore iniziale e il piano dei cambi invece di un programma delle teste, e il file esportato non contiene assegnazioni delle teste né pause: imposta quindi i cambi colore nello slicer come per qualsiasi stampa a testa singola. Prova filamenti diversi, un altro numero di teste o un’altra profondità di ricerca, poi fai di nuovo clic su **Crea modello 3D**. Se l’analisi non è terminata, prova prima con meno teste. Vedi [Stampa multitesta](multi-head-printing#fallback-and-rebuilding).

## Ritaglio o modifiche eccessive

Usa **Annulla**. Ripeti è disponibile se annulli troppo. Annulla non torna oltre il caricamento di una nuova immagine o dell’esempio, perché questo avvia un nuovo progetto; per recuperare il lavoro precedente, apri il progetto `.kproj` che hai salvato.

## L’app si è chiusa per errore o è stata ricaricata

Se Kromacut mostra **Si è verificato un problema**, fai clic su **Ricarica**. Se una creazione o un'esportazione indica **Memoria insufficiente**, chiudi altre schede, oppure ridimensiona l'immagine o riducine i colori, poi riprova. Riapri Kromacut nello stesso browser o nella stessa app desktop. L’ultima immagine di lavoro torna con fino a 30 passi di Annulla e 30 di Ripeti, il nome del progetto e le regolazioni; un progetto aperto mantiene anche le sue impostazioni. Le selezioni di ritaglio, le bozze di testo, i risultati conservati per il confronto e i modelli 3D costruiti non tornano: ricostruisci il modello. Non viene ripristinato nulla dopo **Rimuovi immagine**, in una finestra privata che scarta i dati del sito o dopo aver cancellato i dati dell’app o del browser. Vedi [Annullare, scaricare e svuotare](loading-images#undo-download-and-clear).

Successivo: [Domande frequenti](faq).
