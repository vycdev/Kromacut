---
title: Rimozione dithering e pulizia
slug: dedithering-cleanup
order: 50
description: Rimozione dithering, pulizia dei colori e anteprima per dimensione dell’ugello con unione delle zone strette, e i loro effetti su puntini, bordi, trasparenza e dettagli stampabili.
---

# Rimozione dithering e pulizia

**Rimozione dithering** sostituisce pixel poco sostenuti localmente con colori vicini. È un passaggio separato di pulizia, non quantizzazione né simulazione di ciò che l’ugello può stampare.

Usalo su retinature con colori ripetuti o immagini ridotte con puntini isolati. Funziona prima della quantizzazione se tali motivi esistono già, oppure dopo sulle regioni ridotte. Non è un filtro fotografico antirumore: pixel fotografici vicini hanno spesso colori esatti leggermente diversi.

## Come viene scelto un pixel

![Otto pixel vicini votano per colore esatto. L’intensità determina quanti devono coincidere per conservare il centro; ogni passaggio usa il risultato precedente.](36_dedither_neighbors.svg)

Ogni pixel controlla gli otto vicini immediati, diagonali comprese. Se abbastanza coincidono in **RGB e alfa esatti**, rimane. Altrimenti adotta il colore diverso più frequente. I pareggi seguono uno schema fisso basato sulla posizione di ogni pixel, quindi la stessa immagine con le stesse impostazioni dà sempre lo stesso risultato.

Si usano solo colori vicini esistenti, compresi pixel trasparenti. Non vengono mediati in una nuova sfumatura.

## Intensità

**Intensità** indica quanti vicini uguali servono per mantenere il pixel. Intervallo **1–9**, predefinito **4**.

| Esempio | Risultato |
| ------------------------------------ | ------------------------------------------------------------ |
| Nessun vicino uguale | Cambia se esiste un altro colore, anche con intensità 1. |
| Tre vicini uguali | Rimane a intensità 3; può essere sostituito a intensità 4. |
| Centro e otto vicini uguali | Rimane anche a intensità 9 perché non ci sono vicini diversi. |

Valori bassi tendono a preservare dettagli; alti rendono sostituibili più pixel. Con otto vicini, l’intensità 9 non raggiunge mai la soglia. È un’impostazione aggressiva dei bordi, non un raggio maggiore. I pixel sul bordo hanno meno vicini.

## Passaggi

**Passate** ripete la pulizia **1–10** volte, predefinito **1**. Ogni passaggio legge tutto il risultato precedente. Altri passaggi possono togliere puntini ostinati, ma anche spostare bordi, spezzare connessioni o cancellare testo piccolo.

Le frecce individuali ripristinano intensità 4 o passaggi 1. Il ripristino del pannello ripristina entrambi. Nessuno recupera l’immagine precedente: usa Annulla.

## Applicare e controllare

Rimozione dithering legge l’immagine regolata, poi incorpora le regolazioni attive e ne azzera i cursori, come fa **Applica** in Regolazioni.

1. Parti da un passaggio. L’intensità predefinita è 4; prova meno per conservare dettagli fini. Le due miniature sotto i cursori mostrano un pezzo ingrandito della tua immagine, prima e dopo, e seguono i cursori.
2. **Applica** e controlla contorni, lettere e bordi trasparenti ad alto ingrandimento.
3. Annulla prima di confrontare un’altra impostazione sulla stessa immagine iniziale. Annulla non ripristina i cursori: se li usi, fai prima clic su **Applica** in Regolazioni.

Clic ripetuti continuano a pulire l’immagine già pulita, non confrontano indipendentemente l’originale.

## Ripulire i colori

La scheda **Colori dell'immagine** ha una riga **Ripulisci i colori** sotto i campioni. Entrambe le azioni lavorano sull’immagine ridotta attuale, quindi usale dopo **Riduci i colori** → **Applica**. Richiedono al massimo 256 colori e ognuna è un solo passo di **Annulla azione**. A differenza della rimozione del dithering, vengono eseguite dopo la quantizzazione.

