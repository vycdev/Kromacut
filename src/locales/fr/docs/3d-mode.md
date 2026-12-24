---
title: Mode 3D
slug: 3d-mode
order: 60
description: Dimensions physiques, empilements de couleurs manuels, maillage et commandes d’aperçu.
---

# Mode 3D

Le mode 3D transforme les couleurs de l’image en couches physiques. Préparez l’image en 2D, choisissez les dimensions et une méthode d’impression, puis cliquez sur **Générer le modèle 3D**. Changer un réglage ne régénère pas automatiquement le modèle affiché.

Utilisez **Peinture automatique** pour prédire les mélanges de vos filaments réels et trouver un empilement adapté à l’image. Utilisez **Manuel** pour choisir vous-même l’ordre des couleurs et leurs épaisseurs. Lors d’un démarrage à neuf, le mode 3D s’ouvre sur **Peinture automatique** ; ensuite, Kromacut retient le dernier mode utilisé. Aucune méthode ne commande l’imprimante : exportez le modèle et vérifiez-le dans votre logiciel de découpe.

## Paramètres d’impression 3D

La carte affiche **Taille des pixels** et **Largeur de ligne**, puis **Hauteur de couche** et **Première couche**, dans une grille de deux sur deux, avec l’unité à l’intérieur de chaque champ. Dans une barre latérale étroite, les champs s’empilent sur une seule colonne. Survolez ou touchez le ⓘ à côté de **Maillage lissé** pour une courte explication de son effet.

