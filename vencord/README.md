# TypeR Studio pour Vencord

Dans Discord sur ordinateur, clique sur le logo TypeR à gauche du bouton de téléchargement de la pièce jointe. Tu peux aussi faire un clic droit sur le message puis choisir **Modifier dans TypeR Studio**. Si plusieurs pièces jointes sont compatibles, choisis celle à ouvrir. La version Discord passe directement au document, sans assistant, annonce de nouveautés ni demande automatique d’avis.

## Raccourcis

| Action | Mac | Windows et Linux |
| --- | --- | --- |
| Réduire ou revenir à l’éditeur | ⌥⇧M | Alt+Maj+M |
| Mode compact | ⌥⇧C | Alt+Maj+C |
| Ajouter la page active au brouillon | ⌘⇧Entrée | Ctrl+Maj+Entrée |
| Joindre les pages modifiées | ⌘⌥⇧Entrée | Ctrl+Alt+Maj+Entrée |
| Ouvrir dans Studio | ⌥⇧O | Alt+Maj+O |

- **Réduire** garde les onglets ouverts. Le même raccourci ou **Revenir à TypeR Studio** reprend la session. Tu peux aussi cliquer directement sur une autre pièce jointe.
- **Mode compact** masque les panneaux latéraux et flottants. Les outils, les options et les onglets restent accessibles. Désactive-le pour retrouver ta disposition. Discord mémorise ce choix indépendamment du bureau.
- **Ajouter au brouillon** joint une copie du PSD ou PSB actif à sa discussion d’origine.
- **Joindre les pages modifiées** apparaît sur les pages d’un ZIP ou d’un RAR. Le bouton joint les pages encore ouvertes qui ont changé depuis l’extraction, y compris celles déjà enregistrées sur disque. Les pages des autres pièces jointes restent à part. Vérifie le brouillon avant d’envoyer, notamment si Discord refuse une partie des fichiers. Ajouter au brouillon laisse les modifications à enregistrer.
- **Ouvrir dans Studio** enregistre une copie avec tes retouches dans le dossier TypeR Studio de tes téléchargements, puis demande à l’application de bureau de l’ouvrir. Un homonyme reçoit un numéro. Discord garde son onglet réduit. Les retouches faites ensuite sur le bureau restent dans cette copie. Si l’application est introuvable, installe-la et lance-la une fois.
- **Enregistrer sous…** écrit le PSD ou le PSB actif à l’emplacement choisi. Une fois l’écriture terminée, la version enregistrée perd son astérisque. Si tu as continué à modifier la page, elle garde son astérisque.

## Onglets

Quand une nouvelle pièce jointe s’ouvre, les anciennes pages intactes ou enregistrées se ferment. Les pages modifiées ou en cours d’enregistrement restent ouvertes. Un ZIP ou un RAR ouvre toutes ses pages ensemble. Si la pièce jointe est illisible, les onglets précédents restent disponibles.

Chaque page reste associée à sa pièce jointe, même quand deux discussions ont un fichier du même nom. Si tu rouvres une pièce jointe déjà modifiée, tu retrouves ton travail en cours. Après une récupération de session, rouvre la pièce jointe dans sa discussion pour pouvoir ajouter la page au bon brouillon.

## Styles et réglages

À chaque démarrage de l’éditeur intégré, le plugin lit la copie locale Chromium de TypeR Studio. Il reprend le profil actif avec ses styles, ses dossiers, le style sélectionné et les réglages du panneau. Si ce profil est vide ou inaccessible, le plugin cherche les styles de TypeR pour Photoshop dans le profil actif UXP ou CEP utilisé le plus récemment. Sans source disponible, les styles de Discord restent en place.

Quand ils sont disponibles dans Studio, les réglages de navigation (mode de la molette, vitesse de défilement et de zoom), les raccourcis, la disposition des panneaux, la barre d’outils, le thème, la langue et les préférences de texte et de retouche suivent aussi. Sur Mac, Discord distingue la souris du pavé tactile avec la détection de Studio web.

