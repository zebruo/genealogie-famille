"use strict";

/**
 * Configuration globale de l'application d'arbre généalogique
 * Structure basée sur test.html
 */
const CONFIG = {
  version: "1.2.4",

  // Dimensions des nœuds (rectangles)
  node: {
    width: 96,
    height: 130,
  },

  // Espacements de l'arbre
  tree: {
    verticalSpacing: 220,      // Distance entre générations (ascendance)
    horizontalSpacing: 80,     // Distance entre nœuds même génération
    bendHeight: 25,            // Hauteur des coudes des liens
  },

  // Fratries
  sibling: {
    width: 70,                 // Largeur zone fratrie
    spacing: 110,              // Distance entre fratries
  },

  // Conjoints
  spouse: {
    spacing: 180,              // Distance horizontale entre conjoints
  },

  // Enfants
  children: {
    descent: 168,              // Distance verticale vers les enfants (Y positif)
    spacing: 15,               // Distance entre enfants
  },

  // Zoom et vue
  view: {
    zoomExtent: [0.2, 3],      // [min, max] - min ajusté pour arbres avec 6 générations
    mobileBreakpoint: 768,     // Largeur en-dessous de laquelle on applique le zoom mobile
    mobileInitialScale: 0.6,  // Zoom initial sur mobile (centré sur la racine)
    // Ordinateur : la vue de départ montre la racine, sa famille proche et jusqu'à
    // initialGenerations générations d'ancêtres, en réduisant ce nombre si le zoom
    // descendrait sous minReadableScale (texte trop petit). « Centrer » montre tout l'arbre.
    initialGenerations: 3,
    minReadableScale: 0.65,
  },

  // Marges (non utilisées avec le zoom - garder à 0)
  /*margins: {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },*/

  // Registres paroissiaux et d'état civil en ligne (Archives de la Manche).
  // Les identifiants viennent de l'adresse d'une recherche faite sur leur site :
  // à mettre à jour si les liens « Registre » n'affichent plus de résultats.
  registres: {
    departement: "Manche",
    anneeMax: 1892,           // Au-delà, registres consultables en salle de lecture seulement
    debutEtatCivil: 1793,     // Avant : registres paroissiaux, sans filtre sur le type d'acte
    page: "https://www.archives-manche.fr/recherche/registres-paroissiaux-et-detat-civil",
    moteur: "arko_default_635b873d1f4a7",
    champCommune: "arko_default_635fe0c23fd4c",
    champType: "arko_default_635fe0c25c8b6",
    champAnnee: "arko_default_635fe0c2535eb",
    contenuId: "867775",
    modeRestit: "arko_default_635b8783b6c86",
  },

  // Symboles
  symbols: {
    birth: "\u00B0",
    death: "\u271F",
  },

  // Durée des transitions
  transitionDuration: 600,
};
