"use strict";

/**
 * Application principale de l'arbre généalogique
 */
class FamilyTreeApp {
  constructor() {
    this.familyDatabase = {};
    this.familyTree = null;
    this.zoom = null;
    // Fratries et années de mariage affichées par défaut (boutons Fratrie / Mariages pour les masquer)
    this.showSiblings = true;
    this.showMarriages = true;
    this.maxGenerations = 6;
    this.currentPersonId = null;
    this.searchDebounceTimer = null;
  }
  init() {
    var loader = document.getElementById("loader");
    loader.style.display = "flex";
    var self = this;
    // Flag pour savoir si un nœud a été cliqué (évite la fermeture du panneau)
    this.nodeClickedFlag = false;

    // Ajouter un gestionnaire de clic pour fermer le panneau
    document.addEventListener("click", function(e) {
      var personPanel = document.getElementById("person-panel");
      var rootTab = document.querySelector(".root-tab");
      if (personPanel.classList.contains("is-open")) {
        // Ne pas fermer si clic sur le panneau, le root-tab, un nœud, ou si un nœud vient d'être cliqué
        if (!personPanel.contains(e.target) &&
          !rootTab.contains(e.target) &&
          !e.target.closest(".node") &&
          !self.nodeClickedFlag) {
          self.closePanel();
        }
      }
      // Réinitialiser le flag après chaque clic
      self.nodeClickedFlag = false;
    });
    // Le menu (cases à cocher...) est inséré en asynchrone par menu-loader.js et UIManager en a besoin :
    // sans cette attente, une API plus rapide que le menu fait planter l'initialisation
    var menuReady = document.getElementById("toggleSiblings")
      ? Promise.resolve()
      : new Promise(function(resolve) {
          document.addEventListener("menuLoaded", resolve, { once: true });
        });
    fetch("admin/api3.php?action=getFamilyData")
      .then(function(response) {
        if (!response.ok)
          throw new Error("Erreur HTTP: " + response.status);
        return response.json();
      })
      .then(function(data) {
        self.familyDatabase = data;
        return menuReady;
      })
      .then(function() {
        self.ui = new UIManager(self);
        self.visualizer = new TreeVisualizer(self);
        var startingId = self.getStartingId();
        if (startingId) {
          self.rebuildTree(Number.parseInt(startingId));
        } else {
          throw new Error("Aucun individu trouvé");
        }
      })
      .catch(function(error) {
        console.error("Erreur lors du chargement:", error);
        document.getElementById("tree-container").innerHTML =
          '<div style="padding: 40px; text-align: center; color: var(--texte-2);"><i class="fas fa-exclamation-triangle" style="font-size: 3rem; margin-bottom: 20px;"></i><p style="font-size: 1.1rem;">Erreur lors du chargement des données</p><p style="margin-top: 10px; font-size: 0.9rem;">' +
          error.message +
          "</p></div>";
      })
      .finally(function() {
        loader.style.display = "none";
      });
  }
  getStartingId() {
    var urlParams = new URLSearchParams(window.location.search);
    var urlPersonId = urlParams.get("person");
    var defaultPersonId = localStorage.getItem("defaultPersonId");
    if (urlPersonId && this.familyDatabase[urlPersonId]) {
      return urlPersonId;
    } else if (defaultPersonId && this.familyDatabase[defaultPersonId]) {
      return defaultPersonId;
    }
    var firstPerson = Object.values(this.familyDatabase)[0];
    return firstPerson ? firstPerson.id : null;
  }
  buildAncestralTree(personId, processedIds, currentDepth) {
    if (!processedIds) processedIds = new Set();
    if (currentDepth === undefined) currentDepth = 0;
    var currentId = String(personId);
    if (
      processedIds.has(currentId) ||
      currentDepth >= this.maxGenerations
    )
      return null;
    var personData = this.familyDatabase[currentId];
    if (!personData) return null;
    processedIds.add(currentId);
    var person = new FamilyMember(personData);
    person.depth = currentDepth;
    if (personData.parentIds && currentDepth < this.maxGenerations) {
      // Trier les parents pour avoir toujours le père en premier (gauche/haut) et la mère en second (droite/bas)
      var sortedParentIds = personData.parentIds.slice().sort((aId, bId) => {
        var parentA = this.familyDatabase[aId];
        var parentB = this.familyDatabase[bId];
        if (!parentA || !parentB) return 0;
        // Père (M) vient avant Mère (F)
        if (parentA.sex === 'M' && parentB.sex === 'F') return -1;
        if (parentA.sex === 'F' && parentB.sex === 'M') return 1;
        return 0;
      });
      person.parents = sortedParentIds
        .map((parentId) =>
          this.buildAncestralTree(
            parentId,
            processedIds,
            currentDepth + 1
          )
        )
        .filter(Boolean);
    }
    if (
      this.showSiblings &&
      personData.siblingIds &&
      personData.siblingIds.length &&
      (currentDepth === 0 || currentDepth === 1)
    ) {
      person.siblings = this.buildSiblings(
        personData,
        currentDepth,
        processedIds
      );
    }
    return person;
  }
  buildSiblings(personData, currentDepth, processedIds) {
    return personData.siblingIds
      .map((siblingId) => {
        var sibling = this.familyDatabase[siblingId];
        if (!sibling || processedIds.has(String(siblingId))) return null;
        var siblingCopy = {};
        for (var key in sibling) {
          if (Object.hasOwn(sibling, key))
            siblingCopy[key] = sibling[key];
        }
        siblingCopy.parents = [];
        siblingCopy.siblings = [];
        var siblingMember = new FamilyMember(siblingCopy);
        siblingMember.depth = currentDepth;
        return siblingMember;
      })
      .filter(Boolean);
  }
  rebuildTree(personId) {
    this.currentPersonId = personId;
    this.familyTree = this.buildAncestralTree(personId);
    this.updateTreeVisualization();
    this.updateDefaultButtonState();
    var newUrl = new URL(window.location);
    newUrl.searchParams.set("person", personId);
    window.history.pushState({}, "", newUrl);
    var person = this.familyDatabase[personId];
    if (person) {
      var rootTabName = document.getElementById("rootTabName");
      if (rootTabName) {
        rootTabName.textContent = getFullName(person);
      }
      // Mise à jour du titre de la page
      document.title = getFullName(person) + " — Arbre — Généalogie familiale";
      // Mise à jour du nom de la personne dans le titre des contrôles
      this.updateCurrentPersonName(personId);
      this.updateSourcesIndicator(personId);
    }
  }
  // Trombone sur la languette de la fiche fermée : des sources ou documents sont à consulter
  updateSourcesIndicator(personId) {
    var rootTabName = document.getElementById("rootTabName");
    var person = this.familyDatabase[personId];
    if (!rootTabName || !person) return;

    var clip = document.getElementById("rootTabClip");
    if (!clip) {
      clip = document.createElement("span");
      clip.id = "rootTabClip";
      clip.className = "root-tab-clip";
      clip.title = "Sources à consulter";
      clip.setAttribute("role", "img");
      clip.setAttribute("aria-label", "Sources à consulter");
      clip.innerHTML = '<i class="fas fa-paperclip" aria-hidden="true"></i>';
      rootTabName.before(clip);
    }

    var aDesSources = !person.isConfidential && Boolean(
      person.doc_naissance || person.doc_deces || person.notes ||
      Object.values(person.marriages || {}).some(function(m) { return m.notes; })
    );
    clip.hidden = !aDesSources;
    if (aDesSources || person.isConfidential) return;

    // Aucune source saisie : vérifier les documents joints
    var self = this;
    fetch("admin/api4.php?action=getDocuments&person_id=" + encodeURIComponent(personId))
      .then(function(response) { return response.json(); })
      .then(function(result) {
        // Ignorer la réponse si une autre personne a été choisie entre-temps
        if (String(self.currentPersonId) !== String(personId)) return;
        clip.hidden = !(result.success && result.documents && result.documents.length > 0);
      })
      .catch(function(error) { console.error("Erreur chargement docs:", error); });
  }
  updateDefaultButtonState() {
    var defaultButton = document.getElementById("setDefaultButton");
    var returnButton = document.getElementById("returnToDefaultButton");
    var storedDefaultId = localStorage.getItem("defaultPersonId");
    var currentPerson = this.familyDatabase[this.currentPersonId];
    var returnButtonMobile = document.getElementById("returnToDefaultMobile");
    var surDepart = Boolean(currentPerson) && storedDefaultId === String(this.currentPersonId);

    // Drapeau : plein sur l'individu racine, vide quand on peut en définir un nouveau
    var role = "Individu racine";
    if (currentPerson) {
      role = surDepart
        ? "Vous êtes sur l'individu racine : " + getFullName(currentPerson)
        : "Définir " + getFullName(currentPerson) + " comme nouvel individu racine";
    }
    defaultButton.innerHTML = '<i class="' + (surDepart ? "fas" : "far") + ' fa-flag"></i>';
    defaultButton.classList.toggle("active", surDepart);
    defaultButton.title = role;
    defaultButton.setAttribute("aria-label", role);

    // Cible : seulement quand on s'est éloigné de l'individu racine (toujours disponible sur mobile)
    var defaultPerson = storedDefaultId ? this.familyDatabase[storedDefaultId] : null;
    if (defaultPerson) {
      var retour = "Revenir à " + getFullName(defaultPerson);
      returnButton.title = retour;
      returnButton.setAttribute("aria-label", retour);
    }
    returnButton.style.display = defaultPerson && !surDepart ? "inline-flex" : "none";
    if (returnButtonMobile) returnButtonMobile.style.display = storedDefaultId ? "flex" : "none";
  }
  updateCurrentPersonName(personId) {
    var person = this.familyDatabase[personId];
    var nameSpan = document.getElementById('current-person-name');
    if (person && nameSpan) {
      nameSpan.textContent = '(' + getFullName(person) + ')';
    }
  }
  selectPerson(personId) {
    document.getElementById("searchResults").style.display = "none";
    document.getElementById("searchInput").value = "";
    document.querySelector(".search-bar").classList.remove("has-text");

    // Vérifier si le panneau était ouvert AVANT de reconstruire l'arbre
    var personPanel = document.getElementById("person-panel");
    var wasOpen = personPanel && personPanel.classList.contains("is-open");

    this.rebuildTree(personId);

    var person = this.familyDatabase[personId];
    if (person) {
      var rootTabName = document.getElementById("rootTabName");
      if (rootTabName) {
        rootTabName.textContent = getFullName(person);
      }
      // Si le panneau était ouvert, le garder ouvert et mettre à jour
      if (wasOpen) {
        this.displayPersonInfo(person);
        personPanel.classList.add("is-open");
      }
    }
  }
  toggleSiblings() {
    this.showSiblings = document.getElementById("toggleSiblings").checked;
    if (this.currentPersonId) this.rebuildTree(this.currentPersonId);
  }
  toggleMarriageDates() {
    this.showMarriages = document.getElementById(
      "toggleMarriageDates"
    ).checked;
    if (this.currentPersonId) this.rebuildTree(this.currentPersonId);
  }
  centerView() {
    if (this.visualizer.zoom && this.visualizer.lastOptimalTransform) {
      // Réutiliser le transform optimal stocké pour éviter les changements de taille
      d3.select("#tree-container svg")
        .transition()
        .duration(CONFIG.transitionDuration)
        .call(this.visualizer.zoom.transform, this.visualizer.lastOptimalTransform);
    }
  }
  // Revenir à la vue de départ (racine et générations proches)
  resetView() {
    if (this.visualizer.zoom && this.visualizer.lastInitialTransform) {
      d3.select("#tree-container svg")
        .transition()
        .duration(CONFIG.transitionDuration)
        .call(this.visualizer.zoom.transform, this.visualizer.lastInitialTransform);
    }
  }
  async setDefaultPerson() {
    if (this.currentPersonId) {
      const person = this.familyDatabase[this.currentPersonId];
      const personName = getFullName(person);
      const message = "défini(e) comme nouvel individu racine. Voulez-vous confirmer ?";
      
      const confirmed = await showConfirm(message, personName);
      
      if (confirmed) {
        localStorage.setItem("defaultPersonId", this.currentPersonId);
        showTemporaryInfo("Individu racine enregistré !", "success");
      }
      
      this.updateDefaultButtonState();
      var personPanel = document.getElementById("person-panel");
      if (personPanel && personPanel.classList.contains("is-open")) {
        var panelHeader = document.querySelector(".panel-header h3");
        if (panelHeader) {
          var displayedPersonId = null;
          for (var id in this.familyDatabase) {
            var p = this.familyDatabase[id];
            if ((p.firstName + " " + p.lastName) === panelHeader.textContent) {
              displayedPersonId = id;
              break;
            }
          }
          if (displayedPersonId) {
            var displayedPerson = this.familyDatabase[displayedPersonId];
            if (displayedPerson) {
              this.displayPersonInfo(displayedPerson);
            }
          }
        }
      }
    }
  }
  returnToDefault() {
    var defaultPersonId = localStorage.getItem("defaultPersonId");
    if (defaultPersonId && this.familyDatabase[defaultPersonId]) {
      this.rebuildTree(Number.parseInt(defaultPersonId));
      var person = this.findPersonInTree(this.familyTree, Number.parseInt(defaultPersonId));
      if (!person) {
        person = this.familyDatabase[Number.parseInt(defaultPersonId)];
      }
      if (person) {
        var rootTabName = document.getElementById("rootTabName");
        if (rootTabName) {
          rootTabName.textContent = getFullName(person);
        }
        var personPanel = document.getElementById("person-panel");
        if (personPanel && personPanel.classList.contains("is-open")) {
          this.displayPersonInfo(person);
        }
      }
    } else {
      alert("Aucun individu racine n'a été défini");
    }
  }
  openPanel(personId) {
    var person = this.familyDatabase[personId];
    if (person) {
      this.displayPersonInfo(person);
      document.getElementById("person-panel").classList.add("is-open");
      var arrow = document.getElementById("rootTabArrow");
      if (arrow) {
        arrow.classList.add("rotated");
      }
      var rootTabName = document.getElementById("rootTabName");
      if (rootTabName) {
        rootTabName.textContent = getFullName(person);
      }
    }
  }
  findPersonInTree(node, personId) {
    if (!node) return null;
    if (node.id === personId) return node;
    if (node.parents && node.parents.length > 0) {
      for (let i = 0; i < node.parents.length; i++) {
        var found = this.findPersonInTree(node.parents[i], personId);
        if (found) return found;
      }
    }
    if (node.siblings && node.siblings.length > 0) {
      for (let i = 0; i < node.siblings.length; i++) {
        if (node.siblings[i].id === personId) return node.siblings[i];
      }
    }
    return null;
  }
  closePanel() {
    document.getElementById("person-panel").classList.remove("is-open");
    var arrow = document.getElementById("rootTabArrow");
    if (arrow) {
      arrow.classList.remove("rotated");
    }
    if (this.currentPersonId && this.familyDatabase) {
      var person = this.familyDatabase[this.currentPersonId];
      if (person) {
        var rootTabName = document.getElementById("rootTabName");
        if (rootTabName) {
          rootTabName.textContent = getFullName(person);
        }
      }
    }
  }
  displayPersonInfo(person) {
    var panelContent = document.getElementById("panel-content");
    var panelHeader = document.querySelector(".person-panel .panel-header.fixed-header");
    var defaultPersonId = localStorage.getItem("defaultPersonId");
    var referencePersonId = defaultPersonId ? Number.parseInt(defaultPersonId) : this.currentPersonId;
    var referencePerson = this.familyDatabase[referencePersonId];
    if (person.id === referencePersonId) {
      referencePersonId = this.currentPersonId;
      referencePerson = this.familyDatabase[referencePersonId];
    }
    var depth = 0;
    var relationType = "root";
    if (person.id === referencePersonId) {
      depth = 0;
      relationType = "root";
    } else {
      var refPerson = this.familyDatabase[referencePersonId];
      if (refPerson && refPerson.spouseIds && refPerson.spouseIds.includes(Number.parseInt(person.id))) {
        relationType = "spouse";
      } else if (refPerson && refPerson.siblingIds && refPerson.siblingIds.includes(Number.parseInt(person.id))) {
        relationType = "sibling";
      } else {
        var isUncleAunt = false;
        if (refPerson && refPerson.parentIds) {
          for (var i = 0; i < refPerson.parentIds.length; i++) {
            var parent = this.familyDatabase[refPerson.parentIds[i]];
            if (parent && parent.siblingIds) {
              if (parent.siblingIds.includes(Number.parseInt(person.id))) {
                relationType = "uncle-aunt";
                isUncleAunt = true;
                break;
              }
            }
          }
        }
        if (!isUncleAunt && person && person.parentIds) {
          for (let i = 0; i < person.parentIds.length; i++) {
            const personParent = this.familyDatabase[person.parentIds[i]];
            if (personParent && refPerson && refPerson.siblingIds) {
              if (refPerson.siblingIds.includes(Number.parseInt(personParent.id))) {
                relationType = "nephew-niece";
                isUncleAunt = true;
                break;
              }
            }
          }
        }
        if (!isUncleAunt) {
          var isCousin = false;
          if (person && person.parentIds) {
            for (let i = 0; i < person.parentIds.length; i++) {
              const personParent = this.familyDatabase[person.parentIds[i]];
              if (personParent && refPerson && refPerson.parentIds) {
                for (var j = 0; j < refPerson.parentIds.length; j++) {
                  var refParent = this.familyDatabase[refPerson.parentIds[j]];
                  if (refParent && refParent.siblingIds &&
                    refParent.siblingIds.includes(Number.parseInt(personParent.id))) {
                    relationType = "cousin";
                    isCousin = true;
                    break;
                  }
                  if (personParent && personParent.siblingIds &&
                    personParent.siblingIds.includes(Number.parseInt(refParent.id))) {
                    relationType = "cousin";
                    isCousin = true;
                    break;
                  }
                }
              }
              if (isCousin) break;
            }
          }
          if (!isCousin) {
            var tempTree = this.buildAncestralTree(referencePersonId, new Set(), 0);
            var personInTempTree = this.findPersonInTree(tempTree, person.id);
            if (personInTempTree) {
              depth = personInTempTree.depth;
              relationType = "ascendant";
              if (tempTree.siblings && tempTree.siblings.some(s => s.id === person.id)) {
                relationType = "sibling";
              }
            } else {
              var reverseTree = this.buildAncestralTree(person.id, new Set(), 0);
              var refInReverseTree = this.findPersonInTree(reverseTree, referencePersonId);
              if (refInReverseTree) {
                depth = -refInReverseTree.depth;
                relationType = "descendant";
              } else {
                relationType = "none";
              }
            }
          }
        }
      }
    }
    var getRelationship = function(depth, sex, isAscendant) {
      if (depth === 0) return null;
      var male = {
        1: isAscendant ? "père" : "fils",
        2: isAscendant ? "grand-père (aïeul)" : "petit-fils",
        3: isAscendant ? "arrière-grand-père (bisaïeul)" : "arrière-petit-fils",
        4: isAscendant ? "arrière-arrière-grand-père (trisaïeul)" : "arrière-arrière-petit-fils",
        5: isAscendant ? "arrière-arrière-arrière-grand-père" : "arrière-arrière-arrière-petit-fils",
        6: isAscendant ? "arrière-arrière-arrière-arrière-grand-père" : "arrière-arrière-arrière-arrière-petit-fils"
      };
      var female = {
        1: isAscendant ? "mère" : "fille",
        2: isAscendant ? "grand-mère (aïeule)" : "petite-fille",
        3: isAscendant ? "arrière-grand-mère (bisaïeule)" : "arrière-petite-fille",
        4: isAscendant ? "arrière-arrière-grand-mère (trisaïeule)" : "arrière-arrière-petite-fille",
        5: isAscendant ? "arrière-arrière-arrière-grand-mère" : "arrière-arrière-arrière-petite-fille",
        6: isAscendant ? "arrière-arrière-arrière-arrière-grand-mère" : "arrière-arrière-arrière-arrière-petite-fille"
      };
      var neutral = {
        1: isAscendant ? "parent" : "enfant",
        2: isAscendant ? "grand-parent" : "petit-enfant",
        3: isAscendant ? "arrière-grand-parent" : "arrière-petit-enfant",
        4: isAscendant ? "arrière-arrière-grand-parent" : "arrière-arrière-petit-enfant",
        5: isAscendant ? "arrière-arrière-arrière-grand-parent" : "arrière-arrière-arrière-petit-enfant",
        6: isAscendant ? "arrière-arrière-arrière-arrière-grand-parent" : "arrière-arrière-arrière-arrière-petit-enfant"
      };
      if (sex === "M") {
        return male[depth] || (isAscendant ? "ancêtre (génération " + depth + ")" : "descendant (génération -" + depth + ")");
      } else if (sex === "F") {
        return female[depth] || (isAscendant ? "ancêtre (génération " + depth + ")" : "descendante (génération -" + depth + ")");
      } else {
        return neutral[depth] || (isAscendant ? "ancêtre (génération " + depth + ")" : "descendant (génération -" + depth + ")");
      }
    };
    var formatRelationship = function(currentPerson, referencePerson, depth, relationType) {
      var getArticleWithRelation = function(sex, relation) {
        if (relation.startsWith("arrière") || /^[aeiouy]/i.test(relation)) {
          return "l'";
        }
        return sex === "F" ? "la " : "le ";
      };
      var getPreposition = function(name) {
        var firstChar = name.charAt(0).toLowerCase();
        var voyelles = ['a', 'e', 'i', 'o', 'u', 'y', 'h', 'é', 'è', 'ê', 'ë', 'à', 'â'];
        return voyelles.includes(firstChar) ? "d'" : "de ";
      };
      var currentFullName = getFullName(currentPerson);
      var referenceFullName = getFullName(referencePerson);
      var html = '<div style="line-height: 1.6;">';
      if (relationType === "root") {
        // Au centre de l'arbre : l'individu racine enregistré par le drapeau, ou une autre personne
        var estIndividuRacine = localStorage.getItem("defaultPersonId") === String(currentPerson.id);
        return estIndividuRacine ? "Individu racine" : "Personne de référence";
      }
      if (relationType === "spouse") {
        var spouseLabel = currentPerson.sex === "M" ? "conjoint" :
          currentPerson.sex === "F" ? "conjointe" : "conjoint(e)";
        var refSpouseLabel = referencePerson.sex === "M" ? "conjoint" :
          referencePerson.sex === "F" ? "conjointe" : "conjoint(e)";
        html += currentFullName + ' est <strong>' + getArticleWithRelation(currentPerson.sex, spouseLabel) + spouseLabel + '</strong> ' +
          getPreposition(referenceFullName) + referenceFullName + '.<br>';
        html += referenceFullName + ' est <strong>' + getArticleWithRelation(referencePerson.sex, refSpouseLabel) + refSpouseLabel + '</strong> ' +
          getPreposition(currentFullName) + currentFullName + '.';
        html += '</div>';
        return html;
      }
      if (relationType === "sibling") {
        var siblingLabel = currentPerson.sex === "M" ? "frère" :
          currentPerson.sex === "F" ? "sœur" : "frère/sœur";
        var refSiblingLabel = referencePerson.sex === "M" ? "frère" :
          referencePerson.sex === "F" ? "sœur" : "frère/sœur";
        html += currentFullName + ' est <strong>' + getArticleWithRelation(currentPerson.sex, siblingLabel) + siblingLabel + '</strong> ' +
          getPreposition(referenceFullName) + referenceFullName + '.<br>';
        html += referenceFullName + ' est <strong>' + getArticleWithRelation(referencePerson.sex, refSiblingLabel) + refSiblingLabel + '</strong> ' +
          getPreposition(currentFullName) + currentFullName + '.';
        html += '</div>';
        return html;
      }
      if (relationType === "uncle-aunt") {
        const uncleLabel = currentPerson.sex === "M" ? "oncle" :
          currentPerson.sex === "F" ? "tante" : "oncle/tante";
        const nephewLabel = referencePerson.sex === "M" ? "neveu" :
          referencePerson.sex === "F" ? "nièce" : "neveu/nièce";
        html += currentFullName + ' est <strong>' + getArticleWithRelation(currentPerson.sex, uncleLabel) + uncleLabel + '</strong> ' +
          getPreposition(referenceFullName) + referenceFullName + '.<br>';
        html += referenceFullName + ' est <strong>' + getArticleWithRelation(referencePerson.sex, nephewLabel) + nephewLabel + '</strong> ' +
          getPreposition(currentFullName) + currentFullName + '.';
        html += '</div>';
        return html;
      }
      if (relationType === "nephew-niece") {
        const nephewLabel = currentPerson.sex === "M" ? "neveu" :
          currentPerson.sex === "F" ? "nièce" : "neveu/nièce";
        const uncleLabel = referencePerson.sex === "M" ? "oncle" :
          referencePerson.sex === "F" ? "tante" : "oncle/tante";
        html += currentFullName + ' est <strong>' + getArticleWithRelation(currentPerson.sex, nephewLabel) + nephewLabel + '</strong> ' +
          getPreposition(referenceFullName) + referenceFullName + '.<br>';
        html += referenceFullName + ' est <strong>' + getArticleWithRelation(referencePerson.sex, uncleLabel) + uncleLabel + '</strong> ' +
          getPreposition(currentFullName) + currentFullName + '.';
        html += '</div>';
        return html;
      }
      if (relationType === "cousin") {
        var cousinLabel = currentPerson.sex === "M" ? "cousin germain" :
          currentPerson.sex === "F" ? "cousine germaine" : "cousin(e) germain(e)";
        var refCousinLabel = referencePerson.sex === "M" ? "cousin germain" :
          referencePerson.sex === "F" ? "cousine germaine" : "cousin(e) germain(e)";
        html += currentFullName + ' est <strong>' + (currentPerson.sex === "F" ? "une " : "un ") + cousinLabel + '</strong> ' +
          getPreposition(referenceFullName) + referenceFullName + '.<br>';
        html += referenceFullName + ' est <strong>' + (referencePerson.sex === "F" ? "une " : "un ") + refCousinLabel + '</strong> ' +
          getPreposition(currentFullName) + currentFullName + '.';
        html += '</div>';
        return html;
      }
      if (relationType === "none") {
        html += "Aucun lien de parenté <strong>direct</strong> trouvé entre " + currentFullName + " et " + referenceFullName + ".";
        html += '</div>';
        return html;
      }
      if (depth > 0) {
        const relationToReference = getRelationship(depth, currentPerson.sex, true);
        const relationFromReference = getRelationship(depth, referencePerson.sex, false);
        html += referenceFullName + ' est <strong>' + getArticleWithRelation(referencePerson.sex, relationFromReference) + relationFromReference + '</strong> ' +
          getPreposition(currentFullName) + currentFullName + '.<br>';
        html += currentFullName + ' est <strong>' + getArticleWithRelation(currentPerson.sex, relationToReference) + relationToReference + '</strong> ' +
          getPreposition(referenceFullName) + referenceFullName + '.';
      } else {
        var absDepth = Math.abs(depth);
        const relationToReference = getRelationship(absDepth, referencePerson.sex, true);
        const relationFromReference = getRelationship(absDepth, currentPerson.sex, false);
        html += currentFullName + ' est <strong>' + getArticleWithRelation(currentPerson.sex, relationFromReference) + relationFromReference + '</strong> ' +
          getPreposition(referenceFullName) + referenceFullName + '.<br>';
        html += referenceFullName + ' est <strong>' + getArticleWithRelation(referencePerson.sex, relationToReference) + relationToReference + '</strong> ' +
          getPreposition(currentFullName) + currentFullName + '.';
      }
      html += '</div>';
      return html;
    }.bind(this);
    // Événements (naissance, union, décès) : date en toutes lettres, puis lieu en dessous
    var MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet",
      "août", "septembre", "octobre", "novembre", "décembre"];
    // « 16-09-1830 » → « 16 septembre 1830 » ; « En 1912 », « Avant 1860 »… inchangés ; « ? » → ""
    var dateEnClair = function(date) {
      var d = String(date || "").trim();
      if (!d || d === "?") return "";
      var m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(d);
      var mois = m ? Number.parseInt(m[2], 10) : 0;
      if (!m || mois < 1 || mois > 12) return d;
      var jour = Number.parseInt(m[1], 10);
      return (jour === 1 ? "1er" : jour) + " " + MOIS[mois - 1] + " " + m[3];
    };
    // Date en début de phrase : « Le 16 septembre 1830 », « En 1830 », « Avant 1860 »
    var phraseDate = function(date) {
      var clair = dateEnClair(date);
      if (!clair) return "";
      if (/^\d{4}$/.test(clair)) return "En " + clair;
      return /^\d/.test(clair) ? "Le " + clair : clair;
    };
    var formatEvenement = function(date, suffixe, lieu) {
      var phrase = phraseDate(date);
      var html = '<div class="panel-info-item evenement">';
      html += phrase ?
        '<span class="evenement-date">' + phrase + (suffixe || "") + '</span>' :
        '<span class="evenement-inconnu">Date inconnue</span>';
      if (lieu) {
        var virgule = lieu.indexOf(",");
        var commune = virgule === -1 ? lieu : lieu.slice(0, virgule);
        var region = virgule === -1 ? "" : lieu.slice(virgule + 1).trim();
        html += '<span class="evenement-lieu"><span class="evenement-commune">' + commune + '</span>' +
          (region ? '<span class="evenement-region">, ' + region + '</span>' : '') + '</span>';
      } else {
        html += '<span class="evenement-inconnu">Lieu inconnu</span>';
      }
      return html + '</div>';
    };
    var formatInfo = function(label, value) {
      var displayValue = value || "?";
      return (
        '<div class="panel-info-item"><span class="panel-label">' +
        label +
        ' :</span><span class="panel-value">' +
        displayValue +
        "</span></div>"
      );
    };
    // Bouton « Registre » : ouvre le registre de la commune et de l'année aux Archives
    var boutonRegistre = function(typeActe, date, lieu) {
      if (person.isConfidential) return "";
      var url = lienRegistre(typeActe, date, lieu);
      if (!url) return "";
      return '<a class="registre-link" href="' + url + '" target="_blank" rel="noopener noreferrer"' +
        ' title="Ouvrir le registre aux Archives de la Manche">' +
        '<i class="fas fa-book-open" aria-hidden="true"></i> Registre</a>';
    };
    // Calculer le nombre total de documents
    var totalDocs = 0;
    if (person.notes) totalDocs++; // Note membre
    if (person.doc_naissance) totalDocs++; // Source naissance
    if (person.doc_deces) totalDocs++; // Source décès
    // Compter les notes de mariage
    if (person.marriages) {
      Object.values(person.marriages).forEach(function(marriage) {
        if (marriage.notes) totalDocs++;
      });
    }
    // Nombre de proches (parents, frères et sœurs, conjoints, enfants) visibles dans la fenêtre
    var db = this.familyDatabase || {};
    var proches = new Set();
    (person.parentIds || []).forEach(function(id) { proches.add(String(id)); });
    (person.siblingIds || []).forEach(function(id) { proches.add(String(id)); });
    (person.spouseIds || []).forEach(function(id) { proches.add(String(id)); });
    var mesParents = (person.parentIds || []).map(String);
    Object.keys(db).forEach(function(id) {
      var p = db[id];
      if (!p) return;
      var sesParents = (p.parentIds || []).map(String);
      // ses enfants
      if (sesParents.indexOf(String(person.id)) !== -1) proches.add(String(id));
      // frères et sœurs déduits d'un parent commun (comme dans la fenêtre)
      if (sesParents.some(function(pid) { return mesParents.indexOf(pid) !== -1; })) proches.add(String(id));
    });
    proches.delete(String(person.id));
    var nbProches = proches.size;
    // Le badge sera ajouté dynamiquement après le chargement des données API
    
