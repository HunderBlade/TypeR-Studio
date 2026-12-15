# TypeR Studio sur téléphone et tablette | Audit du 15 décembre 2026

Le parcours à optimiser tient en quatre gestes fréquents. Lire la prochaine réplique, la poser, ajuster ses lignes et la centrer. La fin du chapitre doit donner autant de confiance que le lettrage lui-même. On doit savoir quelles pages sont enregistrées et lesquelles seront livrées.

## Périmètre et méthode

Interface française du code local, avec les modifications en cours dans le répertoire de travail. Mesures dans Chrome sans écran, via le banc d’essai du dépôt (`scripts/whats-new-demos/harness.js`), entrée tactile activée, document de 1 000 × 1 500 px et calque « Bonjour ! » sélectionné avec Déplacement. Les mesures concernent la vue web commune. Les barres système d’iPhone, le clavier natif, les marges physiques, le stylet et les services de stockage restent à vérifier sur appareil. Aucun test utilisateur ni chronométrage sur matériel réel. Les priorités sont des recommandations fondées sur la fréquence supposée des gestes et la gravité des erreurs.

À conserver dans tous les cas, le collage directement dans la bulle, la navigation par balayage de la réplique, l’annulation à deux doigts et le rétablissement à trois, le recentrage de la zone de travail à l’ouverture du clavier et la possibilité d’importer un script Word. Ces raccourcis ont déjà leur place dans le code.

## 1. Sécuriser la livraison du chapitre

### Distinguer une page, les documents ouverts et le chapitre

**Constat dans le code.** Le changement de page peut enregistrer et fermer le PSD précédent. La feuille Exporter ne présente ses actions multiples que si plusieurs documents restent ouverts. Ses raccourcis PNG, JPEG et WebP parcourent les documents ouverts, y compris les documents indépendants. L’enregistrement par lot sait aussi prendre les pages fermées du chapitre. Les deux fonctions peuvent donc traiter des ensembles différents sous le même titre.

**Décision proposée.** Séparer « Enregistrer le PSD » de « Exporter des images ». Dans Exporter, présenter « Cette page », « Chapitre · 24 pages » et, si utile, « Documents ouverts · 3 ». Montrer le nombre, le dossier et les fichiers qui seraient remplacés avant de démarrer. Conserver le dernier format. Proposer le chapitre dès qu’il existe et exclure les documents indépendants de ce choix.

**Test de réception.** Ouvrir un chapitre de 24 PSD et une couverture indépendante. Passer de la page 1 à la 3, exporter le chapitre et vérifier les 24 noms, sans couverture. Réessayer après fermeture de la couverture, avec un seul PSD ouvert. Vérifier qu’une modification encore en mémoire est incluse.

