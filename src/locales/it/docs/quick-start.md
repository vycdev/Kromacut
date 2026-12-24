---
title: Guida rapida
slug: quick-start
order: 20
description: Un primo percorso pratico dall’immagine all’esportazione.
---

# Guida rapida

Questa guida segue un progetto tipico dal caricamento all’esportazione.

## Caricare o importare un’immagine

Senza un’immagine caricata, la vista 2D mostra un’area di rilascio. Trascinaci un’immagine o fai clic su **Scegli immagine**. Per esplorare prima, fai clic su **Prova un esempio** per caricare il logo di Kromacut. In seguito, il pulsante **Scegli file** nella barra dell’anteprima avvia un nuovo progetto con un’altra immagine. Se l’immagine attuale o la sua cronologia di annullamento ha modifiche non salvate, Kromacut chiede prima se scegliere **Salva progetto…**, **Non salvare** o **Annulla**.

Dopo il caricamento, usa la rotella per ingrandire e trascina per spostare la vista. Se l’immagine ha parti trasparenti, dietro compare una scacchiera. Il pulsante dello sfondo la cambia in bianco, nero o neutro.

## Regolare l’immagine

In **2D**, usa **Regolazioni** prima di ridurre i colori. Esposizione, contrasto, luci, ombre, bianchi, neri, saturazione, vividezza, tonalità, temperatura, tinta e chiarezza possono cambiare i colori trovati dagli strumenti della tavolozza. Uno **Stile** in alto, come **Seppia**, ricolora tutta l’immagine con un clic.

Fai clic su **Applica** nel pannello Regolazioni per incorporare l’aspetto corrente prima di ridurre colori, generare geometria o scaricare. Le regolazioni live sono solo un’anteprima, non una sorgente aggiornata. Vedi [Regolazioni dell’immagine](image-adjustments) per esempi prima/dopo e ripristino.

## Ridimensionare se necessario

Se l’immagine è molto più grande del dettaglio da stampare, usa **Ridimensiona immagine** per ridurla in percentuale prima dei colori. Si riducono le dimensioni reali in pixel, velocizzando potenzialmente la generazione e facilitando il dimensionamento fisico. Per le foto usa il metodo predefinito **Morbido** prima di ridurre i colori; **Nitido** non aggiunge mai un colore, quindi è adatto a un’immagine i cui colori sono già ridotti.

## Ridurre i colori

In **Riduci i colori**:

1. Lascia **Tavolozza** su **Automatico**, salvo che tu abbia una tavolozza specifica.
2. Parti da **Numero di colori** a **16**. Riducilo per meno regioni sorgente o aumentalo se manca dettaglio. Nella pittura automatica non è il numero di bobine o cambi.
3. Lascia **Algoritmo** sul predefinito **K-means**, consigliato come punto di partenza per molte immagini.
4. Fai clic su **Applica**.

Esamina **Colori dell’immagine**. Passa sopra un campione per vedere dove è usato il suo colore, oppure fai clic per unirlo a un colore vicino o simile, come un tono di sfocatura isolato al contorno. **Ricolora…** lo cambia in qualsiasi colore; usa Gomma o alfa zero, completamente trasparente, per rimuovere pixel dalla sagoma.

## Rimuovere dithering o pulire

Se rimangono puntini isolati, usa **Rimozione dithering** come passaggio di pulizia. È utile perché singoli pixel dispersi possono diventare singoli pezzetti di geometria 3D.

Parti dai valori predefiniti di **Intensità** e **Passate**, poi **Applica**. Aumenta le passate solo se dopo una restano troppi pixel isolati.

Per verificare se linee sottili e piccole zone sono abbastanza larghe da stampare, apri l’**Anteprima per dimensione dell'ugello**. Lì **Unisci zone strette** assegna un colore vicino alle zone troppo strette per la larghezza di linea. Vedi [Anteprima per dimensione dell'ugello](dedithering-cleanup#nozzle-size-preview).

## Attivare la modalità 3D

Fai clic su **Modello 3D**. Imposta prima i parametri essenziali:

- **Dimensione pixel** controlla larghezza e profondità fisiche di ogni pixel.
- **Altezza dello strato** deve corrispondere allo slicer.
- **Primo strato** deve corrispondere alla relativa impostazione dello slicer.
- **Mesh levigata** può ammorbidire confini collegati tra colori.

## Scegliere Pittura automatica o Manuale

A un avvio da zero, il 3D si apre su **Pittura automatica**. Kromacut ricorda se hai usato per ultimo **Pittura automatica** o **Manuale**. Le versioni precedenti salvavano **Manuale** appena aperte, quindi, se hai già usato Kromacut, il 3D potrebbe aprirsi su **Manuale** finché non scegli **Pittura automatica** una volta.

Usa **Pittura automatica** per pianificare la pila fisica. Parte dai filamenti reali anziché dai campioni ridotti e usa colore e **Distanza di copertura (HD)** di ciascuno — la profondità alla quale nasconde ciò che sta sotto — per stimare l’aspetto sovrapposto.

Usa **Manuale** per controllare direttamente i colori ridotti. Usa i campioni di **Colori dell’immagine**: trascinali nell’ordine di stampa e regola con ogni cursore lo spessore del colore. È una buona scelta se conosci l’ordine o usi una tavolozza piccola e semplice.

Per una prima prova:

1. Aggiungi i filamenti che userai davvero. Se l’elenco è vuoto, puoi invece scaricare da lì un profilo della community, poi rimuovere i colori che non possiedi. **Aggiungi filamenti per creare**, in cima alla barra laterale, apre lo stesso elenco. Vedi [Profili della community](auto-paint#community-profiles).
2. Imposta ogni colore il più accuratamente possibile.
3. Imposta **HD**. Fai clic sul chip di stato del filamento: **Stima HD dal colore** va bene per sperimentare e **Converti da TD…** converte una TD convenzionale (≈10 volte HD); valori calibrati danno in genere i risultati migliori.
4. Lascia inizialmente **Altezza massima** su **Auto**.
5. Lascia attiva **Corrispondenza colori avanzata** con **Dettaglio** su **Mantieni sfumature**. Prova **Colori più vicini** se i colori esatti contano più delle sfumature, o **Separazione dei colori** per loghi e scritte.

Dopo il calcolo, verifica transizioni e affidabilità prima di esportare. Una bassa affidabilità indica spesso un colore utile mancante, HD da calibrare o altezza massima troppo restrittiva.

## Generare ed esportare

Fai clic su **Crea modello 3D**. Quando appare, usa **Anteprima degli strati** per vedere la costruzione dal basso verso l’alto.

Dopo la creazione, **Scarica 3MF** prende il posto di **Crea modello 3D** finché non cambi un’impostazione. Per un STL, apri il menu di download nella barra dell’anteprima e scegli **Scarica STL**. Copia le **Istruzioni di stampa** per conservare colore iniziale, strati di cambio e impostazioni consigliate.

Nell’app desktop, **Apri nello slicer** nello stesso menu esporta il 3MF e lo apre direttamente nello slicer. Se salvi uno slicer specifico anziché **Predefinita di sistema**, la voce di menu ne mostra il nome, ad esempio **Apri in Bambu Studio**. Vedi [Salvare e annullare](generating-exporting-output#saving-and-cancelling).

Successivo: [Modalità 3D](3d-mode), [Pittura automatica](auto-paint) o [Generazione ed esportazione](generating-exporting-output#before-you-export).
