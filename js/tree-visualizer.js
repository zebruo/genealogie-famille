"use strict";

/**
 * Classe responsable de la visualisation de l'arbre généalogique avec D3.js
 * Mode vertical uniquement
 */
class TreeVisualizer {
  constructor(app) {
    this.app = app;
    this.container = document.getElementById("tree-container");
  }

  getDimensions() {
    return {
      width: this.container.clientWidth,
      height: this.container.clientHeight,
    };
  }

  createSVG() {
    var dims = this.getDimensions();
    var svg = d3
      .select("#tree-container")
      .append("svg")
      .attr("width", "100%")
      .attr("height", "100%")
      .attr("viewBox", [0, 0, dims.width, dims.height])
      .attr("preserveAspectRatio", "xMidYMid meet")
      .classed("vertical-mode", true);
    return svg;
  }

  setupZoom(svg, g) {
    this.zoom = d3
      .zoom()
      .scaleExtent(CONFIG.view.zoomExtent)
      .on("zoom", (event) => g.attr("transform", event.transform));
    svg.call(this.zoom);
  }

  /**
   * Calcule les deux vues de l'arbre et renvoie la vue de départ :
   * - lastOptimalTransform : l'arbre entier (bouton « Centrer ») ;
   * - lastInitialTransform : la racine et ses générations proches, lisibles.
   * Sur mobile, les deux sont centrées sur la racine (comportement inchangé).
   * @param {Array} nodes - Nœuds du layout D3
   * @param {SVGGElement} [groupe] - Groupe dessiné, mesuré pour cadrer l'arbre entier
   */
  calculateOptimalTransform(nodes, groupe) {
    var dims = this.getDimensions();
    var isMobile = window.innerWidth <= CONFIG.view.mobileBreakpoint;

    if (isMobile && nodes.length > 0) {
      var root = nodes[0];
      var scale = Math.min(
        Math.max(CONFIG.view.mobileInitialScale, CONFIG.view.zoomExtent[0]),
        CONFIG.view.zoomExtent[1]
      );
      this.lastOptimalTransform = d3.zoomIdentity
        .translate(dims.width / 2 - root.x * scale, dims.height / 2 - root.y * scale)
        .scale(scale);
      this.lastInitialTransform = this.lastOptimalTransform;
      return this.lastInitialTransform;
    }

    // Partie de l'écran où l'arbre est réellement visible (sous le bandeau, à droite de la languette)
    var zone = this.getVisibleZone();
    var full = this.fitBounds(this.getDrawnBounds(groupe) || this.getTreeBounds(nodes), zone, 24);
    this.lastOptimalTransform = full.transform;
    this.lastInitialTransform = full.transform;

    // Vue de départ : le plus de générations possible tant que le texte reste lisible
    // (inutile si l'arbre entier est déjà lisible)
    if (nodes.length > 0 && full.scale < CONFIG.view.minReadableScale) {
      var maxDepth = d3.max(nodes, function(d) { return d.depth; });
      for (var depth = Math.min(CONFIG.view.initialGenerations, maxDepth); depth >= 1; depth--) {
        var proche = this.fitBounds(this.getFocusBounds(nodes, depth), zone, 30);
        if (proche.scale <= full.scale) break;  // l'arbre entier est déjà plus grand
        this.lastInitialTransform = proche.transform;
        if (proche.scale >= CONFIG.view.minReadableScale) break;
      }
    }
    return this.lastInitialTransform;
  }

  /**
   * Zone visible du conteneur, en coordonnées du conteneur : on retire le bandeau
   * (une ou deux lignes selon la largeur), la languette de gauche et ce qui dépasse de la fenêtre.
   * Un élément masqué (mobile) a un rectangle nul et ne retire rien.
   */
  getVisibleZone() {
    var rect = this.container.getBoundingClientRect();
    var haut = rect.top;
    var gauche = rect.left;
    var bas = Math.min(rect.bottom, window.innerHeight);
    var droite = Math.min(rect.right, window.innerWidth);
    [".top-fixed-bar", ".controls"].forEach(function(selecteur) {
      var el = document.querySelector(selecteur);
      if (el) haut = Math.max(haut, el.getBoundingClientRect().bottom);
    });
    var languette = document.querySelector(".root-tab");
    if (languette) gauche = Math.max(gauche, languette.getBoundingClientRect().right);

    var zone = { x: gauche - rect.left, y: haut - rect.top, width: droite - gauche, height: bas - haut };
    // Mise en page inattendue : revenir au conteneur entier
    if (zone.width < 200 || zone.height < 150) {
      var dims = this.getDimensions();
      return { x: 0, y: 0, width: dims.width, height: dims.height };
    }
    return zone;
  }

  /**
   * Bornes de ce qui est réellement dessiné (fratries et conjoints compris)
   * @returns {Object|null} null si le groupe ne peut pas être mesuré
   */
  getDrawnBounds(groupe) {
    if (!groupe || !groupe.getBBox) return null;
    var box;
    try {
      box = groupe.getBBox();
    } catch (e) {
      console.warn("Mesure de l'arbre impossible :", e);
      return null;
    }
    if (!box.width || !box.height) return null;
    return { minX: box.x, maxX: box.x + box.width, minY: box.y, maxY: box.y + box.height };
  }

