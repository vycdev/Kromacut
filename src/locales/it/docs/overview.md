---
title: Panoramica
slug: overview
order: 10
description: Cosa fa Kromacut e come si collegano i principali flussi di lavoro.
---

# Panoramica

Kromacut trasforma un’immagine piatta in una stampa 3D composta da strati di colore sovrapposti. L’idea centrale è semplice: i colori diventano strati fisici, il cui ordine e spessore costituiscono il piano di stampa.

Usa Kromacut per stampe in stile HueForge, rilievi simili a litofanie a colori o oggetti decorativi stratificati in cui i cambi filamento creano l’immagine finale.

## Flusso principale

La maggior parte dei progetti segue questo percorso:

1. ![Foto del monte Fuji sopra un lago](workflow-load.webp) [Carica un’immagine](loading-images)
2. ![La foto ridotta a otto colori piatti](workflow-reduce.webp) [Riduci i colori](reducing-colors)
3. ![Alberi con pixel sparsi a sinistra e aree uniformi a destra](workflow-clean.webp) [Pulisci](dedithering-cleanup)
4. ![Il modello 3D fino allo strato 9 di 14 sul piano di stampa](workflow-preview.webp) [Anteprima 3D](3d-mode)
5. ![Stampa finita del monte Fuji in nero, grigi e bianco](workflow-export.webp) [Esporta](generating-exporting-output)

## Due modi di colorare

Kromacut offre due flussi di stampa in modalità 3D.

| Flusso | Quando usarlo | Cosa controlli |
| ---------- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| Manuale | Vuoi controllare direttamente ogni colore dell’immagine. | Ordine dei colori, spessori per colore, impostazioni e cambi filamento. |
| Pittura automatica | Vuoi che Kromacut pianifichi la pila fisica dei filamenti. | Colori dei filamenti, distanze di copertura, altezza massima, strato di base, filamento nascosto e opzioni di ottimizzazione. |

La modalità Manuale parte dai colori nel pannello **Colori dell’immagine**. La pittura automatica parte dai filamenti reali e dalle loro **distanze di copertura (HD)**, poi genera strati stampabili per l’immagine.

## Cosa vedi nell’app

Usa 2D per preparare l’immagine e 3D per pianificare gli strati fisici. Le guide seguenti rispettano questa distinzione.

## Guide illustrate

Parti dall’attività che vuoi svolgere. Ogni guida spiega controlli, interazioni e conseguenze per la stampa fisica. I diagrammi sono esempi schematici, non previsioni cromatiche calibrate. Fai clic su un’illustrazione o attivala da tastiera per aprirla a dimensione intera.

| Attività | Guida |
| ------------------------------------------------------------------ | -------------------------------------------------------------- |
| Impostare dimensioni, altezze degli strati e ordine manuale | [Modalità 3D](3d-mode) |
| Scegliere filamenti, ottimizzare miscele e verificare dettagli stampabili | [Pittura automatica](auto-paint) |
| Creare una lastra multimateriale a faccia in su o in giù | [Pittura piatta](flat-paint) |
| Stampare con più teste e seguire un programma delle teste | [Stampa multitesta](multi-head-printing) |
| Misurare HD, confrontare una prova di tavolozza o fotografare una matrice di pile | [Flussi di calibrazione](calibration-workflows) |
| Preparare la sagoma e ritoccare i pixel | [Caricamento delle immagini](loading-images) |
| Regolare toni e colori, poi applicare definitivamente | [Regolazioni dell’immagine](image-adjustments) |
| Ridurre colori e gestire tavolozze | [Riduzione dei colori](reducing-colors) |
| Eliminare puntini senza confondere pulizia 2D e dithering dell’altezza | [Rimozione dithering e pulizia](dedithering-cleanup) |
| Verificare la pila finita e trasferirla allo slicer | [Generazione ed esportazione](generating-exporting-output) |

## Organizzazione dell’area di lavoro

L’area di lavoro ha tre zone principali:

- L’intestazione contiene il logo di Kromacut, il nome del progetto con il suo menu e i pulsanti **Guide** e **Impostazioni**. Impostazioni contiene tema, lingua, collegamenti alla comunità, la scelta dello slicer e le opzioni sperimentali. Vedi [Controlli dell’intestazione](settings-and-controls#header-controls).
- Il pannello sinistro contiene i controlli della modalità corrente. Le icone in alto portano a ogni scheda.
    - In **2D**, mostra regolazioni, ridimensionamento, rimozione dithering, quantizzazione con tavolozze personalizzate, colori dell’immagine, soglie di colore e l’anteprima per dimensione dell’ugello.
    - In **3D**, mostra impostazioni di stampa, controlli Manuale e Pittura automatica e istruzioni di stampa.
- L’anteprima principale mostra la tela 2D o il modello 3D.

> Suggerimento: le impostazioni 3D non rigenerano automaticamente il modello. Dopo modifiche a stampa, spessori manuali o opzioni della pittura automatica, fai clic su **Genera modello 3D**.

## Un buon primo progetto

Inizia con un’immagine contrastata, un soggetto chiaro e pochi dettagli di sfondo. Riducila a 4–16 colori e usa Manuale se conosci già l’ordine degli strati, oppure la pittura automatica se hai distanze di copertura calibrate.

---

Successivo: [Guida rapida](quick-start).
