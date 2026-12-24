---
title: Présentation
slug: overview
order: 10
description: Le rôle de Kromacut et l’articulation des principaux parcours de création.
---

# Présentation

Kromacut transforme une image plane en une impression 3D composée de couches de couleurs empilées. Le principe est simple : les couleurs de l’image deviennent des couches physiques, dont l’ordre et la hauteur constituent le plan d’impression.

Utilisez Kromacut pour réaliser une impression de type HueForge, un relief coloré de type lithophanie ou une pièce décorative en couches dont les changements de filament composent l’image finale.

## Parcours principal

La plupart des projets suivent le même chemin :

1. ![Photo du mont Fuji au-dessus d’un lac](workflow-load.webp) [Charger une image](loading-images)
2. ![La photo réduite à huit couleurs unies](workflow-reduce.webp) [Réduire les couleurs](reducing-colors)
3. ![Arbres avec des pixels isolés à gauche et des zones lisses à droite](workflow-clean.webp) [Nettoyer](dedithering-cleanup)
4. ![Le modèle 3D jusqu’à la couche 9 sur 14 sur le plateau d’impression](workflow-preview.webp) [Aperçu en 3D](3d-mode)
5. ![Impression terminée du mont Fuji en noir, gris et blanc](workflow-export.webp) [Exporter](generating-exporting-output)

## Deux façons de peindre

Kromacut propose deux méthodes d’impression en mode 3D.

| Méthode | À utiliser lorsque | Ce que vous contrôlez |
| ---------- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| Manuel | Vous souhaitez contrôler directement chaque couleur de l’image. | Ordre des couleurs, épaisseurs par couleur, paramètres d’impression et changements de filament. |
| Peinture automatique | Vous souhaitez que Kromacut prépare l’empilement physique des filaments. | Couleurs des filaments, distances de masquage, hauteur maximale, couche de base, filament caché et options d’optimisation. |

Le mode Manuel part des couleurs affichées dans le panneau **Couleurs de l’image**. La peinture automatique part de vos filaments réels et de leurs **distances de masquage (HD)**, puis génère des couches imprimables pour l’image.

## Ce que l’application affiche

Utilisez la 2D pour préparer l’illustration et la 3D pour prévoir les couches physiques. Les guides ci-dessous suivent cette distinction.

## Guides illustrés

Commencez par la tâche que vous souhaitez accomplir. Chaque guide explique les commandes, leurs interactions et leurs conséquences sur l’impression physique. Les schémas sont des exemples de principe, pas des prédictions de couleurs étalonnées. Cliquez sur une illustration ou activez-la au clavier pour l’ouvrir en taille réelle.

| Tâche | Guide |
| ------------------------------------------------------------------ | -------------------------------------------------------------- |
| Définir les dimensions, les hauteurs de couche et l’ordre manuel des couleurs | [Mode 3D](3d-mode) |
| Choisir les filaments, optimiser les mélanges et examiner les détails imprimables | [Peinture automatique](auto-paint) |
| Créer une plaque plane multimatériau, face vers le haut ou vers le bas | [Peinture à plat](flat-paint) |
| Imprimer avec plusieurs têtes et suivre un planning des têtes | [Impression multi-têtes](multi-head-printing) |
| Mesurer la HD, comparer des épreuves de palette ou photographier une matrice d’empilements | [Méthodes d’étalonnage](calibration-workflows) |
| Préparer la silhouette et retoucher les pixels | [Chargement des images](loading-images) |
| Régler les tons et les couleurs, puis appliquer le résultat | [Réglages d’image](image-adjustments) |
| Réduire les couleurs et gérer les palettes | [Réduction des couleurs](reducing-colors) |
| Retirer les points isolés sans confondre nettoyage 2D et tramage de hauteur | [Détramage et nettoyage](dedithering-cleanup) |
| Vérifier l’empilement terminé et le transférer vers un logiciel de découpe | [Génération et export](generating-exporting-output) |

## Organisation de l’espace de travail

L’espace de travail comprend trois zones principales :

- L’en-tête contient le logo Kromacut, le nom du projet avec son menu et les boutons **Guides** et **Paramètres**. Les paramètres regroupent le thème, la langue, les liens vers la communauté, le choix du logiciel de découpe et les options expérimentales. Consultez [Commandes de l’en-tête](settings-and-controls#header-controls).
- Le panneau de gauche contient les commandes du mode actif. Les icônes en haut mènent à chaque carte.
    - En **2D**, il présente les réglages, le redimensionnement, le détramage, la quantification avec les palettes personnalisées, les couleurs de l’image, les seuils de couleur et l’aperçu selon la taille de buse.
    - En **3D**, il présente les paramètres d’impression, les commandes manuelles, celles de peinture automatique et les instructions d’impression.
- L’aperçu principal affiche le canevas de l’image 2D ou le modèle 3D.

> Conseil : les paramètres 3D ne régénèrent pas automatiquement le modèle. Après avoir modifié les paramètres d’impression, les épaisseurs manuelles ou les options de peinture automatique, cliquez sur **Générer le modèle 3D**.

## Un bon premier projet

Commencez par une image contrastée dont le sujet se détache bien et dont l’arrière-plan contient peu de détails. Réduisez-la à 4 à 16 couleurs, puis utilisez le mode Manuel si vous connaissez déjà l’ordre des couches souhaité, ou la peinture automatique si vous disposez de distances de masquage étalonnées.

---

Suite : [Démarrage rapide](quick-start).
