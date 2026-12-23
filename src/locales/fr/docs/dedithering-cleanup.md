---
title: Détramage et nettoyage
slug: dedithering-cleanup
order: 50
description: Détramage, nettoyage des couleurs et aperçu selon la taille de buse avec fusion des zones étroites, et leurs effets sur les points isolés, les bords, la transparence et les détails imprimables.
---

# Détramage et nettoyage

Le **Détramage** remplace les pixels insuffisamment représentés localement par des couleurs voisines. Il s’agit d’une passe de nettoyage distincte, et non d’un algorithme de quantification ou d’une simulation de ce que votre buse peut imprimer.

Utilisez-le sur des motifs tramés à couleurs répétées ou sur une image réduite comportant des points isolés. Il peut intervenir avant la quantification si la source contient déjà ces motifs, ou après sur les zones réduites. Ce n’est pas un filtre de réduction du bruit photographique : les pixels voisins d’une photo ont souvent des couleurs exactes légèrement différentes.

## Comment un pixel est choisi

![Les huit pixels voisins votent par couleur exacte. L’intensité fixe le nombre de voisins identiques nécessaire pour conserver le centre ; chaque passe reprend le résultat précédent.](36_dedither_neighbors.svg)

Chaque pixel examine ses huit voisins immédiats, diagonales incluses. Si un nombre suffisant possède exactement les mêmes **valeurs RVB et alpha**, il reste inchangé. Sinon, il adopte la couleur différente la plus fréquente parmi ses voisins. Les ex æquo sont départagés selon un motif fixe qui dépend de la position de chaque pixel : la même image avec les mêmes réglages donne donc toujours le même résultat.

Seules les couleurs voisines existantes, y compris les pixels transparents, sont utilisées. Elles ne sont pas moyennées pour créer une nouvelle nuance.

## Intensité

L’**Intensité** est le nombre de voisins identiques nécessaire pour conserver le pixel original. Plage : **1 à 9** ; valeur par défaut : **4**.

| Exemple | Résultat |
| ------------------------------------ | ------------------------------------------------------------ |
| Aucun voisin identique | Change si une autre couleur voisine existe, même avec une intensité de 1. |
| Trois voisins identiques | Reste avec une intensité de 3 ; peut être remplacé avec une intensité de 4. |
| Le centre et les huit voisins sont identiques | Reste même avec une intensité de 9, car aucun voisin différent n’existe. |

Les valeurs faibles préservent davantage les détails ; les valeurs élevées rendent davantage de pixels remplaçables. Avec seulement huit voisins, le seuil de conservation de 9 ne peut jamais être atteint. C’est un réglage de bord agressif, pas un rayon plus grand. Les pixels en bordure disposent aussi de moins de voisins.

## Passes

**Passes** répète le nettoyage de **1 à 10** fois, avec **1** par défaut. Chaque passe lit l’intégralité du résultat précédent. Des passes supplémentaires peuvent retirer des points persistants, mais aussi déplacer des bords, couper des connexions étroites ou supprimer du petit texte.

Les flèches de réinitialisation rétablissent l’intensité à 4 ou les passes à 1. La réinitialisation du panneau rétablit les deux. Aucune ne restaure l’image précédente ; utilisez Annuler pour cela.

## Appliquer et examiner

Le détramage lit l’image ajustée, puis intègre les réglages en direct et réinitialise leurs curseurs, comme le fait **Appliquer** dans Réglages.

1. Commencez avec une seule passe. L’intensité est de 4 par défaut ; essayez des valeurs inférieures si les détails fins sont importants. Les deux vignettes sous les curseurs montrent un morceau agrandi de votre image, avant et après, et suivent les réglages.
2. Cliquez sur **Appliquer**, puis examinez les contours, les lettres et les bords transparents avec un fort zoom.
3. Annulez avant de comparer un autre réglage sur la même image de départ. L’annulation ne rétablit pas les curseurs : si vous les utilisez, cliquez d’abord sur **Appliquer** dans Réglages.

Des clics répétés sur Appliquer poursuivent le nettoyage de l’image déjà nettoyée. Ce ne sont pas des comparaisons indépendantes avec l’original.

## Nettoyer les couleurs

