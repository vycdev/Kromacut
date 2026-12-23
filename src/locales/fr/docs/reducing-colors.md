---
title: Réduction des couleurs
slug: reducing-colors
order: 40
description: Comprendre la réduction en deux étapes, les palettes fixes et la différence entre recoloration et transparence.
---

# Réduction des couleurs

La quantification remplace les nombreuses couleurs sources par un ensemble plus petit, simplifiant les zones utilisées par les parcours 3D Manuel et Peinture automatique. Une palette 2D contient les couleurs cibles de l’image, pas un profil de filaments de peinture automatique ni des prédictions d’impression mesurées.

Recadrez et redimensionnez d’abord ; utilisez la méthode de redimensionnement **Lisse** avant de quantifier, ou **Net** pour conserver les couleurs exactes après la quantification. Si vous avez modifié les [réglages d’image](image-adjustments), cliquez sur Appliquer dans ce panneau avant de quantifier.

## Le traitement en deux étapes

![La première étape réduit vers une palette intermédiaire dimensionnée pour l’algorithme ; le nombre de couleurs ou une palette fixe sélectionnée contrôle la deuxième étape.](34_quantization_pipeline.svg)

L’**Algorithme** regroupe d’abord la source en une palette intermédiaire dont Kromacut choisit la taille : K-means, Wu et Octree partent de quatre fois le **Nombre de couleurs** mais d’au moins 64, Coupe médiane de quatre fois plus mais d’au moins 128 (jusqu’à 256 pour tous), la Postérisation d’au moins 128 et une palette fixe de 64 (128 avec la Postérisation). Auto fusionne ensuite ce résultat en Nombre de couleurs au maximum, ou une palette fixe l’associe à ses couleurs. Auto fusionne d’abord les couleurs qui coûtent le moins à réunir, en tenant compte à la fois de leur ressemblance et du nombre de pixels qu’elles couvrent : les tons intermédiaires rares, comme l’anticrénelage le long d’un bord, rejoignent d’abord une couleur voisine, tandis que les grandes zones et les couleurs nettement différentes restent séparées. Un groupe fusionné garde la couleur de sa plus grande partie, donc Auto n’ajoute aucune nouvelle couleur moyenne.

| Champ ou action | Signification |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Palette : Auto | Trouve des couleurs adaptées à l’image, puis limite leur nombre. |
| Palette : intégrée, fournisseur ou personnalisée | Associe l’image intermédiaire aux couleurs activées de toutes les palettes cochées. Toutes les couleurs disponibles ne doivent pas nécessairement apparaître. |
| Conserver les détails | Palettes fixes uniquement ; désactivé par défaut. Garde distinctes les couleurs voisines quand la palette le permet, au prix d’une légère perte de fidélité des couleurs. |
| Nombre de couleurs | En mode Auto, la limite finale est de 2 à 256 couleurs (16 par défaut). Avec des palettes fixes, le champ est masqué et le sélecteur de palettes indique le nombre de couleurs actives. |
| Algorithme | Méthode de réduction de première étape. Par défaut : K-means. |
| Appliquer | Traite l’image sous-jacente et crée une étape d’annulation. Changer un réglage seul ne recolore pas l’image. |
| Flèche de réinitialisation | Rétablit Auto, 16 couleurs et K-means, et désactive Conserver les détails. Ne restaure pas une image antérieure. |

Le résultat peut contenir moins de couleurs que demandé. Augmenter la cible après réduction ne récupère pas les couleurs supprimées : **annulez** d’abord pour comparer des alternatives depuis la même source.

La quantification conserve les pixels entièrement transparents, mais rend **tous les pixels partiellement transparents entièrement opaques**. Un bord à alpha progressif n’est pas un bord partiellement imprimé.

## Choisir un algorithme

Ces méthodes regroupent les couleurs. Aucune n’ajoute de motif de tramage spatial ni ne garantit qu’un petit détail résistera à la largeur de ligne de votre buse.

