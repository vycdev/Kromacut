---
title: Generazione ed esportazione
slug: generating-exporting-output
order: 70
description: Genera il modello, controllalo, esporta i file e copia le istruzioni di stampa.
---

# Generazione ed esportazione

L’esportazione inizia quando immagine 2D e controlli 3D sono pronti.

![Prepara immagine e impostazioni, genera un’istantanea, controllala ed esporta tutta la pila. Nuove impostazioni richiedono generazione; limitare l’anteprima non limita l’export.](40_build_export_snapshot.svg)

## Prima di esportare

Verifica questi punti:

1. In 2D, riduci a un numero pratico di colori.
2. Nelle **Impostazioni di stampa 3D**, scegli dimensioni con **Dimensione pixel**. Allinea **Altezza dello strato** e **Primo strato** allo slicer e **Larghezza linea** all’estrusione prevista per controlli di dettaglio e dithering dell’altezza.
3. Scegli **Manuale** o **Pittura automatica**.
4. Fai clic su **Crea modello 3D**.
5. Esamina modello e **Anteprima degli strati**.

Un **Avviso sulle prestazioni** indica possibile lentezza per dimensioni, pixel, strati o carichi simili. Puoi scegliere **Crea comunque** o annullare e semplificare.

## Generare il modello 3D

Fai clic su **Crea modello 3D** quando vuoi che vista e geometria esportata riflettano le impostazioni correnti.

Durante la generazione compaiono progressi come lettura degli strati di colore, mappatura e costruzione. L’export torna utile quando la sovrapposizione scompare e il modello aggiornato è pronto. **Annulla**, nella scheda di avanzamento, ferma la generazione e riporta il modello precedente, a meno che fosse troppo grande per restare in memoria. Anche la scheda del browser mostra la percentuale e indica **Pronto** se eri in un’altra finestra quando la generazione è finita.

Calcolare una nuova pila della pittura automatica non equivale a generare una nuova mesh. L’export usa l’ultimo modello generato e le istruzioni restano collegate a esso. Dopo modifiche a immagine, profilo, calibrazione o stampa, attendi il calcolo e rigenera prima di esportare. Una vecchia vista può rimanere durante calcolo o rifiuto delle nuove impostazioni; non ne prova il successo.

## Scegliere STL o 3MF

Apri il menu di download 3D e scegli:

| Formato | Quando usarlo |
| ------ | ------------------------------------------------------------------------------------------ |
| STL | Vuoi geometria unica ampiamente supportata e gestirai manualmente i cambi. |
| 3MF | Vuoi colori per slicer che preservano oggetti colorati multipli. |

Il 3MF preserva quando possibile i colori fisici della pittura automatica. Verifica comunque le assegnazioni prima di stampare.

L’anteprima può mostrare decine di miscele con poche bobine. Il 3MF assegna i filamenti reali agli strati, non un materiale per miscela. La vista colori dello slicer può quindi differire da **Colori fusi** senza essere errata. Confronta con **Colori dei filamenti** quando controlli le assegnazioni.

STL non contiene colori né assegnazioni automatiche. Usa il piano copiato con i controlli cambio colore dello slicer. 3MF è comunque un modello, non G-code eseguibile: scegli stampante, ugello, profili, temperature e velocità, poi esegui slicing. Un modello molto dettagliato, come una foto grande con molti colori, può essere troppo dettagliato per l’STL; scarica invece il 3MF.

Per **Pittura piatta** è disponibile solo 3MF: un oggetto per filamento e, a faccia in giù predefinita, un supporto trasparente. L’opzione a faccia in su lo omette. STL senza colore e a geometria unica sarebbe inutile per entrambe le lastre. Entrambi gli orientamenti supportano tutte le intensità di **Mesh levigata**. Ricrea il modello dopo aver cambiato l’intensità per applicarla all’anteprima e alla geometria esportata.

Anche i modelli **multi-testa** riusciti offrono solo 3MF, perché STL non può conservare le assegnazioni alle teste. Se viene creato invece un modello normale a testa singola, STL resta disponibile.

Anche i modelli in rilievo con **Pile per regione** offrono solo 3MF, perché ogni colore ha la propria pila e il modello contiene un oggetto per filamento. Una creazione in rilievo che ha ripiegato sulla sequenza di filamenti condivisa offre ancora STL.