    // Construction du header (nom, puis années de naissance et de décès en dessous)
    var lifespan = FamilyMember.prototype.getDisplayDates.call(new FamilyMember(person));
    var headerHtml =
      '<div class="panel-header-left">' +
        '<div class="panel-header-title">' +
          '<div class="panel-header-name">' +
            '<h3>' + getFullName(person) + '</h3>' +
            (lifespan ? '<div class="panel-header-dates">' + lifespan.replace(" - ", " – ") + '</div>' : '') +
          '</div>' +
          '<button id="close-panel-button" class="close-panel-button">' +
            '<i class="fas fa-times"></i>' +
          '</button>' +
        '</div>' +
        '<button class="quick-view-btn" id="qv-btn-' + person.id + '" data-person-id="' + person.id + '" onclick="openPersonQuickView(' + person.id + ')">' +
          '<i class="fas fa-folder-open"></i> ' +
          '<span class="doc-clip-container"></span>' +
          '<span class="qv-label">Famille et documents</span>' +
          (nbProches > 0
            ? '<span class="qv-proches">' + nbProches + (nbProches > 1 ? ' proches' : ' proche') + '</span>'
            : '') +
          '<span class="qv-count' + (totalDocs > 0 ? ' qv-count-ok' : '') + '">' +
            (totalDocs > 0 ? totalDocs + (totalDocs > 1 ? ' docs' : ' doc') : '') +
          '</span>' +
        '</button>' +
      '</div>';
    