| Commande | Effet sur le modèle | Points à vérifier |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Taille des pixels** | Millimètres par pixel de l’image dans les deux directions horizontales. | La ligne **Modèle** sous les champs estime largeur, hauteur et profondeur physiques avant la génération. |
| **Hauteur de couche** | Pas vertical normal utilisé pour les hauteurs et les changements. | Faites correspondre le logiciel de découpe. Des couches plus fines donnent des choix de hauteur plus fins, pas des lignes d’extrusion plus étroites. |
| **Première couche** | Premier palier au-dessus du plateau. | Faites-la correspondre séparément. La première couleur doit avoir au moins la plus grande des hauteurs normale et de première couche. |
| **Largeur de ligne** | Largeur d’extrusion utilisée pour les contrôles de détails imprimables et le tramage de hauteur en peinture automatique. | Faites correspondre la largeur de ligne prévue dans le logiciel de découpe, pas le diamètre de buse ni la taille du pixel. Cela ne change pas le profil de l’imprimante. |
| **Maillage lissé** | Remplace les frontières en escaliers de pixels par des contours connectés lissés. | Change la géométrie exportée, pas seulement l’éclairage. N’ajoute pas de détails à l’image et ne repasse pas la surface. |
| **Changements de filament** | Indique comment l’imprimante change de filament. Avec **À la main**, le 3MF fait une pause à chaque changement. | Modifie le 3MF, pas le modèle : aucune reconstruction n’est nécessaire. Voir [Pauses pour les changements à la main](generating-exporting-output#pauses-for-swaps-by-hand). |
| **Réinitialiser** | Rétablit 0,1 mm/pixel, des couches normales de 0,12 mm, une première couche de 0,2 mm, une largeur de ligne de 0,42 mm et le lissage désactivé. | Rétablit aussi les épaisseurs manuelles minimales, en conservant l’ordre actuel des couleurs. Les changements de filament reviennent à **Automatique**. |

### La taille du pixel n’est pas celle de la buse

Une image de 1 000 pixels de large à **0,1 mm/pixel** produit un modèle d’environ **100 mm** de large. À **0,2 mm/pixel**, il mesure environ **200 mm**, avec exactement les mêmes pixels. Les marges extérieures transparentes sont exclues des dimensions du modèle.

![La même grille d’image s’agrandit physiquement lorsque la taille du pixel augmente ; redimensionner l’image change au contraire le nombre de pixels.](10_physical_size.svg)

_Schéma de principe. Dimensions XY, résolution de l’image et largeur d’extrusion sont des commandes distinctes._

Pour conserver 100 mm de large avec 2 000 pixels, utilisez **0,05 mm/pixel**. Davantage de pixels peuvent décrire des contours plus fins, mais l’imprimante reste limitée par sa largeur d’extrusion. Définissez **Largeur de ligne** dans **Paramètres d’impression 3D**, puis utilisez l’[aperçu des détails imprimables](auto-paint#printable-detail) de peinture automatique pour examiner cette limite.

Augmenter la taille du pixel ne réduit pas le nombre de pixels et n’allège pas intrinsèquement la génération du maillage. Pour une génération plus légère, redimensionnez ou recadrez en [mode 2D](loading-images), ou simplifiez la palette.

### Largeur de ligne effective

Copiez la largeur d’extrusion prévue par le logiciel de découpe dans **Largeur de ligne**. La plage acceptée est de 0,1 à 2 mm. Réinitialiser **Paramètres d’impression 3D** rétablit 0,42 mm avec les autres valeurs par défaut de la section. Modifier ce champ ne change pas le profil de l’imprimante.

La peinture automatique utilise cette largeur pour son aperçu d’avertissements de largeur, le nettoyage facultatif des points de couleur isolés et la taille des blocs de tramage de hauteur. Les commandes d’examen des avertissements et d’omission des points restent dans [Peinture automatique](auto-paint#printable-detail). Un avertissement ne signifie pas qu’un détail sera supprimé ou ne peut pas être imprimé.

### Hauteurs de couche et frontières valides

Avec une **première couche de 0,20 mm** et des **couches normales de 0,08 mm**, les sommets de couche sont à 0,20, 0,28, 0,36 et 0,44 mm, et non à 0,08, 0,16, 0,24 et 0,32 mm. Kromacut ajuste les épaisseurs de couleur à cette grille.

Si la **Première couche** est plus fine que la **Hauteur de couche**, Kromacut utilise à la place une couche normale comme première couche, et une note sous les champs l’indique. Avec une première couche de 0,10 mm et des couches normales de 0,30 mm, les dessus de couche sont à 0,30, 0,60 et 0,90 mm. Le modèle, les instructions d’impression et les réglages du slicer dans le 3MF utilisent tous cette première couche : chaque changement de couleur commence donc sur une couche du slicer. Pour un STL, réglez la première couche du slicer sur la même valeur.

Changer la **Hauteur de couche** réinitialise les épaisseurs manuelles au nouveau pas normal, puis applique le minimum de la première couleur. Changer la **Première couche** réinitialise la première couleur à son nouveau minimum. Définissez-les avant d’affiner les curseurs et revérifiez le plan si elles changent.

Les champs acceptent de larges plages : 0,01–10 mm/pixel pour la taille du pixel, 0,01–10 mm pour la hauteur de couche et 0–10 mm pour la première couche. Ce sont des limites de saisie, pas des réglages recommandés ; la première couleur reste ajustée à son minimum physique. Utilisez des valeurs compatibles avec votre buse, matériau et logiciel de découpe. Une hauteur plus fine modifie les recettes disponibles en peinture automatique ; elle ne rend pas automatiquement compatible l’étalonnage existant.

### Profils d’impression

Un **profil d’impression** enregistre une fois vos réglages de trancheur et les écrit dans chaque 3MF. Sans profil, le trancheur ouvre le fichier avec une imprimante **Kromacut** générique et des réglages d’usine au lieu de vos réglages habituels.

1. Dans votre trancheur, préparez n’importe quel projet avec votre imprimante et votre traitement habituels, puis enregistrez-le en 3MF.
2. Dans **Paramètres d’impression 3D**, cliquez sur **Enregistrer** à côté de **Aucun profil d’impression**.
3. Cliquez sur **Lire depuis un projet du trancheur** et choisissez ce fichier. Nommez le profil et enregistrez-le.

Le 3MF s’ouvre alors avec vos propres préréglages d’imprimante et de traitement, et seuls les réglages remplis ici changent. Chaque réglage est facultatif : un champ vide affiche **Du trancheur** et garde la valeur de votre préréglage. Les nouveaux profils commencent avec 1 périmètre et 100 % de remplissage, pour des couches de couleur pleines. Les filaments sans préréglage propre utilisent celui du premier filament de ce projet.

Cela fonctionne dans Bambu Studio, OrcaSlicer et Snapmaker Orca, si les préréglages sont installés dans le trancheur qui ouvre le fichier. Bambu Studio ignore un profil qui ne nomme aucun préréglage. Les fichiers STL, les impressions d’étalonnage et PrusaSlicer n’utilisent pas les profils d’impression.

Choisir un profil règle aussi **Hauteur de couche**, **Première couche** et **Largeur de ligne** quand le profil les contient. Vous pouvez toujours les modifier ; **Enregistrer** garde le changement dans le profil. Le menu **⋯** modifie, duplique et supprime les profils, et les partage en fichiers `.kprint`. Un projet garde le profil avec lequel il a été enregistré.

Un profil peut aussi contenir votre **Plateau**, lu dans le même fichier ou saisi à la main. L’aperçu 3D le dessine autour de l’impression et signale quand elle est trop grande, même tournée de 90°. Les téléchargements ne changent pas.

## Mode Manuel

**Hauteurs des tranches de couleur** répertorie les **Couleurs de l’image** non transparentes. Chaque ligne comporte une poignée de déplacement, un échantillon, un curseur d’épaisseur et l’épaisseur en couches et en millimètres. Cette valeur est l’épaisseur de la séquence de couleur, pas la hauteur absolue de son sommet. Une séquence peut couvrir plusieurs couches du logiciel de découpe.

![Trois séquences manuelles créent des hauteurs cumulées ; augmenter une séquence inférieure relève toutes les surfaces suivantes.](11_manual_layers.svg)

_Coupe schématique. Une surface d’une couleur ultérieure contient les séquences précédentes en dessous._

Par exemple, réglez le noir à **0,20 mm**, le rouge à **0,16 mm** et le blanc à **0,08 mm**, avec des couches normales de 0,08 mm. Les zones noires s’arrêtent à 0,20 mm, les rouges à 0,36 mm et les blanches à 0,44 mm. Le rouge commence à la couche 2 du logiciel de découpe ; le blanc à la couche 4. Confirmez les instructions générées et l’interprétation du logiciel avant d’imprimer.

### Réordonner les couleurs

Faites glisser les lignes de haut en bas dans l’ordre d’impression. La première démarre sur le plateau. Les suivantes s’impriment sur les précédentes uniquement là où l’image les exige, formant un relief en paliers. Déplacer une couleur change son matériau de support, sa hauteur de surface et la séquence de changements. Une ligne déplacée en première position est relevée au minimum de première couche si nécessaire. Le bouton de tri range toutes les couleurs du sombre au clair, du clair au sombre ou par fréquence, et conserve le nombre de couches de chacune.

L’aperçu et l’export manuels utilisent les couleurs de l’image, pas le modèle HD de peinture automatique. Une fine couche rouge sur du noir peut s’imprimer plus sombre que son échantillon même si l’aperçu manuel paraît rouge. Choisissez les matériaux et épaisseurs en conséquence.

### Régler et réinitialiser les épaisseurs

Déplacez un curseur puis relâchez-le pour valider. Ou cliquez sur la hauteur et saisissez-la : elle s’aligne sur des couches entières. Les séquences suivantes avancent par pas de **Hauteur de couche**. La première part de son minimum et ajoute des pas normaux. Augmenter une séquence inférieure relève toutes les surfaces suivantes et déplace leurs changements, pas seulement les zones où la couleur inférieure reste visible. **Couches par couleur**, en haut, donne le même nombre de couches à toutes les couleurs.

La réinitialisation des **Hauteurs des tranches de couleur** trie du sombre au clair selon la luminance et attribue les épaisseurs minimales. Elle diffère de celle des **Paramètres d’impression 3D**, qui modifie aussi les paramètres physiques mais conserve l’ordre.

Les commandes manuelles et les instructions de changement prennent en charge **64 couleurs**. Réduisez les palettes plus grandes en 2D. Les pixels entièrement transparents ne créent aucune matière, pas un support blanc. Les îlots opaques déconnectés restent des pièces distinctes, sauf si l’image les relie.

## Maillage lissé

Sans lissage, les contours suivent la grille carrée des pixels. Avec le lissage, les frontières connectées deviennent une géométrie lissée et soudée. La différence est exportée ; ce n’est pas un filtre d’aperçu.

Adoucit les contours du modèle dans l’aperçu et les exports. Moyen reproduit le lissage d’origine. Reconstruisez pour appliquer.

| Force | Utilisation |
| --- | --- |
| **Aucun** | Pixel art, contours carrés exacts ou génération la plus rapide. |
| **Minimal** | Nettoyage léger des angles irréguliers. |
| **Moyen** | Résultat familier de l’ancien réglage activé. |
| **Intensif** | Lissage plus fort le long des contours, y compris les marches restantes, avec la même limite de déplacement que Moyen. |

Le déplacement reste inférieur à un demi-pixel. Reconstruisez le modèle, puis vérifiez l’aperçu du trancheur. Les anciens réglages activé/désactivé deviennent Moyen/Aucun.

![Comparaison de contours diagonaux en escaliers et lissés sur la même grille source.](12_smooth_boundaries.svg)

_Comparaison schématique de contours, pas une simulation de découpe._

Utilisez-le pour des contours courbes ou diagonaux trop crénelés. Laissez-le désactivé pour un pixel art volontaire ou des bords suivant exactement la grille. Aucun choix ne répare des détails trop petits pour être imprimés ni n’invente une résolution source manquante.

Le maillage lissé fonctionne aussi avec la [Peinture à plat](flat-paint). Les deux orientations conservent une plaque plane et des frontières communes entre couleurs ; choisissez une intensité et reconstruisez pour l’appliquer.

## Peinture automatique

La peinture automatique accepte les couleurs réelles de filament et leur **Distance de masquage (HD)**, prédit les mélanges et associe les couleurs de l’image à des hauteurs imprimables. Consultez [Commandes de peinture automatique](auto-paint) pour toutes les commandes de filaments, correspondance, détail et confiance.

La carte regroupe ses réglages sous **Filaments**, **Taille**, **Correspondance des couleurs**, **Méthode d’impression** et **Optimiseur**. **Couche de base** et **Matière cachée** sont regroupées au-dessus de **Optimiseur**. Survolez ou touchez le ⓘ à côté d’un réglage pour afficher une courte explication. **En savoir plus** y ouvre la section correspondante du guide.

## Étalonner la distance de masquage des filaments

**Étalonner**, sous la liste des filaments, ouvre **Distance de masquage**, **Épreuve de palette** et **Matrice d’empilements**. Suivez [Méthodes d’étalonnage](calibration-workflows) pour imprimer et enregistrer les résultats, ou [Théorie de l’étalonnage](calibration-theory) pour le modèle optique.

## Profils de filaments

Les profils conservent des jeux nommés de filaments et les observations compatibles. Les modifications non enregistrées ne sont pas automatiquement réécrites dans le profil sélectionné. Consultez [Filaments et profils](auto-paint#filament-profiles) et [Fichiers de profils](settings-and-controls#filament-profile-files).

### Profils de la communauté

**Importer → Profils de la communauté…** télécharge des profils de filaments partagés par d’autres utilisateurs, comme **Snapmaker U1 · SnapSpeed PLA** avec des empilements mesurés à 0,08 mm. Consultez [Profils de la communauté](auto-paint#community-profiles).

## Hauteur maximale

La limite raccourcit les transitions de peinture automatique sur des frontières de couche valides, mais ne peut pas retirer la fondation opaque, sauf si une **Couche de base** est définie. Consultez [Hauteur maximale](auto-paint#max-height), notamment la réserve concernant le support de peinture à plat.

## Détails imprimables

Définissez **Largeur de ligne** dans **Paramètres d’impression 3D**, puis utilisez **Aperçu** en peinture automatique pour examiner les zones étroites de couleurs sources. **Omettre les points de couleur isolés** remplace facultativement les couleurs uniquement présentes dans de minuscules points enclavés, tout en préservant les lignes fines et détails connectés. Les avertissements et les nombres de pixels réellement omis sont affichés séparément. Consultez [Détails imprimables](auto-paint#printable-detail).

## Correspondance des couleurs améliorée

Recherchez des ordres de matériaux avec répétitions et choisissez dans **Détails** le traitement des ombrages : **Garder les ombrages**, **Couleurs les plus proches**, **Tramage** ou **Séparation des couleurs**. Consultez [Correspondance des couleurs améliorée](auto-paint#enhanced-color-matching).

## Peinture à plat

Créez une plaque multimatériau plutôt qu’un relief en paliers, soit face vers le bas avec un support transparent, soit face vers le haut sans support. Lisez [Peinture à plat](flat-paint) avant d’exporter : le sens d’observation et les affectations d’objets comptent.

## Paramètres d’optimisation

**Algorithme**, **Priorité des zones**, **Zone importante**, **Détail des transitions** et **Graine** règlent la correspondance, pas la vitesse de l’imprimante. Consultez [Paramètres d’optimisation](auto-paint#optimizer-settings).

## Zones de transition et confiance

Une fois la peinture automatique calculée, basculez le volet de droite entre **Modèle 3D** et **Résultats**. Une petite pastille **Obsolète** signale un modèle qui ne correspond plus aux réglages et indique ce qui a changé ; elle ne bloque jamais le modèle. Les zones décrivent les séquences physiques ; la confiance décrit les observations et les limites de modélisation, pas une exactitude d’impression mesurée. Consultez [Vue des résultats](auto-paint#results-view) et [Lire le résultat](auto-paint#transition-zones-and-confidence).

## Épreuve de palette

Comparez une éprouvette imprimée à des couleurs sélectionnées de l’image et notez les candidats correspondants. Consultez [Méthodes d’étalonnage](calibration-workflows#palette-proof-compare-artwork-colors).

## Matrice d’empilements

Photographiez une planche de recettes enregistrée, vérifiez l’alignement et sauvegardez les couleurs mesurées pour les empilements compatibles. Consultez [Méthodes d’étalonnage](calibration-workflows#stack-matrix-photograph-known-recipes).

## Commandes d’aperçu

Faites glisser avec le bouton principal pour tourner autour du modèle, utilisez la molette pour zoomer et le bouton secondaire pour déplacer la vue. Les mouvements de caméra ne modifient jamais les dimensions physiques. La grille sous le modèle a des carreaux de 10 mm pour les impressions jusqu’à 400 mm. Une petite image de votre image 2D se trouve à côté du modèle ; fermez-la avec sa **✕** et réaffichez-la depuis le même coin. Laissez la souris sur l’impression pour voir la couche, la hauteur et le filament à cet endroit.

**Inclinée**, **Dessus**, **Avant** et **Dessous** passent directement à une vue. **Dessous** montre le motif d’une impression de peinture à plat face vers le bas. Faire glisser latéralement fait tourner l’impression sur son plateau. **Ajuster le modèle à la vue** ajuste la dernière vue choisie. La largeur et la profondeur sont indiquées le long des bords de l’impression. **Plein écran** masque les réglages ; appuyez sur Échap pour les retrouver. Cliquez sur la petite image pour voir l’image 2D en grand sur le modèle. Double-cliquez sur un point du modèle pour le centrer et vous en approcher ; double-cliquez à côté du modèle pour l’ajuster de nouveau.

La caméra reste juste à l’extérieur du modèle dans les deux projections. Le zoom orthographique est limité afin que la caméra reste aussi à l’extérieur lors du passage en perspective.

| Commande de barre d’outils | Utilité | Effet sur l’impression |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Couleurs fidèles** | Comparer les échantillons choisis sans éclairage de scène ni rendu tonal cinématographique. | Aperçu uniquement. Dépend toujours du modèle et de l’écran ; ne valide pas l’étalonnage. |
| **Ombré** | Examiner le relief éclairé et la forme. | Aperçu uniquement ; l’éclairage change la couleur apparente. |
| **Transparent** | Voir les couches superposées. | Aperçu uniquement ; ne rend pas le filament transparent. |
| **Fil de fer** | Examiner les arêtes colorées par couche. | Aperçu uniquement ; ce ne sont pas des trajectoires d’extrusion. |
| **Hauteur** | Mieux voir un relief bas, dans le menu de vue. | Aperçu seulement. Les exports gardent la hauteur réelle. |
| **Couleurs de l’aperçu** | Choisir entre les **Couleurs mélangées** simulées de la peinture automatique et les **Couleurs des filaments** réelles. | Aperçu uniquement. Les exports conservent les affectations réelles de matériaux. |
| **Basculer la caméra** | Alterner profondeur en perspective et alignement orthographique sans raccourcissement. | Aperçu uniquement. L’angle de vue et le zoom sont conservés d’un mode à l’autre. |
| **Annuler / Rétablir** | Parcourir l’historique partagé de retouche d’image. | Pas un historique des champs 3D ou des filaments. Régénérez après une modification de l’image. |
| **Enregistrer une image** | Télécharger le modèle tel que vous le voyez en PNG à fond transparent, recadré à sa taille. Vous pouvez garder le fond, ajouter le plateau et les dimensions ou doubler la résolution. | Aucun. |
| **Télécharger** | Exporter le STL ou 3MF généré. | Utilise le dernier modèle généré, pas les paramètres latéraux non appliqués. |

Le mode de vue et le choix **Couleurs mélangées** / **Couleurs des filaments** sont mémorisés. **Couleurs de l’aperçu** apparaît uniquement pour un modèle de peinture automatique déjà généré.

## Aperçu des couches

Déplacez les poignées inférieure et supérieure de la barre du bas pour isoler une plage de hauteurs. Les positions s’alignent sur la grille de couches. Survolez les segments de matériau pour les informations de départ ou de changement. **Lire les couches** empile l’impression couche par couche, et la barre indique la couche actuelle et son filament. Les nombres sous la barre sont les couches où le filament change. Les flèches à côté de la lecture avancent ou reculent d’une couche. Le nombre à côté est la vitesse de lecture : 1×, 2× ou 4×. **Afficher une seule couche**, au bout de la barre, masque toutes les autres ; la lecture, les flèches et les poignées les parcourent alors.

Placez le focus sur une poignée et utilisez les flèches pour avancer d’une couche imprimée. Maj+flèche ou Page précédente/suivante déplace de dix couches ; Début/Fin rejoint une limite. Les poignées ne peuvent pas se croiser.

![Les poignées de limite masquent des couches pour l’examen, mais l’export contient toujours le modèle complet.](19_preview_only.svg)

_Schéma de principe. Masquer une couche à l’écran ne la supprime jamais de l’export._

La peinture à plat a une piste unie, car plusieurs matériaux peuvent occuper une couche imprimée. Tournez la vue sous la disposition par défaut face vers le bas pour voir l’illustration.

Un calcul de peinture automatique échoué peut laisser la dernière génération réussie visible. Ne la considérez pas comme une preuve que les nouveaux réglages ont fonctionné. Les instructions d’impression utilisent l’instantané généré lorsqu’il existe. Résolvez l’erreur, régénérez, puis examinez et exportez.

Suite : [Commandes de peinture automatique](auto-paint), [Peinture à plat](flat-paint) ou [Génération et export](generating-exporting-output).