  /**
   * Transform qui fait tenir les bornes dans une zone du conteneur
   * @param {Object} zone - { x, y, width, height } en coordonnées du conteneur
   */
  fitBounds(bounds, zone, padding) {
    var scaleX = (zone.width - padding * 2) / (bounds.maxX - bounds.minX);
    var scaleY = (zone.height - padding * 2) / (bounds.maxY - bounds.minY);
    var scale = Math.min(scaleX, scaleY, CONFIG.view.zoomExtent[1]);
    scale = Math.max(scale, CONFIG.view.zoomExtent[0]);
    var centerX = (bounds.minX + bounds.maxX) / 2;
    var centerY = (bounds.minY + bounds.maxY) / 2;
    return {
      scale: scale,
      transform: d3.zoomIdentity
        .translate(zone.x + zone.width / 2 - centerX * scale, zone.y + zone.height / 2 - centerY * scale)
        .scale(scale),
    };
  }

  /**
   * Bornes de la racine, de sa famille proche (fratrie, conjoints, enfants)
   * et de ses ancêtres jusqu'à maxDepth générations
   */
  getFocusBounds(nodes, maxDepth) {
    var w = CONFIG.node.width / 2;
    var h = CONFIG.node.height / 2;
    var showSiblings = this.app.showSiblings;
    var bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };

    nodes.forEach(function(d) {
      if (d.depth > maxDepth) return;
      // Fratries des ancêtres, placées de part et d'autre (approximation)
      var cote = showSiblings && d.depth > 0 && d.data.siblings
        ? Math.ceil(d.data.siblings.length / 2) * CONFIG.sibling.spacing
        : 0;
      bounds.minX = Math.min(bounds.minX, d.x - w - cote);
      bounds.maxX = Math.max(bounds.maxX, d.x + w + cote);
      bounds.minY = Math.min(bounds.minY, d.y - h - CONFIG.tree.bendHeight);
      bounds.maxY = Math.max(bounds.maxY, d.y + h);
    });

    // Famille de la racine, dessinée par drawRootFamily :
    // conjoints du côté donné par sensConjoints (droite pour un homme, gauche pour une femme), fratrie à l'opposé
    var root = nodes[0];
    var sens = this.app.sensConjoints(root.data.id);
    var inclure = function(x) {
      bounds.minX = Math.min(bounds.minX, x - w);
      bounds.maxX = Math.max(bounds.maxX, x + w);
    };
    var siblings = root.data.siblings || [];
    inclure(root.x - sens * siblings.length * CONFIG.sibling.spacing);

    var person = this.app.familyDatabase[root.data.id];
    var spouseIds = person && person.marriages ? Object.keys(person.marriages) : [];
    inclure(root.x + sens * spouseIds.length * CONFIG.spouse.spacing);

    var childSpacing = CONFIG.node.width + CONFIG.children.spacing;
    var self = this;
    spouseIds.forEach(function(spouseId, index) {
      var nbEnfants = self.app.getMarriageChildren(root.data.id, spouseId).length;
      if (!nbEnfants) return;
      // Même placement que drawRootFamily (centre entre les deux conjoints)
      var midX = root.x + sens * (index + 0.5) * CONFIG.spouse.spacing;
      var etendue = (nbEnfants - 1) * childSpacing;
      inclure(midX);
      inclure(index === 0 ? midX - sens * etendue : midX + sens * etendue);
      bounds.maxY = Math.max(bounds.maxY, root.y + CONFIG.children.descent + h + 20);
    });

    return bounds;
  }

  getTreeBounds(nodes) {
    var bounds = {
      minX: Infinity,
      maxX: -Infinity,
      minY: Infinity,
      maxY: -Infinity,
    };

    nodes.forEach(function(d) {
      bounds.minX = Math.min(bounds.minX, d.x);
      bounds.maxX = Math.max(bounds.maxX, d.x);
      bounds.minY = Math.min(bounds.minY, d.y);
      bounds.maxY = Math.max(bounds.maxY, d.y);
    });

    // Étendre les bornes avec les dimensions des rectangles
    var nodeW = CONFIG.node.width / 2;
    var nodeH = CONFIG.node.height / 2;
    bounds.minX -= nodeW + 50;
    bounds.maxX += nodeW + 50;
    bounds.minY -= nodeH + 50;
    bounds.maxY += nodeH + 50;

    // Fratrie d'un côté, conjoints de l'autre (inversés pour une femme, voir sensConjoints)
    var feminin = nodes.length && this.app.sensConjoints(nodes[0].data.id) === -1;
    bounds.minX -= feminin ? CONFIG.spouse.spacing * 2 : CONFIG.sibling.spacing * 2;
    bounds.maxX += feminin ? CONFIG.sibling.spacing * 2 : CONFIG.spouse.spacing * 2;

    // Enfants en bas
    bounds.maxY += CONFIG.children.descent + nodeH;

    return bounds;
  }

}
