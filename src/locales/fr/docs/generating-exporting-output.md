---
title: Génération et export
slug: generating-exporting-output
order: 70
description: Générer le modèle, l’examiner, exporter les fichiers et copier les instructions d’impression.
---

# Génération et export

Le parcours d’export commence lorsque votre image 2D et vos commandes 3D sont prêts.

![Préparez l’image et les réglages, générez un instantané, examinez-le, puis exportez l’empilement complet. Un changement de réglage nécessite une nouvelle génération ; limiter l’aperçu ne limite pas l’export.](40_build_export_snapshot.svg)

## Avant d’exporter

Vérifiez les éléments suivants :

1. En mode 2D, réduisez l’image à un nombre de couleurs pratique.
2. Dans **Paramètres d’impression 3D**, choisissez les dimensions physiques avec **Taille des pixels**. Faites correspondre **Hauteur de couche** et **Première couche** à votre logiciel de découpe, et **Largeur de ligne** à la largeur d’extrusion prévue pour les contrôles de détails imprimables et le tramage de hauteur en peinture automatique.
3. Choisissez **Manuel** ou **Peinture automatique**.
4. Cliquez sur **Générer le modèle 3D**.
5. Examinez le modèle et l’**Aperçu des couches**.

Si Kromacut affiche un **Avertissement de performances**, la génération peut être lente en raison des dimensions de l’image, du nombre de pixels, du nombre de couches ou d’une charge similaire. Vous pouvez choisir **Créer quand même**, ou annuler et simplifier le projet.

## Générer le modèle 3D

Cliquez sur **Générer le modèle 3D** chaque fois que vous souhaitez que l’aperçu et la géométrie exportée reflètent les paramètres 3D actuels.

Pendant la génération, Kromacut affiche la progression : lecture des couches de couleur, association des couleurs de l’image ou construction des couches. Les commandes d’export redeviennent utilisables lorsque la surimpression disparaît et que le modèle actualisé est prêt à être examiné. **Annuler**, sur la carte de progression, arrête la génération et ramène le modèle précédent, sauf s’il était trop volumineux pour rester en mémoire. L’onglet du navigateur indique aussi le pourcentage, puis **Prêt** si vous étiez dans une autre fenêtre à la fin de la génération.

Le calcul d’un nouvel empilement en peinture automatique n’est pas la génération d’un nouveau maillage. L’export utilise le dernier modèle généré, et les instructions d’impression restent liées à cette génération. Après avoir modifié l’image, changé de profil, enregistré un étalonnage ou modifié les paramètres d’impression, attendez la fin du calcul puis régénérez avant d’exporter. Un ancien aperçu peut rester visible pendant que les nouveaux réglages sont calculés ou rejetés ; sa présence ne prouve pas que les nouveaux réglages ont abouti.

## Choisir STL ou 3MF

Ouvrez le menu de téléchargement 3D et choisissez :

| Format | À utiliser lorsque |
| ------ | ------------------------------------------------------------------------------------------ |
| STL | Vous souhaitez un modèle à géométrie unique largement pris en charge et gérez les changements de filament manuellement. |
| 3MF | Vous souhaitez un export avec couleurs pour un logiciel de découpe capable de conserver plusieurs objets colorés. |

L’export 3MF conserve si possible les couleurs des filaments physiques en peinture automatique. Vérifiez tout de même les affectations dans le logiciel de découpe avant l’impression.

Un aperçu de peinture automatique peut montrer des dizaines de mélanges provenant de quelques bobines réelles. Le 3MF affecte ces filaments réels aux couches physiques, pas un matériau par mélange prédit. La vue habituelle des couleurs de filament dans un logiciel de découpe peut donc différer de la vue **Couleurs mélangées** de Kromacut sans que les affectations soient erronées. Comparez avec les **Couleurs des filaments** pour vérifier les affectations.