    // Construction du content
    var contentHtml = '';
    contentHtml += '<h4><i class="fas fa-user"></i> Lien</h4>';
    contentHtml += '<div class="panel-info-group">';
    //contentHtml += formatInfo("Prénoms", person.firstNames);
    contentHtml += formatInfo("Parenté", formatRelationship(person, referencePerson, depth, relationType));
    if (relationType === "ascendant" || relationType === "descendant") {
      contentHtml += formatInfo("Numéro de génération", Math.abs(depth));
    }
    contentHtml += "</div>";
    contentHtml += '<h4><i class="fas fa-baby"></i> Naissance' +
      boutonRegistre("naissances", person.fullBirthDate, person.birthPlace) + '</h4>';
    contentHtml += '<div class="panel-info-group">';
    contentHtml += formatEvenement(person.fullBirthDate, "", person.birthPlace);
    if (person.doc_naissance) {
      contentHtml += '<div class="panel-info-item">';
      contentHtml += '<span class="panel-label">Sources :</span>';
      contentHtml += '<span class="panel-value" style="white-space: pre-wrap;">' + formatNotes(person.doc_naissance) + '</span>';
      contentHtml += '</div>';
    }
    contentHtml += "</div>";
    if (person.occupation) {
      contentHtml += '<h4><i class="fas fa-briefcase"></i> Profession</h4>';
      contentHtml += '<div class="panel-info-group">';
      contentHtml += formatInfo("Profession", person.occupation);
      contentHtml += "</div>";
    }
    if (person.notes) {
      contentHtml += '<h4><i class="fas fa-sticky-note"></i> Notes</h4>';
      contentHtml += '<div class="panel-info-group">';
      contentHtml += '<div class="panel-info-item">';
      contentHtml += '<span class="panel-value" style="white-space: pre-wrap;">' + formatNotes(person.notes) + '</span>';
      contentHtml += '</div>';
      contentHtml += "</div>";
    }
    var self = this;
    var spouses = person.spouseIds
      .map(function(id) {
        return self.familyDatabase[id];
      })
      .filter(function(s) {
        return s;
      })
      .sort(function(a, b) {
        // Trier par numero_ordre des mariages
        var marriageA = person.marriages && person.marriages[a.id] ? person.marriages[a.id] : {};
        var marriageB = person.marriages && person.marriages[b.id] ? person.marriages[b.id] : {};
        var ordreA = marriageA.numeroOrdre || 999;
        var ordreB = marriageB.numeroOrdre || 999;
        return ordreA - ordreB;
      });
    if (spouses.length > 0) {
      // Une seule union : le bouton est dans le titre ; plusieurs : sur la ligne de chaque conjoint
      var boutonUnion = function(spouse) {
        var data = person.marriages && person.marriages[spouse.id];
        if (!data || spouse.isConfidential) return "";
        return boutonRegistre("mariages", data.fullMarriageDate || data.marriageDate, data.marriagePlace);
      };
      contentHtml += '<h4><i class="fas fa-ring"></i> Union' +
        (spouses.length === 1 ? boutonUnion(spouses[0]) : "") + '</h4>';
      spouses.forEach(function(spouse, index) {
        var marriageData =
          person.marriages && person.marriages[spouse.id] ?
          person.marriages[spouse.id] : {};
        var numeroOrdre = marriageData.numeroOrdre || (index + 1);
        var marriageDate =
          marriageData.fullMarriageDate || marriageData.marriageDate || "";
        var marriagePlace =
          marriageData.marriagePlace || "";
        var divorceDate =
          marriageData.fullDivorceDate || marriageData.divorceDate || "";
        var hasDivorce = marriageData.hasDivorce || false;
        var marriageNotes =
          marriageData.notes || "";
        var marriageConfidential = person.isConfidential || spouse.isConfidential;
        if (marriageConfidential) {
          marriageDate = ""; marriagePlace = ""; divorceDate = ""; hasDivorce = false; marriageNotes = "";
        }
        contentHtml += '<div class="panel-info-group marriage-group">';
        contentHtml += '<div class="panel-info-item spouse-name">';
        contentHtml +=
          '<span class="panel-label"><i class="fas fa-ring"></i>' +
          (spouses.length > 1 ? '<span style="margin-left: 6px;">' + numeroOrdre + '</span>' : '') +
          '</span>';
        contentHtml += `<span class="panel-value">avec ${getFullName(spouse)}</span>`;
        if (spouses.length > 1) contentHtml += boutonUnion(spouse);
        contentHtml += "</div>";
        // Calcul de l'âge au mariage
        var marriageAgeText = "";
        if (marriageDate && person.birthDate) {
          var birthYear = Number.parseInt(person.birthDate.substring(0, 4));
          var marriageYear;
          var firstDashPos = marriageDate.indexOf('-');
          if (firstDashPos === 2) {
            marriageYear = Number.parseInt(marriageDate.substring(6, 10));
          } else {
            marriageYear = Number.parseInt(marriageDate.substring(0, 4));
          }
          if (marriageYear && birthYear && marriageYear >= birthYear) {
            var ageAtMarriage = marriageYear - birthYear;
            marriageAgeText = " (" + ageAtMarriage + " ans)";
          }
        }
        contentHtml += formatEvenement(marriageDate, marriageAgeText, marriagePlace);
        if (divorceDate && divorceDate === spouse.fullDeathDate) {
          // Si la date de fin du mariage correspond à la date de décès
          contentHtml += formatInfo("Décès de " + (spouse.sex === 'M' ? "son mari" : spouse.sex === 'F' ? "son épouse" : "son conjoint"), phraseDate(spouse.fullDeathDate));
        } else if (hasDivorce && !divorceDate) {
          // Divorce sans date
          contentHtml += formatInfo("Statut", "Divorcé");
        } else if (divorceDate && divorceDate !== person.fullDeathDate && divorceDate !== spouse.fullDeathDate) {
          contentHtml += formatInfo(person.sex === 'F' ? "Divorcée" : "Divorcé", phraseDate(divorceDate));
        }
        if (marriageNotes) {
          contentHtml += '<div class="panel-info-item">';
          contentHtml += '<span class="panel-label">Sources :</span>';
          contentHtml += '<span class="panel-value" style="white-space: pre-wrap;">' + formatNotes(marriageNotes) + '</span>';
          contentHtml += '</div>';
        }
        contentHtml += "</div>";
      });
    }
    if (person.fullDeathDate) {
      contentHtml += '<h4><i class="fas fa-cross"></i> Décès' +
        boutonRegistre("décès", person.fullDeathDate, person.deathPlace) + '</h4>';
      contentHtml += '<div class="panel-info-group">';
      var ageText = "";
      if (person.birthDate && person.deathDate) {
        var birthYear = Number.parseInt(person.birthDate.substring(0, 4));
        var deathYear = Number.parseInt(person.deathDate.substring(0, 4));
        var age = deathYear - birthYear;
        if (person.isoBirthDate && person.isoDeathDate) {
          var bMonth = Number.parseInt(person.isoBirthDate.substring(5, 7));
          var bDay   = Number.parseInt(person.isoBirthDate.substring(8, 10));
          var dMonth = Number.parseInt(person.isoDeathDate.substring(5, 7));
          var dDay   = Number.parseInt(person.isoDeathDate.substring(8, 10));
          if (dMonth < bMonth || (dMonth === bMonth && dDay < bDay)) age--;
        }
        ageText = " (" + age + " ans)";
      }
      contentHtml += formatEvenement(person.fullDeathDate, ageText, person.deathPlace);
      if (person.doc_deces) {
        contentHtml += '<div class="panel-info-item">';
        contentHtml += '<span class="panel-label">Sources :</span>';
        contentHtml += '<span class="panel-value" style="white-space: pre-wrap;">' + formatNotes(person.doc_deces) + '</span>';
        contentHtml += '</div>';
      }
      contentHtml += "</div>";
    }
    
