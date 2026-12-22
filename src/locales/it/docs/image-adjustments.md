---
title: Regolazioni dell’immagine
slug: image-adjustments
order: 35
description: Ogni cursore di tono e colore, il suo effetto sui colori obiettivo e quando applicare definitivamente l’anteprima all’immagine.
---

# Regolazioni dell’immagine

Le regolazioni cambiano l’immagine obiettivo prima di ridurre colori. Non calibrano filamenti, cambiano HD né garantiscono stampabilità fisica del colore.

Muovi un cursore per l’anteprima; si aggiorna quando termini l’interazione. Tutti partono da zero. Frecce individuali ripristinano un cursore; il pannello li ripristina tutti. Fai clic su un valore per digitarlo; Invio conferma, Esc annulla. In alto, **Vivace**, **Morbido**, **Contrasto alto** e **Bianco e nero** impostano tutti i cursori con un clic e le miniature mostrano l’effetto sulla tua immagine. Rifinisci poi con i cursori, o fai di nuovo clic sullo stesso stile per tornare a zero. **Auto** imposta esposizione e contrasto in base all’immagine, così i toni si distribuiscono di più tra nero e bianco; gli altri cursori non cambiano. Se l’immagine usa già tutta la gamma, entrambi vanno a zero.

## Controlli di tono e colore

![Esempi illustrativi negativi, neutri e positivi per tutti i dodici controlli.](32_adjustment_controls.svg)

_Direzioni schematiche, non previsioni calibrate. Gli effetti dipendono dalla sorgente e dalle altre regolazioni._

### Tono

| Cursore | Intervallo | Valori negativi | Valori positivi | Conseguenza per la stampa |
| ---------- | ------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Esposizione | −3 a +3 stop, passo 0,01 | Scurisce RGB. | Schiarisce; +1 raddoppia i canali fino al clipping. | Sposta i toni generali. Una regolazione dell’immagine renderizzata non recupera dati RAW tagliati. |
| Contrasto | −100% a +100% | Avvicina al grigio medio. −100% diventa grigio prima degli altri effetti. | Allontana dal grigio, tagliando a nero/bianco. | Separa grandi regioni ma può appiattire ombre/luci sottili. |
| Luci | −100% a +100% | Scurisce zone chiare. | Schiarisce zone chiare. | Cambia i toni chiari in competizione per la tavolozza; non recupera dettaglio assente. |
| Ombre | −100% a +100% | Scurisce zone d’ombra. | Schiarisce zone d’ombra. | Può rivelare differenze scure esistenti prima della riduzione. |
| Bianchi | −100% a +100% | Scurisce la gamma più luminosa. | Schiarisce la gamma più luminosa. | Separa o unisce obiettivi quasi bianchi. Non è bilanciamento del bianco. |
| Neri | −100% a +100% | Scurisce la gamma più scura. | Schiarisce la gamma più scura. | Cambia quasi-neri; nero puro rimane perché i valori sono scalati. |

Luci/Ombre coprono gamme più ampie di Bianchi/Neri. Si sovrappongono: un pixel molto scuro risponde a Neri e Ombre. Le gamme sono valutate dopo Esposizione, Contrasto, Temperatura/Tinta e HSL, quindi interagiscono.

### Colore e dettaglio locale

| Cursore | Intervallo | Valori negativi | Valori positivi | Conseguenza per la stampa |
| ----------- | -------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Saturazione | −100% a +100% | Riduce intensità; −100% desatura. | Aumenta intensità. | Cambia differenze dell’immagine, non gamut fisico. |
| Vividezza | −100% a +100% | Riduce più nei colori poco saturi. | Aumenta più nei colori poco saturi. | Meno uniforme di Saturazione, senza riconoscere incarnati. Grigio puro rimane. |
| Tonalità | −180° a +180° | Ruota tonalità in un senso. | Ruota nell’altro. | Ricolora tutto; modifica un campione per un colore esatto. |
| Temperatura | −100 a +100 | Più freddo: meno rosso, più blu. | Più caldo: più rosso, meno blu. | Dominante approssimata, **non kelvin**. |
| Tinta | −100 a +100 | Aggiunge verde. | Aggiunge magenta aumentando rosso/blu e riducendo verde. | Corregge o introduce dominante; non è un profilo fotocamera misurato. |
| Chiarezza | −100 a +100 | Ammorbidisce contrasto locale. | Accentua contrasto e bordi locali. | Può creare colori di bordo/aloni da quantizzare. Non recupera dettaglio né allarga linee. |

Tranne Esposizione, che si sposta a passi di 0,01, i cursori usano passi interi. Alfa rimane invariato. La quantizzazione invece rende opachi i pixel parzialmente trasparenti.

## Anteprima e applicazione

![L’anteprima deriva dalla sorgente. Applica incorpora l’aspetto e azzera cursori; quantizzazione, PNG e 3D usano poi quei pixel.](33_adjustment_bake.svg)

**Applica** incorpora l’aspetto nell’immagine sottostante, azzera i cursori e crea un passo nello storico. Non riduce colori, genera modelli o cambia stampa. Resta disattivato finché non sposti un cursore.

L’anteprima e Applica vengono eseguite in background quando possibile. Mentre Applica è in corso, i controlli di regolazione attendono. Se un’anteprima non riesce, **Riprova anteprima** ricalcola le impostazioni attuali. Se Applica non riesce, l’immagine e i valori dei cursori restano invariati, così puoi riprovare.

La distinzione conta:

- **Quantizzazione, Ridimensiona immagine, Scarica immagine e generazione 3D usano l’immagine sottostante**, non regolazioni live non applicate.
- **Colori dell’immagine** descrive pixel sottostanti: i campioni non seguono l’anteprima live.
- I ritocchi modificano la sorgente; regolazioni attive si riapplicano sopra.
- Rimuovi dithering legge l’immagine regolata. Incorpora prima per non lasciare effetti attivi sul risultato elaborato.
- Anche **Applica soglie** e **Unisci zone strette** leggono l’immagine regolata, poi incorporano le regolazioni e azzerano i cursori, come fa **Applica**.

La sequenza affidabile è **anteprima regolazioni → applica → quantizza → controlla/pulisci → genera 3D**. Ritaglia e ridimensiona prima quando possibile.

## Ripristina e Annulla sono diversi

Ripristina elimina la regolazione live, non una modifica già incorporata. Dopo Applica, cursori a zero sono normali perché l’effetto è nell’immagine. Usa **Annulla** per tornare alla precedente.

Applicazioni ripetute lavorano sull’immagine già modificata, accumulando clipping e perdita tonale. Annulla prima di confrontare alternative.

## Scorciatoie della cronologia 2D

Usa **Ctrl+Z** (**Cmd+Z** su macOS) per annullare una modifica e **Ctrl+Maiusc+Z** (**Cmd+Maiusc+Z**) per ripristinarla. Su Windows e Linux anche **Ctrl+Y** la ripristina. Le scorciatoie funzionano in modalità 2D, fuori dai campi di testo, dai campi numerici, dalle finestre di dialogo e dai menu o elenchi aperti. Sono disattivate durante il ritaglio o l’elaborazione e non modificano l’immagine dalla scheda 3D.

Attendi il completamento della quantizzazione o della rimozione del dithering prima di importare o modificare un’altra immagine. I risultati di modifiche precedenti vengono scartati se l’immagine è cambiata o è iniziata un’altra elaborazione.

Successivo: [Riduzione dei colori](reducing-colors).