Le STL ne contient ni couleurs de filament ni affectations automatiques de bobines. Utilisez le plan de changements copié avec les commandes de changement de couleur du logiciel de découpe. Un 3MF reste un modèle, pas un G-code prêt à exécuter : choisissez votre imprimante, buse, profils de filament, températures et vitesses, puis découpez-le. Un modèle très détaillé, comme une grande photo avec beaucoup de couleurs, peut être trop détaillé pour le STL ; téléchargez plutôt le 3MF.

Pour les modèles de **Peinture à plat**, le menu ne propose que le 3MF : le modèle contient un objet par filament physique et, dans la disposition par défaut face vers le bas, un objet de support transparent. La disposition facultative face vers le haut omet ce support. Un STL sans couleur à géométrie unique de l’une ou l’autre plaque serait inutile. Les deux orientations prennent en charge toutes les intensités de **Maillage lissé**. Reconstruisez le modèle après avoir changé l’intensité pour l’appliquer à l’aperçu et à la géométrie exportée.

Les modèles **multi-têtes** réussis ne proposent eux aussi que le 3MF, car le STL ne peut pas conserver leurs affectations de têtes. Si la construction se rabat sur un modèle normal à une tête, le STL reste disponible.

Les modèles en relief en **Empilements par région** ne proposent eux aussi que le 3MF, car chaque couleur a son propre empilement et le modèle contient un objet par filament. Une construction en relief qui s’est rabattue sur la séquence de filaments commune propose toujours le STL.

Lors de l’exportation d’une image au format 3MF, Kromacut tente d’enregistrer l’image 2D retouchée avec ses couleurs réduites au format PNG sans perte et en taille réelle dans `Metadata/kromacut-source.png`. Si l’image ne peut pas être lue ou intégrée, vous pouvez tout de même exporter le modèle sans le PNG. Un 3MF est une archive ZIP : ouvrez-le avec un outil d’archives, ou copiez-le et renommez la copie pour qu’elle se termine par `.zip`, afin d’en extraire l’image. Une copie réduite de l’image sert d’aperçu au fichier : les explorateurs de fichiers qui affichent les miniatures 3MF et les logiciels de découpe comme Bambu Studio ou ceux basés sur Orca peuvent ainsi montrer l’illustration au lieu d’un modèle vide. Un logiciel de découpe qui réenregistre le projet peut remplacer cet aperçu par son propre rendu et omettre le PNG : gardez donc le 3MF exporté par Kromacut si vous voulez conserver l’image.

## Instructions d’impression

Le panneau **Instructions d’impression** fournit :