La carte **Couleurs de l’image** contient une rangée **Nettoyer les couleurs** sous les pastilles. Les deux actions agissent sur l’image réduite actuelle : utilisez-les après **Réduire les couleurs** → **Appliquer**. Elles demandent 256 couleurs au plus, et chacune correspond à une seule étape **Annuler**. Contrairement au détramage, elles s’exécutent après la quantification.

- **Nettoyer les bords** rattache les tons de flou et d’anticrénelage à la zone ou à la ligne dont ils font partie, si bien qu’un contour devient un ton continu au lieu d’un dégradé de couleurs intermédiaires. L’action n’utilise que des couleurs déjà présentes dans l’image, et la même image donne toujours le même résultat. La note sous les boutons indique combien de couleurs restent, réparties en couleurs de zone et couleurs de ligne.
- **Fusionner les petites couleurs…** ouvre un assistant qui fusionne chaque couleur couvrant moins que la part choisie de l’image (par défaut **0,5 %**) avec la couleur restante la plus proche. Avant la fusion, il indique combien de couleurs il restera, et le bouton de fusion combien seront fusionnées. Le ⓘ à côté de « Garder les lignes fines » indique pourquoi une petite couleur reste : rien de proche n’existe, c’est une ligne fine, ou elle a absorbé de plus petites couleurs et dépassé le seuil. Échap ferme l’assistant. La part ne compte que les pixels opaques ; les zones transparentes ne comptent pas.

Avec **Garder les lignes fines** activé (par défaut), les couleurs qui forment des lignes fines restent même lorsqu’elles sont petites, ce qui préserve les contours et les mèches. Une petite couleur sans couleur proche dans l’image, comme un petit œil ou un reflet, reste aussi. Désactivez Garder les lignes fines pour fusionner aussi les tons de ligne.

Vérifiez ensuite les contours avec un fort zoom. Nettoyer les bords place chaque pixel mélangé d’un côté de son bord : les contours épais peuvent donc s’épaissir légèrement, et de minuscules détails entre deux couleurs peuvent changer. Utilisez Annuler pour comparer.

## Aperçu selon la taille de buse

En 2D, ouvrez **Aperçu selon la taille de buse** dans la carte **Outils**. Il affiche deux aperçus de l'image à sa taille d'impression, côte à côte, avec au départ une largeur de ligne de **0,42 mm** et de **0,21 mm**. La taille de départ est la largeur visible de l'image multipliée par la **Taille des pixels** des [Paramètres d'impression 3D](3d-mode). L'aperçu ne modifie jamais l'image, son historique d'annulation ni les réglages d'impression ; seul **Fusionner les zones étroites** (ci-dessous) modifie l'image. Si le [profil d’impression](3d-mode#print-profiles) choisi définit une largeur de ligne, le premier aperçu commence avec elle.

C'est une **estimation géométrique**, pas un parcours d'outil tranché. Elle ne tient compte que des zones de couleur de l'image, de la taille d'impression et de la largeur de ligne. L'extrusion, les parois, le remplissage et le mélange des couleurs ne sont pas modélisés : vérifiez le résultat dans votre trancheur.

- **Impression estimée** garde les parties de chaque zone de couleur au moins aussi larges que la ligne, puis les laisse s'étendre pour remplir l'image. Les zones plus étroites que la ligne prennent la couleur d'une voisine plus large et les angles vifs s'arrondissent. Une couleur ne franchit jamais un espace transparent, et les zones étroites sans voisine plus large (en rose dans **Trop étroit**) sont affichées estompées. Si rien n'est assez large, l'aperçu le signale au lieu de deviner.
- **Original** montre l'image telle qu'elle est, pour comparer.
- **Trop étroit** assombrit tout ce qui est assez large et marque le reste. Les zones **ambre** touchent une couleur plus large qui les recouvrira probablement. Les zones **roses** n'ont pas de voisine plus large et peuvent s'imprimer fines, interrompues ou pas du tout. Les pourcentages comptent les pixels visibles, pas le risque d'échec d'impression.
- **Fusionné** montre l'image telle que **Fusionner les zones étroites** la laisserait, avec la **Règle de fusion** choisie.