Repères dans [touch.js](../web/touch.js#L1078) et [app.js](../web/app.js#L17962) pour la fermeture, [exportAllPages](../web/app.js#L18350) et [openForBatch](../web/app.js#L18804) pour les deux périmètres.

### Confirmer uniquement les écritures terminées

**Risque établi par lecture.** Quand le partage système est indisponible ou refusé hors annulation, l’export multiple déclenche des téléchargements. L’app les intercepte et ouvre ses sélecteurs en série. Le code appelant peut annoncer la réussite avant la fin. Les erreurs de cette file sont consignées en console. L’export unitaire par sélecteur direct attend déjà l’écriture.

**Décision proposée.** Choisir le dossier une fois pour un lot, traiter les pages successivement, afficher « 8 sur 24 » avec Annuler. Distinguer le partage de l’enregistrement sur disque. À la fin, afficher les fichiers manquants et proposer de réessayer uniquement ceux-là. Une annulation arrête les demandes suivantes.

**Test de réception.** Désactiver le partage dans un environnement de test, annuler au deuxième fichier puis simuler un refus d’écriture. Aucune confirmation globale de réussite dans ces deux cas.

Repères dans [shareOrDownload](../web/app.js#L17691) et [saveBlob](../web/mobile.js#L238).

### Préserver l’original et rendre les brouillons visibles

**Risque à reproduire sur appareil.** Les deux implémentations natives préparent un fichier temporaire, mais peuvent continuer si la copie de sécurité échoue. Elles vident ensuite la destination avant de la remplir. Si la restauration échoue aussi, le nettoyage supprime la copie de secours. Aucun cas de perte constaté pendant cet audit.

**Décision proposée.** Pour un original existant, exiger une copie récupérable avant toute écriture destructive, utiliser le remplacement atomique lorsque possible, conserver une copie si la restauration échoue et proposer « Enregistrer une copie ». Prévoir une récupération après arrêt brutal. Distinguer « Modifié », « Enregistrement… », « Enregistré » et « À reprendre » dans Pages. Sur une image PNG ou JPEG modifiée, proposer une seule fois un dossier pour les PSD du chapitre. Au retour dans l’app, indiquer si la dernière page est encore un brouillon.

**Test de réception.** Essayer un PSD, un PNG et une dernière page modifiée sans navigation. Simuler l’espace insuffisant, la déconnexion du fournisseur et l’interruption pendant la copie sur des fichiers jetables. Comparer les empreintes des originaux et des copies récupérées.

Repères dans [iOS](../mobile/ios/App/App/TypeRFilesPlugin.swift#L286), [Android](../mobile/android/app/src/main/java/fr/scanr/typerstudio/TypeRFilesPlugin.java#L371) et [la grille de pages](../web/touch.js#L1026).

## 2. Accélérer chaque bulle

### Rendre les réglages fréquents accessibles sans défilement

**Mesures.** La rangée de commandes fait 1 213 px CSS dans les sept essais. La largeur utile exclut le bouton de fin de sélection. Les commandes indiquées sont celles entièrement visibles au départ.

| Écran en px CSS | Largeur utile | Commandes visibles |
|---|---:|---|
| 360 × 800 | 314 | Modifier, Rotation |
| 390 × 844 | 344 | Modifier, Rotation, taille |
| 430 × 932 | 384 | Modifier, Rotation, taille |
| 844 × 390 | 395 | Modifier, Rotation, taille |
| 768 × 1 024 | 353 | Modifier, Rotation, taille |
| 1 024 × 768 avec panneau latéral | 262 | Modifier, Rotation |
| 1 366 × 1 024 avec panneau latéral | 486 | Modifier, Rotation, taille, Lignes |

**Décision proposée.** Garder la taille, Lignes et le centrage à portée directe. Réserver un bouton « … » aux autres actions, dont Rotation, Perspective et Supprimer. Conserver Modifier en touchant de nouveau le texte sélectionné et dans le menu. Sur les écrans étroits, utiliser des icônes avec noms accessibles et une valeur de taille éditable. Garder l’appui prolongé sur les pas de taille. Sur tablette avec Script ouvert, laisser la liste afficher la réplique et récupérer l’espace de la carte qui la duplique.

**Test de réception.** Sur chacune des sept tailles, régler la taille, changer les retours à la ligne et centrer sans balayage horizontal. Vérifier le français et une langue aux libellés longs. Comparer ensuite sur dix bulles le temps, les erreurs et les ouvertures de menus avec la version actuelle.

Repères dans [textActions](../web/touch.js#L808) et [les styles de la barre](../web/touch.css#L117).

### Dire ce que fera le prochain toucher

**Reproduit à 390 × 844.** Avec la baguette et un script vide, l’app demande simultanément de toucher une bulle pour coller la ligne et d’ajouter un script. La carte vide occupe 60 px et l’aide 50 px. Le changement de mode utilise notamment la couleur de l’icône et un message temporaire.

**Décision proposée.** Sans script, une seule invitation « Ajouter un script » avec accès à Coller, Importer et Écrire. Laisser replier cette invitation pour la retouche. Avec script, afficher dans la carte « Coller au toucher » ou « Sélectionner », le numéro de ligne et le style. Actualiser le texte d’aide à chaque changement de mode. Pour une réplique tronquée, permettre de la déplier et de la corriger sans déplacer le curseur du script.

**Test de réception.** Vérifier les états vide, sélection, collage et fin du script. Demander à une personne de prédire l’effet d’un toucher avant de poser le doigt. Vérifier qu’une correction de la ligne suivante ne change ni la page ni la ligne en cours.

Repères dans [la carte](../web/touch.js#L703), [l’aide](../web/touch.js#L858) et [le collage](../web/touch.js#L1434).

## 3. Se repérer et reprendre le travail

| Priorité | Observation | Changement proposé | Critère de réussite |
|---|---|---|---|
| Haute | Une page fermée affiche son numéro à la place de l’aperçu. Le point de modification dépend du document ouvert. | Garder une petite vignette après fermeture, afficher les erreurs et proposer « Aller à la page ». | Retrouver une planche déjà vue sans rouvrir les précédentes. |
| Haute | La restauration appelle successivement getFile pour chaque entrée. Sur mobile, en l’absence de cache, cela lit le fichier entier. Un accès perdu peut retirer une page de la liste. | Restaurer d’abord le nom, l’ordre et la page active. Charger le contenu à la demande. Garder les emplacements indisponibles avec « Relier ». | Sur 50 PSD, pouvoir reprendre la page 17 sans attendre la lecture des 49 autres. Une page 4 absente ne décale aucun repère. |
| Haute | Le script tactile liste les répliques et les titres de pages. Le crayon est réservé à la ligne courante. | Ajouter recherche, saut par page et retour à la ligne active. Séparer la consultation de la sélection pour le collage. | Corriger une réplique de la page 20 puis reprendre exactement à la page 8. |
| Moyenne | À 390 px, Plus contient 174 lignes de commandes dans ses groupes, dont plusieurs repliés. Le contenu initial mesure 2 107 px pour 698 px visibles. | Ajouter une recherche par nom et synonymes, puis les actions récentes et épinglées. Conserver les groupes familiers. | Trouver Polices, Enregistrer par lot et Historique sans explorer plusieurs groupes. |
| Moyenne | Après détection du stylet, le doigt déplace la page pour les outils de dessin pendant la session. | Afficher un réglage « Dessiner au doigt » dans les options du pinceau. Préserver la protection contre les contacts involontaires. | Après avoir rangé le stylet, reprendre le dessin au doigt sans relancer l’app. |
| Moyenne | La fermeture d’une vignette mesure 32 × 32 px, celle d’un panneau 40 × 36 px et certaines actions 34 px de haut. | Viser 44 à 48 px de zone active sans chevauchement. Vérifier le focus, les noms et les états avec VoiceOver et TalkBack. | Fermer une vignette sans l’ouvrir et distinguer le mode de collage sans se fier à la couleur. |

Repères dans [Pages](../web/touch.js#L1026), [la restauration](../web/app.js#L17073), [la lecture native](../web/mobile.js#L97), [le script](../web/touch.js#L569), [Plus](../web/touch.js#L1139), [le stylet](../web/app.js#L10701) et [les dimensions tactiles](../web/touch.css#L221).

## Ordre de livraison proposé

1. **Fiabilité des fichiers.** Sécuriser le remplacement, les confirmations et le choix des pages. Tester les interruptions sur des copies locales et dans iCloud Drive ou Google Drive.
2. **Lettrage.** Modifier la barre et les indications de collage ensemble. Comparer sur le même chapitre avec un débutant et un utilisateur habitué, en alternant l’ordre des versions. Mesurer aussi les retours arrière après une mauvaise ligne.
3. **Chapitres longs.** Introduire la reprise progressive, les vignettes et la recherche. Mesurer le temps avant la première interaction, la mémoire et le nombre de lectures de fichiers à froid.
4. **Confort et accessibilité.** Vérifier sur petit téléphone Android, iPhone avec barres natives, iPad en fenêtre réduite et tablette avec stylet. Tester rotation, clavier logiciel, clavier externe et retour après mise en arrière-plan. Inclure les lecteurs d’écran dès la conception des nouveaux contrôles.
