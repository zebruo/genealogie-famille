// ========================================
// PERSON QUICK VIEW - CONFIGURATION
// ========================================
const QUICK_VIEW_CONFIG = {
  apiEndpoint: "../admin/api4.php",
};
const quickViewState = {
  members: [],
  selectedPerson: null,
  documents: [],
  relations: null,
};

// ========================================
// FAMILLE : PARENTS, FRÈRES ET SŒURS, ENFANTS
// ========================================
async function loadRelationsForQuickView() {
  if (quickViewState.relations) return;
  try {
    const response = await fetch(
      `${QUICK_VIEW_CONFIG.apiEndpoint}?action=getRelations`
    );
    const data = await response.json();
    quickViewState.relations = Array.isArray(data) ? data : [];
  } catch (error) {
    console.error("Erreur loadRelationsForQuickView:", error);
    quickViewState.relations = [];
  }
}

// Conjoints de la personne, dans l'ordre des mariages
async function loadSpousesForQuickView(personId) {
  quickViewState.spouseIds = [];
  try {
    const response = await fetch(
      `${QUICK_VIEW_CONFIG.apiEndpoint}?action=getMariagesPersonne&personne_id=${personId}`
    );
    const data = await response.json();
    if (data && data.success && Array.isArray(data.mariages)) {
      quickViewState.spouseIds = data.mariages
        .map((m) => Number(m.conjoint_id))
        .filter((id) => id && id !== personId);
    }
  } catch (error) {
    console.error("Erreur loadSpousesForQuickView:", error);
  }
}

function quickViewYear(dateIso, display) {
  if (dateIso && /^\d{4}/.test(dateIso) && !dateIso.startsWith("0000")) {
    return dateIso.substring(0, 4);
  }
  if (display) {
    const m = display.match(/\d{4}/);
    if (m) return m[0];
  }
  return "?";
}

function quickViewLifespan(m) {
  const naissance = quickViewYear(m.birthDate, m.birthDateDisplay);
  const deces = quickViewYear(m.deathDate, m.deathDateDisplay);
  if (naissance === "?" && deces === "?") return "";
  if (deces === "?") return `${m.sex === "F" ? "née" : "né"} en ${naissance}`;
  return `${naissance} – ${deces}`;
}

function getFamilyForQuickView(personId) {
  const rels = quickViewState.relations || [];
  const byId = new Map(quickViewState.members.map((m) => [m.id, m]));
  const parents = new Set();
  const children = new Set();
  const siblings = new Set();

  rels.forEach((r) => {
    const enfant = Number(r.enfant_id);
    const parent = Number(r.parent_id);
    if (r.type === "parent") {
      if (enfant === personId) parents.add(parent);
      if (parent === personId) children.add(enfant);
    } else if (r.type === "sibling") {
      if (enfant === personId) siblings.add(parent);
      if (parent === personId) siblings.add(enfant);
    }
  });
  // Frères et sœurs déduits des parents communs
  rels.forEach((r) => {
    if (r.type === "parent" && parents.has(Number(r.parent_id))) {
      siblings.add(Number(r.enfant_id));
    }
  });
  siblings.delete(personId);

  const toList = (ids) =>
    [...ids]
      .map((id) => byId.get(id))
      .filter(Boolean)
      .sort((a, b) =>
        String(a.birthDate || "9999").localeCompare(String(b.birthDate || "9999"))
      );

  const spouses = [...new Set(quickViewState.spouseIds || [])]
    .map((id) => byId.get(id))
    .filter(Boolean);

  return {
    parents: toList(parents),
    siblings: toList(siblings),
    spouses,
    children: toList(children),
  };
}

function renderFamilySection(title, people, sousTitre) {
  if (people.length === 0) return "";
  const extra = sousTitre
    ? `<span class="qv-family-sub">${escapeHtml(sousTitre)}</span>`
    : "";
  let html = `<div class="qv-family-title"><span>${escapeHtml(title)}</span>${extra}</div>`;
  people.forEach((p) => {
    const dates = `${quickViewYear(p.birthDate, p.birthDateDisplay)} – ${quickViewYear(p.deathDate, p.deathDateDisplay)}`;
    const nom = escapeHtml(`${p.prenom} ${p.nom}`);
    html += `
      <button type="button" class="document-item qv-family-item" data-person-id="${p.id}"
              onclick="openFamilyQuickView(event, this)" title="Voir la fiche de ${nom}">
        <span class="document-info">
          <span class="qv-family-name">${nom}</span>
          <span class="document-meta">${dates}</span>
        </span>
        <span class="document-actions"><i class="fas fa-eye btn-edit" aria-hidden="true"></i></span>
      </button>`;
  });
  return html;
}

