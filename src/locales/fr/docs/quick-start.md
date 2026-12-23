---
title: Démarrage rapide
slug: quick-start
order: 20
description: Une première utilisation pratique, de l’image à l’export.
---

# Démarrage rapide

Ce guide présente un projet courant, du chargement de l’image à l’export.

## Charger ou importer une image

Sans image chargée, l’aperçu 2D affiche une zone de dépôt. Faites-y glisser une image ou cliquez sur **Choisir une image**. Pour explorer d’abord, cliquez sur **Essayer un exemple** afin de charger le logo de Kromacut. Par la suite, le bouton **Choisir un fichier** de la barre d’outils de l’aperçu démarre un nouveau projet avec une autre image. Si l’image actuelle ou son historique d’annulation contient des modifications non enregistrées, Kromacut demande d’abord s’il faut choisir **Enregistrer le projet…**, **Ne pas enregistrer** ou **Annuler**.

Après le chargement, utilisez la molette pour zoomer et faites glisser l’aperçu pour le déplacer. Si l’image contient de la transparence, un damier s’affiche derrière. Le bouton d’arrière-plan le remplace par du blanc, du noir ou un fond uni.

## Régler l’image

En **2D**, utilisez les **Réglages** avant de réduire les couleurs. L’exposition, le contraste, les hautes lumières, les ombres, les blancs, les noirs, la saturation, la vibrance, la teinte, la température, la nuance et la clarté peuvent tous modifier les couleurs trouvées par les outils de palette. Un **Style** en haut du panneau, comme **Sépia**, recolore toute l’image en un clic.

Cliquez sur **Appliquer** dans le panneau Réglages pour incorporer les réglages actuels à l’image avant de réduire les couleurs, de générer la géométrie 3D ou de la télécharger. Les réglages en direct ne sont qu’un aperçu, pas une mise à jour de l’image source. Consultez [Réglages d’image](image-adjustments) pour des exemples avant/après et le fonctionnement de la réinitialisation.

## Redimensionner si nécessaire

Si l’image est bien plus grande que le niveau de détail souhaité à l’impression, utilisez **Redimensionner l’image** pour la réduire en pourcentage avant de réduire les couleurs. Cela diminue ses dimensions réelles en pixels, ce qui peut accélérer la génération du modèle 3D et faciliter le choix de ses dimensions physiques. Utilisez la méthode **Lisse** par défaut pour les photos avant de réduire les couleurs ; **Net** n’ajoute jamais de couleur et convient donc à une image dont les couleurs sont déjà réduites.

## Réduire les couleurs

Dans **Réduire les couleurs** :

1. Laissez **Palette** sur **Auto**, sauf si vous avez déjà une palette précise en tête.
2. Commencez avec **Nombre de couleurs** réglé sur **16**. Diminuez-le pour réduire le nombre de zones colorées sources, ou augmentez-le si l’aperçu manque de détails. En peinture automatique, ce nombre ne correspond ni au nombre de bobines ni au nombre de changements de filament.
3. Laissez **Algorithme** sur l’option par défaut **K-means**. C’est le point de départ recommandé pour la plupart des images.
4. Cliquez sur **Appliquer**.

Examinez le résultat dans le panneau **Couleurs de l’image**. Survolez un échantillon pour voir où sa couleur est utilisée, ou cliquez dessus pour le fusionner avec une couleur voisine ou similaire, par exemple une teinte de flou isolée avec le contour. **Recolorer…** le change en n’importe quelle couleur ; utilisez la gomme ou un alpha nul (entièrement transparent) pour retirer des pixels de la silhouette.

## Détramer ou nettoyer

Si la réduction des couleurs laisse des points isolés, utilisez **Détramage** comme passe de débruitage. C’est particulièrement utile, car les pixels isolés de l’image 2D peuvent devenir autant de petits éléments géométriques dans le modèle 3D.

Commencez avec les valeurs par défaut d’**Intensité** et de **Passes**, puis cliquez sur **Appliquer**. N’augmentez le nombre de passes que si une seule passe laisse encore trop de pixels isolés.