- **Ripulisci i bordi** assegna i toni di sfocatura e anti-aliasing alla zona o alla linea a cui appartengono, così un contorno diventa un tono continuo invece di una sfumatura di colori intermedi. Usa solo colori già presenti nell’immagine e la stessa immagine dà sempre lo stesso risultato. La nota sotto i pulsanti indica quanti colori restano, divisi in colori di zona e colori di linea.
- **Unisci i colori piccoli…** apre un aiuto che unisce ogni colore che copre meno della quota scelta dell’immagine (predefinita **0,5%**) al colore rimanente più vicino. Prima dell’unione mostra quanti colori resteranno, e il pulsante di unione quanti ne verranno uniti. La ⓘ accanto a «Mantieni le linee sottili» indica perché un colore piccolo resta: non esiste nulla di simile, è una linea sottile, oppure ha assorbito colori più piccoli e ha superato la soglia. Esc chiude l’aiuto. La quota conta solo i pixel opachi; le aree trasparenti non contano.

Con **Mantieni le linee sottili** attivo (predefinito), i colori che formano linee sottili restano anche se sono piccoli, così contorni e ciocche si conservano. Resta anche un colore piccolo senza nulla di simile nell’immagine, come un piccolo occhio o un riflesso. Disattiva Mantieni le linee sottili per unire anche i toni delle linee.

Controlla poi i contorni con un forte ingrandimento. Ripulisci i bordi sposta ogni pixel sfumato su un lato del suo bordo, quindi i contorni spessi possono diventare un po’ più marcati e piccoli dettagli tra due colori possono cambiare. Usa Annulla azione per confrontare.

## Anteprima per dimensione dell'ugello