// Clic sur un parent, frère, sœur ou enfant : ferme la fenêtre et ouvre sa fiche dans l'arbre.
// Sur les pages sans arbre, ouvre sa fiche rapide à la place.
async function openFamilyQuickView(event, button) {
  event.stopPropagation();
  const id = Number(button.dataset.personId);
  if (!id) return;
  // Mémoriser d'où l'on vient, pour le bouton « Retour à … »
  if (quickViewState.selectedPerson && quickViewState.selectedPerson.id !== id) {
    quickViewHistory.push({ from: quickViewState.selectedPerson.id, to: id });
  }
  if (typeof familyTreeApp !== "undefined" && familyTreeApp.familyDatabase && familyTreeApp.familyDatabase[id]) {
    closeDocumentsModal();
    familyTreeApp.selectPerson(id);
    familyTreeApp.openPanel(id);
    return;
  }
  await openPersonQuickView(id);
  const content = document.querySelector("#documentsModal .modal-content-qv");
  if (content) content.scrollTop = 0;
  const list = document.querySelector("#documentsList .documents-list");
  if (list) list.scrollTop = 0;
}

// Historique des clics sur les proches : [{ from, to }]
const quickViewHistory = [];

// Bouton « Retour à … » si la fiche affichée a été atteinte par un clic sur un proche
function renderQuickViewBackButton(personId) {
  // Une fiche ouverte autrement (clic dans l'arbre, recherche…) efface l'historique
  if (!quickViewHistory.length || quickViewHistory[quickViewHistory.length - 1].to !== personId) {
    quickViewHistory.length = 0;
    return "";
  }
  const fromId = quickViewHistory[quickViewHistory.length - 1].from;
  const p = quickViewState.members.find((m) => m.id === fromId);
  const nom = p ? escapeHtml(`${p.prenom} ${p.nom}`) : "la personne précédente";
  return `<button type="button" class="qv-back-btn" onclick="quickViewGoBack()">
      <i class="fas fa-arrow-left" aria-hidden="true"></i> Retour à ${nom}
    </button>`;
}

async function quickViewGoBack() {
  const etape = quickViewHistory.pop();
  if (!etape) return;
  const id = etape.from;
  if (typeof familyTreeApp !== "undefined" && familyTreeApp.familyDatabase && familyTreeApp.familyDatabase[id]) {
    familyTreeApp.selectPerson(id);
    familyTreeApp.openPanel(id);
  }
  await openPersonQuickView(id);
  const content = document.querySelector("#documentsModal .modal-content-qv");
  if (content) content.scrollTop = 0;
  const list = document.querySelector("#documentsList .documents-list");
  if (list) list.scrollTop = 0;
}

function renderFamilyBlock(personId) {
  const fam = getFamilyForQuickView(personId);
  const n = fam.siblings.length;
  let titreFratrie = `Frères et sœurs (${n})`;
  if (n === 1) titreFratrie = fam.siblings[0].sex === "F" ? "Sœur" : "Frère";
  const nc = fam.spouses.length;
  const toutesF = nc > 0 && fam.spouses.every((s) => s.sex === "F");
  let titreConjoint = toutesF ? `Conjointes (${nc})` : `Conjoints (${nc})`;
  if (nc === 1) titreConjoint = fam.spouses[0].sex === "F" ? "Conjointe" : "Conjoint";
  return (
    renderFamilySection("Parents", fam.parents) +
    renderFamilySection(titreFratrie, fam.siblings) +
    renderFamilySection(titreConjoint, fam.spouses) +
    renderChildrenByCoParent(personId, fam)
  );
}