Quando esporti un’immagine in formato 3MF, Kromacut prova a salvare l’immagine 2D modificata con i colori ridotti come PNG senza perdita a dimensioni originali in `Metadata/kromacut-source.png`. Se non è possibile leggere o incorporare l’immagine, puoi comunque esportare il modello senza il PNG. Un 3MF è un archivio ZIP: aprilo con un programma per archivi, oppure copialo e rinomina la copia in modo che finisca con `.zip`, per estrarre l'immagine. Una copia ridotta dell'immagine fa da anteprima del file, così i gestori di file che mostrano le miniature 3MF e gli slicer come Bambu Studio e quelli basati su Orca possono mostrare il disegno invece di un modello vuoto. Uno slicer che salva di nuovo il progetto può sostituire l'anteprima con un proprio rendering e omettere il PNG, quindi conserva il 3MF esportato da Kromacut se vuoi tenere l'immagine.

## Istruzioni di stampa

Il pannello fornisce:

- Perimetri, riempimento, altezza dello strato e primo strato consigliati.
- **Inizia con il colore**.
- **Piano dei cambi colore** con numeri di strato e altezze approssimative. Dopo la generazione, spunta ogni cambio mentre stampi; le spunte si cancellano quando il piano cambia. Fai clic su un cambio per vedere il modello fino a quello strato.
- **Copia** per tutto il piano in testo semplice.
- Un riquadro **Strato di base** che indica il filamento della base, quando la pittura automatica usa uno [strato di base](auto-paint#base-layer).
- Un riquadro **Filamento nascosto** che indica il filamento nascosto, quando la pittura automatica usa un [filamento nascosto](auto-paint#filler-for-hidden-material). Nella pittura piatta e con le pile per regione il suo oggetto 3MF si chiama Filler, oppure condivide un oggetto con un filamento visibile dello stesso tipo. Con la sequenza di cambi condivisa non c’è nessun riquadro: il piano dei cambi include il filamento nascosto.
- Una **Stima del filamento** dopo la creazione: grammi e metri per filamento con riempimento al 100%, per PLA da 1,75 mm. Spurgo, cambi di filamento e supporti non sono inclusi.

Usa il piano accanto all’anteprima dello slicer. I numeri dipendono da **Altezza dello strato** e **Primo strato**: mantieni coerenza. Dopo il download di un 3MF, una breve nota elenca i primi passi e **Vedi istruzioni** apre questo pannello.

![Primo strato di 0,10 mm seguito da 0,04 mm. Un cambio prima dello strato 4 è al confine di 0,18 mm, mentre lo strato nuovo termina a 0,22 mm.](41_swap_layers.svg)

**Cambio allo strato N** significa che il filamento nuovo stampa N. Con primo 0,10 mm e normali 0,04 mm, gli strati 1, 2 e 3 finiscono a 0,10, 0,14 e 0,18 mm. Cambia dopo il 3, prima di estrudere il 4. Il nuovo strato termina a 0,22 mm.

L’altezza approssimativa richiede attenzione: Manuale mostra Z superiore del nuovo strato, la pittura automatica il confine del cambio. Usa numero e transizione reale nello slicing, non solo un valore Z simile. Gli slicer possono etichettare diversamente strato selezionato e punto d’inserimento.

La pittura piatta non ha piano manuale. Il pannello riassume il flusso multimateriale: assegna oggetti ai filamenti, usa trasparente e capovolgi la stampa predefinita, oppure stampa a faccia in su senza supporto. Nessuna disposizione va specchiata nello slicer.

Anche un rilievo con **Pile per regione** non ha un piano dei cambi: esporta in 3MF, assegna ogni oggetto al suo filamento (serve AMS o cambio utensile) e stampalo a faccia in su senza specchiarlo. Le pile per regione nella pittura piatta seguono le istruzioni della pittura piatta qui sopra.

Con la **Modalità multi-testa**, una creazione riuscita mostra il **Programma delle teste** al posto del colore iniziale e del piano dei cambi: prima di stampare carica i filamenti elencati nelle rispettive teste numerate, lascia inutilizzate le teste contrassegnate come **VUOTA** e a ogni punto di controllo di strato ricarica solo le teste indicate. Se la creazione ha ripiegato su un modello a testa singola, compaiono invece il normale colore iniziale e il piano dei cambi. Vedi [Stampa multitesta](multi-head-printing#head-schedule-and-export).

## Pause per i cambi a mano

Se la stampante ha un solo ugello e non ha AMS né cambio utensile, imposta **Cambi filamento** su **A mano** in **Impostazioni di stampa 3D**. Il 3MF fa allora una pausa a ogni cambio elencato nelle **Istruzioni di stampa**, senza aggiungere pause nello slicer. Vale per i modelli manuali e per la normale pittura automatica. Pittura piatta, pile per regione e modelli multi-testa restano su **Automatico**. I file STL non hanno pause.

1. Scarica il 3MF e aprilo come progetto. Se PrusaSlicer lo chiede, lascia **Open as project**.
2. Scegli la tua stampante e il tuo filamento. Bambu Studio e gli slicer basati su Orca usano il comando di pausa di quella stampante. PrusaSlicer usa il comando di cambio colore, di solito `M600`.
3. Imposta l’altezza del primo strato indicata nelle **Istruzioni di stampa**. L’altezza normale degli strati è salvata con il modello.
4. Esegui lo slicing e controlla le fermate sul cursore degli strati nell’anteprima.

Carica il filamento iniziale prima di stampare e poi, a ogni fermata, il filamento indicato. Il file contiene un solo filamento, quindi lo slicer può mostrare tutto il modello in un colore. Se non compaiono fermate, il profilo della stampante non ha un comando di pausa: aggiungi quello supportato dalla tua stampante, per esempio `M600` o `M25`.

## Impostazioni consigliate dello slicer

Kromacut consiglia:

- Perimetri: `1`
- Riempimento: `100%`
- Altezza dello strato: valore delle **Istruzioni di stampa**
- Primo strato: valore delle **Istruzioni di stampa**

Un [profilo di stampa](3d-mode#print-profiles) scrive nel 3MF i tuoi valori e i preset del tuo slicer.

Esamina sempre l’anteprima. Le altezze sono approssimative e i cambi possono essere mostrati diversamente in base al primo strato.

Mantieni **scala Z al 100%** e altezza costante corrispondente. Cambiare Z o attivare altezze variabili sposta transizioni e invalida il piano. Imposta un’altra altezza in Kromacut e rigenera se necessaria. Anche XY cambia dettaglio rispetto all’ugello: imposta la dimensione voluta in Kromacut affinché il controllo di larghezza la consideri.

Verifica piccole isole, testo, ritagli trasparenti scollegati, fondazioni e spurgo/adescamento nello slicer. Levigare contorni non rende stampabile qualsiasi tratto. L’app non calibra flusso, retrazione, temperatura né meccanica.

## Salvare e annullare

Desktop apre **Salva con nome**; browser usa le impostazioni di download, che decidono se chiedere posizione. Annullare non invia nulla alla stampante. Geometria e compressione possono richiedere tempo: attendi il salvataggio prima di chiudere.

Nell’app desktop, **Apri nello slicer** nel menu di download 3D crea lo stesso 3MF di **Scarica 3MF** e lo apre nel tuo slicer, senza **Salva con nome**. La prima volta Kromacut chiede quale app usare. Elenca Bambu Studio, Orca Slicer, Snapmaker Orca, PrusaSlicer e UltiMaker Cura se sono installati nei percorsi abituali, più **Predefinita di sistema**, l’app predefinita del sistema per i file `.3mf`. Usa **Sfoglia** per scegliere uno slicer installato altrove o non elencato. Attiva **Usa sempre questo slicer** per non ricevere più la domanda: la voce di menu mostra allora il nome dello slicer, e **Scegli slicer** nello stesso menu lo cambia o lo dimentica. Anche le **Impostazioni** mostrano lo slicer salvato, prima ancora di creare un modello: **Cambia** ne salva un altro senza aprire nulla e **Dimentica** fa sì che Kromacut lo chieda di nuovo. Se lo slicer salvato è stato spostato o disinstallato, Kromacut lo chiede di nuovo. Con **Predefinita di sistema**, imposta prima lo slicer come app predefinita per i file `.3mf`; altrimenti il file può aprirsi in un visualizzatore 3D. Se lo slicer non si avvia, Kromacut mostra un errore; usa **Scarica 3MF** e apri manualmente il file salvato. Kromacut tiene questa copia nella sua cartella cache e può rimuoverla dopo un giorno: salva il progetto nello slicer per conservarlo. Nel browser usa **Scarica 3MF** e apri il file scaricato nello slicer.

## Suggerimenti di esportazione

- Rigenera dopo modifiche alle impostazioni 3D.
- Non basarti solo sull’intervallo visibile; viene esportato tutto.
- Se la mesh è pesante, ritaglia o riduci risoluzione in 2D e togli regioni superflue. Aumentare **Dimensione pixel** ingrandisce gli stessi pixel; non riduce quantità o complessità.
- Se troppe tinte disattivano le istruzioni, torna a [Riduzione dei colori](reducing-colors#image-colors).

Successivo: [Impostazioni e controlli](settings-and-controls).
