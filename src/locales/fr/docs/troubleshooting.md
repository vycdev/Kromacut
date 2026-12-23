---
title: Dépannage
slug: troubleshooting
order: 90
description: Problèmes courants et premières pistes de résolution.
---

# Dépannage

Commencez ici lorsqu’un résultat paraît incorrect ou qu’une commande est désactivée.

## La peinture automatique est lente sur une petite photo

Une petite photo non quantifiée peut contenir des milliers de couleurs distinctes, évaluées pour de nombreuses piles. Réduisez les couleurs dans **2D → Réduire les couleurs → Appliquer** (commencez par 16–32), désactivez les répétitions ou choisissez **Rapide / Compact**. À partir de 1 024 couleurs cibles, la correspondance améliorée affiche des conseils et attend **Lancer la peinture automatique**. Pendant la recherche, **Annuler la peinture automatique** permet de l’arrêter ; relancez-la ou modifiez les réglages. Le pourcentage ne donne pas de durée restante. **Garder les ombrages** regroupe les couleurs proches et démarre sans attendre. Voir [Peinture automatique](auto-paint).

## Une Image Ne S’Ouvre Pas

**Impossible d’ouvrir l’image** signifie que le fichier n’a pas pu être lu en entier, généralement parce qu’il est endommagé ou seulement partiellement téléchargé. L’image actuelle est conservée. Kromacut refuse un PNG endommagé dans tous les navigateurs et dans l’application de bureau, même si une autre visionneuse en affiche une partie ou une image vide. Téléchargez ou exportez à nouveau le fichier, puis importez la nouvelle copie. Voir [Chargement des images](loading-images). Les photos HEIC des iPhone, ainsi que les formats TIFF, PSD et similaires, ne s’ouvrent que si le navigateur sait les décoder ; sinon, l’erreur nomme le format : enregistrez alors le fichier en PNG ou JPEG. Les projets, profils de filaments et palettes s’ouvrent avec leurs propres boutons **Ouvrir un projet** et **Importer**.

## Une Image Est Trop Grande Pour Être Ouverte

Redimensionnez le fichier dans un éditeur d’images avant de l’importer à nouveau. L’erreur indique les dimensions et une taille prudente pour votre appareil. L’image actuelle et l’historique d’annulation sont conservés. Une image longue et étroite peut convenir si le navigateur prend en charge ses dimensions ; le nombre total de pixels compte aussi. Voir [Chargement des images](loading-images).

## Un lien affiche « Page introuvable »

L’adresse peut contenir une faute ou pointer vers une page disparue. Utilisez **Ouvrir Kromacut** pour accéder à l’outil, **Aller à l’accueil** pour visiter la page de présentation, ou **Parcourir la documentation** pour retrouver le guide actuel. Une adresse de documentation inconnue n’est pas automatiquement remplacée par un autre guide.

## Générer le modèle 3D ne met pas à jour l’aperçu

Les paramètres 3D ne sont appliqués que lorsque vous cliquez sur **Générer le modèle 3D**. Modifiez les réglages souhaités, puis générez de nouveau.

## Les instructions de changement sont désactivées

En mode Manuel, les images de plus de 64 couleurs désactivent les instructions de changement. Retournez en **2D**, utilisez **Réduire les couleurs** et réduisez l’image à 64 couleurs ou moins. La peinture à plat n’a volontairement pas de séquence de changements manuels, car chaque couche peut contenir plusieurs filaments.

## Le modèle est trop haut

Essayez dans cet ordre :

1. En peinture automatique, abaissez la **Hauteur maximale** et surveillez la compression des zones de transition.
2. En mode Manuel, vérifiez le nombre de couleurs. De nombreuses couleurs créent de nombreuses tranches empilées, ce qui augmente naturellement la hauteur.
3. Réduisez les couleurs en **2D** si chaque couleur n’a pas besoin d’une couche imprimée distincte.
4. En mode Manuel, réduisez une ou plusieurs épaisseurs de couleur.
5. Confirmez que **Hauteur de couche** et **Première couche** correspondent aux réglages réels de votre logiciel de découpe.

## Le modèle est trop grand en X ou Y

Diminuez la **Taille des pixels** pour réduire le modèle. Recadrez d’abord l’image s’il reste une bordure ou un fond inutile.