// Enfants regroupés par l'autre parent (« de Monique Victoire Corbet »),
// dans l'ordre des mariages, puis les autres.
function renderChildrenByCoParent(personId, fam) {
  if (fam.children.length === 0) return "";
  const rels = quickViewState.relations || [];
  const byId = new Map(quickViewState.members.map((m) => [m.id, m]));
  const groupes = new Map(); // id de l'autre parent (0 = inconnu) -> enfants
  fam.children.forEach((c) => {
    const autre = rels.find(
      (r) => r.type === "parent" && Number(r.enfant_id) === c.id && Number(r.parent_id) !== personId
    );
    const key = autre ? Number(autre.parent_id) : 0;
    if (!groupes.has(key)) groupes.set(key, []);
    groupes.get(key).push(c);
  });
  const ordre = [
    ...fam.spouses.map((s) => s.id).filter((id) => groupes.has(id)),
    ...[...groupes.keys()].filter((k) => k !== 0 && !fam.spouses.some((s) => s.id === k)),
    ...(groupes.has(0) ? [0] : []),
  ];
  return ordre
    .map((k) => {
      const enfants = groupes.get(k);
      const p = byId.get(k);
      const sous = p ? `de ${p.prenom} ${p.nom}` : ordre.length > 1 ? "autre parent inconnu" : "";
      return `<div class="qv-family-children">${renderFamilySection(`Enfants (${enfants.length})`, enfants, sous)}</div>`;
    })
    .join("");
}

// ========================================
// PERSON QUICK VIEW - FONCTION PRINCIPALE
// ========================================
async function openPersonQuickView(personId) {
  try {
    await loadMemberInfoForQuickView(personId);
    if (!quickViewState.selectedPerson) {
      showQuickViewNotification("Personne non trouvée", "error");
      return;
    }
    await loadPersonDocumentsForQuickView(personId);
    
    const member = quickViewState.selectedPerson;
    
    // Construire directement la liste de tous les documents
    const allDocs = [];
    
    // Ajouter source naissance si elle existe
    if (member.doc_naissance && member.doc_naissance.trim() !== '') {
      allDocs.push({
        id: 'temp_naissance_' + personId,
        type: 'note',
        source: 'naissance',
        source_label: 'Naissance',
        content: member.doc_naissance,
        title: 'Source naissance'
      });
    }

    // Ajouter notes de mariage
    const mariageDocs = quickViewState.documents.filter(d => 
      d.id.toString().startsWith("temp_mariage_") && d.type === "note"
    );
    allDocs.push(...mariageDocs);

    // Ajouter source décès si elle existe
    if (member.doc_deces && member.doc_deces.trim() !== '') {
      allDocs.push({
        id: 'temp_deces_' + personId,
        type: 'note',
        source: 'deces',
        source_label: 'Décès',
        content: member.doc_deces,
        title: 'Source décès'
      });
    }

    // Ajouter note membre si elle existe
    if (member.noteMembre > 0) {
      const noteMembre = quickViewState.documents.find(d => 
        d.id.toString().startsWith("temp_membre_") && d.type === "note"
      );
      if (noteMembre) allDocs.push(noteMembre);
    }

    // Ajouter documents (notes)
    const noteDocs = quickViewState.documents.filter(d =>
      !d.id.toString().startsWith("temp_") &&
      d.type === "note" &&
      d.source !== "membre" &&
      !d.source.startsWith("mariage_")
    );
    allDocs.push(...noteDocs);
    
    // Ajouter PDFs
    const pdfDocs = quickViewState.documents.filter(d =>
      !d.id.toString().startsWith("temp_") &&
      d.type === "pdf" &&
      d.source !== "membre" &&
      !d.source.startsWith("mariage_")
    );
    allDocs.push(...pdfDocs);
    
    // Ajouter photos
    const photoDocs = quickViewState.documents.filter(d =>
      !d.id.toString().startsWith("temp_") &&
      d.type === "photo" &&
      d.source !== "membre" &&
      !d.source.startsWith("mariage_")
    );
    allDocs.push(...photoDocs);
    
    // Mettre à jour le nom de la personne
    const nameSpan = document.getElementById("modalPersonName");
    nameSpan.textContent = `${member.prenom} ${member.nom}`;

    // Années de naissance et de décès sous le nom (ex. 1780 – 1845)
    let datesEl = document.getElementById("modalPersonDates");
    if (!datesEl) {
      datesEl = document.createElement("span");
      datesEl.id = "modalPersonDates";
      datesEl.className = "qv-person-dates";
      nameSpan.insertAdjacentElement("afterend", datesEl);
    }
    datesEl.textContent = quickViewLifespan(member);
    
    // Charger les liens de famille (parents, frères et sœurs, conjoints, enfants)
    await loadRelationsForQuickView();
    await loadSpousesForQuickView(personId);

    // Afficher directement la liste des documents
    renderAllDocumentsList(allDocs, personId);

    document.getElementById("documentsModal").classList.add("show");
  } catch (error) {
    console.error("Erreur dans openPersonQuickView:", error);
    showQuickViewNotification(
      "Erreur lors du chargement des informations",
      "error"
    );
  }
}

