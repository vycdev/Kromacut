---
title: Chargement des images
slug: loading-images
order: 30
description: Importer, recadrer, redimensionner et retoucher les pixels avant leur conversion en zones imprimées.
---

# Chargement des images

En mode **2D**, vous préparez l’image que le modèle 3D utilisera. Les changements de couleur affectent les couleurs cibles ; les retouches de pixels affectent les formes et les détails imprimés.

## Choisir une source

Sans image chargée, l’aperçu 2D affiche une zone de dépôt : faites-y glisser une image ou cliquez sur **Choisir une image**. Une fois une image chargée, cliquez sur **Choisir un fichier** dans la barre d’outils de l’aperçu ou faites glisser une autre image dans l’aperçu 2D. Seul le premier fichier déposé est chargé. Utilisez un format que votre navigateur ou la vue web de l’application peut décoder ; le PNG est utile lorsque la transparence importe. Développez d’abord les fichiers RAW de votre appareil photo et exportez-les dans un format d’image courant. Si un fichier ne peut pas être lu comme une image, par exemple parce qu’il est endommagé ou incomplètement téléchargé, Kromacut affiche une erreur et conserve l’image actuelle. Kromacut applique des limites d’importation prudentes de 268 millions de pixels (16384×16384) et de 65535 pixels par côté. Sur iPhone et iPad, y compris en mode de navigation pour ordinateur, la limite est de 16 millions de pixels (4096×4096) pour rester compatible avec les anciennes versions de Safari. Le navigateur peut imposer une limite de largeur ou de hauteur inférieure. Si une image est refusée, l’image actuelle est conservée ; redimensionnez le fichier dans un éditeur d’images selon la taille proposée dans l’erreur, puis réessayez.

Vous pouvez aussi coller une image avec **Ctrl+V** (**⌘V** sur Mac) tant qu’aucun champ de texte ni dialogue n’est utilisé. Le dépôt fonctionne partout dans la fenêtre, en 2D et en 3D : une image s’ouvre en 2D, un projet `.kproj` demande confirmation avant de remplacer votre travail et un profil de filaments `.kfil` est ajouté à Peinture automatique. Les fichiers sont refusés pendant une modification, une génération ou un export.

Kromacut démarre sans image, et les outils d’image apparaissent une fois qu’une image est chargée. **Essayer un exemple** charge le logo de Kromacut pour faire des essais. L’exemple lui-même n’est jamais enregistré : si vous rechargez sans l’avoir modifié, la zone de dépôt réapparaît ; dès que vous le modifiez, l’image modifiée est enregistrée comme toute autre image. Après un plantage ou un rechargement, Kromacut rouvre votre image précédente si sa copie enregistrée peut encore être lue, et affiche sinon la zone de dépôt. Charger une autre image, ou l’exemple, démarre un nouveau projet : l’image de travail est remplacée et l’historique d’annulation repart de zéro. Si l’image ou son historique d’annulation a changé depuis le dernier enregistrement ou la dernière ouverture d’un projet, Kromacut vous demande d’abord de choisir entre **Enregistrer le projet…**, **Ne pas enregistrer** et **Annuler**. Charger une image ne la publie pas et ne télécharge pas de source à partir d’un lien web collé.

## Examiner sans modifier l’image