La lecture se fait dans un seul sens. Pour actualiser les réglages après un changement sur le bureau, ferme l’éditeur intégré puis rouvre une pièce jointe. Les styles créés séparément dans Discord restent dans Discord. Le plugin ne reprend ni les scripts, ni les documents du bureau, ni les clés d’API.

## Polices de Windows et de macOS

L’éditeur reconnaît automatiquement les polices actives de Windows et de macOS, même sans Studio installé. Leur nombre apparaît à côté des styles. Le plugin lit le catalogue dans une session Electron isolée et fournit à l’éditeur les données de chaque police à la demande. Les fichiers de polices ne sont pas joints au brouillon. Une police chargée uniquement dans Studio reste propre à cette application.

Si une police manque, vérifie qu’elle apparaît dans **Paramètres > Personnalisation > Polices** sous Windows ou qu’elle est activée dans **Livre des polices** sur Mac. Utilise **Recharger les polices** dans Studio. Si Discord n’a pas encore détecté une installation récente, quitte-le complètement et relance-le.

## Fichiers

L’éditeur chargé depuis https://typer.hayasaku.fr/web/ nécessite une connexion et reçoit les documents ouverts en mémoire. Le plugin télécharge seulement la pièce jointe sélectionnée depuis Discord. Le décodage ZIP et RAR se fait localement avec archive-wasm, sans écrire les chemins de l’archive sur disque. Les sous-dossiers sont parcourus, les homonymes numérotés et les autres fichiers ignorés. Les archives imbriquées, protégées par mot de passe ou réparties sur plusieurs volumes ne sont pas prises en charge. Les pages jointes au brouillon restent des PSD ou des PSB individuels.

Limites du plugin : 512 Mio par pièce jointe, 512 Mio de PSD décompressés, 100 documents, 20 000 entrées et deux minutes d’extraction. Discord applique ensuite ses propres limites au brouillon.

## Installer le plugin sous Windows

Avec une copie de Vencord déjà configurée sur le PC, extrais le dossier `typeRStudio.desktop` du ZIP dans `src/userplugins/` en remplaçant l’ancienne version. Vérifie que le fichier `src/userplugins/typeRStudio.desktop/index.tsx` est directement à cet emplacement. Depuis la racine de Vencord, lance `pnpm build --dev`, quitte complètement Discord depuis la zone de notification, puis relance-le. Active **TypeRStudio** dans les plugins de Vencord si nécessaire.

Ouvre un PSD depuis une pièce jointe. Le nombre de polices Windows apparaît à côté des styles. Cherche une police installée sur ce PC dans le sélecteur de texte, par exemple Segoe UI.

## Recompiler

Avec Node et une copie de Vencord dans ~/Vencord, depuis ce dossier :

```sh
npm ci
npm run build
npm test
mkdir -p ~/Vencord/src/userplugins
cp -R dist/typeRStudio.desktop ~/Vencord/src/userplugins/
cd ~/Vencord
npx -y pnpm@12.15.0 install --frozen-lockfile
npx -y pnpm@12.15.0 build --dev
npx -y pnpm@12.15.0 test:ts
```

Les tests utilisent les commandes zip et rar. Avec Chrome et les dépendances de desktop installés, lance aussi `npm run test:studio` dans le dossier vencord pour vérifier les raccourcis, le mode compact, le brouillon groupé, la molette, les onglets et la récupération dans l’éditeur réel. La version vérifiée de Vencord est a27255465f7c22389c6347a666dce4d70153e520. Relance complètement Discord après recompilation. Si une mise à jour de Discord retire Vencord, lance une première fois le client officiel mis à jour, puis exécute `npx -y pnpm@12.15.0 inject` depuis ~/Vencord et redémarre Discord. Conserve ce dossier, le client charge directement son fichier dist/patcher.js.

Pour vérifier la lecture des polices dans un profil Electron temporaire, depuis le dossier vencord avec les dépendances de desktop installées, utilise la commande de ton système.

- Windows (PowerShell) `..\desktop\node_modules\.bin\electron.cmd .\test-system-fonts.cjs`
- macOS `env -u ELECTRON_RUN_AS_NODE ../desktop/node_modules/.bin/electron test-system-fonts.cjs`
