"use strict";

/**
 * Gestionnaire de l'interface utilisateur
 */
class UIManager {
  constructor(app) {
    this.app = app;
    // Initialiser le moteur de recherche externe
    this.searchEngine = new UniversalSearchEngine(app);
    this.setupElements();
    this.setupEventListeners();
  }

  setupElements() {
    // Initialiser les éléments du moteur de recherche
    this.searchEngine.setupElements();

    // Autres éléments UI
    this.generationSelect = document.getElementById("generationSelect");
    this.toggleSiblings = document.getElementById("toggleSiblings");
    this.toggleMarriageDates = document.getElementById(
      "toggleMarriageDates"
    );
    this.toggleSiblings.checked = this.app.showSiblings;
    this.toggleMarriageDates.checked = this.app.showMarriages;
  }

  setupEventListeners() {
    // Initialiser les événements du moteur de recherche
    this.searchEngine.setupEventListeners();

    // Événements pour les autres contrôles
    this.generationSelect.addEventListener(
      "change",
      this.handleGenerationChange.bind(this)
    );
    document
      .getElementById("centerViewButton")
      .addEventListener("click", () => this.app.centerView());
    document
      .getElementById("returnToDefaultButton")
      .addEventListener("click", () => this.app.returnToDefault());
    document
      .getElementById("setDefaultButton")
      .addEventListener("click", () => this.app.setDefaultPerson());
    // Lien de parenté : la personne affichée devient la seconde personne du calcul
    document.getElementById("parenteButton").addEventListener("click", () => {
      var id = this.app.currentPersonId;
      window.location.href = "parente.html" + (id ? "?avec=" + encodeURIComponent(id) : "");
    });
    this.toggleSiblings.addEventListener("change", () =>
      this.app.toggleSiblings()
    );
    this.toggleMarriageDates.addEventListener("change", () =>
      this.app.toggleMarriageDates()
    );
    this.lierBouton("siblingsButton", this.toggleSiblings, "les frères et sœurs");
    this.lierBouton("marriagesButton", this.toggleMarriageDates, "les années de mariage");
    // Utiliser la délégation d'événements pour le bouton close (recréé dynamiquement)
    document
      .getElementById("person-panel")
      .addEventListener("click", (e) => {
        if (e.target.closest("#close-panel-button")) {
          this.app.closePanel();
        }
      });
  }

  // Bouton à bascule de la barre : actionne la case du menu et reflète son état
  lierBouton(idBouton, caseACocher, objet) {
    var bouton = document.getElementById(idBouton);
    var refleter = () => {
      bouton.setAttribute("aria-pressed", String(caseACocher.checked));
      bouton.title = (caseACocher.checked ? "Masquer " : "Afficher ") + objet;
    };
    bouton.addEventListener("click", () => caseACocher.click());
    caseACocher.addEventListener("change", refleter);
    refleter();
  }

  handleGenerationChange(e) {
    var selectedValue = Number.parseInt(e.target.value);
    this.app.maxGenerations = selectedValue;
    if (this.app.currentPersonId) {
      this.app.rebuildTree(this.app.currentPersonId);
    }
  }
}
