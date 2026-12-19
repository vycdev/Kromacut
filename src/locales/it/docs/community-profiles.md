---
title: Profili e tavolozze della community
slug: community-profiles
order: 66
description: Scarica profili filamento e tavolozze dei produttori condivisi da altri utenti e scopri quando calibrare i tuoi.
---

# Profili e tavolozze della community

Gli utenti di Kromacut condividono profili filamento misurati e cartelle colori dei filamenti tramite il repository GitHub di Kromacut. Puoi scaricarli direttamente dall’app invece di partire da un elenco vuoto. Ciò che scarichi diventa un normale profilo o una normale tavolozza sul tuo dispositivo: puoi modificarlo, rinominarlo, esportarlo o eliminarlo, e continua a funzionare offline.

## Scaricare un profilo

1. Nella pittura automatica, apri il menu **Importa** nella barra dei filamenti e scegli **Profili della community…**. Con l’elenco dei filamenti vuoto, **Sfoglia i profili della community** apre lo stesso elenco.
2. Cerca un profilo per marca, linea di prodotto, colore o stampante.
3. Scegli **Scarica**. Kromacut lo salva tra i tuoi profili e lo seleziona.

Se scarichi un profilo che hai già, viene selezionata la copia salvata invece di aggiungerne un’altra. Se hai modificato un profilo scaricato, scaricarlo di nuovo aggiunge una copia separata, quindi le tue modifiche non vengono mai sovrascritte.

Ogni voce mostra il badge e la stampante; apri **Dettagli** per il resto:

| Dettaglio          | Che cosa indica                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| **Misurato**       | I dati provengono da stampe di calibrazione di Kromacut: cunei di distanza di copertura, Matrice di pile o Prova di tavolozza.      |
| **Stimato**        | I colori provengono dalla cartella colori di un marchio e le distanze di copertura sono stimate dal colore. Calibra prima di stampare. |
| Stampante, ugello  | La macchina e il diametro dell’ugello usati per le stampe di calibrazione.                                                  |
| Strati             | L’altezza dello strato e l’altezza del primo strato delle stampe di calibrazione.                                           |
| Sfondo             | Il colore dietro le stampe durante la misurazione.                                                                          |
| Luce, fotocamera   | Come sono state illuminate e fotografate le stampe. Entrambe modificano i colori misurati.                                  |

Le pile misurate valgono solo per le altezze degli strati con cui sono state stampate. Un profilo misurato con strati da 0,08 mm non prevede nulla per una stampa da 0,12 mm, quindi imposta gli stessi valori di **Altezza dello strato** e **Primo strato** nelle impostazioni di stampa prima di affidarti a esso.

## Scaricare una tavolozza dei produttori

Le tavolozze dei produttori elencano per nome i colori di una linea di filamenti, presi dalla cartella colori del marchio o da un database di filamenti della community. Nel riquadro **Tavolozza**, apri il menu **Importa**, scegli **Tavolozze della community…** e poi **Scarica** per le linee che possiedi. Una tavolozza scaricata compare sotto **Tavolozze dei produttori** nell’elenco **Tavolozza** e si può spuntare come qualsiasi altra.

[Filamenti più vicini](reducing-colors#closest-filaments) cerca solo nelle tavolozze dei produttori che hai scaricato, quindi scarica i marchi che puoi acquistare. Disattivare un colore in una tavolozza scaricata lo toglie anche dai suggerimenti.

Se manca una tavolozza di un produttore usata in un vecchio progetto o in una selezione salvata, rimane selezionata anche quando salvi offline. Prima di ridurre i colori, scarica ogni tavolozza mancante o deselezionala nell’elenco delle tavolozze. Il download ripristina i suoi colori senza modificare le altre selezioni.

## Quando calibrare i tuoi

Un profilo della community è un buon punto di partenza, non una garanzia. Calibra le tue bobine quando:

- La stampante, l’ugello, l’altezza dello strato o l’altezza del primo strato sono diversi da quelli del profilo.
- La bobina è di un altro lotto o il suo colore appare diverso dal campione del profilo.
- Il profilo è **Stimato**.
- Una stampa è uscita sensibilmente più chiara, più scura o più trasparente dell’anteprima.
- I colori devono corrispondere con precisione, per esempio in un logo o in un incarnato.

[Flussi di calibrazione](calibration-workflows) spiega le stampe. Salva i risultati come profilo, poi valuta di condividerli.

## Condividere le tue misure

Chiunque può aggiungere un profilo o una tavolozza. Esporta il profilo con l’icona di download nella barra dei filamenti, poi segui la [guida per chi contribuisce](https://github.com/vycdev/Kromacut/blob/develop/community/README.md): spiega quali dettagli di misurazione annotare e come aprire una pull request. Se non puoi aprire una pull request, usa il modulo di issue **Community filament profile** su GitHub e allega lì il file.

Ogni contributo viene controllato automaticamente prima della revisione: file leggibile, dettagli di misurazione completi, valori plausibili e duplicati. Una volta unito, compare nell’app senza bisogno di aggiornarla.

## Connessione e privacy

L’elenco e i file vengono scaricati da GitHub solo quando apri una finestra della community o scegli **Scarica**. GitHub riceve i normali dati di connessione, come per qualsiasi sito web. Non viene inviato nulla sulle tue immagini, sui tuoi profili o sui tuoi progetti. Senza connessione la finestra segnala che non è stato possibile caricare l’elenco, e i profili e le tavolozze già scaricati continuano a funzionare.
