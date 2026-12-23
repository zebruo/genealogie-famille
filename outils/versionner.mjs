/**
 * Ajoute le numéro de version (?v=…) aux scripts et feuilles de style des pages,
 * pour que les navigateurs rechargent les fichiers après chaque nouvelle version.
 *
 * Usage : npm run versionner   (après avoir changé la version dans js/config.js)
 * Outil de développement : ce dossier n'est pas à envoyer sur le serveur.
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");

const config = readFileSync(join(racine, "js", "config.js"), "utf8");
const version = (/version:\s*"([^"]+)"/.exec(config) || [])[1];
if (!version) {
  console.error("Version introuvable dans js/config.js");
  process.exit(1);
}

// src="js/….js" ou href="styles/….css", avec ou sans ?v= déjà présent
const lien = /((?:src|href)=")((?:js|styles)\/[^"?]+\.(?:js|css))(?:\?v=[^"]*)?"/g;

let total = 0;
for (const nom of readdirSync(racine).filter((f) => f.endsWith(".html"))) {
  const chemin = join(racine, nom);
  const avant = readFileSync(chemin, "utf8");
  let n = 0;
  const apres = avant.replace(lien, (_, attribut, fichier) => {
    n++;
    return attribut + fichier + "?v=" + version + '"';
  });
  if (apres !== avant) writeFileSync(chemin, apres);
  if (n) console.log(nom.padEnd(36) + n + " lien(s)");
  total += n;
}
console.log("Version " + version + " appliquée à " + total + " lien(s).");