// ========================================
// FONCTIONS API
// ========================================
async function loadMemberInfoForQuickView(personId) {
  try {
    const response = await fetch(
      `${QUICK_VIEW_CONFIG.apiEndpoint}?action=getMembres`
    );
    const data = await response.json();
    quickViewState.members = data.map((m) => ({
      id: Number(m.id),
      nom: m.nom,
      prenom: m.prenom,
      sex: m.sex,
      birthPlace: m.lieu_naissance,
      birthDate: m.date_naissance,
      birthDateDisplay: m.date_naissance_affichage || '',
      deathDate: m.date_deces,
      deathDateDisplay: m.date_deces_affichage || '',
      deathPlace: m.lieu_deces,
      doc_naissance: m.doc_naissance || '',
      doc_deces: m.doc_deces || '',
      noteMembre: m.notes ? 1 : 0,
      noteMariage: 0,
      documents: 0,
      pdf: 0,
      photos: 0,
    }));
    quickViewState.selectedPerson = quickViewState.members.find(
      (m) => m.id === personId
    );
    if (quickViewState.selectedPerson) {
      await loadDocumentCountsForQuickView(personId);
    }
  } catch (error) {
    console.error("Erreur loadMemberInfoForQuickView:", error);
    throw error;
  }
}

async function loadDocumentCountsForQuickView(personId) {
  try {
    const response = await fetch(
      `${QUICK_VIEW_CONFIG.apiEndpoint}?action=getAllDocumentCounts`
    );
    const result = await response.json();
    if (result.success && quickViewState.selectedPerson) {
      const mariageCounts = result.mariageCounts || {};
      const documentCounts = result.documentCounts || {};
      quickViewState.selectedPerson.noteMariage = mariageCounts[personId] || 0;
      if (documentCounts[personId]) {
        quickViewState.selectedPerson.documents =
          documentCounts[personId].note || 0;
        quickViewState.selectedPerson.pdf = documentCounts[personId].pdf || 0;
        quickViewState.selectedPerson.photos =
          documentCounts[personId].photo || 0;
      }
    }
  } catch (error) {
    console.error("Erreur loadDocumentCountsForQuickView:", error);
  }
}

async function loadPersonDocumentsForQuickView(personId) {
  try {
    const response = await fetch(
      `${QUICK_VIEW_CONFIG.apiEndpoint}?action=getDocuments&person_id=${personId}`
    );
    const result = await response.json();
    if (result.success) {
      quickViewState.documents = result.documents || [];
    }
  } catch (error) {
    console.error("Erreur loadPersonDocumentsForQuickView:", error);
    showQuickViewNotification(
      "Erreur lors du chargement des documents",
      "error"
    );
  }
}