| Commande | Effet |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Molette | Zoome autour du pointeur. Cela change uniquement la vue, pas la résolution ni les dimensions d’impression. Les boutons dans le coin zooment aussi, et **Ajuster l’image à la vue** affiche de nouveau l’image entière. Sur un écran tactile, pincez pour zoomer. |
| Glisser avec le bouton gauche | Déplace la vue lorsqu’aucun outil de retouche n’est actif. |
| Glisser avec le bouton central ou en maintenant **Espace** | Déplace la vue même lorsqu’un outil est actif. |
| Arrière-plan | Choisit ce qui s’affiche derrière l’image : damier, blanc, noir ou uni. Il ne fait partie ni de l’image ni de l’impression. Les images avec des parties transparentes reçoivent le damier d’elles-mêmes. |
| Histogramme | Montre la répartition du rouge, du vert et du bleu de l’image, du sombre à gauche au clair à droite, avec une ligne blanche pour la luminosité. Il suit les réglages et ignore les pixels transparents. |
| Badge des dimensions de l’image | Affiche les dimensions en pixels et la taille d’impression de la zone visible avec la **Taille des pixels** actuelle. Pointez l’image avec la souris pour voir aussi la couleur et la position de ce pixel. |
| Original | Cliquez pour afficher un séparateur à faire glisser : l’image ouverte à gauche, vos modifications à droite. Cliquez de nouveau ou appuyez sur Échap pour le fermer. Maintenez le bouton pour voir l’image ouverte à la place de vos modifications. Apparaît après la première modification et ne change rien. |
| Pourcentage de zoom | Ouvre un menu avec 50 % à 400 %, **Ajuster** et **Grille de pixels**, qui trace des lignes entre les pixels à partir de 800 %. |
| Vue d’ensemble | Quand vous zoomez, affiche l’image entière avec un cadre autour de la partie visible. Glissez le cadre ou utilisez les touches fléchées pour déplacer la vue. |
| Plein écran | Masque les réglages pour donner toute la fenêtre au canevas. Appuyez de nouveau sur le bouton ou sur Échap pour les réafficher. |
| Autres outils | Sur les écrans étroits, regroupe les outils qui ne tiennent pas dans la barre. |

L’aperçu conserve les bords nets des pixels au lieu de les lisser. Zoomez pour repérer les pixels isolés et les détails étroits.

## Recadrer, redimensionner ou changer la taille d’impression ?

![Le recadrage retire une partie de l’image, le redimensionnement réduit la résolution et la taille du pixel modifie l’échelle physique de chaque pixel.](30_crop_resize_scale.svg)

_Les dimensions schématiques illustrent la relation, pas une taille d’impression recommandée._

### Recadrer

Cliquez sur **Recadrer**, choisissez une forme (**Libre**, **1:1**, **4:3**, **16:9** ou **3:4**), puis faites glisser la sélection ou ses poignées de coin et de bord. La taille affichée près de la sélection est celle que vous obtiendrez. Saisissez-y une largeur ou une hauteur pour une taille exacte en pixels, et déplacez la sélection d’un pixel avec les touches fléchées, ou de dix avec **Maj**. Choisissez ensuite **Appliquer le recadrage**. **Annuler** ou **Échap** laisse l’image inchangée. Le recadrage conserve le rectangle sélectionné à la résolution des pixels de l’image. **Rogner** apparaît lorsque l’image a des bords transparents. Ce bouton ajuste la sélection aux pixels visibles.

Retirez les marges inutiles avant la réduction des couleurs pour qu’elles ne concurrencent pas le sujet dans la palette. Le recadrage est rectangulaire ; utilisez la transparence pour un arrière-plan irrégulier.

**Pivoter ou retourner**, à côté de **Recadrer**, tourne l’image d’un quart de tour à gauche ou à droite, ou la retourne en miroir. Aucun pixel n’est mélangé, et chaque rotation est une étape d’annulation. Le menu reste ouvert : cliquez deux fois pour un demi-tour.

### Redimensionner l’image

L’**Échelle** va de **1 % à 100 %** et commence à **100 %**, ce qui ne change rien. Les boutons à côté passent directement à **25 %**, **50 %** ou **75 %**. Vous pouvez aussi saisir une **Largeur** ou une **Hauteur** en pixels ; l’autre côté suit. Les lignes au-dessus d’**Appliquer** montrent la taille avant et après, et la taille de l’impression avec la **Taille des pixels** actuelle. Cliquez sur **Appliquer** pour réduire l’image. La flèche de réinitialisation revient à 100 % ; elle ne restaure pas l’image.