## L’image contient des points ou de minuscules îlots

Utilisez le **Détramage** après la réduction des couleurs. S’il reste trop de pixels isolés, essayez moins de couleurs ou un autre algorithme de quantification.

## La peinture automatique semble imprécise

Causes courantes :

- Les distances de masquage des filaments sont estimées et non étalonnées.
- Le jeu de filaments couvre mal les couleurs de l’image.
- La **Hauteur maximale** comprime trop les zones de transition.
- L’optimiseur a besoin de la **Correspondance des couleurs améliorée**.
- Le sujet important se situe au centre ou sur les bords, mais la **Priorité régionale** est **Uniforme**.
- Le sujet important occupe peu de place dans l’image. [Marquez-le](loading-images#mark-the-important-area) pour que ses couleurs comptent davantage.

Étalonnez vos filaments et ouvrez **Résultats** pour trouver des indices : la liste **Couleurs** montre les couleurs mal reproduites, et **Étape suivante** indique quoi imprimer ou ajouter.

Vérifiez séparément la ligne **Modèle d’apparence**. Un score global élevé ne garantit pas l’exactitude physique. **Estimations seules** ou aucune recette de matrice active signifie qu’aucune mesure de matrice applicable n’est utilisée par le résultat actuel. Enregistrer un profil étalonné ne rend pas ses observations compatibles avec toutes les hauteurs de couche ou tous les jeux de filaments modifiés. Consultez [Méthodes d’étalonnage](calibration-workflows).

## Une option en a désactivé une autre

**Peinture à plat** et **Mode multi-têtes** se désactivent l’un l’autre, tout comme **Mode multi-têtes** et **Empilements par région**. Désactiver **Correspondance des couleurs améliorée** masque aussi **Détails** ; la réactiver avant de recharger la page rétablit votre choix. **Maillage lissé** et **Peinture à plat** peuvent être utilisés ensemble ; reconstruisez après toute modification. Consultez [Peinture à plat](flat-paint) et [Peinture automatique](auto-paint).

## La séparation des couleurs ne trouve aucun résultat

La **Limite de correspondance unique** est une limite stricte d’erreur de couleur prédite. Si **Exiger une correspondance unique pour chaque couleur** est activé, une seule couleur sans correspondance suffit à rejeter le résultat. Essayez de réduire la palette 2D, d’ajouter un filament utile, d’autoriser plus de hauteur de transition ou de répétitions, ou d’assouplir la limite. Ne désactivez l’exigence stricte que si la suppression de couleurs distinctes et la fusion de leurs zones sont acceptables. Un ancien aperçu généré peut rester affiché après un rejet ; ce n’est pas une génération réussie des réglages rejetés.

## Mes réglages disparaissent en 3D ou au téléchargement

Cliquez sur **Appliquer** dans Réglages pour incorporer l’apparence en direct à l’image source avant de quantifier, générer ou télécharger. L’aperçu des réglages et la source sont distincts. Consultez [Réglages d’image](image-adjustments).

## Fusionner une couleur n’a pas effacé ses pixels

**Fusionner avec…** déplace les pixels d’une couleur vers une autre couleur. Ce n’est pas une gomme, sauf si la cible est l’échantillon transparent. Pour créer une découpe, fusionnez avec l’échantillon transparent, réglez l’alpha de la couleur à zéro avec **Recolorer…** ou utilisez la gomme. La quantification peut rendre opaques les pixels partiellement transparents : examinez à nouveau la silhouette après.

## Recueillir une trace de diagnostic de peinture automatique

Pour approfondir l’analyse d’un résultat dans l’application de bureau, activez **Enregistrer les diagnostics de peinture automatique** dans **Paramètres**, lancez un nouveau calcul et utilisez **Ouvrir le dossier** pour retrouver la trace `.jsonl`. Activez l’enregistrement avant le début du calcul. Générer un maillage à partir d’un résultat déjà calculé n’enregistre pas ce calcul antérieur. Consultez [Diagnostics de peinture automatique sur ordinateur](settings-and-controls#desktop-auto-paint-diagnostics) avant de partager une trace.

## La génération 3D est lente

Les grandes images, les nombreuses couleurs, les nombreuses couches et le maillage lissé augmentent le temps de génération. Essayez de :

- Recadrer l’image.
- Réduire le nombre de couleurs.
- Désactiver le **Maillage lissé**.
- Réduire la résolution avec **Redimensionner l’image**. Diminuer seulement la taille du pixel rend le même maillage plus petit, pas plus simple.
- Simplifier les options de peinture automatique.

## Le fichier exporté s’ouvre avec des couleurs inattendues

Pour le 3MF, vérifiez les affectations de matériaux ou de filaments dans le logiciel de découpe. Kromacut conserve les informations de couleur si possible, mais les logiciels peuvent associer différemment les couleurs aux extrudeurs.

Le STL ne contient aucune affectation de couleur de filament. Utilisez les **Instructions d’impression** pour les changements.

La vue **Couleurs mélangées** de la peinture automatique montre des mélanges estimés ; les logiciels de découpe affichent généralement les couleurs des filaments physiques. Passez Kromacut en **Couleurs des filaments** pour vérifier les affectations, puis contrôlez l’association réelle des bobines. Aucune des deux vues ne prouve la couleur finale imprimée.

## Le logiciel de découpe ne s’ouvre pas

**Ouvrir dans le logiciel de découpe** n’est disponible que dans l’application de bureau. Dans un navigateur, utilisez **Télécharger le 3MF** puis ouvrez le fichier dans votre logiciel de découpe.

Si Kromacut indique qu’il n’a pas pu ouvrir le 3MF, utilisez **Télécharger le 3MF** pour enregistrer le fichier, puis ouvrez-le depuis votre logiciel de découpe. Si le fichier s’ouvre dans une visionneuse 3D ou une autre application, il a probablement été ouvert avec **Application par défaut du système**. Utilisez **Modifier** dans les **Paramètres** pour sélectionner directement votre logiciel de découpe ; une fois un choix enregistré, **Choisir le logiciel de découpe** dans le menu de téléchargement permet aussi de le changer. Si un logiciel enregistré a été déplacé ou désinstallé, Kromacut vous demande d’en choisir un de nouveau. Consultez [Enregistrer et annuler](generating-exporting-output#saving-and-cancelling).

## Le mode multi-têtes a généré un modèle à une seule tête

Un message indiquant qu’un modèle normal à une seule tête a été généré signifie que l’analyse multi-têtes n’a pas abouti ou n’a trouvé aucune disposition qui améliore suffisamment l’empilement normal. Les **Instructions d’impression** affichent alors la couleur de départ et le plan de changements habituels au lieu d’un planning des têtes, et le fichier exporté ne contient ni affectations de têtes ni pauses : configurez donc les changements de couleur dans votre logiciel de découpe comme pour toute impression à une seule tête. Essayez d’autres filaments, un autre nombre de têtes ou une autre profondeur de recherche, puis cliquez de nouveau sur **Générer le modèle 3D**. Si l’analyse n’a pas abouti, essayez d’abord avec moins de têtes. Consultez [Impression multi-têtes](multi-head-printing#fallback-and-rebuilding).

## Le recadrage ou les retouches sont allés trop loin

Utilisez **Annuler**. Rétablir est disponible si vous annulez trop loin. L’annulation ne remonte pas au-delà du chargement d’une nouvelle image ou de l’exemple, car cela démarre un nouveau projet ; pour retrouver un travail antérieur, ouvrez le projet `.kproj` que vous avez enregistré.

## L’application a planté ou s’est rechargée

Si Kromacut affiche **Un problème est survenu**, cliquez sur **Recharger**. Si une création ou un export indique **Mémoire insuffisante**, fermez d’autres onglets, ou redimensionnez l’image ou réduisez ses couleurs, puis réessayez. Rouvrez Kromacut dans le même navigateur ou la même application de bureau. La dernière image de travail revient avec jusqu’à 30 étapes d’annulation et 30 de rétablissement, le nom du projet et ses réglages d’image ; un projet ouvert garde aussi ses paramètres. Les sélections de recadrage, les brouillons de texte, les résultats conservés pour comparer et les modèles 3D construits ne reviennent pas : reconstruisez le modèle. Rien n’est restauré après **Retirer l’image**, dans une fenêtre privée qui efface les données du site, ni après l’effacement des données de l’application ou du navigateur. Voir [Annuler, télécharger et vider](loading-images#undo-download-and-clear).

Suite : [FAQ](faq).