| Algorithme | Ce qui change | Comparaison utile |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Aucun (post-traitement seul) | Saute la quantification de première étape. La réduction finale du nombre ou l’association à la palette fixe a toujours lieu. | Associer directement une illustration nette à une palette connue. Ce n’est pas une option universelle « laisser l’image inchangée ». |
| Postérisation | Divise les canaux RVB en paliers discrets, puis réduit le résultat à la cible. | Graphismes volontairement en paliers ; les niveaux disponibles des canaux changent par sauts discrets. |
| Coupe médiane | Divise la distribution des couleurs en groupes représentés par des couleurs moyennes. | À comparer lorsqu’une autre méthode perd un groupe tonal important. |
| K-means | Recherche des groupes de couleurs pondérés par le nombre de pixels, à partir d’un point de départ fixe. | Point de départ pour les photos et illustrations mixtes. La même source avec les mêmes réglages donne toujours le même résultat. |
| Wu | Utilise les statistiques de distribution des couleurs pour choisir des divisions avec moins de variation interne. | À comparer sur les dégradés et les photographies. |
| Octree | Regroupe les couleurs par subdivisions RVB, puis fusionne les groupes pour respecter le budget. | À comparer sur les illustrations comportant de nombreuses zones distinctes. |

Il n’existe pas d’algorithme universellement meilleur. Examinez le sujet, les petites lettres et les accents importants aux dimensions physiques prévues.

Le bouton **Comparer les algorithmes**, à côté de la liste, montre côte à côte votre image réduite par chacun d’eux. Choisissez-en un, puis **Appliquer** pour l’utiliser. Les aperçus utilisent une copie réduite de l’image : les couleurs peuvent différer légèrement du résultat final.

## Palettes fixes et de fournisseurs

Une palette fixe ne propose que les couleurs choisies. Après l’éventuelle première réduction, chaque pixel non transparent est associé à la couleur disponible la plus proche dans l’espace Lab. Il s’agit d’une correspondance de couleurs d’image, pas d’une simulation optique de filament.

Vous pouvez cocher plusieurs palettes dans la liste **Palette**, par exemple les palettes de fournisseurs des bobines que vous possédez plus une palette personnalisée de couleurs supplémentaires. Appliquer associe alors l’image aux couleurs activées de toutes les palettes cochées réunies ; une couleur présente dans plusieurs d’entre elles ne compte qu’une fois. Le champ indique combien de palettes sont cochées et combien de couleurs elles réunissent. Cocher **Auto** décoche les autres, et décocher la dernière palette revient à Auto. Conserver les détails et la note sur les couleurs manquantes décrite plus bas portent sur toutes les palettes cochées.

Avec **Conserver les détails**, Kromacut choisit les couleurs de la palette pour toutes les couleurs sources ensemble plutôt qu’une à une. Il met en balance la proximité de chaque couleur et les bords entre couleurs qui se touchent : quand deux couleurs voisines fusionneraient en une seule couleur de la palette, il peut en déplacer une vers une autre couleur proche pour que le bord reste visible, et il pénalise l’inversion du côté le plus clair. Les plis et contours que l’association à la couleur la plus proche aplatit peuvent ainsi survivre, pour un écart de couleur moyen un peu plus grand. Sur des photos chargées, des points d’une couleur proche de la palette peuvent apparaître, et à côté d’un ton absent de la palette un bord peut être ombré à l’envers : comparez donc le résultat avec Annuler. La même image avec les mêmes réglages donne toujours le même résultat. L’interrupteur dure le temps de la session, est enregistré dans les fichiers de projet et se désactive avec la flèche de réinitialisation. Avec l’algorithme Aucun (post-traitement uniquement) sur une photo, seules les 1 024 couleurs les plus fréquentes sont choisies ainsi ; les autres prennent leur couleur de palette la plus proche.

Après Appliquer avec une palette fixe, une note apparaît quand au moins un quart de l’image est à plus de ΔE 20 de toutes les couleurs activées de la palette, par exemple : « 32 % de l’image n’a aucune couleur proche dans cette palette, surtout des tons sombres. Pensez à ajouter un filament sombre. » Aucune association ne peut retrouver des tons absents de la palette ; ajouter ou activer une couleur plus proche le peut. La note est purement informative : elle ne change rien et disparaît après Annuler, toute autre modification de l’image ou un changement des palettes cochées ou de leurs couleurs. Le pourcentage ne compte que les pixels visibles, tels qu’ils sont après l’étape Algorithme.