    // Mettre à jour le header et le content séparément
    if (panelHeader) {
      panelHeader.innerHTML = headerHtml;
    }
    panelContent.innerHTML = contentHtml;
    // Mettre à jour le trombone du bouton quick-view
    updateQuickViewButtonClip(person.id);
  }
  updateTreeVisualization() {
    // Les nœuds sont redessinés : le survol en cours ne recevra pas de mouseleave
    this.masquerInfoBulle();
    if (!this.familyTree) {
      console.error("L'arbre généalogique n'est pas disponible");
      return;
    }

    var svg = d3.select("#tree-container svg");
    var g;

    // Réutiliser le SVG existant ou en créer un nouveau
    if (svg.empty()) {
      var container = document.getElementById("tree-container");
      container.innerHTML = "";
      svg = this.visualizer.createSVG();
      g = svg.append("g");
      this.visualizer.setupZoom(svg, g);
    } else {
      // SVG existe déjà, on vide juste le groupe (comme test.html)
      g = svg.select("g");
      g.selectAll("*").remove();
    }
    var self = this;

    // Ajuster l'espacement horizontal si beaucoup de générations
    var hGap = this.maxGenerations > 4
      ? CONFIG.tree.horizontalSpacing * 0.8
      : CONFIG.tree.horizontalSpacing;

    // Layout avec nodeSize (comme test.html)
    var treemap = d3
      .tree()
      .nodeSize([hGap, CONFIG.tree.verticalSpacing])
      .separation(function(a, b) {
        var aSize = 1 + (self.showSiblings && a.data.siblings ? a.data.siblings.length : 0);
        var bSize = 1 + (self.showSiblings && b.data.siblings ? b.data.siblings.length : 0);
        return a.parent === b.parent
          ? Math.max(1.6, (aSize + bSize) / 1.2)
          : Math.max(2.0, (aSize + bSize) / 1.2);
      });

    var rootNode = d3.hierarchy(this.familyTree, function(d) {
      return d.parents;
    });
    var treeData = treemap(rootNode);

    // Appliquer Y négatif pour l'ascendance (comme test.html)
    var nodes = treeData.descendants();
    nodes.forEach(function(node) {
      node.y = -node.depth * CONFIG.tree.verticalSpacing;
    });

    // Dessiner d'abord tous les liens (arrière-plan)
    this.drawTreeLinks(g, treeData);
    // Dessiner les fratries avant les nœuds principaux
    if (this.showSiblings) {
      this.drawSiblings(g, nodes);
    }

    // Dessiner les nœuds EN DERNIER pour qu'ils soient au-dessus de tous les liens
    this.drawTreeNodes(g, treeData);

    // Cadrer une fois l'arbre dessiné : « Centrer » mesure ce qui est réellement affiché
    // (dessin synchrone, rien n'est peint avant ce transform)
    var finalTransform = self.visualizer.calculateOptimalTransform(nodes, g.node());
    svg.call(self.visualizer.zoom.transform, finalTransform);
  }
  drawTreeLinks(g, treeData) {
    var self = this;
    var links = treeData.links();
    var h = CONFIG.node.height;

    // Liens orthogonaux : source (enfant) vers target (ancêtre au-dessus)
    links.forEach(function(link) {
      var source = link.source;  // Personne (Y plus proche de 0)
      var target = link.target;  // Ancêtre (Y négatif, au-dessus)
      var bendY = (source.y + target.y) / 2;

      g.append("path")
        .attr("class", "link")
        .attr("d",
          "M " + source.x + " " + (source.y - h / 2) +
          " V " + bendY +
          " H " + target.x +
          " V " + (target.y + h / 2)
        );

      // Date de mariage des ancêtres (au centre de la barre horizontale entre les 2 parents)
      if (self.showMarriages && source.children && source.children.length === 2 && target === source.children[1]) {
        var parent1 = source.children[0];
        var parent2 = source.children[1];
        var midX = (parent1.x + parent2.x) / 2;

        // Chercher la date de mariage dans la base de données
        var marriageYear = null;
        var parent1Data = self.familyDatabase[parent1.data.id];
        var parent2Data = self.familyDatabase[parent2.data.id];
        var parent2Key = String(parent2.data.id);
        if (parent1Data && parent1Data.marriages && parent1Data.marriages[parent2Key]) {
          var marriageData = parent1Data.marriages[parent2Key];
          marriageYear = marriageData.marriageYear || null;
        }

        var parentsConfidential = (parent1Data && parent1Data.isConfidential) || (parent2Data && parent2Data.isConfidential);
        if (marriageYear && !parentsConfidential) {
          g.append("text")
            .attr("class", "marriage-date")
            .attr("x", midX)
            .attr("y", bendY - 5)
            .attr("text-anchor", "middle")
            .text("× " + marriageYear);
        }
      }
    });
  }
  drawTreeNodes(g, treeData) {
    var self = this;
    var nodes = treeData.descendants();
    var rootNode = nodes[0];

    // Dessiner tous les nœuds sauf la racine (rectangles)
    nodes.slice(1).forEach(function(d) {
      self.drawNode(g, d.x, d.y, d.data, false, null);
    });

    // Dessiner la famille racine (conjoints, enfants, fratries)
    this.drawRootFamily(g, rootNode);

    // Re-dessiner le nœud racine en dernier pour qu'il soit au-dessus de tous les liens
    this.drawNode(g, rootNode.x, rootNode.y, rootNode.data, true);
  }
  drawRootFamily(g, rootNode) {
    var self = this;
    var h = CONFIG.node.height;
    var w = CONFIG.node.width;
    var bendHeight = CONFIG.tree.bendHeight;

    // === 1. FRATRIES DE LA RACINE (à gauche, liées par le HAUT) ===
    var siblings = rootNode.data.siblings || [];
    if (siblings.length > 0) {
      var topY = rootNode.y - h / 2;
      var linkY = topY - bendHeight;

      siblings.forEach(function(sibling, index) {
        var siblingX = rootNode.x - CONFIG.sibling.spacing * (index + 1);
        var siblingY = rootNode.y;

        // Lien par le HAUT : monte depuis la case (indispensable si les parents sont inconnus),
        // horizontal, puis descend vers la fratrie
        g.append("path")
          .attr("class", "sibling-link")
          .attr("d",
            "M " + rootNode.x + " " + topY +
            " V " + linkY +
            " H " + siblingX +
            " V " + topY
          );

        self.drawNode(g, siblingX, siblingY, sibling, false, null, "sibling-node");
      });
    }

    // === 2. MARIAGES ET ENFANTS ===
    var marriages = this.familyDatabase[rootNode.data.id] &&
      this.familyDatabase[rootNode.data.id].marriages ?
      this.familyDatabase[rootNode.data.id].marriages : {};

    var sortedMarriages = Object.entries(marriages).sort(function(a, b) {
      var yearA = Number.parseInt(a[1].marriageYear) || 9999;
      var yearB = Number.parseInt(b[1].marriageYear) || 9999;
      return yearA - yearB;
    });

    var spouseX = rootNode.x + CONFIG.spouse.spacing;

    sortedMarriages.forEach(function(item, index) {
      var spouseId = item[0];
      var spouseData = self.familyDatabase[spouseId];
      if (!spouseData) return;

      var currentSpouseX = spouseX + index * CONFIG.spouse.spacing;
      var prevX = index === 0 ? rootNode.x : currentSpouseX - CONFIG.spouse.spacing;

      // Lien mariage - du bord droit au bord gauche
      // Pointillés si plusieurs conjoints, trait plein sinon
      var linkStartX = prevX + w / 2;
      var linkEndX = currentSpouseX - w / 2;
      var marriageLinkClass = sortedMarriages.length > 1 ? "marriage-link-multiple" : "marriage-link";
      g.append("path")
        .attr("class", marriageLinkClass)
        .attr("d",
          "M " + linkStartX + " " + rootNode.y +
          " H " + linkEndX
        );

      // Date de mariage (au centre du lien)
      if (self.showMarriages) {
        var marriageData = item[1];
        var marriageYear = marriageData.marriageYear || null;
        var spouseConfidential = rootNode.data.isConfidential || spouseData.isConfidential;
        if (marriageYear && !spouseConfidential) {
          const midX = (linkStartX + linkEndX) / 2;
          g.append("text")
            .attr("class", "marriage-date")
            .attr("x", midX)
            .attr("y", rootNode.y - 5)
            .attr("text-anchor", "middle")
            .text("× " + marriageYear);
        }
      }

      // Numéro de mariage si plusieurs
      if (sortedMarriages.length > 1) {
        g.append("text")
          .attr("class", "marriage-number")
          .attr("x", currentSpouseX)
          .attr("y", rootNode.y + h / 2 + 20)
          .attr("text-anchor", "middle")
          .text(index + 1);
      }

      // Dessiner le conjoint
      self.drawNode(g, currentSpouseX, rootNode.y, spouseData, false, null);

      // === ENFANTS ===
      var marriageChildren = self.getMarriageChildren(rootNode.data.id, spouseId);
      if (marriageChildren.length > 0) {
        var childY = rootNode.y + CONFIG.children.descent;
        // Centre entre le parent précédent et le conjoint actuel
        const midX = (prevX + w / 2 + linkEndX) / 2;
        var topChildY = childY - h / 2;
        var horizontalY = topChildY - bendHeight;

        // Lien vertical du centre des parents vers la ligne horizontale
        g.append("path")
          .attr("class", "child-link")
          .attr("d",
            "M " + midX + " " + rootNode.y +
            " V " + horizontalY
          );

        // Calcul des positions des enfants
        var childSpacing = CONFIG.node.width + CONFIG.children.spacing;

        // Dessiner chaque enfant avec son lien
        marriageChildren.forEach(function(child, childIndex) {
          var childX;
          if (index === 0) {
            // Premier mariage : enfants vers la GAUCHE (de droite à gauche)
            childX = midX - childIndex * childSpacing;
          } else {
            // Mariages suivants : enfants vers la DROITE (de gauche à droite)
            childX = midX + childIndex * childSpacing;
          }

          // Lien : horizontal depuis midX puis vertical vers l'enfant
          g.append("path")
            .attr("class", "child-link")
            .attr("d",
              "M " + midX + " " + horizontalY +
              " H " + childX +
              " V " + topChildY
            );

          self.drawNode(g, childX, childY, child, false, null);
        });
      }
    });
  }
  getMarriageChildren(rootId, spouseId) {
    var rootIdInt = Number.parseInt(rootId);
    var spouseIdInt = Number.parseInt(spouseId);
    return Object.values(this.familyDatabase)
      .filter(function(p) {
        return (
          p.parentIds &&
          p.parentIds.includes(rootIdInt) &&
          p.parentIds.includes(spouseIdInt)
        );
      })
      .sort(function(a, b) {
        return (a.birthDate || "").localeCompare(b.birthDate || "");
      });
  }
  drawSiblings(g, nodes) {
    var self = this;
    var h = CONFIG.node.height;
    var bendHeight = CONFIG.tree.bendHeight;

    // Dessiner les fratries des ancêtres (pas la racine - gérée par drawRootFamily)
    nodes.forEach(function(person) {
      if (person === nodes[0]) return;  // Skip root
      var siblings = person.data.siblings;
      if (!siblings || !siblings.length) return;

      // Vérifier si l'alternance gauche/droite causerait un chevauchement avec le conjoint
      var forceDirection = null;
      if (person.parent && person.parent.children) {
        var otherParent = person.parent.children.find(function(c) { return c !== person; });
        if (otherParent) {
          var spouseDir = otherParent.x > person.x ? 1 : -1;
          // Tester chaque fratrie côté conjoint avec le placement alterné
          siblings.some(function(_, index) {
            var isLeft = index % 2 === 0;
            var dir = isLeft ? -1 : 1;
            if (dir === spouseDir) {
              var offset = Math.floor(index / 2) + 1;
              var sibX = person.x + dir * CONFIG.sibling.spacing * offset;
              // Force l'autre côté si la fratrie se retrouve entre les deux conjoints
              if ((sibX - person.x) * (sibX - otherParent.x) < 0) {
                forceDirection = -spouseDir;
                return true;
              }
            }
            return false;
          });
        }
      }

      siblings.forEach(function(sibling, index) {
        var siblingX, siblingY = person.y;

        if (forceDirection !== null) {
          // Chevauchement détecté : toutes les fratries du côté opposé au conjoint
          siblingX = person.x + forceDirection * CONFIG.sibling.spacing * (index + 1);
        } else {
          // Pas de chevauchement : alterner gauche/droite
          var isLeft = index % 2 === 0;
          var offset = Math.floor(index / 2) + 1;
          var direction = isLeft ? -1 : 1;
          siblingX = person.x + direction * CONFIG.sibling.spacing * offset;
        }

        // Lien par le HAUT : du haut de l'ancêtre, monte (indispensable si ses parents sont inconnus),
        // va à gauche/droite, puis descend vers fratrie
        var topY = person.y - h / 2;
        var linkY = topY - bendHeight;

        g.append("path")
          .attr("class", "sibling-link")
          .attr("d",
            "M " + person.x + " " + topY +
            " V " + linkY +
            " H " + siblingX +
            " V " + topY
          );

        // Dessiner le nœud fratrie
        self.drawNode(g, siblingX, siblingY, sibling, false, null, "sibling-node");
      });
    });
  }

  /**
   * Dessine un nœud rectangle avec texte (nouvelle structure)
   * @param {d3.Selection} g - Groupe SVG parent
   * @param {number} x - Position X
   * @param {number} y - Position Y
   * @param {Object} person - Données de la personne
   * @param {boolean} isRoot - Est-ce le nœud racine
   * @param {string} strokeColor - Couleur de bordure optionnelle
   * @param {string} [extraClass] - Classe supplémentaire (ex. "sibling-node" pour une fratrie)
   * @returns {d3.Selection} Le groupe du nœud créé
   */
  drawNode(g, x, y, person, isRoot, strokeColor, extraClass) {
    var self = this;
    var nodeG = g.append("g")
      .attr("class", "node" + (isRoot ? " root-node" : "") + (person.isConfidential ? " confidential" : "") + (extraClass ? " " + extraClass : ""))
      .attr("transform", "translate(" + x + "," + y + ")")
      .style("cursor", "pointer")
      // Clic sur la carte : ouvre seulement la fiche (sans recentrer l'arbre)
      .on("click", function() {
        self.masquerInfoBulle();
        self.nodeClickedFlag = true;  // Empêcher la fermeture du panneau
        d3.selectAll("#tree-container .node.node-active").classed("node-active", false);
        d3.select(this).classed("node-active", true);
        self.openPanel(person.id);
      })
      // Info-bulle au survol : nom complet, dates et lieux
      .on("mouseenter", function(event) { self.afficherInfoBulle(person, event); })
      .on("mousemove", function(event) { self.placerInfoBulle(event); })
      .on("mouseleave", function() { self.masquerInfoBulle(); });

    // Classe de sexe pour la couleur de bordure
    var sexClass = person.sex === 'M' ? 'male' : (person.sex === 'F' ? 'female' : 'unknown');

    // Rectangle du nœud avec coins arrondis
    nodeG.append("rect")
      .attr("x", -CONFIG.node.width / 2)
      .attr("y", -CONFIG.node.height / 2)
      .attr("width", CONFIG.node.width)
      .attr("height", CONFIG.node.height)
      .attr("rx", 8)
      .attr("ry", 8)
      .attr("class", sexClass)
      .style("stroke", strokeColor || null);

    // Ajouter le texte
    this.addNodeText(nodeG, person);

    // Icône « centrer » au coin de la carte (visible au survol, ou après un toucher) :
    // passe la personne en racine (vert), recentre l'arbre et ouvre sa fiche
    if (!isRoot) {
      var centrer = nodeG.append("g")
        .attr("class", "node-center-btn")
        .attr("transform", "translate(" + (CONFIG.node.width / 2 - 2) + "," + (-CONFIG.node.height / 2 + 2) + ")")
        .on("click", function(event) {
          event.stopPropagation();
          self.masquerInfoBulle();
          self.selectPerson(person.id);
          self.openPanel(person.id);
        });
      centrer.append("title").text("Centrer l'arbre sur cette personne");
      centrer.append("circle").attr("r", 8);
      centrer.append("circle").attr("class", "node-center-ring").attr("r", 3.2);
      centrer.append("path").attr("d", "M0,-5.8 V-3.6 M0,3.6 V5.8 M-5.8,0 H-3.6 M3.6,0 H5.8");
    }

    return nodeG;
  }

  /**
   * Affiche l'info-bulle d'un nœud (créée une seule fois, contenu en textContent)
   * @param {Object} person - Données de la personne
   * @param {MouseEvent} event - Événement de survol
   */
  afficherInfoBulle(person, event) {
    var bulle = document.getElementById("treeTooltip");
    if (!bulle) {
      bulle = document.createElement("div");
      bulle.id = "treeTooltip";
      bulle.className = "tree-tooltip";
      bulle.setAttribute("role", "tooltip");
      document.body.appendChild(bulle);
    }
    bulle.replaceChildren();
    var ajouter = function(parent, classe, texte) {
      var el = document.createElement("div");
      el.className = classe;
      el.textContent = texte;
      parent.appendChild(el);
      return el;
    };

    if (person.isConfidential) {
      ajouter(bulle, "tree-tooltip-name tree-tooltip-confidential", "Personne confidentielle");
    } else {
      var nom = ajouter(bulle, "tree-tooltip-name", "");
      var prenoms = person.firstNames || person.firstName || "";
      if (prenoms) nom.append(prenoms + " ");
      var nomFamille = document.createElement("span");
      nomFamille.className = "tree-tooltip-lastname";
      nomFamille.textContent = (person.lastName || "").toUpperCase();
      nom.appendChild(nomFamille);
      if (person.surnom) ajouter(bulle, "tree-tooltip-surnom", "dit " + person.surnom);

      var evenement = function(symbole, date, lieu) {
        if (!date && !lieu) return;
        var ligne = ajouter(bulle, "tree-tooltip-event", "");
        var sym = document.createElement("span");
        sym.className = "tree-tooltip-symbol";
        sym.textContent = symbole;
        ligne.appendChild(sym);
        var texte = document.createElement("span");
        if (date) {
          var d = document.createElement("span");
          d.className = "tree-tooltip-date";
          d.textContent = date;
          texte.appendChild(d);
        }
        if (lieu) {
          var l = document.createElement("span");
          l.className = "tree-tooltip-place";
          l.textContent = lieu;
          texte.appendChild(l);
        }
        ligne.appendChild(texte);
      };
      evenement(CONFIG.symbols.birth, person.fullBirthDate || person.birthDateDisplay || person.birthDate, person.birthPlace);
      evenement(CONFIG.symbols.death, person.fullDeathDate || person.deathDateDisplay || person.deathDate, person.deathPlace);
    }

    bulle.classList.add("visible");
    this.placerInfoBulle(event);
  }

  /**
   * Place l'info-bulle près du curseur, sans sortir de la fenêtre
   * @param {MouseEvent} event - Événement de souris
   */
  placerInfoBulle(event) {
    var bulle = document.getElementById("treeTooltip");
    if (!bulle || !bulle.classList.contains("visible")) return;
    var ecart = 14;
    var largeur = bulle.offsetWidth;
    var hauteur = bulle.offsetHeight;
    var x = event.clientX + ecart;
    var y = event.clientY + ecart;
    if (x + largeur > window.innerWidth - 8) x = event.clientX - ecart - largeur;
    if (y + hauteur > window.innerHeight - 8) y = event.clientY - ecart - hauteur;
    bulle.style.left = Math.max(8, x) + "px";
    bulle.style.top = Math.max(8, y) + "px";
  }

  masquerInfoBulle() {
    var bulle = document.getElementById("treeTooltip");
    if (bulle) bulle.classList.remove("visible");
  }

  /**
   * Ajoute le texte multi-ligne dans un nœud rectangle
   * @param {d3.Selection} nodeG - Groupe du nœud
   * @param {Object} person - Données de la personne
   */
  addNodeText(nodeG, person) {
    if (person.isConfidential) {
      var portrait = nodeG.append("g").attr("class", "confidential-portrait");
      portrait.append("circle").attr("cx", 0).attr("cy", -28).attr("r", 18);
      portrait.append("path").attr("d", "M -36 34 C -36 -2 -12 -10 0 -10 C 12 -10 36 -2 36 34 Z");
      nodeG.append("text")
        .attr("class", "confidential-label")
        .attr("x", 0).attr("y", 50)
        .attr("text-anchor", "middle")
        .text("Confidentiel");
      return;
    }

    var maxWidth = CONFIG.node.width - 10;
    // Au-delà, le texte (lignes de 17 px) déborde de la case de 130 px
    var maxLines = 7;
    // Au-delà, la case paraît pleine : les prénoms sont regroupés sur une même ligne
    var maxLinesConfortables = 5;
    // Un mot trop long peut être réduit jusqu'à 75 % de sa taille avant d'être coupé par « … »
    var minFontRatio = 0.75;

    // Largeur et taille de police d'un texte, mesurées dans le style réel de la case
    function mesurer(text, cssClass) {
      var temp = nodeG.append("text").style("visibility", "hidden").attr("class", cssClass || "").text(text);
      var node = temp.node();
      var mesure = {
        largeur: node.getComputedTextLength(),
        police: Number.parseFloat(window.getComputedStyle(node).fontSize) || 13
      };
      temp.remove();
      return mesure;
    }

    // Une ligne : telle quelle si elle tient, sinon en police réduite, sinon coupée par « … »
    function ajuster(text, cssClass) {
      var mesure = mesurer(text, cssClass);
      if (mesure.largeur <= maxWidth) return { text: text };
      var ratio = maxWidth / mesure.largeur;
      if (ratio >= minFontRatio) return { text: text, fontSize: (mesure.police * ratio).toFixed(1) + "px" };

      var truncated = text;
      while (truncated.length > 0) {
        truncated = truncated.slice(0, -1);
        if (mesurer(truncated + "…", cssClass).largeur <= maxWidth) return { text: truncated + "…" };
      }
      return { text: "…" };
    }

    // Répartit un mot composé sur plusieurs lignes, coupé après un trait d'union ou à une espace
    // (« Jean-Baptiste » → « Jean- » / « Baptiste »)
    function decouper(mot, cssClass) {
      if (mesurer(mot, cssClass).largeur <= maxWidth) return [mot];
      var morceaux = mot.match(/[^\s-]+-*|-+/g) || [mot];
      var lignes = [];
      morceaux.forEach(function(morceau) {
        var derniere = lignes[lignes.length - 1];
        if (derniere !== undefined) {
          var essai = derniere + (derniere.endsWith("-") ? "" : " ") + morceau;
          if (mesurer(essai, cssClass).largeur <= maxWidth) {
            lignes[lignes.length - 1] = essai;
            return;
          }
        }
        lignes.push(morceau);
      });
      return lignes;
    }

    // Construire les lignes avec gaps
    var lineHeight = 17;
    var gapAfterFirstnames = 4;  // Gap entre prénoms et nom
    var gapAfterLastname = 2;    // Gap entre nom et dates

    // Prénoms (un par ligne) puis nom ; avecDecoupe : passer à la ligne dans les mots composés
    function lignesDuNom(avecDecoupe) {
      var resultat = [];
      var ajouter = function(mot, cssClass, gapFinal) {
        var parties = avecDecoupe ? decouper(mot, cssClass) : [mot];
        parties.forEach(function(partie, index) {
          var ligne = ajuster(partie, cssClass);
          ligne.class = cssClass;
          ligne.extraGap = index === parties.length - 1 ? gapFinal : 0;
          resultat.push(ligne);
        });
      };
      var firstNames = person.firstNames || person.firstName || "";
      if (firstNames) {
        var prenoms = firstNames.trim().split(/\s+/);
        prenoms.forEach(function(prenom, index) {
          ajouter(prenom, "node-text-firstname", index === prenoms.length - 1 ? gapAfterFirstnames : 0);
        });
      }
      var lastName = person.lastName || "";
      if (lastName) {
        ajouter(lastName.toUpperCase(), "node-text-lastname", gapAfterLastname);
      }
      return resultat;
    }

    // Case chargée : mettre plusieurs prénoms sur une même ligne quand ils tiennent dans la largeur
    function regrouperPrenoms(lignes) {
      var resultat = [];
      // Un prénom réduit (fontSize) occupe déjà toute la largeur
      var regroupable = function(l) { return l && l.class === "node-text-firstname" && !l.fontSize; };
      lignes.forEach(function(ligne) {
        var precedente = resultat[resultat.length - 1];
        if (regroupable(ligne) && regroupable(precedente)) {
          var essai = precedente.text + (precedente.text.endsWith("-") ? "" : " ") + ligne.text;
          if (mesurer(essai, ligne.class).largeur <= maxWidth) {
            precedente.text = essai;
            precedente.extraGap = ligne.extraGap;
            return;
          }
        }
        resultat.push(ligne);
      });
      return resultat;
    }

    var lines = lignesDuNom(true);

    // Dates avec "né en" / "née en" selon le sexe
    var birthYear = "";
    var deathYear = "";
    if (person.birthDate) {
      birthYear = person.birthDate.length > 4 ? person.birthDate.substring(0, 4) : person.birthDate;
    } else if (person.fullBirthDate) {
      var bm = person.fullBirthDate.match(/\d{4}/);
      birthYear = bm ? bm[0] : person.fullBirthDate;
    }
    if (person.deathDate) {
      deathYear = person.deathDate.length > 4 ? person.deathDate.substring(0, 4) : person.deathDate;
    } else if (person.fullDeathDate) {
      var dm = person.fullDeathDate.match(/\d{4}/);
      deathYear = dm ? dm[0] : person.fullDeathDate;
    }

    if (!birthYear && !person.isConfidential) birthYear = '?';
    var datesText = "";
    if (birthYear && deathYear) {
      datesText = birthYear + " - " + deathYear;
    } else if (birthYear) {
      var bornText = (person.sex === 'F') ? "née en " : "né en ";
      datesText = bornText + birthYear;
    } else if (deathYear) {
      datesText = CONFIG.symbols.death + " " + deathYear;
    }

    var nbLignesDates = datesText ? 1 : 0;
    if (lines.length + nbLignesDates > maxLinesConfortables) {
      lines = regrouperPrenoms(lines);
    }
    // Encore trop de lignes avec les mots composés répartis : revenir à un mot par ligne
    if (lines.length + nbLignesDates > maxLines) {
      lines = regrouperPrenoms(lignesDuNom(false));
    }
    if (datesText) {
      var ligneDates = ajuster(datesText, "node-text-dates");
      ligneDates.class = "node-text-dates";
      ligneDates.extraGap = 0;
      lines.push(ligneDates);
    }

    // Case encore pleine : resserrer l'interligne pour garder une marge en haut et en bas
    var margeVerticale = 8;
    var totalGaps = lines.reduce(function(somme, line) { return somme + (line.extraGap || 0); }, 0);
    var hauteurDisponible = CONFIG.node.height - 2 * margeVerticale - totalGaps;
    lineHeight = Math.min(lineHeight, hauteurDisponible / lines.length);

    // Calculer la hauteur totale avec les gaps
    var totalHeight = lines.length * lineHeight + totalGaps;
    var startY = -totalHeight / 2 + lineHeight / 2;

    // Créer l'élément texte avec tspans
    var textElem = nodeG.append("text")
      .attr("class", "node-text")
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle");

    var currentY = startY;
    lines.forEach(function(line) {
      textElem.append("tspan")
        .attr("x", 0)
        .attr("y", currentY)
        .attr("class", line.class)
        .style("font-size", line.fontSize || null)
        .text(line.text);
      currentY += lineHeight + (line.extraGap || 0);
    });
  }
}