Pour vérifier si les traits fins et les petites zones sont assez larges pour être imprimés, ouvrez l’**Aperçu selon la taille de buse**. **Fusionner les zones étroites** y donne une couleur voisine aux zones trop étroites pour la largeur de ligne. Consultez [Aperçu selon la taille de buse](dedithering-cleanup#nozzle-size-preview).

## Activer le mode 3D

Cliquez sur **Modèle 3D**. Définissez d’abord les paramètres d’impression essentiels :

- **Taille des pixels** contrôle la largeur et la profondeur physiques de chaque pixel de l’image.
- **Hauteur de couche** doit correspondre à la hauteur prévue dans le logiciel de découpe.
- **Première couche** doit correspondre au réglage de première couche de votre logiciel de découpe.
- **Maillage lissé** peut adoucir les frontières de couleurs connectées pour obtenir une géométrie plus lisse.

## Choisir Peinture automatique ou Manuel

Lors d’un démarrage à neuf, le mode 3D s’ouvre sur **Peinture automatique**. Kromacut retient si vous avez utilisé en dernier **Peinture automatique** ou **Manuel**. Les versions précédentes enregistraient **Manuel** dès leur ouverture ; si vous avez déjà utilisé Kromacut, le mode 3D peut donc s’ouvrir sur **Manuel** jusqu’à ce que vous choisissiez une fois **Peinture automatique**.

Utilisez **Peinture automatique** pour laisser Kromacut préparer l’empilement physique des filaments. La peinture automatique part de vos filaments réels plutôt que des échantillons de l’image réduite, puis utilise la couleur et la **Distance de masquage (HD)** de chaque filament — la profondeur à laquelle il masque ce qui se trouve dessous — pour estimer l’apparence des couches empilées.

Utilisez **Manuel** pour contrôler directement les couleurs de l’image réduite. Le mode Manuel reprend les échantillons de **Couleurs de l’image** : faites glisser les couleurs dans l’ordre d’impression souhaité, puis utilisez le curseur de chaque ligne pour définir l’épaisseur apportée par cette couleur. C’est un bon choix si vous connaissez déjà l’ordre souhaité ou si votre palette est petite et simple.

Pour un premier essai en peinture automatique :

1. Ajoutez les filaments que vous comptez réellement utiliser. Si la liste est vide, vous pouvez plutôt y télécharger un profil de la communauté, puis retirer les couleurs que vous ne possédez pas. **Ajoutez des filaments pour générer**, en haut de la barre latérale, ouvre la même liste. Voir [Profils de la communauté](auto-paint#community-profiles).
2. Définissez aussi précisément que possible la couleur de chaque filament.
3. Renseignez sa **HD**. Cliquez sur la pastille d’état du filament : **Estimer la HD à partir de la couleur** convient pour expérimenter, et **Convertir depuis TD…** convertit une valeur TD conventionnelle (≈10 fois la HD). Des distances de masquage étalonnées donnent généralement les meilleurs résultats.
4. Laissez d’abord **Hauteur maximale** sur **Auto**.
5. Laissez **Correspondance des couleurs améliorée** activée avec **Détails** sur **Garder les ombrages**. Essayez **Couleurs les plus proches** si les couleurs exactes comptent plus que les ombrages, ou **Séparation des couleurs** pour les logos et les lettres.

Une fois l’empilement calculé, vérifiez les zones de transition et les détails de confiance avant d’exporter. Une faible confiance signifie généralement qu’il manque une couleur utile parmi les filaments, que les distances de masquage doivent être étalonnées ou que la hauteur maximale est trop restrictive.

## Générer et exporter

Cliquez sur **Générer le modèle 3D**. Lorsque le modèle apparaît, utilisez le curseur **Aperçu des couches** pour examiner la construction de bas en haut.

Après la génération, **Télécharger le 3MF** prend la place de **Générer le modèle 3D** jusqu’à ce que vous changiez un réglage. Pour un STL, ouvrez le menu de téléchargement de la barre d’aperçu et choisissez **Télécharger le STL**. Copiez ensuite les **Instructions d’impression** pour conserver la couleur de départ, les couches de changement et les paramètres de découpe recommandés.

Dans l’application de bureau, **Ouvrir dans le logiciel de découpe**, dans ce même menu, exporte le 3MF et l’ouvre directement dans votre logiciel de découpe. Si vous enregistrez un logiciel de découpe précis plutôt que **Application par défaut du système**, l’élément du menu affiche son nom, par exemple **Ouvrir dans Bambu Studio**. Consultez [Enregistrer et annuler](generating-exporting-output#saving-and-cancelling).

Suite : [Mode 3D](3d-mode), [Peinture automatique](auto-paint) ou [Génération et export](generating-exporting-output#before-you-export).