Les deux aperçus partagent la même **Largeur** et la même **Hauteur** d'impression, la même vue et la même règle de fusion ; largeur et hauteur conservent les proportions de l'image. Chaque aperçu a sa propre **Largeur de ligne**. **Utiliser la taille d'impression 3D** rétablit la taille de départ.

La taille est mesurée sur la partie visible de l'image. Les marges transparentes sont exclues, mais les pixels de bord faiblement semi-transparents comptent. Les grandes images sont prévisualisées avec environ un million de pixels carrés pour que l'aperçu reste fluide ; les lignes plus fines qu'un pixel d'aperçu gardent un pixel d'aperçu de large et apparaissent donc toujours comme trop étroites. Quand un pixel d'aperçu mesure au moins la moitié de la ligne, une note avertit que les détails les plus fins peuvent manquer.

### Fusionner les zones étroites

**Fusionner les zones étroites** modifie l'image pour que les zones trop étroites pour la ligne prennent une couleur voisine. Une zone est une surface d'un seul tenant d'une seule couleur exacte. Elle est trop étroite quand aucun point à l'intérieur n'a la place pour la ligne entière, le même test que **Trop étroit**. Cliquez sur l'aperçu dont vous voulez utiliser la largeur de ligne, vérifiez sa vue **Fusionné**, puis cliquez sur **Fusionner les zones étroites (… mm)** en bas de la boîte de dialogue.

Choisissez une **Règle de fusion** :

- **Couleur la plus proche** : chaque pixel étroit prend la couleur plus large la plus proche qu'il touche, mesurée à travers la zone étroite. Une ligne fine entre deux couleurs se partage entre elles, un peu comme dans **Impression estimée**.
- **Couleur la plus semblable** : chaque zone étroite prend, en entier, la couleur plus large voisine qui lui ressemble le plus. En cas d'égalité, la couleur qui partage le plus long bord l'emporte.

Seules les zones ambre changent. Les zones roses ne touchent aucune couleur plus large et restent telles quelles. Les couleurs ne franchissent jamais un espace transparent, et la transparence elle-même ne change jamais. La fusion s'exécute une seule fois : une zone étroite qui ne touche que d'autres zones étroites reste en place, même si sa voisine a été fusionnée ; la relancer peut donc fusionner un peu plus. La même image avec les mêmes réglages donne toujours le même résultat.

La fusion agit sur chaque pixel de l'image, avec les réglages en direct intégrés, comme le fait **Appliquer** dans le panneau Réglages. C'est une seule étape **Annuler**, et elle attend la fin de la quantification, du détramage ou de toute autre modification de l'image. Les grandes images sont prévisualisées à taille réduite : le résultat peut donc différer légèrement de la vue **Fusionné**. Les images de plus de 16,8 mégapixels (4096 × 4096), marges transparentes comprises, ne peuvent pas être fusionnées : réduisez-les d'abord avec **Redimensionner l’image**, avec la méthode **Net** si les couleurs sont déjà réduites.

## Effet sur l’impression

Retirer les pixels isolés d’une autre couleur peut supprimer de minuscules îlots, mais aussi des détails voulus. L’alpha participe au vote : le détramage peut donc élargir ou réduire la silhouette et ouvrir ou fermer des trous.

Il travaille en **pixels de l’image**, pas en millimètres. Un détail de trois pixels à 0,1 mm/pixel mesure 0,3 mm avant les décisions ultérieures de maillage ou de découpe. Le détramage n’a pas de paramètre de diamètre de buse. Utilisez l’[Aperçu selon la taille de buse](#nozzle-size-preview), les [commandes de détails imprimables en 3D](3d-mode#printable-detail) et l’aperçu de votre logiciel de découpe pour vérifier les détails physiques.

## Détramage et tramage de hauteur

| Outil | Où | Ce qui change |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Détramage | 2D | Les zones de couleur exacte et, éventuellement, le contour transparent de l’image source. |
| Tramage de hauteur | Peinture automatique en 3D | Le motif des hauteurs de surface générées pour approcher les couleurs cibles. |

Utiliser l’un n’active pas l’autre. N’appliquez pas le détramage si vous souhaitez conserver un pixel art ou un pointillisme intentionnel.

Suite : [Mode 3D](3d-mode).