- Les périmètres, le remplissage, la hauteur de couche et celle de première couche recommandés.
- **Commencer avec la couleur**.
- Le **Plan de changements de couleur**, avec numéros de couche et hauteurs approximatives. Après une génération, cochez chaque changement pendant l’impression ; les coches s’effacent quand le plan change. Cliquez sur un changement pour voir le modèle jusqu’à cette couche.
- Un bouton **Copier** pour le plan complet en texte brut.
- Un encadré **Couche de base** qui nomme le filament de la base, lorsque la peinture automatique utilise une [couche de base](auto-paint#base-layer).
- Un encadré **Filament caché** qui nomme le filament caché, lorsque la peinture automatique utilise un [filament caché](auto-paint#filler-for-hidden-material). En peinture à plat et avec les empilements par région, son objet 3MF est nommé Filler, ou il partage un objet avec un filament visible du même type. Avec la séquence de changements commune, il n’y a pas d’encadré : le plan de changements inclut le filament caché.
- Une **Estimation du filament** après la génération : grammes et mètres par filament à 100 % de remplissage, pour du PLA de 1,75 mm. La purge, les changements de filament et les supports ne sont pas compris.

Consultez le plan copié à côté de l’aperçu du logiciel de découpe. Les numéros de couche dépendent de **Hauteur de couche** et de **Première couche** : gardez ces valeurs cohérentes. Après le téléchargement d’un 3MF, une courte note liste les premières étapes et **Voir les instructions** ouvre ce panneau.

![Une première couche de 0,10 mm suivie de couches de 0,04 mm. Un changement avant la couche 4 se situe à la frontière de matériau de 0,18 mm, tandis que la nouvelle couche se termine à 0,22 mm.](41_swap_layers.svg)

**Changer à la couche N** signifie que le nouveau filament imprime la couche N. Par exemple, avec une première couche de 0,10 mm et des couches normales de 0,04 mm, les couches 1, 2 et 3 se terminent à 0,10, 0,14 et 0,18 mm. Pour commencer le filament suivant à la couche 4, changez après la couche 3, avant d’extruder la couche 4. Cette nouvelle couche se termine à 0,22 mm.

La hauteur approximative du plan demande de l’attention : le parcours Manuel affiche le Z du dessus de la nouvelle couche, tandis que la peinture automatique affiche la frontière du changement de matériau. Utilisez le numéro de couche et examinez la transition réelle des matériaux après découpe, pas seulement une valeur Z qui semble correspondre. Les logiciels de découpe peuvent nommer différemment la couche sélectionnée et le point d’insertion.

En peinture à plat, il n’y a pas de plan de changements manuels. Le panneau résume plutôt la méthode multimatériau choisie : affectez chaque objet 3MF à son filament, puis utilisez un filament transparent et retournez l’impression par défaut face vers le bas, ou imprimez la disposition sans support face vers le haut. Aucune disposition ne doit être mise en miroir dans le logiciel de découpe.

Un relief en **Empilements par région** n’a pas non plus de plan de changements : exportez en 3MF, affectez chaque objet à son filament (AMS ou changeur d’outils requis) et imprimez face vers le haut, sans miroir. Les empilements par région en peinture à plat suivent les instructions de peinture à plat ci-dessus.

Avec le **Mode multi-têtes**, une génération réussie affiche un **Planning des têtes** à la place de la couleur de départ et du plan de changements : avant l’impression, chargez les filaments indiqués dans leurs têtes numérotées, laissez inutilisées les têtes marquées **VIDE** et, à chaque point de contrôle de couche, ne rechargez que les têtes marquées. Si la génération s’est repliée sur un modèle à une seule tête, la couleur de départ et le plan de changements habituels s’affichent à la place. Consultez [Impression multi-têtes](multi-head-printing#head-schedule-and-export).

## Pauses pour les changements à la main

Si votre imprimante a une seule buse, sans AMS ni changeur d’outil, réglez **Changements de filament** sur **À la main** dans **Paramètres d’impression 3D**. Le 3MF fait alors une pause à chaque changement indiqué dans **Instructions d’impression**, sans que vous ayez à ajouter de pauses dans le logiciel de découpe. Cela concerne les modèles manuels et la peinture automatique normale. La peinture à plat, les empilements par région et les modèles multi-têtes restent sur **Automatique**. Les fichiers STL n’ont pas de pauses.

1. Téléchargez le 3MF et ouvrez-le comme projet. Si PrusaSlicer pose la question, gardez **Open as project**.
2. Choisissez votre imprimante et votre filament. Bambu Studio et les logiciels basés sur Orca utilisent la commande de pause de cette imprimante. PrusaSlicer utilise sa commande de changement de couleur, en général `M600`.
3. Réglez la hauteur de première couche indiquée dans **Instructions d’impression**. La hauteur de couche normale est enregistrée avec le modèle.
4. Découpez, puis vérifiez les arrêts sur le curseur des couches dans l’aperçu.

Chargez le filament de départ avant l’impression, puis le filament indiqué à chaque arrêt. Le fichier ne contient qu’un filament : le logiciel peut donc afficher tout le modèle dans une seule couleur. Si aucun arrêt n’apparaît, le profil de l’imprimante n’a pas de commande de pause : ajoutez celle que votre imprimante accepte, par exemple `M600` ou `M25`.

## Paramètres de découpe recommandés

Kromacut recommande :

- Périmètres : `1`
- Remplissage : `100%`
- Hauteur de couche : la valeur des **Instructions d’impression**
- Hauteur de première couche : la valeur des **Instructions d’impression**

Un [profil d’impression](3d-mode#print-profiles) écrit vos propres valeurs et les préréglages de votre trancheur dans le 3MF.

Examinez toujours l’aperçu de découpe avant l’impression. Les hauteurs sont approximatives et les logiciels peuvent afficher les changements différemment selon la première couche.

Conservez une **échelle Z de 100 %** et une hauteur de couche constante correspondant au modèle. Modifier l’échelle Z ou activer une hauteur de couche variable déplace les transitions physiques et invalide le plan copié. Si vous avez besoin d’une autre hauteur de couche, réglez-la dans Kromacut et régénérez. Modifier l’échelle XY change aussi les détails imprimables par rapport à la buse ; définissez la taille souhaitée dans Kromacut afin que le contrôle de largeur de ligne utilise cette taille.

Examinez les petits îlots, le texte, les découpes transparentes déconnectées, les fondations et le dispositif de purge/amorçage dans le logiciel de découpe. Lisser les contours ne rend pas tous les traits fins imprimables. L’application n’étalonne ni le débit, ni la rétraction, ni la température, ni la mécanique de votre imprimante.

## Enregistrer et annuler

Sur ordinateur, les exports ouvrent une boîte **Enregistrer sous**. Dans le navigateur, ils suivent les paramètres de téléchargement ; l’apparition d’une demande d’emplacement dépend donc du navigateur. Annuler une boîte de dialogue n’envoie rien à l’imprimante. Pendant l’export, l’écriture de la géométrie et la compression de l’archive peuvent prendre du temps ; attendez la fin de l’enregistrement avant de fermer l’application.

Dans l’application de bureau, **Ouvrir dans le logiciel de découpe** du menu de téléchargement 3D génère le même 3MF que **Télécharger le 3MF** et l’ouvre dans votre logiciel de découpe, sans boîte **Enregistrer sous**. La première fois, Kromacut demande quelle application utiliser. Il propose Bambu Studio, Orca Slicer, Snapmaker Orca, PrusaSlicer et UltiMaker Cura lorsqu’ils sont installés à leur emplacement habituel, ainsi que **Application par défaut du système**, votre application par défaut pour les fichiers `.3mf`. Utilisez **Parcourir** pour choisir un logiciel de découpe installé ailleurs ou absent de la liste. Activez **Toujours utiliser ce logiciel de découpe** pour ne plus avoir à répondre : l’élément du menu affiche alors son nom, et **Choisir le logiciel de découpe** dans le même menu permet de le changer ou de l’oublier. Les **Paramètres** affichent aussi le logiciel enregistré, même avant la génération d’un modèle : **Modifier** en enregistre un autre sans rien ouvrir, et **Oublier** fait de nouveau poser la question par Kromacut. Si le logiciel enregistré a été déplacé ou désinstallé, Kromacut pose de nouveau la question. Avec **Application par défaut du système**, définissez d’abord votre logiciel de découpe comme application par défaut pour les fichiers `.3mf` ; sinon, le fichier peut s’ouvrir dans une visionneuse 3D. Si le logiciel de découpe ne peut pas être lancé, Kromacut affiche une erreur ; utilisez **Télécharger le 3MF** et ouvrez manuellement le fichier enregistré. Kromacut conserve cette copie dans son dossier de cache et peut la supprimer au bout d’un jour ; enregistrez donc le projet dans votre logiciel de découpe pour le garder. Dans le navigateur, utilisez **Télécharger le 3MF** puis ouvrez le fichier téléchargé dans votre logiciel de découpe.

## Conseils d’export

- Régénérez le modèle après avoir modifié les paramètres 3D.
- Ne vous fiez pas uniquement à la plage visible de l’aperçu des couches : l’export contient le modèle complet.
- Si le maillage est trop lourd à générer ou découper, recadrez ou réduisez la résolution de la source en 2D et supprimez les zones colorées inutiles. Augmenter la **Taille des pixels** agrandit les mêmes pixels ; cela n’en réduit pas le nombre et ne simplifie pas le maillage.
- Si les instructions de changement sont désactivées à cause d’un trop grand nombre de couleurs, revenez à [Réduction des couleurs](reducing-colors#image-colors).

Suite : [Paramètres et commandes](settings-and-controls).