function getFullName(person) {
  return person.firstNames + ' ' + person.lastName;
}

/**
 * Adresse de la recherche du registre d'un acte aux Archives de la Manche
 * @param {string} typeActe - "naissances", "mariages" ou "décès"
 * @param {string} date - Date contenant l'année sur 4 chiffres
 * @param {string} lieu - « (Ancienne commune) Commune, Manche, Normandie, France »
 * @returns {string|null} null si l'acte n'est pas en ligne (autre département, année absente ou trop récente)
 */
function lienRegistre(typeActe, date, lieu) {
  var r = CONFIG.registres;
  var parties = (lieu || "").split(",").map(function(p) { return p.trim(); });
  var annee = Number.parseInt((String(date || "").match(/\d{4}/) || [])[0], 10);
  if (parties[1] !== r.departement || !annee || annee > r.anneeMax) return null;

  // L'ancienne commune, entre parenthèses, est celle sous laquelle les registres sont classés
  var ancienne = /^\(([^)]+)\)/.exec(parties[0]);
  var commune = (ancienne ? ancienne[1] : parties[0]).toLowerCase();

  var prefixe = r.moteur + "--filtreGroupes";
  var filtre = function(champ, valeur, mode) {
    var cle = prefixe + "%5Bgroupes%5D%5B0%5D%5B" + champ + "%5D";
    return "&" + cle + "%5Bop%5D=AND" +
      "&" + cle + "%5Bq%5D%5B%5D=" + encodeURIComponent(valeur) +
      "&" + cle + "%5Bextras%5D%5Bmode%5D=" + mode;
  };

  return r.page + "?" + prefixe + "%5Bmode%5D=simple&" + prefixe + "%5Bop%5D=AND" +
    filtre(r.champCommune, commune, "popup") +
    (annee < r.debutEtatCivil ? "" : filtre(r.champType, typeActe, "popup")) +
    filtre(r.champAnnee, annee + "|" + annee, "slider") +
    "&" + r.moteur + "--from=0&" + r.moteur + "--resultSize=25" +
    "&" + r.moteur + "--contenuIds%5B%5D=" + r.contenuId +
    "&" + r.moteur + "--modeRestit=" + r.modeRestit;
}
