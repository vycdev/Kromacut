---
title: Profils et palettes de la communauté
slug: community-profiles
order: 66
description: Télécharger des profils de filaments et des palettes de fabricants partagés par d’autres utilisateurs, et savoir quand étalonner les vôtres.
---

# Profils et palettes de la communauté

Les utilisateurs de Kromacut partagent des profils de filaments mesurés et des nuanciers de filaments via le dépôt GitHub de Kromacut. Vous pouvez les télécharger depuis l’application au lieu de partir d’une liste vide. Un téléchargement devient un profil ou une palette ordinaire sur votre appareil : vous pouvez le modifier, le renommer, l’exporter ou le supprimer, et il continue de fonctionner hors ligne.

## Télécharger un profil

1. Dans la peinture automatique, ouvrez le menu **Importer** de la barre d’outils des filaments et choisissez **Profils de la communauté…**. Lorsque la liste de filaments est vide, **Parcourir les profils de la communauté** ouvre la même liste.
2. Cherchez un profil par marque, gamme, couleur ou imprimante.
3. Choisissez **Télécharger**. Kromacut l’enregistre dans vos profils et le sélectionne.

Télécharger un profil que vous avez déjà sélectionne votre copie enregistrée au lieu d’en ajouter une autre. Si vous avez modifié un profil téléchargé, le télécharger de nouveau ajoute une copie distincte : vos modifications ne sont jamais écrasées.

Chaque entrée affiche son badge et l’imprimante ; ouvrez **Détails** pour le reste :

| Information         | Ce qu’elle vous apprend                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Mesuré**          | Les données proviennent d’impressions d’étalonnage Kromacut : éprouvettes de distance de masquage, matrice d’empilements ou épreuve de palette. |
| **Estimé**          | Les couleurs proviennent du nuancier d’une marque et les distances de masquage sont estimées à partir de la couleur. Étalonnez avant d’imprimer. |
| Imprimante, buse    | La machine et le diamètre de buse utilisés pour les impressions d’étalonnage.                                                            |
| Couches             | La hauteur de couche et la hauteur de première couche des impressions d’étalonnage.                                                      |
| Fond                | La couleur placée derrière les impressions lors de la mesure.                                                                            |
| Éclairage, appareil | L’éclairage et la prise de vue des impressions. Ils modifient les couleurs mesurées.                                                     |

Les empilements mesurés ne valent que pour les hauteurs de couche avec lesquelles ils ont été imprimés. Un profil mesuré avec des couches de 0,08 mm ne prédit rien pour une impression à 0,12 mm : réglez donc les mêmes **Hauteur de couche** et **Première couche** dans les paramètres d’impression avant de vous y fier.

## Télécharger une palette de fabricant

Les palettes de fabricants répertorient par nom les couleurs d’une gamme de filaments, d’après le nuancier de la marque ou une base de données communautaire de filaments. Dans la carte **Palette**, ouvrez le menu **Importer**, choisissez **Palettes de la communauté…**, puis **Télécharger** pour les gammes que vous possédez. Une palette téléchargée apparaît sous **Palettes de fabricants** dans la liste **Palette** et se coche comme n’importe quelle autre palette.

[Filaments les plus proches](reducing-colors#closest-filaments) ne cherche que dans les palettes de fabricants téléchargées ; téléchargez donc les marques que vous pouvez acheter. Désactiver une couleur dans une palette téléchargée la retire aussi des suggestions.

Si une palette de fabricant manque dans un ancien projet ou une sélection enregistrée, elle reste cochée même si vous enregistrez le projet hors ligne. Avant de réduire les couleurs, téléchargez chaque palette manquante ou décochez-la dans la liste des palettes. Le téléchargement rétablit ses couleurs sans modifier le reste de la sélection.

## Quand étalonner vos propres filaments

Un profil de la communauté est un bon point de départ, pas une garantie. Étalonnez vos propres bobines quand :

- votre imprimante, votre buse, votre hauteur de couche ou votre hauteur de première couche diffère de celle du profil ;
- votre bobine provient d’un autre lot, ou sa couleur ne ressemble pas à la pastille du profil ;
- le profil est **Estimé** ;
- une impression est sortie nettement plus claire, plus sombre ou plus translucide que l’aperçu ;
- les couleurs doivent correspondre précisément, par exemple pour un logo ou une teinte de peau.

[Méthodes d’étalonnage](calibration-workflows) explique les impressions. Enregistrez vos résultats dans un profil, puis pensez à les partager.

## Partager vos mesures

Tout le monde peut ajouter un profil ou une palette. Exportez le profil avec l’icône de téléchargement de la barre d’outils des filaments, puis suivez le [guide des contributeurs](https://github.com/vycdev/Kromacut/blob/develop/community/README.md) : il explique quelles informations de mesure consigner et comment ouvrir une pull request. Si vous ne pouvez pas ouvrir de pull request, utilisez le formulaire de ticket **Community filament profile** sur GitHub et joignez-y le fichier.

Chaque contribution est vérifiée automatiquement avant relecture : fichier lisible, informations de mesure complètes, valeurs plausibles et doublons. Une fois fusionnée, elle apparaît dans l’application sans mise à jour de celle-ci.

## Connexion et confidentialité

La liste et les fichiers ne sont téléchargés depuis GitHub que lorsque vous ouvrez une fenêtre de la communauté ou choisissez **Télécharger**. GitHub reçoit les données de connexion habituelles, comme pour tout site web. Rien concernant vos images, profils ou projets n’est envoyé. Sans connexion, la fenêtre indique qu’elle n’a pas pu charger la liste, et les profils et palettes déjà téléchargés continuent de fonctionner.