**Buse** choisit la taille où un pixel est aussi large qu’une ligne imprimée, la **Largeur de ligne** des [réglages d’impression 3D](3d-mode#effective-line-width). La buse ne peut pas imprimer de pixels plus fins : on perd peu de détails visibles et le modèle s’allège. L’impression rétrécit avec les pixels : après **Appliquer**, réglez **Taille des pixels** en 3D sur la valeur indiquée pour conserver ses dimensions.

Choisissez comment les pixels sont combinés. **Lisse**, l’option par défaut, mélange les pixels voisins. Il convient aux photos, mais peut introduire des couleurs mélangées sur les bords et de la transparence partielle : redimensionnez donc avant la quantification, ou réduisez de nouveau les couleurs après. **Net** donne à chaque nouveau pixel la couleur exacte la plus fréquente dans la zone qu’il couvre, et n’ajoute donc jamais de couleur. Utilisez-le sur des images dont les couleurs sont déjà réduites ; les photos ressortent plus crénelées. Kromacut mémorise ce choix sur cet appareil, et les deux méthodes fonctionnent de la même façon dans tous les navigateurs. Des applications répétées redimensionnent l’image déjà réduite : deux applications à 50 % laissent 25 % de la largeur et de la hauteur initiales. Utilisez Annuler pour restaurer les détails plutôt que de tenter de les agrandir ici.

### Dimensions physiques en 3D

La **Taille des pixels** est exprimée en millimètres par pixel de l’image, pas en résolution. Une image entièrement opaque de 1 000 pixels de large à 0,1 mm/pixel mesure 100 mm. Réduite à 500 pixels au même réglage, elle mesure 50 mm. Passer à 0,2 mm/pixel rétablit les 100 mm, mais pas les détails supprimés. Les marges extérieures entièrement transparentes sont exclues de l’emprise du modèle.

Réduire les dimensions en pixels allège les calculs et la géométrie. Modifier seulement la taille du pixel ne supprime aucun pixel. Consultez [Mode 3D](3d-mode) pour les commandes d’échelle physique.

## Retoucher les pixels

**Pinceau**, **Gomme**, **Remplissage**, **Texte** et **Prélever une couleur dans l’image** utilisent des pixels à bords nets, sans anticrénelage. Une couleur personnalisée peut toujours ajouter une couleur à la palette ; les bords nets évitent les mélanges indésirables sur les contours.

![Le pinceau ajoute des pixels de couleur exacte, la gomme rend les pixels transparents, le remplissage modifie une zone connectée et le texte devient des pixels aux bords nets.](31_pixel_tools.svg)

| Outil ou champ | Fonctionnement | Effet sur l’impression |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Pinceau | Faites glisser pour peindre des pixels opaques. Le diamètre va de 1 à 64 pixels de l’image, avec 4 par défaut. Saisissez la taille, ou appuyez sur **[** et **]** pour la modifier. Maintenez **Maj** et cliquez pour tracer une ligne droite depuis la fin du dernier trait, avec la Gomme aussi. | Répare les contours, relie des zones ou épaissit les détails. Le curseur montre son emprise. |
| Gomme | Utilise le même réglage de taille, mais écrit des pixels entièrement transparents. | Retire de la matière de la forme et peut créer des trous ou séparer des morceaux. |
| Remplissage | Remplace la zone cliquée correspondant exactement à ses valeurs RVB et alpha. **Couleurs proches** prend aussi les couleurs voisines : 0 seulement la couleur exacte, 50 la plage la plus large. Les connexions se font par les bords, pas les diagonales. | Recolore une seule zone connectée, pas toutes les occurrences de la couleur. Augmentez **Couleurs proches** pour les photos et les dégradés. |
| Prélever une couleur dans l’image | Prélève un pixel source non transparent et active le pinceau. | Réutilise une couleur de l’image sous-jacente, pas l’effet d’un réglage non appliqué. |
| Mesurer | Faites glisser sur l’image pour lire une distance en millimètres selon la **Taille des pixels** actuelle, et en pixels. Maintenez Maj pour une ligne droite ou diagonale. | Aucun ; l’outil ne fait que mesurer. |
| Couleur de l’outil | Choisissez dans Couleurs de l’image, utilisez la pipette ou saisissez un code hexadécimal à six chiffres. Fermer la fenêtre valide le choix. Les couleurs les plus utilisées de l’image sont juste à côté, pour un choix rapide. | Définit la couleur opaque du pinceau, du remplissage ou du texte. |
| Taille du texte | Taille de police de 6 à 128 pixels de l’image, avec 24 par défaut. | Un texte plus grand laisse des détails plus grands à échelle physique constante ; la valeur n’est pas en millimètres. |
| Police | Sans, Serif, Mono ou Oxanium, avec ou sans gras. Sans est la police standard de votre appareil. | Les traits gras s’impriment mieux. Le texte placé est fait de pixels : après une annulation ou dans un projet enregistré, il garde son aspect sur tout appareil. |

Chaque sélecteur de couleur affiche aussi, sous **Récentes**, les huit dernières couleurs que vous avez utilisées.

### Placer du texte

Sélectionnez Texte, cliquez sur l’image et saisissez votre texte. Entrée ajoute une ligne. Faites glisser la poignée au-dessus du cadre pour le déplacer, ou celle du bord droit pour régler le retour à la ligne. La taille et la couleur mettent à jour le brouillon.

Cliquez sur la coche ou appuyez sur **Ctrl+Entrée** (**Commande+Entrée** sur macOS) pour appliquer. Cliquer ailleurs sur l’image, changer d’outil ou ouvrir **Modèle 3D** valide également le texte. X ou **Échap** supprime un brouillon ouvert ; un second Échap quitte l’outil. Le texte appliqué devient des pixels, pas un objet texte modifiable.

Chaque trait modifié, remplissage ou placement de texte constitue une étape de l’historique. Un trait d’un pixel à 0,1 mm/pixel ne mesure que 0,1 mm de large, même s’il paraît grand à fort zoom. Examinez les lettres fines dans le logiciel de découpe.

## Marquer la zone importante

Choisissez le bouton marqueur, après les outils de recadrage et de bordure, ou appuyez sur **M**, puis faites glisser sur ce qui doit être le plus fidèle, comme un visage ou un texte. La [peinture automatique](auto-paint#important-area) soigne alors davantage les couleurs de cette zone. **Effacer** retire des marques et **Supprimer** les retire toutes. La taille va de 1 à 256 pixels d’image, 32 par défaut.

Les marques sont posées sur l’image et ne changent jamais ses pixels. Elles ne sont visibles que lorsque l’outil est ouvert. Chaque marque est une étape annulable. Les marques suivent le recadrage, les bordures, le redimensionnement, la rotation et le retournement, et sont enregistrées dans le projet.

## Ajouter une bordure

**Bordure**, à côté de **Recadrer** dans la barre d’outils de l’aperçu, trace une bordure d’une seule couleur le long du bord de la forme : partout où un pixel coloré touche un pixel entièrement transparent. Elle suit les contours irréguliers et les contours des trous. Tout ce qui est hors de l’image compte comme transparent : une image sans transparence reçoit donc un cadre.

Tant que l’outil Bordure est ouvert, l’image affiche un aperçu du résultat et rien ne change encore. **Appliquer** applique la bordure en une seule étape d’annulation et ferme l’outil ; **Annuler** ou **Échap** le ferme sans modification. Bordure, Recadrer et les outils de retouche s’utilisent un à la fois.

| Réglage | Fonctionnement | Effet sur l’impression |
| --- | --- | --- |
| Largeur | 1 à 64 pixels d’image, 4 par défaut. | À 0,1 mm/pixel, la bordure par défaut mesure 0,4 mm, environ une ligne d’extrusion. Vérifiez les bordures plus fines dans le slicer. |
| Couleur | Commence par la plus foncée des couleurs les plus utilisées de l’image. Choisissez une pastille, prélevez une couleur dans l’image avec la pipette ou utilisez **Autre couleur**. | Une couleur de l’image n’ajoute aucune couleur à la palette. Une couleur absente de l’image affiche une note, car elle en ajoute une. |
| Position | **Extérieur** s’étend dans la zone transparente, **Intérieur** recouvre les pixels de bord de la forme et **Centré** partage la largeur, le pixel en trop allant à l’extérieur si la largeur est impaire. | Extérieur agrandit la forme. Intérieur garde sa taille mais recouvre les détails du bord. |
| Coins | **Arrondis** arrondit tous les coins de la bordure, à l’intérieur et à l’extérieur, comme un cadre arrondi : le bord intérieur suit un rayon égal à la largeur et le bord extérieur l’entoure. Avec **Intérieur**, le contour propre de la forme garde ses coins. Les parties trop fines pour cet arrondi, comme les traits fins, les ponts courts, les petits trous et les pointes aiguës, gardent leur forme. **Carrés** garde des coins nets. | Arrondis recouvre de la couleur de la bordure les pixels de l’image aux coins et sur les petites bosses, même avec **Extérieur**. |
| Border aussi les trous | Activé par défaut. Désactivez-le pour laisser les contours des trous intacts. | Un trou est une zone transparente qui n’atteint pas le bord de l’image. |

Quand une bordure en position Extérieur ou Centré atteint le bord de l’image, le canevas s’agrandit de ce côté, juste autant que nécessaire. Le panneau affiche la nouvelle taille avant l’application. La largeur, la position, les coins et le réglage des trous sont mémorisés sur cet appareil. La couleur n’est pas conservée d’une session à l’autre ; elle commence par la plus foncée des couleurs les plus utilisées de l’image.

Bordure travaille sur l’image sous-jacente, pas sur les réglages non appliqués, et compte les pixels partiellement transparents comme faisant partie de la forme. Appliquez d’abord les réglages s’ils doivent affecter les pixels sous la bordure.
## Arrondir les bords

**Arrondir les bords**, dans la barre d'outils de l'aperçu après **Bordure**, arrondit les coins et les marches le long du bord de la forme : partout où un pixel coloré touche un pixel entièrement transparent. Tout ce qui est hors de l'image compte comme transparent : une image sans transparence voit donc ses quatre coins arrondis, et une forme qui touche le bord de l'image s'arrondit là où elle le rencontre. Le canevas ne s'agrandit jamais.

Tant qu'Arrondir les bords est ouvert, l'image affiche un aperçu du résultat et rien ne change encore. **Appliquer** l'applique en une seule étape d'annulation et ferme l'outil ; **Annuler** ou **Échap** le ferme sans modification. Arrondir les bords, Bordure, Recadrer et les outils de retouche s'utilisent un à la fois.

| Réglage | Fonctionnement | Effet sur l'impression |
| --- | --- | --- |
| Rayon des coins | De 1 à 64 pixels d'image, 4 par défaut. | À 0,1 mm/pixel, un rayon de 4 pixels fait 0,4 mm. |
| Remplir les coins intérieurs | Activé par défaut : les coins intérieurs sont remplis pendant que les coins extérieurs sont rognés. Un pixel rempli reprend la couleur la plus proche de la forme. | Désactivez-le pour seulement retirer des pixels. |
| Arrondir aussi les trous | Activé par défaut. Désactivez-le pour laisser intacts les contours des trous ; un trou juste au niveau d'un coin rogné peut tout de même s'ouvrir. | Un trou est une zone transparente qui n'atteint pas le bord de l'image. |
| Protéger les parties fines | Activé par défaut. Les lignes, points et interstices plus fins que deux fois le rayon gardent leur largeur, et leurs extrémités s'arrondissent à leur mesure. Les angles droits et plus ouverts s'arrondissent entièrement ; les pointes aiguës comptent comme des parties fines et gardent leur pointe. Un trou proche d'un coin garde sa paroi, ce coin s'arrondit donc moins. | Désactivé, le rayon efface les parties fines et ferme les interstices étroits. |

Les pixels retirés deviennent entièrement transparents et les pixels remplis reprennent un pixel voisin de la forme : aucune couleur mélangée n'apparaît. Le rayon et les interrupteurs sont mémorisés sur cet appareil. Arrondir les bords agit sur l'image sous-jacente, pas sur les ajustements non appliqués, et compte les pixels partiellement transparents dans la forme.

## Retirer un arrière-plan

Il n’existe pas de sélection automatique du sujet ni de suppression d’arrière-plan par IA. Pour un fond uni, cliquez sur son échantillon dans Couleurs de l’image, choisissez **Recolorer…**, rendez-le entièrement transparent et appliquez. Cela supprime toutes les correspondances exactes, y compris dans le sujet. Utilisez la gomme pour une suppression locale et le damier pour examiner le contour.

**Fusionner avec…** déplace les pixels vers une autre couleur au lieu de les rendre transparents, sauf si vous fusionnez avec des pixels transparents déjà présents dans l’image. Consultez [Couleurs de l’image](reducing-colors#image-colors).

## Annuler, télécharger et vider

**Annuler** et **Rétablir** parcourent les modifications validées de l’image : recadrage, redimensionnement, application des réglages, quantification, détramage, modifications d’échantillons et retouches. Ils ne conservent pas l’historique de chaque réglage ou mouvement de curseur. Une nouvelle modification efface la branche de rétablissement, et une nouvelle image démarre un historique vierge. Kromacut garde aussi sur cet appareil une copie de récupération de l’image de travail et de jusqu’à ses 30 dernières étapes d’annulation et de rétablissement, qui reviennent après un plantage ou un rechargement. Les très grandes images gardent moins d’étapes, et les fenêtres privées ne gardent que l’image actuelle. Cette copie n’est pas une sauvegarde et disparaît si les données de l’application ou du navigateur sont effacées ; téléchargez l’image si vous voulez la conserver. Le bouton **Historique** de la barre d’outils 2D liste chaque étape par son nom ; choisissez-en une pour y revenir ou y avancer.

**Télécharger l’image** enregistre l’image de travail sous-jacente en PNG à sa résolution en pixels. Le zoom, le damier, les poignées de recadrage et les brouillons de texte sont exclus. Validez le texte et **Appliquez les réglages** d’abord pour les inclure. Sur ordinateur, une boîte d’enregistrement s’ouvre ; dans le navigateur, l’emplacement dépend des paramètres de téléchargement. **Copier l’image**, dans le même menu, place la même image dans le presse-papiers pour la coller dans une autre application.

**Retirer l’image** vide l’espace de travail, pas les réglages, et affiche de nouveau la zone de dépôt. Un message propose alors **Annuler**, qui rétablit l’image avec ses étapes d’annulation. Dès que vous fermez ce message ou chargez une autre image, l’image retirée est perdue. Téléchargez d’abord une copie si vous souhaitez la conserver. Retirer l’image supprime aussi la copie de récupération : elle ne réapparaît pas à la prochaine ouverture de Kromacut.

## Enregistrer et ouvrir des projets

Le nom du projet se trouve en haut de la fenêtre ou, sur téléphone, au-dessus des commandes. Cliquez dessus pour enregistrer, ouvrir ou renommer le projet. Un point bleu signale des modifications de l’image qui ne sont encore dans aucun fichier de projet. **Enregistrer le projet** regroupe l’image, les réglages, la quantification, les palettes cochées, les paramètres d’impression et les filaments de travail dans un fichier `.kproj`. Confirmez **Ouvrir un projet** pour remplacer la session. Une palette personnalisée manquante est copiée dans la bibliothèque. Les paramètres d’impression par défaut sont conservés. Les résultats que vous conservez pour les [comparer](auto-paint#compare-results) sont aussi enregistrés ; les versions antérieures de Kromacut ouvrent le projet sans eux.

**Nouveau projet**, dans le même menu, repart de zéro sans image ni étapes d’annulation ; vos filaments et vos paramètres d’impression sont conservés. Le point bleu signale aussi les réglages, filaments, paramètres d’impression et résultats conservés modifiés. Kromacut vous interroge sur les modifications non enregistrées avant de démarrer un nouveau projet.

Choisissez un **Dossier des projets** dans les **Paramètres** pour que **Enregistrer le projet** y place chaque projet, un fichier chacun. Un nouveau projet prend son nom de projet comme nom de fichier, avec un numéro si le nom est pris. Renommer un projet renomme son fichier à l’enregistrement suivant. Si un autre programme a modifié le fichier, Kromacut demande s’il faut le remplacer ou enregistrer une copie. **Enregistrer sous…** enregistre toujours où vous voulez. Cela fonctionne dans l’application de bureau et dans Chrome, Edge et les autres navigateurs Chromium, qui peuvent redemander l’accès au dossier. Firefox et Safari téléchargent le fichier. Changer ou oublier le dossier ne déplace ni ne supprime aucun projet.

**Projets**, dans le même menu ou sur l’écran de départ, montre tous les projets du dossier des projets avec leur aperçu, leur nom et leur dernière modification. Cliquez sur un projet pour l’ouvrir ; Kromacut demande d’abord que faire des modifications non enregistrées. Vous pouvez rechercher, trier par date ou par nom, et utiliser le menu **⋯** d’une carte pour renommer, dupliquer ou supprimer un projet. L’application de bureau affiche aussi les fichiers dans leur dossier et place les projets supprimés dans la corbeille. Dans un navigateur, ils sont supprimés définitivement. Sans dossier des projets, la page montre des copies des derniers projets enregistrés. Le navigateur peut les effacer, par exemple Safari après sept jours sans visite : conservez donc les fichiers téléchargés.

Les projets conservent aussi l’historique d’annulation 2D : jusqu’aux 30 dernières étapes d’annulation et 30 de rétablissement. La plupart des modifications sont enregistrées sous forme de l’opération et de ses réglages plutôt que d’une copie de l’image, et alourdissent donc peu le fichier. La plus ancienne étape conservée est enregistrée comme image, et les retouches n’enregistrent que les pixels modifiés. Après l’ouverture, **Annuler** et **Rétablir** reconstruisent chaque étape en répétant sa modification. La première annulation après l’ouverture rejoue toutes les étapes précédentes, ce qui peut prendre du temps sur les grandes images ; les suivantes sont immédiates.

Chaque étape enregistrée porte une somme de contrôle. Si une étape reconstruite ne lui correspond pas, par exemple parce qu’une autre version de Kromacut a modifié une opération, l’étape est conservée et un avis indique la version qui a enregistré le projet ; ouvrez-le dans cette version pour retrouver les étapes à l’identique. Les étapes que cette version ne sait pas lire, ou qui ne peuvent pas être reconstruites, sont omises, avec un avis. Les projets sans historique d’annulation s’ouvrent avec un historique vierge, et les versions antérieures de Kromacut ouvrent les projets plus récents sans le leur. Reconstruisez le modèle 3D après l’ouverture. Les modifications de tranches par couleur et les modèles générés ne sont pas enregistrés. L’image est limitée à 16 mégapixels et le fichier à 128 Mio. Les étapes d’annulation de plus de 16 mégapixels, comme une grande photo avant son redimensionnement, ne sont pas enregistrées, et si les étapes ne tiennent pas, les plus éloignées sont omises. Tant qu’un projet est ouvert, ses paramètres d’impression et ses filaments de travail ne remplacent pas vos valeurs par défaut enregistrées. Lorsque vous chargez une autre image ou supprimez l’image, les réglages en cours redeviennent vos valeurs par défaut.

Suite : [Réglages d’image](image-adjustments).