Les **Palettes de fournisseurs** sont des ensembles de référence non officiels de noms de filaments et de couleurs hexadécimales. Elles ne sont pas intégrées : ouvrez le menu **Importer** de la carte **Palette**, choisissez **Palettes de la communauté…** et téléchargez les gammes que vous utilisez. Consultez [Profils et palettes de la communauté](community-profiles#downloading-a-supplier-palette). Les valeurs hexadécimales proviennent des sources citées ici et peuvent différer des couleurs affichées sur les pages des fabricants. Ces palettes ne garantissent ni la disponibilité actuelle des produits ni l’exactitude des couleurs imprimées. Les couleurs Bambu utilisent par exemple le [nuancier hexadécimal des filaments Bambu Lab](https://store.bblcdn.com/s7/default/1084369ef84345bbaa5d704a492954e0/Bambu_PLA_Basic_Hex_Code.pdf). Kromacut n’est affilié à aucun fabricant et n’est approuvé par aucun d’eux.

Consultez les fiches produit des fabricants. [Polymaker Panchroma Basic PLA](https://shop.polymaker.com/products/panchroma-pla) · [Prusament PLA](https://prusament.com/materials/pla/) · [Prusament PETG](https://prusament.com/materials/prusament-petg/) · [SUNLU PLA Classic](https://www.sunlu.com/products/pla-classic-filament) · [ELEGOO PLA (RFID)](https://www.elegoo.com/products/pla-filament-1-75mm-colored-1kg)

Les valeurs de couleur des palettes Polymaker, Prusament et SUNLU proviennent de l'[Open Filament Database](https://github.com/OpenFilamentCollective/open-filament-database/tree/1c19d5088fbc19a434c426aae2006f7a3a4348d9). Les valeurs ELEGOO PLA (RFID) proviennent de [Ganja Panda's community transcription of ELEGOO RFID color codes](https://github.com/Ganja-Panda/Elegoo-Centauri-Carbon-Series/blob/0290cfda6817c00e55c5f93b6de7d53dea42883f/README.md#-hueforge--elegoo-pla-filament-data). Les deux sources sont sous licence MIT.

Les palettes intégrées sont en lecture seule ; clonez-en une pour la personnaliser. Une palette de fournisseur téléchargée vous appartient et reste modifiable. Utilisez séparément l’[étalonnage des filaments](calibration-theory) pour le comportement réel des bobines et des couches.

## Palettes personnalisées

| Commande | Marche à suivre |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Créer une palette | Nommez-la et ajoutez au moins une couleur valide activée. Elle devient la seule palette cochée. **Depuis l’image** ajoute les couleurs d’une image d’au plus 256 couleurs, les plus utilisées d’abord. **Coller** ajoute les codes hex ou le lien coolors.co que vous avez copiés. |
| Modifier la palette | Modifie une palette personnalisée, pas les pixels actuels. Appliquez ensuite la quantification. |
| Ajouter | Ajoute un sélecteur, un champ hexadécimal et un nom facultatif. Les entrées valides utilisent `#RGB` ou `#RRGGBB` ; les lignes invalides sont omises à l’enregistrement. |
| Nom de couleur facultatif | Étiquette une couleur, par exemple avec un nom de bobine. Ne modifie pas la correspondance. |
| Icône œil | Désactive une couleur enregistrée sans la supprimer. Au moins une couleur valide doit rester activée. |
| Poignée de déplacement | Déplace la couleur vers le haut ou le bas de la palette. Au clavier, appuyez sur Espace, utilisez les flèches, puis appuyez de nouveau sur Espace. |
| Retirer une ligne | Supprime la ligne ; impossible de supprimer la dernière. |
| Cloner | Copie une palette autre qu’Auto en palette personnalisée modifiable, en conservant les noms et les couleurs désactivées. |
| Importer | **Depuis un fichier…** lit un fichier `.kpal` et indique les entrées importées, remplacées, en double ou renommées. Coche uniquement la première palette importée le cas échéant. **Palettes de la communauté…** télécharge une palette de fournisseur. |
| Exporter | Enregistre la palette personnalisée sélectionnée en `.kpal`, avec noms et couleurs désactivées. Clonez d’abord les palettes intégrées pour exporter une copie modifiable. |
| Supprimer la palette | Retire la palette enregistrée et la décoche ; si aucune autre n’est cochée, Palette revient à Auto. N’efface pas les pixels de l’image. |
| Enregistrer / Annuler | Valide ou abandonne le brouillon de l’éditeur. |

Modifier, Cloner, Exporter et Supprimer agissent sur une seule palette : ils ne sont donc disponibles que lorsqu’exactement une palette est cochée. Modifier, Exporter et Supprimer se trouvent dans le menu **⋯**. Une étiquette comme **Mes bobines (5/8)** indique cinq couleurs activées parmi huit entrées enregistrées. Seules les couleurs activées participent. Les palettes et celles qui sont cochées sont enregistrées localement ; exportez des sauvegardes avant d’effacer les données de l’application ou du navigateur. Elles sont distinctes des [profils de filaments](settings-and-controls#filament-profile-files).

## Couleurs de l’image

Couleurs de l’image décrit l’image sous-jacente, pas les réglages en direct non appliqués. Son badge exclut les pixels entièrement transparents. Les infobulles affichent code hexadécimal, alpha et nombre de pixels. Des alpha différents peuvent créer des entrées distinctes avec les mêmes valeurs RVB. Les images très colorées ont une liste d’affichage limitée plutôt que toutes leurs couleurs photographiques.

Les couleurs sont listées des **Plus utilisées** aux moins utilisées. La barre sous chaque échantillon compare son nombre de pixels à celui de la couleur la plus utilisée sur une échelle en racine carrée, pour que les couleurs peu utilisées restent visibles. Survoler ou cibler un échantillon affiche sous les couleurs son hex, un nom simple comme Olive et sa part de l’image ; l’infobulle de l’échantillon ajoute le nombre de pixels. Les pixels transparents ne comptent pas dans la part. **Teinte** regroupe plutôt les couleurs par teinte. Le bouton liste affiche une liste compacte avec l’hex, le nom, la barre et le pourcentage de chaque couleur ; la longueur des barres y est proportionnelle au pourcentage. Au-delà de 256 couleurs, les noms sont omis. Les deux choix sont mémorisés.

Survoler, cibler ou ouvrir un échantillon assombrit toutes les autres couleurs de l’image, pour voir où cette couleur est utilisée. **Choisir dans l’image** transforme le pointeur en pipette : cliquez sur un pixel pour ouvrir sa couleur. Appuyez sur Échap pour arrêter la sélection.

Cliquez sur un échantillon pour ouvrir **Fusionner avec…** pour cette couleur, avec sa part de l’image ; survolez la part pour voir le nombre de pixels. Le bouton à côté de l’hex le copie. Il suggère dans une seule liste où les pixels pourraient aller, la couleur la plus proche selon le ΔE (CIEDE2000, plus toute différence d’alpha) en premier. Le repère à deux cercles, **Voisines dans l’image**, signale les couleurs qui partagent un bord avec elle (pour une teinte de flou, les régions entre lesquelles elle se trouve). Vous pouvez aussi cliquer sur l’image pour choisir n’importe quelle couleur comme cible. Tant qu’une cible est choisie, l’image prévisualise la fusion, avec un petit gros plan avant/après ; rien ne change avant que vous cliquiez sur **Fusionner avec #…**, ce qui constitue une seule étape d’annulation. Échap ou le bouton de fermeture l’abandonne.

Pour fusionner plusieurs couleurs à la fois, choisissez **Fusionner plusieurs couleurs** et sélectionnez-les, ou maintenez Ctrl (⌘ sur Mac) et cliquez sur chacune. Maj+clic sélectionne tout ce qui se trouve entre deux échantillons. Choisissez ensuite celle à garder : **Fusionner avec #…** y déplace toutes les autres en une seule étape d’annulation.

**Recolorer…** ouvre **Modifier la couleur** pour choisir n’importe quelle nouvelle couleur. Utilisez le sélecteur RVBA ou le champ hexadécimal, puis appliquez. Six chiffres modifient le RVB en conservant l’alpha actuel du sélecteur ; huit chiffres incluent explicitement l’alpha. Utilisez la commande de transparence ou un suffixe alpha explicite lorsque l’opacité importe.

![Un remplacement opaque recolore chaque correspondance exacte, un alpha nul retire ces pixels et une fusion déplace les pixels d’une couleur vers une autre sans découper de trous.](35_swatch_operations.svg)

| Action | Ce qui change |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Appliquer une couleur opaque | Remplace chaque correspondance exacte RVB et alpha dans toute l’image, y compris les zones déconnectées. |
| Appliquer un alpha entièrement transparent | Retire les pixels correspondants de l’image visible et de la silhouette imprimable. Les pixels correspondants du sujet disparaissent aussi. |
| Appliquer à l’échantillon transparent | Remplace tous les pixels entièrement transparents, avec la possibilité d’ajouter un fond ou de remplir des trous. |
| Fusionner avec une autre couleur | Déplace uniquement les pixels de cette couleur vers la couleur et l’alpha exacts de la cible. Rien n’est requantifié, quel que soit le nombre de couleurs : les autres couleurs, y compris partiellement transparentes, restent exactement telles quelles. Fusionner avec l’échantillon transparent retire les pixels. |
| Fermer / Échap | Abandonne la modification non validée. |

Recolorer et fusionner modifient toutes les correspondances exactes dans l’ensemble de l’image. Utilisez [Remplissage ou Gomme](loading-images#touch-up-pixels) pour une modification locale.

Les instructions de changement manuel sont désactivées au-delà de 64 couleurs non transparentes. Une palette plus petite peut simplifier l’empilement même sous cette limite, mais moins de cibles ne signifie pas automatiquement moins de changements de filament en peinture automatique.

### Filaments les plus proches

Cliquez sur une pastille opaque et choisissez **Filaments les plus proches…** pour afficher les dix filaments de référence les plus proches de cette couleur selon le ΔE (CIEDE2000), du plus proche au moins proche. Les couleurs semi-transparentes et transparentes ne le proposent pas. Les menus **Marque** et **Matériau** restreignent la liste. Les couleurs de référence sont les couleurs activées des palettes de fournisseurs que vous avez téléchargées ; téléchargez donc d’abord les marques que vous pouvez acheter.

Cliquez sur une suggestion pour la choisir pour cette couleur, puis cliquez de nouveau pour l’annuler. Vous pouvez choisir des filaments pour plusieurs couleurs ; **Filaments choisis** les liste et l’image les prévisualise tous en direct. **Appliquer** remplace chaque pixel entièrement opaque de chaque couleur choisie par la couleur de son filament, en pleine résolution, en une seule étape d’annulation ; les pixels semi-transparents de même RVB restent tels quels. Tant qu’un outil de retouche ou de bord est ouvert, l’aperçu est masqué et **Appliquer** attend que vous fermiez l’outil. **Effacer** abandonne les choix, tout comme toute autre modification de l’image. **Enregistrer comme palette** enregistre les couleurs des filaments choisis, avec leurs noms de marque et de couleur, comme palette personnalisée ; les filaments de même couleur hexadécimale ne sont enregistrés qu’une fois. Vos palettes cochées et le nombre de couleurs restent inchangés : cochez la nouvelle palette dans la liste **Palette** quand vous voulez l’utiliser.

Les couleurs de référence sont des échantillons sRGB approximatifs tirés des nuanciers des marques, et non des prédictions d’impression calibrées. L’écran, l’épaisseur des couches et les couleurs situées dessous modifient l’aspect d’un filament imprimé. Servez-vous des suggestions pour présélectionner des bobines, puis vérifiez un échantillon imprimé. Pour des couleurs prédites à partir de vos propres filaments mesurés, utilisez la [Peinture automatique](auto-paint).

## Seuils de luminosité en direct

Dans la carte **Outils**, sous **Couleurs de l’image**, ouvrez **Seuils de couleur** pour associer la luminosité de l’image à 2 à 64 couleurs. Si l’image compte déjà 8 couleurs ou moins, l’éditeur démarre avec ces couleurs, de la plus sombre à la plus claire. Les images pas encore réduites démarrent avec du noir, du gris et du blanc.

Faites glisser les triangles bicolores, déplacez le triangle sélectionné avec les flèches du clavier ou saisissez des limites de 1 à 255. Un pixel exactement sur une limite rejoint la bande la plus claire. Définissez chaque couleur avec sa pastille ou son champ hexadécimal, ou choisissez une palette dans **Palettes enregistrées / de marque** pour utiliser ses couleurs de la plus sombre à la plus claire. Augmenter le **Nombre de couleurs** conserve vos couleurs et en intercale de nouvelles. Le diminuer conserve la couleur la plus claire et retire les couleurs situées juste en dessous. Changer le nombre, ou choisir une palette avec un nombre de couleurs différent, répartit de nouveau les limites uniformément. Un nombre saisi s’applique quand vous appuyez sur Entrée ou quittez le champ ; les flèches du champ l’appliquent immédiatement. **Répartir les seuils uniformément** réinitialise les limites, et elles repartent uniformément espacées à chaque ouverture de l’éditeur. La courbe au-dessus des triangles montre quelle part de l’image a chaque luminosité. Cliquez dans un creux pour y amener le triangle le plus proche.

L’aperçu réduit se met à jour pendant que vous déplacez un triangle. **Afficher l’original** compare avec la source ajustée avant l’attribution des bandes. **Appliquer les seuils** valide le résultat en pleine résolution, conserve les pixels transparents et partiellement transparents et crée une étape d’annulation. Il intègre les réglages en direct et réinitialise leurs curseurs, comme le fait **Appliquer** dans le panneau Réglages. **Annuler** ou Échap abandonne le brouillon et arrête une application en cours.

Suite : [Détramage et nettoyage](dedithering-cleanup).