// ========================================
// AFFICHAGE DES DOCUMENTS
// ========================================
function renderAllDocumentsList(documents, personId) {
  const container = document.getElementById("documentsList");
  const familyHtml = renderFamilyBlock(personId);
  const backHtml = renderQuickViewBackButton(personId);
  let familyShown = false;

  if (documents.length === 0 && familyHtml) {
    container.innerHTML = `<div class="documents-list">${backHtml}${familyHtml}</div>`;
    return;
  }

  if (documents.length === 0) {
    container.innerHTML = backHtml + `
      <div style="text-align: center; padding: 40px; color: var(--texte-2);">
        <i class="fas fa-inbox" style="font-size: 3em; margin-bottom: 15px; opacity: 0.3;"></i>
        <p>Aucun document trouvé</p>
      </div>
    `;
    return;
  }
  
  let html = '<div class="documents-list">' + backHtml;

  documents.forEach((doc) => {
    const isTemp = doc.id.toString().startsWith('temp_');
    let typeBadge = '';

    // La famille s'affiche après naissance, mariages et décès, avant les documents
    if (!familyShown && (!isTemp || doc.source === 'membre')) {
      if (familyHtml) {
        html += familyHtml + '<div class="qv-family-title">Documents</div>';
      }
      familyShown = true;
    }
    
    // Déterminer le badge selon le type et la source
    if (isTemp) {
      if (doc.source === 'membre') {
        typeBadge = '<span class="document-type-badge document-type-note"><i class="fas fa-sticky-note"></i></span><span class="document-meta">Note</span>';
      } else if (doc.source === 'naissance') {
        typeBadge = '<span class="document-type-badge document-type-naissance"><i class="fas fa-baby"></i></span><span class="document-meta">Naissance</span>';
      } else if (doc.source === 'deces') {
        typeBadge = '<span class="document-type-badge document-type-deces"><i class="fas fa-cross"></i></span><span class="document-meta">Décès</span>';
      } else if (doc.source && doc.source.startsWith('mariage_')) {
        typeBadge = '<span class="document-type-badge document-type-mariage"><i class="fas fa-ring"></i></span><span class="document-meta">Mariage</span>';
      }
    } else {
      if (doc.type === 'note') {
        typeBadge = '<span class="document-type-badge document-type-document"><i class="fas fa-file-alt"></i></span><span class="document-meta">Document</span>';
      } else if (doc.type === 'pdf') {
        typeBadge = '<span class="document-type-badge document-type-pdf"><i class="fas fa-file-pdf"></i></span><span class="document-meta">PDF</span>';
      } else if (doc.type === 'photo') {
        typeBadge = '<span class="document-type-badge document-type-photo"><i class="fas fa-image"></i></span><span class="document-meta">Photo</span>';
      }
    }
    
    // Construire les métadonnées comme dans documents-manager
    let meta = '';
    const member = quickViewState.selectedPerson;
    
    if (isTemp) {
      if (doc.source === 'membre') {
        // Afficher les 20 premières lettres de la note
        if (doc.content) {
          const cleanContent = stripHtml(doc.content).trim();
          meta = cleanContent.substring(0, 20) + (cleanContent.length > 20 ? ' ...' : '');
        } else {
          meta = 'Aucune note';
        }
      } else if (doc.source === 'naissance') {
        meta = (member.birthDateDisplay || member.birthDate)
          ? `${member.birthDateDisplay || formatDateDisplayTab(member.birthDate)}${member.birthPlace ? ', ' + member.birthPlace : ''} ...`
          : 'Naissance';
      } else if (doc.source === 'deces') {
        meta = (member.deathDateDisplay || member.deathDate)
          ? `${member.deathDateDisplay || formatDateDisplayTab(member.deathDate)}${member.deathPlace ? ', ' + member.deathPlace : ''} ...`
          : 'Décès';
      } else if (doc.source && doc.source.startsWith('mariage_')) {
        // Afficher la date de mariage si disponible
        if (doc.date_mariage && doc.date_mariage !== '0000-00-00') {
          meta = formatDateDisplayTab(doc.date_mariage);
          // Ajouter le nom du conjoint après la date
          if (doc.source_label) {
            // Supprimer "Mariage " du début de source_label pour garder uniquement "avec [nom]"
            const labelClean = doc.source_label.replace(/^Mariage\s+/i, '');
            meta += `, ${labelClean} ...`;
          }
        } else {
          // Si pas de date, supprimer "Mariage " aussi
          const labelClean = doc.source_label ? doc.source_label.replace(/^Mariage\s+/i, '') : 'Mariage';
          meta = labelClean;
        }
      }
    } else {
      meta = doc.description ? `${doc.description} ...` : '';
    }

    // Rôle de la personne dans le document : « Son acte » ou « Cité : père »
    let roleChip = '';
    let itemClass = 'document-item';
    if (!isTemp) {
      if (doc.role === 'cite') {
        const texte = doc.lien ? `Cité : ${doc.lien}` : 'Cité';
        roleChip = `<span class="document-role document-role-cite">${escapeHtml(texte)}</span>`;
        itemClass += ' document-item-cite';
      } else if (doc.role === 'concerne' && doc.type === 'pdf') {
        const estActe = /acte|baptême|publications|registre|table des/i.test(doc.title || '');
        roleChip = `<span class="document-role document-role-propre">${estActe ? 'Son acte' : 'Le concerne'}</span>`;
      }
    }

    // Bouton d'ouverture spécifique selon le type
    let viewButton = '';
    if (doc.type === 'note') {
      // Encoder les données en base64 pour éviter les problèmes d'apostrophes
      const docData = btoa(encodeURIComponent(JSON.stringify(doc)));
      viewButton = `<i class="fas fa-eye btn-edit" data-doc="${docData}" data-person-id="${personId}" onclick="viewNoteSimpleFromButton(this)" title="Voir la note"></i>`;
    } else if (doc.type === 'pdf' && doc.file_path) {
      viewButton = `<a href="${escapeHtml(doc.file_path)}" target="_blank" style="color: inherit; text-decoration: none;"><i class="fas fa-eye btn-edit" title="Voir le PDF"></i></a>`;
    } else if (doc.type === 'photo' && doc.file_path) {
      viewButton = `<i class="fas fa-eye btn-edit" data-photo-path="${escapeHtml(doc.file_path)}" data-photo-title="${escapeHtml(doc.title || 'Photo')}" onclick="openPhotoModalFromButton(this)" title="Voir la photo"></i>`;
    }
    
    html += `
      <div class="${itemClass}">
        <div class="document-info">
          ${typeBadge}${roleChip}
          <div class="document-meta">${meta}</div>
        </div>
        <div class="document-actions">
          ${viewButton}
        </div>
      </div>
    `;
  });

  // Aucun document après les événements : la famille vient en dernier
  if (!familyShown && familyHtml) {
    html += familyHtml;
  }

  html += "</div>";
  container.innerHTML = html;
}

