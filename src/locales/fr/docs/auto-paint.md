---
title: Commandes de peinture automatique
slug: auto-paint
order: 62
description: Filaments, détails imprimables, correspondance des couleurs, contraintes de hauteur et confiance.
---

# Commandes de peinture automatique

La peinture automatique prédit l’apparence de fines couches de filament superposées et choisit des hauteurs imprimables pour l’image préparée. Plusieurs couleurs visibles peuvent provenir de différentes épaisseurs d’un même filament physique. Vingt couleurs d’image n’exigent donc pas forcément vingt bobines.

La peinture automatique est le premier onglet du mode 3D, et les nouveaux utilisateurs commencent par elle. Kromacut retient si vous avez utilisé en dernier **Peinture automatique** ou **Manuel**. Définissez les [dimensions physiques, hauteurs de couche et largeur de ligne effective](3d-mode#3d-print-settings), ajoutez les filaments que vous pouvez réellement charger, attendez le calcul, puis cliquez sur **Générer le modèle 3D**. Les entrées relancent automatiquement le calcul ; la géométrie affichée n’est actualisée qu’à la génération.

Tant que vous n’avez aucun filament, choisissez **Parcourir les profils de la communauté** pour télécharger un [profil de la communauté](#community-profiles), ou ajoutez vos propres bobines.

## Grandes palettes et annulation

Le temps de recherche dépend du nombre de couleurs cibles distinctes, pas seulement des dimensions. À partir de 1 024 couleurs cibles, la correspondance améliorée attend **Lancer la peinture automatique** et affiche des conseils avant la recherche. Pour une photo, essayez d’abord **2D → Réduire les couleurs → Appliquer** avec 16–32 couleurs. Désactiver la **Limite totale de répétitions** ou choisir **Rapide** et **Compact** réduit aussi le travail ; ces choix peuvent modifier le résultat. Le raccourci règle ces trois options, puis attend votre lancement. Aucune couleur n’est réduite automatiquement. Ce seuil est un avertissement fondé sur des recherches Équilibré avec répétitions, pas une limite de durée ; de plus petites palettes peuvent aussi être lentes avec une recherche plus poussée ou davantage de filaments. Avec **Garder les ombrages** dans **Détails**, le choix par défaut des nouvelles configurations, les couleurs proches sont regroupées pour la recherche, qui démarre donc d’elle-même.

Pendant la recherche de filaments, **Annuler la peinture automatique** arrête le traitement en arrière-plan. Il reste arrêté jusqu’à **Lancer la peinture automatique** ou une modification des réglages. Modifier les réglages ou revenir en 2D annule aussi le travail actif. La progression est approximative et ne donne pas de durée restante. L’annulation ne crée aucun nouveau modèle ; l’aperçu précédent peut rester visible. Après le calcul, choisissez **Générer le modèle 3D**.

## Paramètres des filaments

| Commande | Saisie ou action | Effet |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Ajouter un filament** | Ouvrez la [bibliothèque de filaments](#filament-library) et cochez un filament, ou créez-en un. | Ajoute un matériau disponible, pas un emplacement physique d’imprimante. |
| **Échantillon / Hex** | Choisissez la couleur opaque du filament ou saisissez son code hexadécimal. | Change les mélanges et la couleur du matériau exporté. Saisissez la couleur réelle de la bobine, pas une couleur de résultat souhaitée. |
| **Nom** | Donnez une étiquette utile à la bobine. | L’identifie. Un nom vide revient à une étiquette automatique fondée sur la couleur. |
| **HD** | Distance de masquage en éclairage frontal, de 0,01 à 2 mm. | Une HD plus courte masque plus vite les couleurs inférieures. Une HD plus longue exige plus d’épaisseur et transmet davantage à épaisseur égale. |
| **Pastille d’état** | Examinez **Estimation** (icône de baguette magique sur les téléphones à écran étroit) ou le niveau de confiance étalonné ; survolez pour les valeurs par canal RVB. Cliquez dessus pour ouvrir le menu HD de la ligne. | Décrit les observations HD de cette ligne, pas l’exactitude de toute l’image. |
| **Utiliser l’un des miens…** | Dans le menu de la pastille d’état, comparez le plan avec un filament que vous possédez. | Ne remplace le filament que si vous acceptez. Voir [Utiliser l’un de vos propres filaments](#use-one-of-your-own-filaments). |
| **Étalonner ce filament…** | Dans le menu de la pastille d’état, ouvre **Étalonner** avec ce filament déjà sélectionné. | Enregistrez des observations physiques pour cette seule bobine. |
| **Estimer la HD à partir de la couleur** | Dans le menu de la pastille d’état, estime la HD à partir de la couleur de l’échantillon. | Estimation de départ, pas une mesure. |
| **Convertir depuis TD…** | Dans le menu de la pastille d’état, saisissez la distance de transmission conventionnelle pour lithophanie/rétroéclairage et appuyez sur **Convertir**. | Convertit approximativement TD × 0,1, arrondi à 0,01 mm et borné à la plage HD. Ne reconvertissez pas une valeur HD. |
| **Retirer le filament** | Dans le menu de la pastille d’état, retire la ligne. | Le filament n’est plus disponible. Les profils enregistrés ne changent pas tant qu’ils ne sont pas sauvegardés. |
| **Étalonner** | Ouvre Distance de masquage, Épreuve de palette ou Matrice d’empilements. | Enregistrez des observations physiques avec les [Méthodes d’étalonnage](calibration-workflows). |

Valider une valeur HD, convertir une TD ou utiliser **Estimer la HD à partir de la couleur** efface l’étalonnage HD enregistré de cette ligne. Changer la couleur d’un filament étalonné rend son étalonnage inactif et utilise une estimation dérivée de la couleur. Revenir à la couleur mesurée peut réactiver l’étalonnage conservé, sauf s’il a été effacé ou remplacé entre-temps. Changer un nom n’est pas une mesure. Le nom, la marque et la couleur se modifient dans la [bibliothèque de filaments](#filament-library) ; cliquez sur le nom du filament.

Le comportement mesuré des canaux affecte à la fois la couleur prédite et l’épaisseur de transition. Si le matériau ou le procédé change, ne supposez pas que l’ancien aperçu reste validé.

## Bibliothèque de filaments

La bibliothèque liste chaque filament une seule fois, pour tous vos profils. Ouvrez-la avec **Ajouter un filament**, depuis le nom d’un filament ou avec **Bibliothèque de filaments…** dans le menu **⋯**. Les filaments des profils enregistrés, importés et téléchargés y sont ajoutés automatiquement. Ceux d’un projet ouvert n’y entrent que si vous cliquez sur leur nom ou les enregistrez dans un profil. Un même nom, une même marque et une même couleur désignent le même filament.

- **Cochez** un filament pour l’utiliser dans le profil actuel.
- **Le nom, la marque et la couleur** appartiennent au filament. Une modification s’applique à tous les profils enregistrés qui l’utilisent. Une nouvelle couleur désactive les mesures faites pour l’ancienne.
- La **HD de départ** est copiée quand vous ajoutez le filament à un profil. Ensuite, la HD et l’étalonnage appartiennent au profil : étalonner dans un profil n’en change jamais un autre.
- **Importer…** ajoute les filaments d’un profil ou d’une liste de bobines HueForge sans créer de profil. **Exporter** enregistre toute la bibliothèque dans un fichier `.kfil`.
- **Supprimer** est disponible quand plus aucun profil n’utilise le filament.

### Réglages du trancheur

Un filament peut porter des réglages de trancheur facultatifs, écrits dans le 3MF pour ce filament. Avec **Par défaut**, rien n’est écrit.

- **Profil du trancheur** nomme un profil de filament que votre trancheur possède déjà. Le 3MF s’ouvre avec ce profil et tous ses réglages : c’est le plus proche de votre configuration habituelle. Saisissez le nom exactement comme le trancheur l’affiche.
- **Définir ici** n’écrit que les valeurs saisies. Une température de première couche vide suit les autres couches, et **Plateau** s’applique à tous les types de plateau.

Si le trancheur n’a pas le profil indiqué, il utilise ses valeurs génériques. Sur une imprimante multi-têtes, chaque tête reçoit les réglages du filament avec lequel elle commence. Avec **Changements de filament** sur **À la main**, toute l’impression utilise les réglages du premier filament. Bambu Studio ne lit les réglages de filament qu’avec un [profil d’impression](3d-mode#print-profiles) qui nomme votre imprimante, ou avec des changements **À la main**. Les impressions d’étalonnage ne portent pas ces réglages. Vérifiez toujours les températures dans le trancheur avant d’imprimer. Les filaments qui partagent une couleur et un emplacement doivent avoir les mêmes réglages, sinon aucun n’est écrit.

## Utiliser l’un de vos propres filaments

Pour imprimer avec un filament que vous possédez au lieu d’un filament de la liste, ouvrez le menu de sa pastille d’état et choisissez **Utiliser l’un des miens…**. Après l’ouverture d’un projet, une note au-dessus de la liste compte ses filaments absents de votre bibliothèque. **Utiliser le mien…** y commence par le premier.

- Les filaments les plus proches de votre bibliothèque viennent en premier, selon la couleur et la distance de masquage. **Proche** signifie une couleur semblable et au plus le double ou la moitié de la HD. Une note indique quand aucun n’est proche. **Utilisé** marque un filament déjà dans la liste ; le choisir laisse un filament de moins.
- La peinture automatique planifie de nouvelles couches pour le filament choisi. **Actuel** et **Avec …** montrent l’image imprimée par chaque plan, prédite comme le modèle 3D, avec son écart de couleur moyen par rapport à l’image (ΔE, plus bas est mieux), sa hauteur et ses échanges.
- Un filament non étalonné est signalé comme moins sûr. [Étalonnez-le](calibration-workflows) avant de vous fier à l’image.
- Rien ne change tant que vous n’appuyez pas sur **Utiliser …**. Le filament prend alors la place de l’ancien, y compris comme couche de base ou remplissage. Un profil enregistré reste tel quel jusqu’à ce que vous l’enregistriez. **Annuler** rétablit l’ancien filament et son plan, tant que vous ne modifiez pas de nouveau la liste.

Cela ne fonctionne qu’avec la peinture automatique, car le mode Manuel imprime les couleurs de l’image et n’a pas de liste de filaments. Pour une image aux très nombreuses couleurs, appuyez sur **Lancer la peinture automatique** pour lancer la planification.

## Profils de filaments

Charger un profil enregistré remplace le jeu de filaments de travail. **Modifications non enregistrées** signifie que le jeu actuel diffère du profil sélectionné. **Enregistrer** se trouve à côté du menu des profils ; le bouton **⋯** contient les autres actions.

| Action | Résultat |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Enregistrer**                                    | Remplace le profil sélectionné par le jeu actuel. Désactivé sans changement. Sans profil sélectionné, il demande un nom et enregistre un nouveau profil. |
| **Enregistrer comme nouveau profil** | Saisissez un nom non vide pour enregistrer le jeu actuel comme profil distinct. |
| **Renommer le profil**             | Change son étiquette sans modifier les filaments. Indisponible sans profil sélectionné. |
| **Importer → Depuis un fichier…** | Lit les formats natifs `.kfil`, anciens `.kapp`, JSON ou CSV/TSV de bobines HueForge pris en charge. |
| **Importer → Profils de la communauté…** | Télécharge un profil partagé par d’autres utilisateurs. Consultez [Profils de la communauté](#community-profiles). |
| **Exporter en fichier .kfil**                       | Exporte le jeu actuel. Sur ordinateur, ouvre Enregistrer sous ; dans le navigateur, suit le téléchargement habituel. Annuler ne change pas l’étalonnage. |
| **Supprimer le profil**             | Retire le profil enregistré. Exportez une sauvegarde d’abord si nécessaire. |

Si vous retirez seulement des filaments du profil sélectionné, la peinture automatique conserve les mesures de matrice compatibles pour les recettes dont la base et les couches utilisent les filaments restants. Les autres modifications non enregistrées désactivent les observations d’apparence du profil. Les épreuves de palette exigent le profil intact. Exporter ces modifications crée un profil nommé séparément, sans les observations incompatibles de l’ancien jeu. L’étalonnage HD actif par filament est distinct des observations de matrice et d’épreuve au niveau du profil. Consultez la [compatibilité des profils et la gestion des imports](settings-and-controls#filament-profile-files).

### Profils de la communauté

**Importer → Profils de la communauté…** liste les profils de filaments partagés via le dépôt GitHub de Kromacut. **Télécharger** en enregistre un comme votre propre profil et le sélectionne ; il fonctionne ensuite hors ligne et se modifie comme n’importe quel autre profil. Chaque entrée indique l’imprimante, la buse, les hauteurs de couche, le fond et l’éclairage avec lesquels elle a été mesurée.

Les anciens modèles intégrés s’y trouvent aussi. **Snapmaker U1 · SnapSpeed PLA** comprend quatre matrices mesurées sur une U1 avec du PLA blanc, noir, jaune et rouge, des couches de 0,08 mm et une première couche de 0,2 mm ; réglez les mêmes hauteurs de couche pour les utiliser. **Bambu Lab PLA Basic (estimated)** utilise les couleurs annoncées et des valeurs HD estimées : retirez les couleurs que vous ne possédez pas et étalonnez vos bobines.

Consultez [Profils et palettes de la communauté](community-profiles) pour comprendre ces informations et savoir quand étalonner les vôtres.

## Correspondance standard

Avec la **Correspondance des couleurs améliorée désactivée**, Kromacut trie les filaments du sombre au clair selon la luminance et calcule leurs transitions. Il ne suit pas l’ordre d’ajout des lignes. L’association de l’image aux hauteurs utilise aussi la luminance : elle normalise la luminosité entre les pixels non transparents les plus sombres et les plus clairs, place cette plage entre la surface de fondation et le sommet de l’empilement, puis l’aligne sur des couches imprimables. Avec une **Couche de base**, les pixels les plus sombres vont à la surface prédite la plus sombre plutôt qu’à la base nue, qui peut être plus claire. Deux teintes différentes de même luminosité peuvent donc recevoir la même hauteur, quelle que soit leur teinte. Répétitions et commandes d’optimisation sont inactifs.

Utilisez cette base plus simple pour un relief piloté par la luminosité. La correspondance améliorée tient compte de la couleur de l’image pour choisir la séquence de matériaux et les affectations de couleurs imprimables ; c’est donc le mode adapté lorsque les distinctions de teinte comptent.

## Hauteur maximale

Videz **Hauteur maximale** ou appuyez sur **Auto** pour utiliser la hauteur calculée de l’empilement, alignée sur les couches. Le champ accepte de 0,5 à 20 mm. La limite est un plafond, pas une cible : le résultat peut donc être plus court.

Une limite entre deux frontières valides est arrondie vers le bas. Si les transitions normales sont trop hautes, Kromacut les comprime et affiche la hauteur automatique pour comparaison.

![Les empilements automatiques et limités en hauteur gardent la fondation opaque, tandis que les transitions supérieures raccourcissent.](15_transition_height.svg)

_Schéma de principe. Les bandes colorées identifient les séquences de matériaux, pas l’apparence mélangée prédite._

Sans **Couche de base**, la fondation doit toujours atteindre environ 95 % d’opacité dans chaque canal RVB modélisé. Une limite insuffisante rejette l’empilement au lieu de traiter un support translucide comme opaque. Augmentez la limite ou utilisez un filament capable de servir de fondation avec une HD plus courte. Avec une base, la première couleur peut rester fine et laisser transparaître la base, et la Hauteur maximale inclut la base.

La compression peut supprimer des couleurs intermédiaires utiles. Ce n’est pas une mise à l’échelle uniforme d’une image autrement identique. En **Peinture à plat**, le support transparent est une géométrie supplémentaire et sa disposition de première couche diffère du relief. Vérifiez les dimensions complètes du **Modèle** et l’épaisseur dans le logiciel de découpe ; la hauteur maximale n’est pas l’épaisseur de plaque support compris.

## Détails imprimables

Définissez la [**Largeur de ligne** dans **Paramètres d’impression 3D**](3d-mode#effective-line-width) à la largeur d’extrusion prévue par le logiciel de découpe, pas au diamètre de buse ni à la taille du pixel. L’aperçu des avertissements de largeur et le nettoyage facultatif des points isolés utilisent ce même réglage ; leurs commandes restent ici.

Imaginez une **bande violette de deux pixels** sur fond bleu. À **0,10 mm/pixel**, la bande mesure **0,20 mm de large**. Si votre ligne d’extrusion prévue mesure **0,40 mm**, cette bande est plus étroite que la ligne. Kromacut peut la signaler **à risque**, mais la conserve même lorsque le nettoyage est activé. Une zone visible étroite peut appartenir à une couche de matériau sous-jacente bien plus large, et les trajectoires de découpe peuvent préserver des détails signalés par ce contrôle limité à l’image.

![Une bande violette de deux pixels est plus étroite que l’extrusion prévue. L’orange est un avertissement de largeur, pas une couleur de filament. Le nettoyage conserve la bande et remplace seulement un minuscule point rose enclavé par du bleu.](13_printable_detail.svg)

_Il s’agit d’une estimation de largeur, pas d’une trajectoire exacte de découpe. Les barres colorées comparent les largeurs ; les carrés montrent l’image d’exemple._

**Omettre les points de couleur isolés** propose deux choix :

- **Désactivé :** conserve tous les pixels sources dans l’entrée de peinture automatique, y compris toutes les zones signalées.
- **Activé :** avant la correspondance et la génération, remplace uniquement les couleurs utilisées exclusivement dans de minuscules points compacts et enclavés par la couleur plus large qui les entoure. L’étendue totale d’un point doit être inférieure à la largeur de ligne effective et il doit être entouré sans ambiguïté d’une seule couleur occupant une zone plus large. Si cette couleur source apparaît aussi dans une ligne ou une zone plus grande n’importe où dans l’image, elle est conservée partout.

Les lignes fines, connexions diagonales, branches reliées à des zones plus larges, détails au bord de l’image et points voisins de transparence ou de plusieurs couleurs sont conservés. Le nettoyage ne transforme jamais un pixel en trou et ne modifie pas l’image 2D originale. Il est volontairement prudent et peut laisser des points indésirables ; utilisez le [nettoyage 2D](dedithering-cleanup) pour des retouches plus larges.

Utilisez **Aperçu** pour examiner :

- **À risque :** l’orange marque les zones étroites de couleur source proches de couleurs plus larges ; le rose marque les zones fines sans voisin plus large. Les autres pixels sont assombris. Ce sont des avertissements, pas la prédiction qu’un détail ne peut pas être imprimé.
- **Résultat :** les pixels reçus par la peinture automatique après le nettoyage facultatif. Ce n’est ni un aperçu de découpe ni une garantie d’imprimabilité.
- **Trop fins / admissibles / omis :** la part de l’image qui reste partout plus étroite que la largeur de ligne, les pixels respectant les règles de points isolés et le nombre réellement remplacé. **Pixels signalés conservés** compte explicitement les avertissements qui ne modifient pas l’image.

Lorsque des couleurs de points admissibles sont omises, la peinture automatique utilise l’image nettoyée pour compter les couleurs cibles et préparer l’empilement. Supprimer une couleur cible entière peut modifier les choix de correspondance ailleurs : examinez donc le résultat régénéré. Un pourcentage d’avertissement non nul avec **0 pixel omis** signifie que le nettoyage a conservé tous les détails sources.

Après avoir changé l’option, laissez le calcul se terminer et cliquez de nouveau sur **Générer le modèle 3D**. L’analyse mesure les zones connectées de couleurs sources, pas les couches physiques de matériaux, les parois, le remplissage ou l’extrusion à largeur variable. Vérifiez toujours les trajectoires découpées. Si un détail y disparaît réellement, augmentez les dimensions XY, épaississez-le en 2D ou choisissez une largeur d’extrusion plus fine compatible avec l’imprimante et le logiciel de découpe.

## Correspondance des couleurs améliorée

La correspondance améliorée recherche des séquences de matériaux pour la palette 2D actuelle. Elle peut omettre les filaments qui n’ajoutent aucune couverture utile. Huit bobines disponibles ne produisent pas nécessairement huit séquences. Elle est activée dans les nouvelles configurations. Les réglages et projets déjà enregistrés gardent leur choix.

L’optimiseur ne réduit pas à nouveau en secret la palette préparée. Davantage de couleurs sources demandent davantage de travail. Préparez l’image avec [Réduction des couleurs](reducing-colors), puis jugez l’apparence accessible en 3D.

Désactiver la correspondance améliorée désactive aussi **Détails**. Les nouveaux calculs annulent les anciens ; la progression est approximative. Un calcul échoué ne peut pas se rabattre sur un empilement manuel sans rapport. Un ancien modèle généré peut rester visible jusqu’à la génération d’un nouveau résultat valide.

### Limite totale de répétitions

Choisissez **Désactivé**, ou jusqu’à **2, 4, 6, 8 ou 12 apparitions supplémentaires** pour l’empilement entier. Ce n’est ni une allocation par filament ni un nombre exact de changements. Noir → jaune → noir utilise une apparition supplémentaire du noir. Revenir à un matériau sur un nouveau substrat crée un autre parcours de mélange possible.

![Comparaison d’un budget partagé de répétitions et d’affectations cibles distinctes avec la fusion des couleurs abandonnées.](14_repeats_separation.svg)

_Séquences et affectations de principe, pas des prédictions de matériaux._

Davantage de répétitions autorisent une recherche plus large et potentiellement davantage de changements pendant l’impression. Le budget est un plafond. Les séquences inutiles peuvent être omises.

### Détails

**Détails** décide de ce qui se passe quand plusieurs couleurs de l’image s’imprimeraient à l’identique.

| Choix | Effet |
| --- | --- |
| **Garder les ombrages** | Le choix par défaut des nouvelles configurations. Distingue les couleurs de l’image qui se touchent, pour que visages et ciels gardent leur relief. Certaines couleurs correspondent un peu moins bien. |
| **Couleurs les plus proches** | Donne à chaque couleur de l’image sa couleur imprimable la plus proche. Des nuances voisines peuvent s’imprimer en un seul aplat. |
| **Tramage** | Comme **Couleurs les plus proches**, avec de petits blocs à des hauteurs voisines. Voir [Tramage de hauteur](#height-dithering). |
| **Séparation des couleurs** | Donne à chaque couleur de l’image sa propre couleur imprimable, dans une limite d’erreur. Convient aux logos et aux lettres. |

Vos filaments et le nombre de couches limitent toujours le nombre de nuances imprimables. Avec deux filaments, **Garder les ombrages** imprime en général le plus foncé en premier. Quand une couleur exacte compte plus que les ombrages, comparez avec **Couleurs les plus proches**.

### Préserver la séparation des couleurs

La correspondance ordinaire peut associer différentes couleurs d’image au même résultat. Choisissez **Séparation des couleurs** dans **Détails** lorsque ces distinctions comptent, par exemple pour des lettres sur leur fond ou des tons de visage adjacents.

La **Limite de correspondance unique (ΔE)** est une différence maximale stricte pour qu’une couleur d’image possède un résultat imprimable distinct. Plage : 1 à 100 ; défaut : 6. Les valeurs faibles exigent des correspondances plus proches, plus difficiles à satisfaire. Les valeurs élevées autorisent davantage d’erreur, pas de meilleurs filaments physiques.

**Exiger une correspondance unique pour chaque couleur** est activé par défaut. Les affectations incomplètes échouent. Désactivez-le pour une **palette partielle** : les couleurs sans correspondance perdent leurs résultats distincts et fusionnent dans les associations restantes. L’image reste remplie mais perd des distinctions. Si aucune couleur n’est admissible, même le mode partiel échoue, car il ne reste rien avec quoi fusionner.

Après un calcul, une ligne sous ces réglages indique combien de couleurs ont été conservées et le pire ΔE conservé. **Détails** ouvre le détail complet dans la vue **Résultats**.

L’optimiseur maximise d’abord les couleurs préservées et la couverture de l’image source. Il préfère ensuite moins d’apparitions répétées, moins de séquences de matériaux et moins de couches physiques, avant de réduire l’erreur dans la limite. Les budgets de répétition sont explorés progressivement et la recherche peut s’arrêter lorsque chaque couleur est préservée. Un contrôle final de suppression retire les séquences individuelles qui n’améliorent pas ces priorités.

En cas d’échec strict, envisagez moins de couleurs 2D, davantage de hauteur ou de répétitions, un autre filament adapté, une limite ΔE plus grande ou la fusion partielle. Choisissez le compromis réellement voulu plutôt que d’augmenter une limite uniquement pour faire disparaître l’erreur.

**Détails** n’admet qu’un choix à la fois : la séparation des couleurs ne se combine donc ni avec **Garder les ombrages** ni avec **Tramage**.

## Tramage de hauteur

Le tramage de hauteur peut répartir l’erreur d’arrondi sur de petits blocs à des hauteurs imprimables voisines lorsque son entrée contient des hauteurs entre les frontières de couche disponibles. Ces différences peuvent suggérer des tons intermédiaires à distance. Il nécessite la correspondance améliorée et agit sur la carte de hauteurs exportée, pas sur l’image source 2D. Choisissez **Tramage** dans **Détails** pour l’utiliser.

![Mécanisme de tramage lorsque des hauteurs fractionnaires existent : alignement direct comparé à la répartition de l’erreur d’arrondi entre hauteurs imprimables voisines.](16_height_dithering.svg)

_Mécanisme schématique, pas un résultat avant/après garanti. Des hauteurs de sommet différentes ne signifient pas des couleurs de bobines supplémentaires._

Lorsque le tramage est activé, la peinture automatique cherche une hauteur intermédiaire entre la couche choisie et une couche imprimable voisine si leur mélange améliore la correspondance prédite. Les correspondances exactes et les cibles calibrées conservent leur hauteur ; les zones sans mélange voisin utile restent inchangées. Régénérez le modèle après avoir modifié l’option, puis comparez l’aperçu et le résultat dans le logiciel de découpe. Désactiver le tramage rétablit la correspondance discrète habituelle.

La taille des points suit la **Largeur de ligne** des **Paramètres d’impression 3D** par rapport à la **Taille des pixels**, arrondie à un bloc de pixels entiers. C’est une approximation, pas une garantie exacte de largeur minimale. Les zones de bord évitent le même traitement de tramage pour réduire les artefacts de frontière. Vérifiez les petits îlots et déplacements supplémentaires dans le logiciel de découpe.

Lorsqu’une erreur fractionnaire existe, sa redistribution peut aider les tons larges tout en rendant les petits graphismes bruités ou la géométrie plus lourde. Elle ne peut ni ajouter une gamme de couleurs manquante ni valider un étalonnage non étayé. Lorsqu’elle crée beaucoup de petites zones, l’association à la peinture à plat peut être particulièrement coûteuse puisque ces zones partagent chaque couche couvrant toute l’emprise.

## Paramètres d’optimisation

![Priorités uniforme, centrale et périphérique sur la même image, avec un détail de transition croissant représenté par davantage de choix de hauteur possibles.](18_optimizer_choices.svg)

_Poids et choix schématiques, pas des couleurs mesurées ni des nombres de couches exacts. Les zones assombries reçoivent moins de priorité ; elles ne sont pas retirées de l’image._

| Commande | Choix et effet |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Algorithme** | **Rapide :** recherche plus étroite et rapide. **Équilibré :** défaut polyvalent. **Approfondi :** raffinement plus profond à départs multiples. **Intensif :** recherche plus large et coûteuse. **Ordre de base exact :** énumère les ordres applicables sans répétition. |
| **Priorité des zones** | **Uniforme :** poids égal des pixels. **Centre prioritaire :** favorise les couleurs près du centre. **Bords prioritaires :** favorise les couleurs près des bords. Change les priorités de correspondance, pas le recadrage ou l’extrusion. |
| **Zone importante** | **Marquer en 2D** ouvre l’outil qui marque ce qui doit être le plus fidèle. Le curseur règle le poids des marques, 50 % par défaut. Voir [Zone importante](#important-area). |
| **Détail des transitions** | **Compact (80 %)**, **Détaillé (90 %, par défaut)** et **Maximum (95 %)** définissent les opacités finales des transitions. Les valeurs élevées permettent des transitions plus hautes et davantage de couleurs intermédiaires imprimables, selon la convergence anticipée et la limite de hauteur. |
| **Graine (facultative)** | **Automatique** utilise une graine stable dérivée des entrées. Saisissez un entier pour comparer une autre recherche déterministe ; videz pour revenir à l’automatique. Ce n’est pas un curseur de qualité. |

Le détail des transitions affecte les transitions des matériaux supérieurs, pas l’exigence de fondation opaque. Il n’augmente pas la résolution et ne réduit pas la largeur de ligne. Les couleurs de transition ajoutées peuvent ne pas aider l’image actuelle.

À graine identique, les niveaux heuristiques supérieurs conservent le meilleur résultat du niveau inférieur, sauf avec **Garder les ombrages**. Cela reste une optimisation de prédictions. L’ordre de base exact vérifie 109 600 ordres non vides à huit filaments et 986 409 à neuf. Les répétitions utilisent un raffinement séparé, pas une preuve exhaustive de chaque empilement répété.

## Zone importante

Marquez un visage ou un texte [en 2D](loading-images#mark-the-important-area) et la peinture automatique privilégie les couleurs de cette zone. Les pixels marqués se partagent le pourcentage du curseur et toute l’image se partage le reste : une petite marque compte donc autant qu’une grande. Avec plus de filaments, les marques ont plus d’effet ; avec deux seulement, elles changent rarement quelque chose.

Lorsque **Correspondance des couleurs améliorée** est activée, la peinture automatique planifie une fois sans les marques et une fois avec. Elle n’utilise le second plan que si la zone marquée devient plus fidèle. **Résultats** affiche les deux valeurs pour la zone marquée et pour le reste de l’image, ce qui montre ce que le reste y perd. Les marques comptent par couleur : un mur de la même couleur qu’un visage change avec lui. Avec **Garder les ombrages**, les marques renforcent aussi les ombrages de cette zone : un visage marqué paraît donc moins plat.

- Les modèles standard et **Peinture à plat** ont besoin de **Correspondance des couleurs améliorée**. Sans elle, la luminosité fixe les couches et les marques ne changent rien.
- **Empilements par région** et **Mode multi-têtes** utilisent les marques avec ou sans elle. Ce sont alors les modèles terminés qui sont comparés : **Résultats** affiche donc la zone marquée une fois le modèle construit.

## Vue des résultats

Une fois la peinture automatique calculée, le volet de droite affiche un sélecteur **Modèle 3D** / **Résultats**. **Résultats** s’ouvre la première fois que des résultats apparaissent, et chaque **Générer le modèle 3D** rebascule sur **Modèle 3D**. Un nouveau calcul conserve la vue choisie. Sur téléphone, les **Résultats** occupent tout l’écran et ne s’ouvrent que si vous les choisissez. Ils commencent par votre image et l’impression prédite ; faites glisser le séparateur pour les comparer.

| Section | Contenu |
| ------- | ------- |
| **Résumé** | La qualité de la correspondance des couleurs et leur étalonnage, plus le ΔE moyen, la certitude et la hauteur de l’empilement. |
| **Zone importante** | Affichée quand les marques peuvent changer le modèle : ΔE moyen dans la zone marquée et dans le reste de l’image, sans et avec les marques. |
| **Étape suivante** | Que faire ensuite : imprimer une épreuve de palette pour les plus grandes couleurs simulées, terminer une épreuve de validation ou essayer un autre filament. **Suggérer le prochain filament** se trouve aussi ici. |
| **Couleurs** | Chaque couleur de l’image à côté de la couleur d’impression prédite, avec son ΔE, l’origine de la prédiction et sa part de l’image. La couleur la moins fidèle est signalée. Triez la liste par **Plus grande surface** ou **Plus grand écart**. |
| **Typique** / **95e centile** / **Pire** | **Typique** est le ΔE médian pondéré par la surface de l’image. Au plus 5 % de la surface de l’image ayant une prédiction sont moins bons que le **95e centile**. **Pire** est la couleur la moins fidèle. |
| **Zones de transition** et **Détails** | Repliées par défaut, mais la barre colorée de l’empilement des filaments reste visible. Détails regroupe le détail de la séparation des couleurs, les facteurs de la confiance du résultat, le modèle d’apparence et les statistiques de l’optimiseur décrits ci-dessous. |

Cliquez sur une couleur de la liste **Couleurs** pour voir où elle se trouve dans l’image.

Le ΔE compare une couleur cible à la prédiction que Kromacut en fait. Un faible ΔE signifie seulement que la prédiction est proche ; une prédiction simulée peut tout de même différer de l’impression réelle. Lorsque **Correspondance des couleurs améliorée** est désactivée, une génération standard règle les hauteurs selon la luminance plutôt que selon ces correspondances : le rapport indique donc que les couleurs listées sont seulement les correspondances imprimables les plus proches. Avec **Mode multi-têtes** ou **Empilements par région**, l’impression peut utiliser d’autres empilements que la séquence commune : le rapport signale donc les couleurs listées et les ΔE comme des estimations.

Lorsqu’un réglage a changé après la génération du modèle et que celui-ci ne correspond plus, l’onglet **Modèle 3D** affiche un point et la vue 3D affiche une petite pastille **Obsolète**. L’ancien modèle reste visible : vous pouvez toujours le faire pivoter, zoomer et l’exporter. Cliquez sur **Régénérer** dans la pastille, ou sur **Générer le modèle 3D**, quand vous voulez que le modèle corresponde aux résultats.

**Copier**, à côté du titre **Couleurs**, place la liste dans le presse-papiers sous forme de tableau, prête à coller dans un tableur.

## Comparer les résultats

Cliquez sur **Conserver celui-ci** sur un modèle généré pour le mettre de côté. Modifiez les réglages de votre choix, générez à nouveau et ouvrez **Comparer** pour voir les deux côte à côte : l’image que chacun imprime, son ΔE moyen, sa hauteur, ses changements de filament et ses filaments, ainsi que la liste des réglages différents. Le vert indique la meilleure valeur. L’image et le ΔE utilisent les couleurs réellement imprimées et peuvent donc différer des correspondances les plus proches indiquées dans **Résultats**.

**Utiliser celui-ci** rétablit tous les réglages du résultat conservé, y compris ses filaments et sa graine, puis le génère à nouveau. **Annuler**, à côté du modèle, revient aux réglages précédents. La [zone importante](#important-area) de l’image reste telle quelle. Si celle-ci, l’étalonnage ou la version de Kromacut a changé entre-temps, le plan peut être différent et une note le signale.

Vous pouvez conserver jusqu’à quatre modèles de peinture automatique ; les petites images au-dessus des cartes choisissent celui à comparer. Après une modification de l’image 2D, les résultats conservés restent, mais sont signalés comme créés à partir d’une autre version. Ils sont enregistrés dans les [fichiers de projet](loading-images#save-and-open-projects). Charger une autre image les efface, tout comme un rechargement de la page sans projet enregistré.

## Zones de transition et confiance

Ces indicateurs se trouvent dans la vue des résultats : les zones sous **Zones de transition**, le reste sous **Détails**.

| Indicateur | Interprétation |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zones de transition** | Séquences physiques de matériaux avec début, fin et épaisseur. Les badges de compression indiquent une épaisseur inférieure à l’idéal. |
| **Hauteur totale / couches physiques** | Dimensions calculées de l’empilement, pas un nombre de couleurs d’image ou de bobines. |
| **État de séparation des couleurs** | Couleurs préservées et fusionnées, capacité imprimable, pire ΔE préservé et répétitions. Les cibles fusionnées ne sont pas des correspondances réussies au-delà de la limite. |
| **Modèle d’apparence** | Indique si la simulation, un comportement ajusté, des comparaisons locales ou des observations de matrice soutiennent la prédiction. Un nombre de mesures ne signifie pas que chaque résultat a été mesuré. |
| **Confiance de prédiction : moyenne / minimale** | Solidité des observations des couleurs réellement associées. La moyenne pondérée peut masquer une zone faible révélée par le minimum. Les nombres distinguent mesures, interpolation, prédictions ajustées et simulation. |
| **Confiance du résultat** | Indicateurs combinés d’étalonnage HD, de couverture et de compression. Ce n’est pas un pourcentage d’exactitude mesurée et ce n’est pas la confiance de prédiction. |
| **Étalonnage / Couverture / Compression** | Qualité des observations HD, couverture des couleurs sources par les filaments et effet de la limite de hauteur. Des scores élevés ne certifient pas l’impression. |
| **Score de qualité** | Comparaison de l’optimiseur, pas une mesure. En séparation non stricte incomplète, le libellé devient **Palette partielle**. |
| **Itérations / Résultat en cache** | Travail de recherche et réutilisation d’un résultat. Davantage d’itérations ne prouve pas une meilleure couleur. |
| **Optimum exact / Meilleur trouvé** | Comparaison exhaustive applicable sans répétition, ou raffinement heuristique/d’empilement répété. Aucun ne prouve l’exactitude physique. |
| **Aucune séquence supprimable** | Aucune suppression d’une seule séquence ne préserve les priorités choisies. Un réagencement de plusieurs séquences pourrait néanmoins être meilleur. |

Les observations perdent de leur force loin des mesures, lorsque des observations proches divergent ou lorsque les prédictions de validation manquent les couleurs mesurées. La correspondance ordinaire peut inclure un coût d’incertitude borné. La séparation utilise toujours le ΔE brut pour l’admissibilité : l’incertitude ne peut donc pas rendre valide une couleur hors limite.

Après un changement de procédé ou de hauteur de couche, examinez ce résumé. Un score général d’étalonnage élevé ne signifie pas que chaque nouvelle recette est étayée. Consultez [Méthodes d’étalonnage](calibration-workflows).

## Suggérer le prochain filament

**Suggérer le prochain filament** se trouve dans la section **Étape suivante** de la vue des résultats. Cette fonction cherche une couleur hypothétique susceptible d’améliorer la couverture de l’image. Ce n’est ni une fiche produit ni une bobine déjà chargée dans l’imprimante.

| Champ ou action | Signification |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Échantillon hexadécimal** | Couleur opaque suggérée du filament. |
| **ΔE estimé +… %** | Réduction estimée de l’erreur moyenne de l’image, mélanges compris, si elle est ajoutée. Plus élevé est meilleur ; ce n’est pas une confiance. |
| **HD** | Estimation initiale empruntée au filament existant le plus proche par distance perceptuelle. Non mesurée pour un produit. |
| **Couverture améliorée** | Pourcentage de pixels dont l’erreur estimée s’améliore. |
| **Isolation** | Différence par rapport aux filaments actuels sur une échelle de 0 à 1. Plus élevée indique un manque de couverture plus distinct. |
| **Ajouter aux filaments** | Ajoute une ligne de travail nommée `Kromacut-Suggestion-…` et recalcule avec elle. |

Trouvez une bobine réelle si la suggestion est utile, puis saisissez sa vraie couleur et son étalonnage. N’imprimez pas en supposant que la ligne hypothétique est déjà disponible. Les suggestions se réinitialisent lorsque les couleurs de l’image ou le jeu de filaments changent. L’absence de candidat indique que le jeu actuel couvre déjà bien l’image selon ce test approximatif.

## Empilements par région

Activez **Empilements par région** pour donner à chaque couleur de l’image son propre empilement de filaments. Normalement, chaque couleur imprime les premières couches d’une seule séquence de filaments commune : une couleur qui demande un empilement inhabituel oblige donc toutes les couleurs situées au-dessus à imprimer aussi ces couches. Avec cette option, chaque couleur part de la base commune puis continue avec son propre empilement court, composé de n’importe quels filaments chargés. Une couleur ne change que si son propre empilement est prédit au moins aussi fidèle. Souvent, il s’agit simplement du haut visible de son ancien empilement, car quelques couches plus bas, les couches profondes ne modifient plus la couleur.

- Plusieurs filaments partagent une même couche imprimée : une imprimante multimatériau (AMS, CFS ou changeur d’outils) est donc nécessaire. Exportez en 3MF et attribuez chaque objet de filament dans le trancheur.
- **Filaments max. par couche** (2–16, 4 par défaut) limite le nombre de filaments qu’une couche peut contenir. En peinture à plat, toutes les couleurs se terminent sur la même couche de face : la limite ne descend donc jamais sous ce que la peinture à plat simple exige déjà.
- Les impressions en relief demandent plus de changements d’outil que la séquence commune. Les plaques en peinture à plat sont généralement plus fines, avec à peu près le même nombre de changements d’outil.
- Le tramage de hauteur ne s’applique pas, et les empilements par région ne peuvent pas être combinés avec le mode multi-têtes. Si la préservation de la séparation des couleurs est activée, les couleurs qu’elle sépare restent aussi séparées sur leurs propres empilements, dans sa limite. Jusqu’à 128 couleurs d’image sont planifiées, moins pour les très grandes images ; au-delà, le modèle utilise la séquence commune : quantifiez donc les grandes palettes en 2D au préalable. **Garder les ombrages** n’agit que sur la séquence commune ; l’empilement propre à une région vise sa couleur la plus proche.

## Couche de base

**Couche de base** ajoute une première couche d’un filament de votre profil sous tout le modèle, par exemple un dos uni noir ou blanc. La base a l’épaisseur d’une première couche, selon la hauteur de **Première couche** avec laquelle le modèle est construit ; en Peinture à plat face vers le bas, elle est arrondie au nombre supérieur de couches normales entières. La peinture automatique planifie ses propres couleurs par-dessus : sa première couleur n’a plus besoin d’être une fondation opaque, la base peut donc transparaître à travers les couches fines, et les couleurs prédites en tiennent compte. **Aucune** n’ajoute pas de base, comme avant. Si vous supprimez le filament de la base du profil, le choix revient à Aucune.

- Choisir le filament par lequel la peinture automatique commencerait de toute façon ne change rien, car ce filament est déjà la fondation.
- La base fonctionne avec toutes les méthodes d’impression de la peinture automatique. Avec la séquence de changements commune, l’impression commence dans le filament de la base. En Peinture à plat face vers le haut, c’est la couche du bas ; en Peinture à plat face vers le bas, c’est le dos de la plaque, imprimé en dernier. Les empilements par région et le mode multi-têtes la gardent comme première couche de chaque couleur.
- Le filament caché ne remplace jamais la base. Il imprime seulement des couches cachées au-dessus.
- **Hauteur maximale** inclut la base.

Changer la base relance la peinture automatique : les résultats se mettent à jour et le modèle est marqué comme obsolète. Les instructions d’impression ajoutent un encadré **Couche de base** qui nomme le filament de la base.

## Filament pour la matière cachée

Au cœur d’une impression, les couches supérieures peuvent cacher complètement la matière. **Matière cachée** imprime cette matière dans un autre filament de votre profil, par exemple un filament bon marché ou abondant. Kromacut ne considère la matière comme cachée que si ce filament ne décale aucune couleur prédite de plus de ΔE 1 : une fine fondation sombre sur un filament caché clair reste donc telle quelle. **Auto** garde la fondation et le fond comme avant, tout comme le choix du filament de fondation.

- En Peinture à plat et avec les empilements par région, le filament caché imprime les couches inférieures cachées de chaque couleur et le fond sous les colonnes plus courtes. C’est un objet filament de plus, nommé Filler, sauf si le même filament imprime aussi des couches visibles.
- Avec la séquence de changements commune, seules les couches cachées sous toutes les couleurs peuvent changer, donc en général rien n’est caché. Sinon, l’impression commence avec le filament caché, après la couche de base si elle est définie, puis passe à la fondation.
- En mode multi-têtes, le filament caché va sur une tête libre. Sans tête libre, il va sur une tête dont ces couches n’utilisent plus le filament, et le planning des têtes ajoute un point de changement après ces couches. S’il ne reste aucune tête libre, ces couches gardent leur propre filament, et la ligne sous le choix l’indique.
- La ligne sous le choix indique la part du modèle imprimée par le filament caché et combien d’échanges ou de changements d’outil il ajoute ou économise. Elle signale aussi quand une couche contient plus de filaments que **Filaments max. par couche**.

Changer le filament caché marque le modèle comme obsolète sans relancer la peinture automatique : reconstruisez-le pour l’appliquer. L’aperçu 3D affiche ces parties dans sa couleur, et la plage de couches les montre à l’intérieur du modèle. Les instructions d’impression ajoutent un encadré **Filament caché** qui indique quoi charger, sauf avec la séquence de changements commune, où le plan de changements inclut le filament caché.

## Impression multi-têtes

Activez le mode multi-têtes dans la peinture automatique, puis choisissez 2 à 8 têtes et une profondeur de recherche. La construction analyse les ordres de filaments en arrière-plan et attribue à chaque région de l’image son propre filament à chaque couche. L’aperçu montre le mélange simulé ; **Couleurs des filaments** montre le filament réel. Le mode multi-têtes et la peinture à plat sont incompatibles.

Activer **Mode multi-têtes** désactive **Peinture à plat** et **Empilements par région**, et activer l’une de ces deux options désactive **Mode multi-têtes**. Une courte note près de l’interrupteur indique quel mode a été désactivé.

Après une construction réussie, suivez le planning des têtes dans les instructions d’impression : chargez les filaments indiqués avant d’imprimer, laissez les têtes marquées VIDE inutilisées et ne rechargez que les têtes signalées à chaque point de contrôle. Exportez en 3MF pour conserver les affectations physiques des têtes, les couleurs des filaments et les marqueurs de pause M600 aux mêmes couches de changement. Utilisez une imprimante multi-têtes compatible et vérifiez les affectations, les hauteurs de couche et les pauses dans votre trancheur.

Si l’analyse échoue ou ne trouve aucune disposition exploitable améliorant le résultat, la construction utilise le modèle normal à une seule tête et affiche sa couleur de départ, ses instructions de changement de couleur et un message explicatif. Changer d’image annule l’analyse en cours ; reconstruisez le modèle pour la nouvelle image.

Les impressions d’étalonnage utilisent le même nombre de têtes tant que le mode multi-têtes est activé ; consultez [Méthodes d’étalonnage](calibration-workflows). Pour les séquences, les fenêtres, la profondeur de recherche et le déroulement complet, consultez [Impression multi-têtes](multi-head-printing).

Suite : [Peinture à plat](flat-paint), [Méthodes d’étalonnage](calibration-workflows) ou [Génération et export](generating-exporting-output).
