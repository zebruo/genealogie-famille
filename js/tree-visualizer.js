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
   */
  calculateOptimalTransform(nodes) {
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

    var full = this.fitBounds(this.getTreeBounds(nodes), dims, 60);
    this.lastOptimalTransform = full.transform;
    this.lastInitialTransform = full.transform;

    // Vue de départ : le plus de générations possible tant que le texte reste lisible
    // (inutile si l'arbre entier est déjà lisible)
    if (nodes.length > 0 && full.scale < CONFIG.view.minReadableScale) {
      var maxDepth = d3.max(nodes, function(d) { return d.depth; });
      for (var depth = Math.min(CONFIG.view.initialGenerations, maxDepth); depth >= 1; depth--) {
        var proche = this.fitBounds(this.getFocusBounds(nodes, depth), dims, 30);
        if (proche.scale <= full.scale) break;  // l'arbre entier est déjà plus grand
        this.lastInitialTransform = proche.transform;
        if (proche.scale >= CONFIG.view.minReadableScale) break;
      }
    }
    return this.lastInitialTransform;
  }

  /**
   * Transform qui fait tenir les bornes dans le conteneur
   */
  fitBounds(bounds, dims, padding) {
    var scaleX = (dims.width - padding * 2) / (bounds.maxX - bounds.minX);
    var scaleY = (dims.height - padding * 2) / (bounds.maxY - bounds.minY);
    var scale = Math.min(scaleX, scaleY, CONFIG.view.zoomExtent[1]);
    scale = Math.max(scale, CONFIG.view.zoomExtent[0]);
    var centerX = (bounds.minX + bounds.maxX) / 2;
    var centerY = (bounds.minY + bounds.maxY) / 2;
    return {
      scale: scale,
      transform: d3.zoomIdentity
        .translate(dims.width / 2 - centerX * scale, dims.height / 2 - centerY * scale)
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

    // Famille de la racine, dessinée par drawRootFamily
    var root = nodes[0];
    var siblings = root.data.siblings || [];
    bounds.minX = Math.min(bounds.minX, root.x - siblings.length * CONFIG.sibling.spacing - w);

    var person = this.app.familyDatabase[root.data.id];
    var spouseIds = person && person.marriages ? Object.keys(person.marriages) : [];
    bounds.maxX = Math.max(bounds.maxX, root.x + spouseIds.length * CONFIG.spouse.spacing + w);

    var childSpacing = CONFIG.node.width + CONFIG.children.spacing;
    var self = this;
    spouseIds.forEach(function(spouseId, index) {
      var nbEnfants = self.app.getMarriageChildren(root.data.id, spouseId).length;
      if (!nbEnfants) return;
      // Même placement que drawRootFamily (centre entre les deux conjoints)
      var midX = root.x + (index + 0.5) * CONFIG.spouse.spacing;
      var etendue = (nbEnfants - 1) * childSpacing;
      bounds.minX = Math.min(bounds.minX, (index === 0 ? midX - etendue : midX) - w);
      bounds.maxX = Math.max(bounds.maxX, (index === 0 ? midX : midX + etendue) + w);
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

    // Prendre en compte les fratries à gauche
    bounds.minX -= CONFIG.sibling.spacing * 2;

    // Prendre en compte les conjoints à droite et enfants en bas
    bounds.maxX += CONFIG.spouse.spacing * 2;
    bounds.maxY += CONFIG.children.descent + nodeH;

    return bounds;
  }

}