// Fonction wrapper pour viewNoteSimple utilisant data-attributes
function viewNoteSimpleFromButton(button) {
  const docData = button.getAttribute('data-doc');
  const personId = Number.parseInt(button.getAttribute('data-person-id'));
  
  try {
    // Décoder les données
    const doc = JSON.parse(decodeURIComponent(atob(docData)));
    viewNoteSimple(doc, personId);
  } catch (error) {
    console.error('Erreur lors du décodage des données du document:', error);
    showQuickViewNotification('Erreur lors de l\'ouverture du document', 'error');
  }
}

// Fonction wrapper pour openPhotoModal utilisant data-attributes
function openPhotoModalFromButton(button) {
  const photoPath = button.getAttribute('data-photo-path');
  const photoTitle = button.getAttribute('data-photo-title');
  openPhotoModal(photoPath, photoTitle);
}

function viewNoteSimple(doc, personId) {
  const html = `
    <div class="documents-view-header">
      <button class="btn-back" onclick="openPersonQuickView(${personId})">
        <i class="fas fa-arrow-left"></i> Retour
      </button>
    </div>
    <div class="note-detail">
      <div class="note-content">${formatNotes(doc.content || "")}</div>
    </div>
  `;
  document.getElementById("documentsList").innerHTML = html;
}

// openPhotoModal() est défini dans js/photo-modal.js

// ========================================
// UTILITAIRES
// ========================================
function closeDocumentsModal() {
  document.getElementById("documentsModal").classList.remove("show");
}

function formatDateDisplayTab(dateStr) {
  if (!dateStr || dateStr === '0000-00-00') return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return '-';
  const [year, month, day] = parts;
  if (day === '00' && month === '00') return year;
  if (day === '00') return `${month}-${year}`;
  return `${day}-${month}-${year}`;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function stripHtml(html) {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div.textContent || div.innerText || "";
}


function formatNotes(notes) {
  if (!notes) return '';
  let formatted = notes.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  formatted = formatted.replace(urlRegex,
    '<a href="$1" target="_blank" class="note-link">$1 🔗</a>'
  );
  formatted = formatted.replace(/\n/g, '<br>');
  return formatted;
}

function showQuickViewNotification(message, type = "info") {
  // Encart du standard ; la teinte douce est posée sur un fond carte opaque (notification flottante)
  const etat = type === "error" ? "erreur" : "info";
  const notification = document.createElement("div");
  notification.className = `encart encart-${etat}`;
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    margin: 0;
    background: linear-gradient(var(--${etat}-doux), var(--${etat}-doux)), var(--carte);
    box-shadow: var(--ombre-flottant);
    z-index: 10001;
    animation: slideInRight 0.3s ease;
  `;
  notification.textContent = message;
  document.body.appendChild(notification);
  setTimeout(() => {
    notification.style.animation = "slideOutRight 0.3s ease";
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

// Fermer la modal en cliquant sur l'overlay
document.addEventListener("DOMContentLoaded", function () {
  document
    .getElementById("documentsModal")
    ?.addEventListener("click", function (e) {
      if (e.target === this) {
        closeDocumentsModal();
      }
    });
  // Fermer la modal avec la touche Échap
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeDocumentsModal();
    }
  });
});