In 2D, apri **Anteprima per dimensione dell'ugello** nella scheda **Strumenti**. Mostra due anteprime affiancate dell'immagine alla sua dimensione di stampa, partendo da una larghezza di linea di **0,42 mm** e di **0,21 mm**. La dimensione iniziale è la larghezza visibile dell'immagine per la **Dimensione pixel** delle [Impostazioni di stampa 3D](3d-mode). L'anteprima non modifica mai l'immagine, la sua cronologia di annullamento o le impostazioni di stampa; solo **Unisci zone strette** (più sotto) modifica l'immagine. Se il [profilo di stampa](3d-mode#print-profiles) scelto imposta una larghezza linea, la prima anteprima parte da quella.

È una **stima geometrica**, non un percorso utensile generato dallo slicer. Considera solo le aree di colore dell'immagine, la dimensione di stampa e la larghezza di linea. Estrusione, pareti, riempimento e fusione dei colori non sono modellati, quindi controlla il risultato nel tuo slicer.

- **Stampa stimata** mantiene le parti di ogni area di colore larghe almeno quanto la linea, poi le lascia espandere fino a riempire l'immagine. Le aree più strette della linea prendono il colore di una vicina più larga e gli angoli vivi si arrotondano. Un colore non salta mai uno spazio trasparente, e le aree strette senza una vicina più larga (rosa in **Troppo stretto**) sono mostrate sbiadite. Se nulla è abbastanza largo, l'anteprima lo dice invece di tirare a indovinare.
- **Originale** mostra l'immagine com'è ora, per confronto.
- **Troppo stretto** scurisce tutto ciò che è abbastanza largo e segna il resto. Le aree **ambra** sono accanto a un colore più largo che probabilmente le assorbirà. Le aree **rosa** non hanno una vicina più larga e possono stamparsi sottili, interrotte o per niente. Le percentuali contano i pixel visibili, non la probabilità di una stampa fallita.
- **Unito** mostra l'immagine come la lascerebbe **Unisci zone strette**, con la **Regola di unione** scelta.

Entrambe le anteprime condividono la stessa **Larghezza** e **Altezza** di stampa, la stessa vista e la stessa regola di unione; larghezza e altezza mantengono le proporzioni dell'immagine. Ogni anteprima ha la propria **Larghezza linea**. **Usa la dimensione di stampa 3D** ripristina la dimensione iniziale.

La dimensione è misurata sulla parte visibile dell'immagine. I margini trasparenti sono esclusi, ma i pixel di bordo appena semitrasparenti contano. Le immagini grandi sono mostrate con circa un milione di pixel quadrati, così l'anteprima resta reattiva; le linee più sottili di un pixel dell'anteprima restano larghe un pixel, quindi risultano comunque troppo strette. Quando un pixel dell'anteprima misura almeno metà linea, una nota avvisa che i dettagli più fini potrebbero mancare.

### Unire le zone strette

**Unisci zone strette** modifica l'immagine in modo che le aree troppo strette per la linea prendano un colore vicino. Un'area è una zona continua di un unico colore esatto. È troppo stretta quando nessun punto al suo interno ha spazio per l'intera linea, lo stesso test di **Troppo stretto**. Fai clic sull'anteprima di cui vuoi usare la larghezza di linea, controlla la sua vista **Unito**, poi fai clic su **Unisci zone strette (… mm)** in fondo alla finestra.

Scegli una **Regola di unione**:

- **Colore più vicino**: ogni pixel stretto prende il colore più largo più vicino che tocca, misurato attraverso l'area stretta. Una linea sottile tra due colori si divide tra i due, un po' come in **Stampa stimata**.
- **Colore più simile**: ogni area stretta prende, per intero, il colore più largo confinante che le somiglia di più. In caso di parità vince il colore che condivide il bordo più lungo.

Cambiano solo le aree ambra. Le aree rosa non toccano nessun colore più largo e restano invariate. I colori non saltano mai uno spazio trasparente e la trasparenza stessa non cambia mai. L'unione viene eseguita una sola volta: un'area stretta che tocca solo altre aree strette resta, anche se la sua vicina è stata unita, quindi ripeterla può unire un po' di più. La stessa immagine con le stesse impostazioni dà sempre lo stesso risultato.

L'unione lavora su ogni pixel dell'immagine, con le regolazioni attive già incorporate, come fa **Applica** nel pannello Regolazioni. È un solo passo di **Annulla azione** e attende che quantizzazione, rimozione dithering o un'altra modifica dell'immagine siano terminate. Le immagini grandi sono mostrate in anteprima a dimensione ridotta, quindi il risultato può differire leggermente dalla vista **Unito**. Le immagini oltre 16,8 megapixel (4096 × 4096), margini trasparenti inclusi, non possono essere unite: rimpiccioliscile prima con **Ridimensiona immagine**, usando il metodo **Nitido** se i colori sono già ridotti.

## Effetto sulla stampa

Eliminare pixel isolati di altro colore può togliere piccole isole, ma anche dettagli voluti. L’alfa partecipa al voto, quindi la pulizia può allargare o restringere la sagoma e aprire o chiudere fori.

Lavora in **pixel dell’immagine**, non millimetri. Tre pixel a 0,1 mm/pixel occupano 0,3 mm prima di mesh e slicing. Non c’è un campo per il diametro dell’ugello. Usa l’[Anteprima per dimensione dell'ugello](#nozzle-size-preview), i [controlli 3D dei dettagli stampabili](3d-mode#printable-detail) e l’anteprima del tuo slicer per verificare le forme fisiche.

## Rimozione dithering e dithering dell’altezza

| Strumento | Dove | Cosa cambia |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Rimozione dithering | 2D | Regioni di colore esatto e potenzialmente contorno trasparente della sorgente. |
| Dithering dell’altezza | Pittura automatica in 3D | Schema di altezze superficiali generato per approssimare i colori. |

Uno non attiva l’altro. Non applicare la pulizia se vuoi preservare pixel art o puntinismo intenzionale.

Successivo: [Modalità 3D](3d-mode).
