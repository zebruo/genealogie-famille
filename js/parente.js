"use strict";

/**
 * Lien de parenté entre deux personnes (page parente.html)
 * Liens de sang (par l'ancêtre commun le plus proche) et liens par alliance
 */

const Parente = {
  membres: {},

  // ── Données ────────────────────────────────────────────────

  async charger() {
    const reponse = await fetch("admin/api3.php?action=getFamilyData");
    if (!reponse.ok) throw new Error("Impossible de charger les données de la famille");
    this.membres = await reponse.json();
    this.indexer();
  },

  parents(id) {
    const m = this.membres[id];
    return m && Array.isArray(m.parentIds) ? m.parentIds.map(String).filter(p => this.membres[p]) : [];
  },

  /**
   * Ascendants d'une personne : id → { dist, enfant } (enfant = personne suivante vers le bas)
   */
  ascendants(id) {
    const vus = new Map([[id, { dist: 0, enfant: null }]]);
    let niveau = [id];
    while (niveau.length) {
      const suivant = [];
      niveau.forEach(courant => {
        this.parents(courant).forEach(p => {
          if (!vus.has(p)) {
            vus.set(p, { dist: vus.get(courant).dist + 1, enfant: courant });
            suivant.push(p);
          }
        });
      });
      niveau = suivant;
    }
    return vus;
  },

  // Chemin de l'ancêtre vers la personne : [ancêtre, …, personne]
  cheminDepuis(ancetre, table) {
    const chemin = [ancetre];
    let courant = ancetre;
    while (table.get(courant).enfant !== null) {
      courant = table.get(courant).enfant;
      chemin.push(courant);
    }
    return chemin;
  },

  /**
   * Lien de sang entre a et b, ou null
   * Retourne { ancetre, conjoint, gA, gB, cheminA, cheminB, demi }
   */
  lienDeSang(a, b) {
    const ascA = this.ascendants(a);
    const ascB = this.ascendants(b);
    let meilleur = null;
    ascA.forEach((infoA, id) => {
      if (!ascB.has(id)) return;
      const somme = infoA.dist + ascB.get(id).dist;
      if (!meilleur || somme < meilleur.somme ||
          (somme === meilleur.somme && Math.abs(infoA.dist - ascB.get(id).dist) < Math.abs(meilleur.gA - meilleur.gB))) {
        meilleur = { id, somme, gA: infoA.dist, gB: ascB.get(id).dist };
      }
    });
    if (!meilleur) return null;

    const { id: ancetre, gA, gB } = meilleur;
    const cheminA = this.cheminDepuis(ancetre, ascA);
    const cheminB = this.cheminDepuis(ancetre, ascB);

    // Conjoint de l'ancêtre, s'il est aussi ancêtre commun au même rang (couple d'ancêtres)
    let conjoint = null;
    if (gA > 0 && gB > 0) {
      const enfantA = cheminA[1];
      const enfantB = cheminB[1];
      const autresA = this.parents(enfantA).filter(p => p !== ancetre);
      const autresB = this.parents(enfantB).filter(p => p !== ancetre);
      conjoint = autresA.find(p => autresB.includes(p)) || null;
    }

    // Demi-lien : chaque branche a deux parents connus, mais un seul en commun
    let demi = false;
    if (gA > 0 && gB > 0 && !conjoint) {
      demi = this.parents(cheminA[1]).length === 2 && this.parents(cheminB[1]).length === 2;
    }

    return { ancetre, conjoint, gA, gB, cheminA, cheminB, demi };
  },

  // ── Vocabulaire ────────────────────────────────────────────

  sexe(id) {
    return (this.membres[id] && this.membres[id].sex) === "F" ? "F" : "M";
  },

  genre(id, masculin, feminin) {
    return this.sexe(id) === "F" ? feminin : masculin;
  },

  arrieres(n) {
    return "arrière-".repeat(Math.max(0, n));
  },

  ordinal(n) {
    return n === 1 ? "1er" : n + "e";
  },

  // Côté paternel ou maternel : sexe du parent de la personne sur le chemin
  cote(chemin, personne) {
    const parent = chemin[chemin.length - 2];
    if (!parent) return "";
    const masculin = this.sexe(parent) === "M";
    return this.sexe(personne) === "F"
      ? (masculin ? " paternelle" : " maternelle")
      : (masculin ? " paternel" : " maternel");
  },

  /**
   * Nom du lien de x par rapport à y
   * gX, gY : générations entre x (ou y) et l'ancêtre ; cheminX, cheminY : chemins ancêtre → x et ancêtre → y
   * Retourne { article, nom }
   */
  nommer(x, gX, gY, cheminX, cheminY, demi) {
    const un = this.genre(x, "un", "une");
    const le = this.genre(x, "le", "la");
    const pre = demi ? "demi-" : "";

    if (gX === 0 && gY === 0) return { article: "", nom: "la même personne" };

    // x est un ascendant de y
    if (gX === 0) {
      if (gY === 1) return { article: le, nom: this.genre(x, "père", "mère") };
      if (gY <= 5) {
        const base = this.arrieres(gY - 2) + this.genre(x, "grand-père", "grand-mère");
        // Terme traditionnel jusqu'à la 4e génération : aïeul, bisaïeul, trisaïeul
        const terme = { 2: "aïeul", 3: "bisaïeul", 4: "trisaïeul" }[gY];
        const traditionnel = terme ? " (" + terme + this.genre(x, "", "e") + ")" : "";
        return { article: gY === 2 ? le : un, nom: base + (gY === 2 ? this.cote(cheminY, x) : "") + traditionnel };
      }
      return { article: un, nom: this.genre(x, "ascendant", "ascendante") + " à la " + this.ordinal(gY) + " génération" };
    }

    // x est un descendant de y
    if (gY === 0) {
      if (gX === 1) return { article: un, nom: this.genre(x, "fils", "fille") };
      if (gX <= 5) return { article: un, nom: this.arrieres(gX - 2) + this.genre(x, "petit-fils", "petite-fille") };
      return { article: un, nom: this.genre(x, "descendant", "descendante") + " à la " + this.ordinal(gX) + " génération" };
    }

    // Frère ou sœur
    if (gX === 1 && gY === 1) return { article: un, nom: pre + this.genre(x, "frère", "sœur") };

    // x est frère ou sœur d'un ascendant de y : oncle, grand-oncle…
    // Au-delà de deux « arrière- », frère ou sœur d'un ascendant (ou descendant d'un frère ou d'une sœur)
    if (gX === 1 && gY > 5) {
      const asc = cheminY[1];
      return { article: un, nom: pre + this.genre(x, "frère", "sœur") + " " + this.genre(asc, "d'un ascendant", "d'une ascendante") +
        " à la " + this.ordinal(gY - 1) + " génération" };
    }
    if (gY === 1 && gX > 5) {
      return { article: un, nom: this.genre(x, "descendant", "descendante") + " à la " + this.ordinal(gX - 1) + " génération " +
        this.genre(cheminX[1], "d'un ", "d'une ") + pre + this.genre(cheminX[1], "frère", "sœur") };
    }

    if (gX === 1) {
      const base = gY === 2 ? this.genre(x, "oncle", "tante")
        : this.arrieres(gY - 3) + this.genre(x, "grand-oncle", "grand-tante");
      return { article: un, nom: pre + base + (gY === 2 ? this.cote(cheminY, x) : "") };
    }

    // x descend d'un frère ou d'une sœur de y : neveu, petit-neveu…
    if (gY === 1) {
      const base = gX === 2 ? this.genre(x, "neveu", "nièce")
        : this.arrieres(gX - 3) + this.genre(x, "petit-neveu", "petite-nièce");
      return { article: un, nom: pre + base };
    }

    // Cousins
    const cousin = this.genre(x, "cousin", "cousine");
    const issu = this.genre(x, "issu", "issue");
    const memeRang = {
      2: this.genre(x, " germain", " germaine"),
      3: " " + issu + " de germains",
      4: " " + issu + " d'issus de germains"
    };
    if (gX === gY && memeRang[gX]) return { article: un, nom: pre + cousin + memeRang[gX] };
    // x est cousin germain d'un parent de y : « oncle à la mode de Bretagne »
    if (gX === 2 && gY === 3) return { article: un, nom: pre + this.genre(x, "oncle", "tante") + " à la mode de Bretagne" };
    if (gX === 3 && gY === 2) return { article: un, nom: pre + this.genre(x, "neveu", "nièce") + " à la mode de Bretagne" };
    return { article: un, nom: pre + cousin + " au " + this.ordinal(gX + gY) + " degré" };
  },

  // ── Affichage ──────────────────────────────────────────────

  echapper(texte) {
    const div = document.createElement("div");
    div.textContent = texte == null ? "" : String(texte);
    return div.innerHTML;
  },

  nomComplet(id) {
    const m = this.membres[id];
    if (!m) return "Inconnu";
    if (m.isConfidential) return "Personne confidentielle";
    return ((m.firstNames || m.firstName || "") + " " + (m.lastName || "")).trim();
  },

  annees(id) {
    const m = this.membres[id];
    if (!m || m.isConfidential) return "";
    const n = m.birthDate || "";
    const d = m.deathDate || "";
    if (!n && !d) return "";
    return (n || "?") + (d ? " – " + d : "");
  },

  lienPersonne(id) {
    return '<a class="parente-nom" href="index.html?person=' + encodeURIComponent(id) + '">' +
      this.echapper(this.nomComplet(id)) + "</a>";
  },

  phrase(x, y, lien) {
    const r = this.nommer(x, lien.gX, lien.gY, lien.cheminX, lien.cheminY, lien.demi);
    return "<p class=\"parente-phrase\"><strong>" + this.echapper(this.nomComplet(x)) + "</strong> est " +
      (r.article ? r.article + " " : "") + "<strong class=\"parente-rel\">" + this.echapper(r.nom) + "</strong> " + this.de(y) + "<strong>" +
      this.echapper(this.nomComplet(y)) + "</strong></p>";
  },

  // Nom et années sur une ligne
  identite(id) {
    const annees = this.annees(id);
    return this.lienPersonne(id) + (annees ? ' <span class="parente-annees">' + this.echapper(annees) + "</span>" : "");
  },

  /**
   * Carte d'une personne
   * extremite : l'une des deux personnes comparées (carte pleine)
   * etiquette : lien de la personne avec l'extrémité de sa branche (Père, Grand-père…)
   */
  carte(id, options) {
    const opts = options || {};
    // Conjoint par lequel passe une alliance : affiché à côté de la personne, sur la même ligne
    const attache = opts.extremite && !opts.seule && this.attaches ? this.attaches[id] : null;
    if (attache) {
      const annee = this.anneeMariage(id, attache);
      // Grille à trois colonnes : la personne reste au centre, sous le trait qui descend vers elle
      return '<div class="parente-couple"><span></span>' + this.carte(id, { extremite: true, seule: true }) +
        '<span class="parente-couple-conjoint"><span class="parente-union">' +
        (annee ? '<i class="fas fa-ring"></i> ' + this.echapper(annee) : "") + "</span>" +
        this.carte(attache, { extremite: true, seule: true }) + "</span></div>";
    }
    if (opts.extremite) {
      const annees = this.annees(id);
      // Les personnes comparées en plein ; les autres extrémités (conjoints d'une alliance) en contour
      const relais = this.principales && !this.principales.has(id) ? " parente-relais" : "";
      return '<div class="parente-carte parente-extremite' + relais + '">' +
        '<span class="parente-bloc">' + this.lienPersonne(id) +
        (annees ? '<span class="parente-annees">' + this.echapper(annees) + "</span>" : "") + "</span></div>";
    }
    return '<div class="parente-carte">' +
      (opts.etiquette ? '<span class="parente-etiquette">' + this.echapper(opts.etiquette) + "</span>" : "") +
      '<span class="parente-ligne">' + this.identite(id) + "</span></div>";
  },

  // Autre parent de l'enfant (conjoint de la personne sur le chemin)
  autreParent(personne, enfant) {
    return this.parents(enfant).find(p => p !== personne) || null;
  },

  anneeMariage(x, y) {
    const mx = this.membres[x];
    const my = this.membres[y];
    if (!mx || !my || mx.isConfidential || my.isConfidential) return "";
    const mariage = (mx.marriages || {})[y];
    return mariage && mariage.marriageDate ? String(mariage.marriageDate) : "";
  },

  // Ligne « x conjoint » sous une carte
  ligneConjoint(personne, enfant) {
    const conjoint = this.autreParent(personne, enfant);
    if (!conjoint) return "";
    return '<div class="parente-conjoint"><span class="parente-et">x</span>' +
      '<span class="parente-ligne">' + this.identite(conjoint) + "</span></div>";
  },

  // Lien d'un ascendant avec l'extrémité de la branche, avec majuscule
  etiquette(id, generations, chemin) {
    // Sans le terme traditionnel entre parenthèses, pour garder des cartes compactes
    const nom = this.nommer(id, 0, generations, null, chemin, false).nom.replace(/ \(.*\)$/, "");
    return nom.charAt(0).toUpperCase() + nom.slice(1);
  },

  // Branche descendante (sans l'ancêtre) : chaque carte suivie du conjoint qui mène à l'enfant suivant
  branche(chemin) {
    const fin = chemin.length - 1;
    return chemin.slice(1).map((id, i) => {
      const rang = i + 1;
      if (rang === fin) return '<div class="parente-pas">' + this.carte(id, { extremite: true }) + "</div>";
      return '<div class="parente-pas">' + this.carte(id, { etiquette: this.etiquette(id, fin - rang, chemin) }) +
        this.ligneConjoint(id, chemin[rang + 1]) + "</div>";
    }).join("");
  },

  // Couple en haut du schéma
  couple(ancetre, conjoint, extremite) {
    // Le conjoint de l'alliance est déjà attaché à la carte de l'ancêtre
    if (extremite && this.attaches && this.attaches[ancetre] === conjoint) conjoint = null;
    if (!conjoint) return '<div class="parente-sommet">' + this.carte(ancetre, { extremite }) + "</div>";
    const annee = this.anneeMariage(ancetre, conjoint);
    return '<div class="parente-sommet">' + this.carte(ancetre, { extremite }) +
      '<span class="parente-union">' + (annee ? '<i class="fas fa-ring"></i> ' + this.echapper(annee) : "") + "</span>" +
      this.carte(conjoint) + "</div>";
  },

  schema(r) {
    const direct = r.gA === 0 || r.gB === 0;

    // Ligne directe : l'ascendant et son conjoint en haut, une seule colonne
    if (direct) {
      const chemin = r.gA === 0 ? r.cheminB : r.cheminA;
      return '<p class="parente-legende">Ligne directe</p><div class="parente-schema">' +
        this.couple(r.ancetre, this.autreParent(r.ancetre, chemin[1]), true) +
        '<div class="parente-colonnes"><div class="parente-colonne">' + this.branche(chemin) + "</div></div></div>";
    }

    // Demi-lien : le conjoint de l'ancêtre diffère selon la branche, il s'affiche en tête de colonne
    const enTete = chemin => (r.conjoint ? "" : '<div class="parente-pas parente-tete">' + this.ligneConjoint(r.ancetre, chemin[1]) + "</div>");
    return '<p class="parente-legende">' + (r.conjoint ? "Ancêtres communs" : "Ancêtre commun") + '</p><div class="parente-schema">' +
      this.couple(r.ancetre, r.conjoint, false) +
      '<div class="parente-colonnes parente-deux">' +
      '<div class="parente-colonne">' + enTete(r.cheminA) + this.branche(r.cheminA) + "</div>" +
      '<div class="parente-colonne">' + enTete(r.cheminB) + this.branche(r.cheminB) + "</div>" +
      "</div></div>";
  },

  // ── Liens par alliance ─────────────────────────────────────

  // Index des enfants et des conjoints (mariages, ou parents d'un même enfant)
  indexer() {
    this.enfantsDe = {};
    this.conjointsDe = {};
    const ajouter = (table, x, y) => {
      (table[x] = table[x] || new Set()).add(y);
    };
    Object.keys(this.membres).forEach(id => {
      const parents = this.parents(id);
      parents.forEach(p => ajouter(this.enfantsDe, p, id));
      parents.forEach(p => parents.forEach(q => { if (p !== q) ajouter(this.conjointsDe, p, q); }));
      const m = this.membres[id];
      (m.spouseIds || []).map(String).filter(s => this.membres[s] && s !== id).forEach(s => {
        ajouter(this.conjointsDe, id, s);
        ajouter(this.conjointsDe, s, id);
      });
    });
  },

  /**
   * Chemin le plus simple de a à b : le moins de passages entre conjoints, puis le plus court.
   * Entre deux conjoints, le chemin monte vers un ancêtre puis redescend (jamais par un enfant commun).
   * Retourne { troncons: [[id…], …], conjoints: [[p, q], …] } ou null
   */
  cheminAlliance(a, b) {
    const PAS_CONJOINT = 10000;
    const cle = (id, descente) => id + "|" + (descente ? 1 : 0);
    const couts = new Map([[cle(a, false), 0]]);
    const precedent = new Map();
    const ouverts = new Map([[cle(a, false), { id: a, descente: false }]]);
    let arrivee = null;

    while (ouverts.size) {
      // Plus petit coût parmi les états ouverts
      let choix = null;
      for (const k of ouverts.keys()) {
        if (choix === null || couts.get(k) < couts.get(choix)) choix = k;
      }
      const { id, descente } = ouverts.get(choix);
      ouverts.delete(choix);
      if (id === b) { arrivee = choix; break; }

      const voisins = [];
      if (!descente) this.parents(id).forEach(p => voisins.push([p, false, 1, "parent"]));
      (this.enfantsDe[id] || []).forEach(e => voisins.push([e, true, 1, "enfant"]));
      (this.conjointsDe[id] || []).forEach(c => voisins.push([c, false, PAS_CONJOINT, "conjoint"]));

      voisins.forEach(([v, desc, cout, type]) => {
        const k = cle(v, desc);
        const total = couts.get(choix) + cout;
        if (!couts.has(k) || total < couts.get(k)) {
          couts.set(k, total);
          precedent.set(k, { de: choix, type });
          ouverts.set(k, { id: v, descente: desc });
        }
      });
    }
    if (!arrivee) return null;

    // Reconstitution, puis découpage aux passages entre conjoints
    const etapes = [];
    for (let k = arrivee; precedent.has(k); k = precedent.get(k).de) etapes.unshift({ id: k.split("|")[0], type: precedent.get(k).type });
    const troncons = [[a]];
    const conjoints = [];
    etapes.forEach(({ id, type }) => {
      if (type === "conjoint") {
        conjoints.push([troncons[troncons.length - 1].slice(-1)[0], id]);
        troncons.push([id]);
      } else {
        troncons[troncons.length - 1].push(id);
      }
    });
    return { troncons, conjoints };
  },

  // Générations d'un tronçon de sang : { g1 : début → ancêtre, g2 : ancêtre → fin }
  generations(troncon) {
    if (troncon.length === 1) return { g1: 0, g2: 0, lien: null };
    const lien = this.lienDeSang(troncon[0], troncon[troncon.length - 1]);
    return { g1: lien.gA, g2: lien.gB, lien };
  },

  /**
   * Nom d'une alliance simple (un seul passage entre conjoints), pour x par rapport à y
   * avant : tronçon y → conjoint ; apres : conjoint → x
   */
  nommerAlliance(x, avant, apres, epoux) {
    const un = this.genre(x, "un", "une");
    const le = this.genre(x, "le", "la");
    const est = (g, a1, a2) => g.g1 === a1 && g.g2 === a2;

    if (est(avant, 0, 0)) {
      if (est(apres, 0, 0)) {
        return epoux ? { article: "l'", nom: this.genre(x, "époux", "épouse") }
          : { article: le, nom: this.genre(x, "compagnon", "compagne") };
      }
      if (est(apres, 1, 0)) return { article: le, nom: this.genre(x, "beau-père", "belle-mère") };
      if (est(apres, 0, 1)) return { article: un, nom: this.genre(x, "beau-fils", "belle-fille") };
      if (est(apres, 1, 1)) return { article: un, nom: this.genre(x, "beau-frère", "belle-sœur") };
    }
    if (est(apres, 0, 0)) {
      if (est(avant, 1, 0)) return { article: un, nom: this.genre(x, "beau-père", "belle-mère") };
      if (est(avant, 0, 1)) return { article: un, nom: this.genre(x, "gendre", "belle-fille") };
      if (est(avant, 1, 1)) return { article: un, nom: this.genre(x, "beau-frère", "belle-sœur") };
    }
    return null;
  },

  // « de » ou « d' » devant un prénom
  de(id) {
    return /^[aeiouyàâéèêëîïôöùûüœæ]/i.test(this.nomComplet(id)) ? "d'" : "de ";
  },

  // « Prénom est [article] [nom] de Prénom »
  phraseTexte(x, r, y) {
    const article = r.article ? r.article + (r.article.endsWith("'") ? "" : " ") : "";
    return "<p class=\"parente-phrase\"><strong>" + this.echapper(this.nomComplet(x)) + "</strong> est " +
      article + "<strong class=\"parente-rel\">" + this.echapper(r.nom) + "</strong> " + this.de(y) + "<strong>" +
      this.echapper(this.nomComplet(y)) + "</strong></p>";
  },

  // Lien de sang de x par rapport à y : { article, nom }
  nomDeSang(x, y) {
    const r = this.lienDeSang(y, x);
    return this.nommer(x, r.gB, r.gA, r.cheminB, r.cheminA, r.demi);
  },

  conjointDe(x, epoux) {
    return epoux ? this.genre(x, "époux", "épouse") : this.genre(x, "compagnon", "compagne");
  },

  /**
   * Phrases d'une alliance dont un côté est vide : a est le conjoint de p, p est parent par le sang de b
   * « b est le grand-père de p, épouse de a » et « a est l'époux de p, petite-fille de b »
   */
  phrasesConjointDeParent(a, p, b, epoux) {
    const nomB = this.nomDeSang(b, p);
    const nomP = this.nomDeSang(p, b);
    const article = nomB.article ? nomB.article + " " : "";
    const ligne1 = "<p class=\"parente-phrase\"><strong>" + this.echapper(this.nomComplet(b)) + "</strong> est " + article +
      "<strong class=\"parente-rel\">" + this.echapper(nomB.nom) + "</strong> " + this.de(p) + "<strong>" + this.echapper(this.nomComplet(p)) + "</strong>, " +
      this.conjointDe(p, epoux) + " " + this.de(a) + "<strong>" + this.echapper(this.nomComplet(a)) + "</strong></p>";
    const ligne2 = "<p class=\"parente-phrase\"><strong>" + this.echapper(this.nomComplet(a)) + "</strong> est " +
      (epoux ? "l'" : this.genre(a, "le ", "la ")) + "<strong class=\"parente-rel\">" + this.conjointDe(a, epoux) + "</strong> " + this.de(p) +
      "<strong>" + this.echapper(this.nomComplet(p)) + "</strong>, " + "<strong class=\"parente-rel\">" + this.echapper(nomP.nom) + "</strong> " + this.de(b) +
      "<strong>" + this.echapper(this.nomComplet(b)) + "</strong></p>";
    return [ligne1, ligne2];
  },

  // Phrase d'un tronçon de sang : la fin du tronçon par rapport à son début
  phraseTroncon(troncon) {
    const debut = troncon[0];
    const fin = troncon[troncon.length - 1];
    return this.phraseTexte(fin, this.nomDeSang(fin, debut), debut);
  },

  phraseConjoints(p, q) {
    return '<p class="parente-phrase parente-par">ce lien passe par les conjoints <strong>' +
      this.echapper(this.nomComplet(p)) + "</strong> et <strong>" + this.echapper(this.nomComplet(q)) + "</strong></p>";
  },

  /**
   * Bloc « Conjoints » entre deux tronçons du schéma.
   * Seules les personnes absentes des tronçons voisins (tronçon vide) y ont une carte.
   */
  blocConjoints(p, q, cartes) {
    const annee = this.anneeMariage(p, q);
    return '<div class="parente-alliance"><span class="parente-alliance-titre"><i class="fas fa-ring"></i> Conjoints' +
      (annee ? " · " + this.echapper(annee) : "") + "</span>" +
      (cartes.length ? '<div class="parente-sommet">' + cartes.map(id => this.carte(id, { extremite: true }))
        .join('<span class="parente-union"></span>') + "</div>" : "") + "</div>";
  },

  // Résultat d'un lien par alliance (phrases et schéma), en HTML
  renduAlliance(a, b) {
    const chemin = this.cheminAlliance(a, b);
    if (!chemin) {
      return '<div class="encart encart-alerte">Aucun lien trouvé entre ' +
        this.echapper(this.nomComplet(a)) + " et " + this.echapper(this.nomComplet(b)) + ".</div>";
    }
    const { troncons, conjoints } = chemin;
    const phrases = this.phrasesAlliance(a, b, chemin);

    // Schéma : un conjoint dont le tronçon est vide s'attache à la carte de l'autre conjoint,
    // sinon un bloc « Conjoints » relie les deux tronçons
    this.attaches = {};
    const blocs = conjoints.map(([p, q], i) => {
      const videAvant = troncons[i].length === 1;
      const videApres = troncons[i + 1].length === 1;
      if (videAvant && !videApres) { this.attaches[q] = p; return ""; }
      if (videApres && !videAvant) { this.attaches[p] = q; return ""; }
      return this.blocConjoints(p, q, videAvant ? [p, q] : []);
    });
    const morceaux = [];
    troncons.forEach((troncon, i) => {
      if (troncon.length > 1) morceaux.push('<div class="parente-troncon">' + this.schema(this.lienDeSang(troncon[0], troncon[troncon.length - 1])) + "</div>");
      if (blocs[i]) morceaux.push(blocs[i]);
    });

    return '<div class="parente-phrases">' + phrases +
      '<p class="parente-degre">Lien par alliance' +
      (conjoints.length > 1 ? " · " + conjoints.length + " passages entre conjoints" : "") + "</p></div>" + morceaux.join("");
  },

  // Phrases d'un lien par alliance (b par rapport à a, puis a par rapport à b)
  phrasesAlliance(a, b, chemin) {
    const { troncons, conjoints } = chemin;

    // Un seul couple sur le chemin : un nom (beau-père…) ou une phrase « conjoint de » dans chaque sens
    let resume = "";
    if (conjoints.length === 1) {
      const [p, q] = conjoints[0];
      const epoux = !!((this.membres[p].marriages || {})[q]);
      const avant = this.generations(troncons[0]);
      const apres = this.generations(troncons[1]);
      const versB = this.nommerAlliance(b, avant, apres, epoux);
      const versA = this.nommerAlliance(a, { g1: apres.g2, g2: apres.g1 }, { g1: avant.g2, g2: avant.g1 }, epoux);
      if (versB && versA) {
        resume = this.phraseTexte(b, versB, a) + this.phraseTexte(a, versA, b);
      } else if (troncons[0].length === 1) {
        resume = this.phrasesConjointDeParent(a, q, b, epoux).join("");
      } else if (troncons[1].length === 1) {
        resume = this.phrasesConjointDeParent(b, p, a, epoux).reverse().join("");
      }
    }

    // Sinon : une phrase par tronçon de sang, reliées par les conjoints
    if (resume) return resume;
    let detail = "";
    troncons.forEach((troncon, i) => {
      if (troncon.length > 1) detail += this.phraseTroncon(troncon);
      if (conjoints[i]) detail += this.phraseConjoints(conjoints[i][0], conjoints[i][1]);
    });
    return detail;
  },

  // Phrases d'un lien de sang (b par rapport à a, puis a par rapport à b)
  phrasesSang(r, a, b) {
    return this.phrase(b, a, { gX: r.gB, gY: r.gA, cheminX: r.cheminB, cheminY: r.cheminA, demi: r.demi }) +
      this.phrase(a, b, { gX: r.gA, gY: r.gB, cheminX: r.cheminA, cheminY: r.cheminB, demi: r.demi });
  },

  /**
   * Phrases seules, pour la fiche de l'arbre : lien de b (personne affichée) avec a (individu racine)
   * membres : données de getFamilyData déjà chargées. Retourne { phrases, generation } ou null.
   */
  resume(membres, a, b) {
    if (this.membres !== membres) {
      this.membres = membres;
      this.indexer();
    }
    const de = String(a);
    const avec = String(b);
    if (de === avec || !this.membres[de] || !this.membres[avec]) return null;
    const r = this.lienDeSang(de, avec);
    if (r) return { phrases: this.phrasesSang(r, de, avec), generation: r.gA === 0 || r.gB === 0 ? r.gA + r.gB : null };
    const chemin = this.cheminAlliance(de, avec);
    return chemin ? { phrases: this.phrasesAlliance(de, avec, chemin), generation: null } : null;
  },

  // Résultat complet (phrases et schéma) entre a et b, en HTML
  rendu(a, b) {
    if (a === b) {
      return '<div class="encart encart-info">Choisissez deux personnes différentes.</div>';
    }
    this.principales = new Set([a, b]);
    this.attaches = {};
    const r = this.lienDeSang(a, b);
    if (!r) return this.renduAlliance(a, b);
    const degre = '<p class="parente-degre">Degré de parenté : ' + (r.gA + r.gB) + "</p>";
    return '<div class="parente-phrases">' + this.phrasesSang(r, a, b) + degre + "</div>" + this.schema(r);
  },

  afficher(a, b) {
    const zone = document.getElementById("parenteResultat");
    zone.innerHTML = a && b ? this.rendu(a, b) : "";
  },

  // ── Fenêtre au-dessus de l'arbre (index.html) ─────────────

  ouvrirFenetre(a, b) {
    const fenetre = document.getElementById("parenteModal");
    if (!fenetre || !this.membres[a] || !this.membres[b]) return;
    document.getElementById("parenteModalContenu").innerHTML = this.rendu(a, b) +
      '<a class="parente-modal-page" href="parente.html?de=' + encodeURIComponent(a) + "&avec=" + encodeURIComponent(b) +
      '"><i class="fas fa-up-right-from-square" aria-hidden="true"></i> Comparer d\'autres personnes</a>';
    fenetre.classList.add("show");
  },

  fermerFenetre() {
    const fenetre = document.getElementById("parenteModal");
    if (fenetre) fenetre.classList.remove("show");
  },

  // Clics dans l'arbre : bouton « Voir le schéma » de la fiche, noms et fermeture de la fenêtre
  brancherFenetre() {
    const fenetre = document.getElementById("parenteModal");
    if (!fenetre) return;
    document.addEventListener("click", e => {
      const bouton = e.target.closest("[data-parente-de]");
      if (bouton) this.ouvrirFenetre(bouton.dataset.parenteDe, bouton.dataset.parenteAvec);
    });
    fenetre.addEventListener("click", e => {
      if (e.target === fenetre || e.target.closest("#parenteModalFermer")) {
        this.fermerFenetre();
        return;
      }
      // Un nom du schéma : fermer la fenêtre et afficher la personne dans l'arbre, fiche ouverte
      const nom = e.target.closest(".parente-nom");
      const id = nom ? new URL(nom.href).searchParams.get("person") : null;
      if (id && typeof familyTreeApp !== "undefined" && familyTreeApp.familyDatabase[id]) {
        e.preventDefault();
        this.fermerFenetre();
        familyTreeApp.selectPerson(Number(id));
        familyTreeApp.openPanel(Number(id));
      }
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") this.fermerFenetre();
    });
  },

  // ── Champs de recherche ────────────────────────────────────

  champ(prefixe) {
    return {
      saisie: document.getElementById(prefixe + "Saisie"),
      resultats: document.getElementById(prefixe + "Resultats"),
      effacer: document.getElementById(prefixe + "Effacer"),
      id: null
    };
  },

  choisir(champ, id) {
    champ.id = id;
    champ.saisie.value = id ? this.nomComplet(id) : "";
    champ.saisie.parentElement.classList.toggle("has-text", !!id);
    champ.resultats.style.display = "none";
    this.mettreAJour();
  },

  rechercher(champ) {
    const saisie = champ.saisie.value.trim();
    champ.saisie.parentElement.classList.toggle("has-text", saisie.length > 0);
    if (saisie.length < 2) { champ.resultats.style.display = "none"; return; }
    const mots = UniversalSearchEngine.mots(saisie);
    const trouves = Object.values(this.membres)
      .filter(m => !m.isConfidential)
      .filter(m => UniversalSearchEngine.correspond(mots, [m.firstNames || m.firstName, m.lastName]))
      .sort((x, y) => ((x.lastName || "") + " " + (x.firstNames || "")).localeCompare((y.lastName || "") + " " + (y.firstNames || ""), "fr"))
      .slice(0, 8);

    champ.resultats.innerHTML = trouves.length
      ? trouves.map(m =>
        '<div class="search-result-item" data-person-id="' + this.echapper(m.id) + '">' +
        '<div class="search-result-name">' +
        UniversalSearchEngine.surligner(this.nomComplet(String(m.id)), saisie, "search-highlight") + "</div>" +
        (this.annees(String(m.id)) ? '<div class="search-result-details">' + this.echapper(this.annees(String(m.id))) + "</div>" : "") +
        "</div>").join("")
      : '<div class="no-results">Aucune personne trouvée</div>';
    champ.resultats.style.display = "block";
  },

  brancher(champ) {
    champ.saisie.addEventListener("input", () => {
      champ.id = null;
      this.mettreAJour();
      this.rechercher(champ);
    });
    champ.saisie.addEventListener("focus", () => champ.saisie.select());
    champ.resultats.addEventListener("click", e => {
      const item = e.target.closest(".search-result-item");
      if (item) this.choisir(champ, item.dataset.personId);
    });
    champ.effacer.addEventListener("click", () => { this.choisir(champ, null); champ.saisie.focus(); });
    document.addEventListener("click", e => {
      if (!champ.saisie.parentElement.contains(e.target)) champ.resultats.style.display = "none";
    });
  },

  mettreAJour() {
    const params = new URLSearchParams();
    if (this.entre.id) params.set("de", this.entre.id);
    if (this.et.id) params.set("avec", this.et.id);
    history.replaceState(null, "", "parente.html" + (params.toString() ? "?" + params : ""));
    this.afficher(this.entre.id, this.et.id);
  },

  async init() {
    this.entre = this.champ("entre");
    this.et = this.champ("et");
    try {
      await this.charger();
    } catch (e) {
      document.getElementById("parenteResultat").innerHTML =
        '<div class="encart encart-erreur">' + this.echapper(e.message) + "</div>";
      return;
    }
    this.brancher(this.entre);
    this.brancher(this.et);
    document.getElementById("parenteInverser").addEventListener("click", () => {
      const id = this.entre.id;
      this.entre.id = this.et.id;
      this.et.id = id;
      [this.entre, this.et].forEach(c => {
        c.saisie.value = c.id ? this.nomComplet(c.id) : "";
        c.saisie.parentElement.classList.toggle("has-text", !!c.id);
      });
      this.mettreAJour();
    });

    // Pré-remplissage : ?de= sinon l'individu racine ; ?avec= pour la seconde personne
    const params = new URLSearchParams(window.location.search);
    const existe = id => (id && this.membres[id] ? String(id) : null);
    this.entre.id = existe(params.get("de")) || existe(localStorage.getItem("defaultPersonId"));
    this.et.id = existe(params.get("avec"));
    if (this.et.id === this.entre.id) this.et.id = null;
    [this.entre, this.et].forEach(c => {
      c.saisie.value = c.id ? this.nomComplet(c.id) : "";
      c.saisie.parentElement.classList.toggle("has-text", !!c.id);
    });
    this.mettreAJour();
    if (!this.et.id) this.et.saisie.focus();
  }
};

// Page Lien de parenté seulement (le fichier sert aussi à la fiche de l'arbre)
document.addEventListener("DOMContentLoaded", () => {
  // init gère lui-même l'erreur de chargement : la promesse peut être ignorée
  if (document.getElementById("parenteResultat")) {
    void Parente.init();
  }
  Parente.brancherFenetre();
});
