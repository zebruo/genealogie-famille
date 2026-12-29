<?php
const MESSAGE_MARIAGE_MANQUANT = 'ID du mariage manquant';
const MESSAGE_LIEN_INCOMPLET = 'document_id et member_id requis';
const CORPS_REQUETE = 'php://input';

// Erreur propre à l'API (données refusées, élément introuvable…)
class ApiException extends Exception {}
// Avertissement ou erreur PHP transformé en exception
class ErreurPhp extends ErrorException {}

// Désactiver l'affichage des erreurs pour éviter de casser le JSON
ini_set('display_errors', 0);
error_reporting(E_ALL);

// Capturer toutes les erreurs et les transformer en JSON
set_error_handler(function(int $errno, string $errstr, string $errfile, int $errline) {
    throw new ErreurPhp($errstr, 0, $errno, $errfile, $errline);
});

require_once 'auth.php';
require_once 'config.php';
require_once 'mariage_manager.php';
require_once 'documents_membre.php';

class FamilyTreeAPI {
    private PDO $pdo;
    private MariageManager $mariageManager;
    private string $uploadDir = '../uploads/documents/'; // Répertoire pour les fichiers PDF

    public function __construct() {
        $this->pdo = getConnection();
        $this->mariageManager = new MariageManager($this->pdo);
        header('Content-Type: application/json');
        header('Cache-Control: no-cache, must-revalidate');
        header('Expires: Mon, 26 Jul 1997 05:00:00 GMT');
        
        if (!file_exists($this->uploadDir)) {
            mkdir($this->uploadDir, 0755, true);
        }
    }

    // Délègue à la règle commune (auth.php)
    private function isConfidential(array $membre): bool {
        return isPersonConfidential(
            $membre['date_naissance'] ?? null,
            $membre['date_deces'] ?? null,
            (bool)($membre['force_public'] ?? false),
            $membre['date_deces_affichage'] ?? null
        );
    }

    private function maskMembre(array $membre): array {
        return array_merge($membre, [
            'prenom'          => '👤',
            'nom'             => '🔒',
            'surnom'          => '',
            'date_naissance'  => null,
            'date_deces'      => null,
            'lieu_naissance'  => '',
            'lieu_deces'      => '',
            'notes'           => '',
            'doc_naissance'   => '',
            'doc_deces'       => '',
            'occupation'      => '',
            'relations'       => null,
            'isConfidential'  => true,
        ]);
    }

    // Request handling
    public function handleRequest() {
        $action = $_POST['action'] ?? $_GET['action'] ?? '';

        // Toutes les actions nécessitent au minimum d'être connecté
        requireLogin();

        try {
            switch ($action) {
                // ── Lecture (viewer + admin) ──────────────────────────────────
                case 'getMembres':
                    echo json_encode($this->getMembres());
                    break;

                case 'getRelations':
                    echo json_encode($this->getRelations());
                    break;

                case 'getFamilyData':
                    echo json_encode($this->getFamilyData());
                    break;

                case 'getMariagesPersonne':
                    echo json_encode($this->getMariagesPersonne());
                    break;

                case 'getMariageDetails':
                    echo json_encode($this->getMariageDetails());
                    break;

                case 'getLieux':
                    echo json_encode(['success' => true, 'lieux' => $this->getLieuxUniques()]);
                    break;

                case 'getDetails':
                    $lieu = $_GET['lieu'] ?? '';
                    if (empty($lieu)) {
                        throw new ApiException('Lieu manquant');
                    }
                    echo json_encode(['success' => true, 'details' => $this->getDetailsLieu($lieu)]);
                    break;

                case 'rechercher':
                    $terme = $_GET['terme'] ?? '';
                    echo json_encode(['success' => true, 'lieux' => $this->rechercherLieux($terme)]);
                    break;

                case 'getDocuments':
                    echo json_encode($this->getDocuments());
                    break;

                case 'getTousMariages':
                    echo json_encode($this->mariageManager->getTousMariages());
                    break;

                case 'getAllDocumentCounts':
                    echo json_encode($this->getAllDocumentCounts());
                    break;

                // ── Écriture (admin uniquement) ───────────────────────────────
                case 'saveMembre':
                    requireAdmin();
                    echo json_encode($this->saveMember());
                    break;

                case 'saveRelation':
                    requireAdmin();
                    echo json_encode($this->saveRelation());
                    break;

                case 'deleteMembre':
                    requireAdmin();
                    echo json_encode($this->deleteMember());
                    break;

                case 'deleteRelation':
                    requireAdmin();
                    echo json_encode($this->deleteRelation());
                    break;

                case 'addMariage':
                    requireAdmin();
                    echo json_encode($this->addMariage());
                    break;

                case 'updateMariage':
                    requireAdmin();
                    echo json_encode($this->updateMariage());
                    break;

                case 'deleteMariage':
                    requireAdmin();
                    echo json_encode($this->deleteMariage());
                    break;

                case 'updateMariageOrder':
                    requireAdmin();
                    echo json_encode($this->updateMariageOrder());
                    break;

                case 'updateLieu':
                    requireAdmin();
                    $ancien = $_POST['ancien_lieu'] ?? '';
                    $nouveau = $_POST['nouveau_lieu'] ?? '';
                    if (empty($ancien) || empty($nouveau)) {
                        throw new ApiException('Lieux manquants');
                    }
                    echo json_encode($this->mettreAJourLieu($ancien, $nouveau));
                    break;

                case 'deleteLieu':
                    requireAdmin();
                    $lieu = $_POST['lieu'] ?? '';
                    if (empty($lieu)) {
                        throw new ApiException('Lieu manquant');
                    }
                    echo json_encode($this->supprimerLieu($lieu));
                    break;

                case 'addDocument':
                    requireAdmin();
                    echo json_encode($this->addDocument());
                    break;

                case 'updateDocument':
                    requireAdmin();
                    echo json_encode($this->updateDocument());
                    break;

                case 'deleteDocument':
                    requireAdmin();
                    echo json_encode($this->deleteDocument());
                    break;

                case 'getLinkedMembers':
                    echo json_encode($this->getLinkedMembers());
                    break;

                case 'addDocumentLink':
                    requireAdmin();
                    echo json_encode($this->addDocumentLink());
                    break;

                case 'updateDocumentLink':
                    requireAdmin();
                    echo json_encode($this->updateDocumentLink());
                    break;

                case 'removeDocumentLink':
                    requireAdmin();
                    echo json_encode($this->removeDocumentLink());
                    break;

                default:
                    throw new ApiException('Action non trouvée');
            }
        } catch (Exception $e) {
            http_response_code(500);
            echo json_encode(['error' => $e->getMessage()]);
        }
    }

    // ============================================
    // MÉTHODES POUR LA GESTION DOCUMENTAIRE
    // ============================================

    private function getDocuments() {
        $personId = $_GET['person_id'] ?? 0;

        if (!$personId) {
            throw new ApiException('ID de personne manquant');
        }

        // Bloquer l'accès aux documents des personnes confidentielles
        if (!isAdmin()) {
            $stmt = $this->pdo->prepare("SELECT date_naissance, date_deces, force_public, date_deces_affichage FROM membres WHERE id = :id");
            $stmt->execute(['id' => $personId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row && $this->isConfidential($row)) {
                return ['success' => true, 'documents' => []];
            }
        }

        // Récupérer les notes de la table membres
        $stmt = $this->pdo->prepare("
            SELECT
                'note' as type,
                'membre' as source,
                'Sources' as source_label,
                notes as content,
                'Note du membre' as title,
                NULL as file_name,
                NULL as file_path,
                NULL as file_size,
                NULL as description,
                id as original_id,
                NULL as mariage_id
            FROM membres
            WHERE id = :person_id AND notes IS NOT NULL AND notes != ''
        ");
        $stmt->execute(['person_id' => $personId]);
        $memberNotes = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Récupérer les notes des mariages
        $stmt = $this->pdo->prepare("
            SELECT
                'note' as type,
                CONCAT('mariage_', m.id) as source,
                CONCAT('Mariage avec ',
                    CASE
                        WHEN m.epoux_id = :person_id THEN CONCAT(e2.prenom, ' ', e2.nom)
                        ELSE CONCAT(e1.prenom, ' ', e1.nom)
                    END
                ) as source_label,
                m.notes as content,
                CONCAT('Mariage avec - ',
                    CASE
                        WHEN m.epoux_id = :person_id THEN CONCAT(e2.prenom, ' ', e2.nom)
                        ELSE CONCAT(e1.prenom, ' ', e1.nom)
                    END
                ) as title,
                m.date_mariage as date_mariage,
                NULL as file_name,
                NULL as file_path,
                NULL as file_size,
                NULL as description,
                m.id as original_id,
                m.id as mariage_id
            FROM mariages m
            LEFT JOIN membres e1 ON m.epoux_id = e1.id
            LEFT JOIN membres e2 ON m.epouse_id = e2.id
            WHERE (m.epoux_id = :person_id OR m.epouse_id = :person_id)
            AND m.notes IS NOT NULL AND m.notes != ''
        ");
        $stmt->execute(['person_id' => $personId]);
        $mariageNotes = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Récupérer les documents dont la personne est propriétaire
        $selectFields = "
                d.id,
                d.type,
                d.source,
                d.title,
                d.content,
                d.file_name,
                d.file_path,
                d.file_size,
                d.description,
                d.created_at,
                d.updated_at,
                CASE
                    WHEN d.source = 'membre' THEN 'Informations générales'
                    WHEN d.source LIKE 'mariage_%' THEN (
                        SELECT CONCAT('Mariage avec ',
                            CASE
                                WHEN m.epoux_id = :person_id THEN CONCAT(e2.prenom, ' ', e2.nom)
                                ELSE CONCAT(e1.prenom, ' ', e1.nom)
                            END
                        )
                        FROM mariages m
                        LEFT JOIN membres e1 ON m.epoux_id = e1.id
                        LEFT JOIN membres e2 ON m.epouse_id = e2.id
                        WHERE m.id = CAST(SUBSTRING(d.source, 9) AS UNSIGNED)
                    )
                    ELSE ''
                END as source_label,
                'concerne' as role,
                NULL as lien";

        $stmt = $this->pdo->prepare("SELECT $selectFields FROM documents d WHERE d.person_id = :person_id ORDER BY d.created_at DESC");
        $stmt->execute(['person_id' => $personId]);
        $documents = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Récupérer les documents liés via document_members (dont la personne n'est pas propriétaire)
        $stmt2 = $this->pdo->prepare("
            SELECT d.id, d.type, d.source, d.title, d.content,
                   d.file_name, d.file_path, d.file_size, d.description,
                   d.created_at, d.updated_at, '' as source_label,
                   dm.role, dm.lien
            FROM documents d
            INNER JOIN document_members dm ON dm.document_id = d.id
            WHERE dm.member_id = ?
              AND d.person_id != ?
            ORDER BY d.created_at DESC
        ");
        $stmt2->execute([$personId, $personId]);
        $linkedDocuments = $stmt2->fetchAll(PDO::FETCH_ASSOC);

        $documents = array_merge($documents, $linkedDocuments);

        // Les fichiers ne sont accessibles que via admin/fichier.php (contrôle de connexion)
        foreach ($documents as &$document) {
            if (!empty($document['file_path'])) {
                $document['file_path'] = 'admin/fichier.php?id=' . (int)$document['id'];
            }
        }
        unset($document);

        // Récupérer les sources de naissance
        $stmt = $this->pdo->prepare("
            SELECT
                'note' as type,
                'naissance' as source,
                'Naissance' as source_label,
                doc_naissance as content,
                'Source naissance' as title,
                NULL as file_name,
                NULL as file_path,
                NULL as file_size,
                NULL as description,
                id as original_id,
                NULL as mariage_id
            FROM membres
            WHERE id = :person_id AND doc_naissance IS NOT NULL AND doc_naissance != ''
        ");
        $stmt->execute(['person_id' => $personId]);
        $naissanceNotes = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Récupérer les sources de décès
        $stmt = $this->pdo->prepare("
            SELECT
                'note' as type,
                'deces' as source,
                'Décès' as source_label,
                doc_deces as content,
                'Source décès' as title,
                NULL as file_name,
                NULL as file_path,
                NULL as file_size,
                NULL as description,
                id as original_id,
                NULL as mariage_id
            FROM membres
            WHERE id = :person_id AND doc_deces IS NOT NULL AND doc_deces != ''
        ");
        $stmt->execute(['person_id' => $personId]);
        $decesNotes = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Fusionner toutes les données
        $allDocuments = array_merge($documents, $memberNotes, $mariageNotes, $naissanceNotes, $decesNotes);

        // Ajouter un ID unique pour les notes venant de membres/mariages
        foreach ($allDocuments as &$doc) {
            if (!isset($doc['id'])) {
                $doc['id'] = 'temp_' . $doc['source'] . '_' . ($doc['original_id'] ?? rand());
            }
            if (!isset($doc['created_at'])) {
                $doc['created_at'] = date('Y-m-d H:i:s');
            }
        }

        return [
            'success' => true,
            'documents' => $allDocuments
        ];
    }

    private function addDocument() {
        $personId = $_POST['person_id'] ?? 0;
        $type = $_POST['type'] ?? '';
        $source = $_POST['source'] ?? '';

        if (!$personId || !$type || !$source) {
            throw new ApiException('Données manquantes');
        }

        // Si c'est une modification d'une note existante dans membres ou mariages
        if ($source === 'membre' && $type === 'note') {
            $content = $_POST['content'] ?? '';
            $stmt = $this->pdo->prepare("UPDATE membres SET notes = :notes WHERE id = :id");
            $stmt->execute([
                'notes' => $content,
                'id' => $personId
            ]);
            
            return [
                'success' => true,
                'message' => 'Note du membre mise à jour'
            ];
        } elseif (strpos($source, 'mariage_') === 0 && $type === 'note') {
            $mariageId = str_replace('mariage_', '', $source);
            $content = $_POST['content'] ?? '';
            
            $stmt = $this->pdo->prepare("UPDATE mariages SET notes = :notes WHERE id = :id");
            $stmt->execute([
                'notes' => $content,
                'id' => $mariageId
            ]);
            
            return [
                'success' => true,
                'message' => 'Note du mariage mise à jour'
            ];
        }

        // Sinon, créer un nouveau document dans la table documents
        $this->pdo->beginTransaction();

        try {
            if ($type === 'note') {
                $title = $_POST['title'] ?? '';
                $content = $_POST['content'] ?? '';
                $description = $_POST['description'] ?? '';
                
                $stmt = $this->pdo->prepare("
                    INSERT INTO documents (person_id, type, source, title, content, description, created_at, updated_at)
                    VALUES (:person_id, :type, :source, :title, :content, :description, NOW(), NOW())
                ");
                
                $stmt->execute([
                    'person_id' => $personId,
                    'type' => $type,
                    'source' => $source,
                    'title' => $title,
                    'content' => $content,
                    'description' => $description
                ]);
            } elseif ($type === 'pdf') {
                if (!isset($_FILES['pdf_file']) || $_FILES['pdf_file']['error'] !== UPLOAD_ERR_OK) {
                    throw new ApiException('Erreur lors de l\'upload du fichier');
                }

                $file = $_FILES['pdf_file'];
                
                // Vérifier le type MIME
                $finfo = finfo_open(FILEINFO_MIME_TYPE);
                $mimeType = finfo_file($finfo, $file['tmp_name']);
                
                if ($mimeType !== 'application/pdf') {
                    throw new ApiException('Le fichier doit être un PDF');
                }

                // Vérifier la taille (10 Mo max)
                if ($file['size'] > 10 * 1024 * 1024) {
                    throw new ApiException('Le fichier ne doit pas dépasser 10 Mo');
                }

                // Générer un nom de fichier unique
                $extension = pathinfo($file['name'], PATHINFO_EXTENSION);
                $fileName = uniqid('doc_') . '_' . time() . '.' . $extension;
                $filePath = $this->uploadDir . $fileName;

                // Déplacer le fichier
                if (!move_uploaded_file($file['tmp_name'], $filePath)) {
                    throw new ApiException('Erreur lors de l\'enregistrement du fichier');
                }

                $title = $_POST['title'] ?? '';
                $description = $_POST['description'] ?? '';
                
                $stmt = $this->pdo->prepare("
                    INSERT INTO documents (person_id, type, source, title, description, file_name, file_path, file_size, created_at, updated_at)
                    VALUES (:person_id, :type, :source, :title, :description, :file_name, :file_path, :file_size, NOW(), NOW())
                ");
                
                $stmt->execute([
                    'person_id' => $personId,
                    'type' => $type,
                    'source' => $source,
                    'title' => $title,
                    'description' => $description,
                    'file_name' => $file['name'],
                    'file_path' => $filePath,
                    'file_size' => $file['size']
                ]);
            } elseif ($type === 'photo') {
                if (!isset($_FILES['photo_file']) || $_FILES['photo_file']['error'] !== UPLOAD_ERR_OK) {
                    throw new ApiException('Erreur lors de l\'upload de la photo');
                }

                $file = $_FILES['photo_file'];
                
                // Vérifier le type MIME
                $finfo = finfo_open(FILEINFO_MIME_TYPE);
                $mimeType = finfo_file($finfo, $file['tmp_name']);
                
                $allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
                if (!in_array($mimeType, $allowedTypes)) {
                    throw new ApiException('Format de photo non supporté. Formats acceptés: JPG, PNG, GIF, WEBP');
                }

                // Vérifier la taille (5 Mo max)
                if ($file['size'] > 5 * 1024 * 1024) {
                    throw new ApiException('La photo est trop volumineuse (max 5 Mo)');
                }

                // Créer le répertoire si nécessaire
                $photoUploadDir = '../uploads/photos/';
                if (!file_exists($photoUploadDir)) {
                    mkdir($photoUploadDir, 0755, true);
                }

                // Générer un nom de fichier unique
                $extension = pathinfo($file['name'], PATHINFO_EXTENSION);
                $fileName = uniqid('photo_') . '_' . time() . '.' . $extension;
                $filePath = $photoUploadDir . $fileName;

                // Déplacer le fichier
                if (!move_uploaded_file($file['tmp_name'], $filePath)) {
                    throw new ApiException('Erreur lors de l\'enregistrement de la photo');
                }

                $title = $_POST['title'] ?? '';
                $description = $_POST['description'] ?? '';
                
                $stmt = $this->pdo->prepare("
                    INSERT INTO documents (person_id, type, source, title, description, file_name, file_path, file_size, created_at, updated_at)
                    VALUES (:person_id, :type, :source, :title, :description, :file_name, :file_path, :file_size, NOW(), NOW())
                ");
                
                $stmt->execute([
                    'person_id' => $personId,
                    'type' => $type,
                    'source' => $source,
                    'title' => $title,
                    'description' => $description,
                    'file_name' => $file['name'],
                    'file_path' => $filePath,
                    'file_size' => $file['size']
                ]);
            }
            // À lire avant le commit : après, lastInsertId() renvoie 0
            $documentId = $this->pdo->lastInsertId();
            $this->pdo->commit();

            return [
                'success' => true,
                'message' => 'Document ajouté avec succès',
                'id' => $documentId
            ];

        } catch (Exception $e) {
            $this->pdo->rollBack();
            
            // Supprimer le fichier si l'insertion a échoué
            if (isset($filePath) && file_exists($filePath)) {
                unlink($filePath);
            }
            
            throw $e;
        }
    }

    private function updateDocumentFields(string $documentId, string $personId, array $updateFields) {
        // Les noms de colonnes entrent dans la requête : seuls ceux-ci sont acceptés
        $colonnesAutorisees = ['source', 'title', 'content', 'description', 'file_name', 'file_path', 'file_size'];

        $setParts = [];
        foreach (array_keys($updateFields) as $key) {
            if (!in_array($key, $colonnesAutorisees, true)) {
                throw new ApiException('Champ de document non autorisé');
            }
            $setParts[] = "$key = :$key";
        }
        $setParts[] = "updated_at = NOW()";
        
        $sql = "UPDATE documents SET " . implode(', ', $setParts) . " WHERE id = :id AND person_id = :person_id";
        
        $stmt = $this->pdo->prepare($sql);
        $updateFields['id'] = $documentId;
        $updateFields['person_id'] = $personId;
        $stmt->execute($updateFields);
    }

    private function updateDocument() {
        $documentId = $_POST['document_id'] ?? '';
        $type = $_POST['type'] ?? '';
        $source = $_POST['source'] ?? '';

        if (!$type || !$source) {
            throw new ApiException('Données manquantes');
        }

        // Si c'est une note dans membres ou mariages (ID temporaire)
        if (strpos($documentId, 'temp_') === 0) {
            $personId = $_POST['person_id'] ?? 0;
            // Pour les documents temporaires, person_id est obligatoire
            if (!$personId) {
                throw new ApiException('ID de personne manquant pour document temporaire');
            }
            
            if ($source === 'membre' && $type === 'note') {
                $content = $_POST['content'] ?? '';
                $stmt = $this->pdo->prepare("UPDATE membres SET notes = :notes WHERE id = :id");
                $stmt->execute([
                    'notes' => $content,
                    'id' => $personId
                ]);
                
                return [
                    'success' => true,
                    'message' => 'Note du membre mise à jour'
                ];
            } elseif ($source === 'naissance' && $type === 'note') {
                $content = $_POST['content'] ?? '';
                $stmt = $this->pdo->prepare("UPDATE membres SET doc_naissance = :doc_naissance WHERE id = :id");
                $stmt->execute([
                    'doc_naissance' => $content,
                    'id' => $personId
                ]);
                
                return [
                    'success' => true,
                    'message' => 'Source de naissance mise à jour'
                ];
            } elseif ($source === 'deces' && $type === 'note') {
                $content = $_POST['content'] ?? '';
                $stmt = $this->pdo->prepare("UPDATE membres SET doc_deces = :doc_deces WHERE id = :id");
                $stmt->execute([
                    'doc_deces' => $content,
                    'id' => $personId
                ]);
                
                return [
                    'success' => true,
                    'message' => 'Source de décès mise à jour'
                ];
            } elseif (strpos($source, 'mariage_') === 0 && $type === 'note') {
                $mariageId = str_replace('mariage_', '', $source);
                $content = $_POST['content'] ?? '';
                
                $stmt = $this->pdo->prepare("UPDATE mariages SET notes = :notes WHERE id = :id");
                $stmt->execute([
                    'notes' => $content,
                    'id' => $mariageId
                ]);
                
                return [
                    'success' => true,
                    'message' => 'Note du mariage mise à jour'
                ];
            } else {
                throw new ApiException("Type de source non géré pour document temporaire: $source");
            }
        }

        // Pour les documents réels de la table documents
        // Toujours récupérer le person_id réel depuis la BDD pour gérer les docs liés
        $stmt = $this->pdo->prepare("SELECT person_id, file_path FROM documents WHERE id = :id");
        $stmt->execute(['id' => $documentId]);
        $doc = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$doc) {
            throw new ApiException('Document introuvable');
        }

        $personId = $doc['person_id'];

        // Mettre à jour dans la table documents
        $this->pdo->beginTransaction();

        try {
            if ($type === 'note') {
                $this->updateDocumentFields($documentId, $personId, [
                    'source'      => $source,
                    'title'       => $_POST['title'] ?? '',
                    'content'     => $_POST['content'] ?? '',
                    'description' => $_POST['description'] ?? ''
                ]);
            } elseif ($type === 'pdf') {
                $title = $_POST['title'] ?? '';
                $description = $_POST['description'] ?? '';

                $updateFields = ['source' => $source, 'title' => $title, 'description' => $description];
                
                // Si un nouveau fichier est uploadé
                if (isset($_FILES['pdf_file']) && $_FILES['pdf_file']['error'] === UPLOAD_ERR_OK) {
                    $file = $_FILES['pdf_file'];
                    
                    // Vérifier le type MIME
                    $finfo = finfo_open(FILEINFO_MIME_TYPE);
                    $mimeType = finfo_file($finfo, $file['tmp_name']);
                    
                    if ($mimeType !== 'application/pdf') {
                        throw new ApiException('Le fichier doit être un PDF');
                    }

                    // Vérifier la taille
                    if ($file['size'] > 10 * 1024 * 1024) {
                        throw new ApiException('Le fichier ne doit pas dépasser 10 Mo');
                    }

                    // Générer un nouveau nom de fichier
                    $extension = pathinfo($file['name'], PATHINFO_EXTENSION);
                    $fileName = uniqid('doc_') . '_' . time() . '.' . $extension;
                    $filePath = $this->uploadDir . $fileName;

                    // Déplacer le fichier
                    if (!move_uploaded_file($file['tmp_name'], $filePath)) {
                        throw new ApiException('Erreur lors de l\'enregistrement du fichier');
                    }

                    // Supprimer l'ancien fichier
                    if (!empty($doc['file_path']) && file_exists(cheminDisque($doc['file_path']))) {
                        unlink(cheminDisque($doc['file_path']));
                    }

                    $updateFields['file_name'] = $file['name'];
                    $updateFields['file_path'] = $filePath;
                    $updateFields['file_size'] = $file['size'];
                }

                $this->updateDocumentFields($documentId, $personId, $updateFields);
                
            } elseif ($type === 'photo') {
                $title = $_POST['title'] ?? '';
                $description = $_POST['description'] ?? '';

                $updateFields = ['source' => $source, 'title' => $title, 'description' => $description];
                
                // Si une nouvelle photo est uploadée
                if (isset($_FILES['photo_file']) && $_FILES['photo_file']['error'] === UPLOAD_ERR_OK) {
                    $file = $_FILES['photo_file'];
                    
                    // Vérifier le type MIME
                    $finfo = finfo_open(FILEINFO_MIME_TYPE);
                    $mimeType = finfo_file($finfo, $file['tmp_name']);
                    
                    $allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
                    if (!in_array($mimeType, $allowedTypes)) {
                        throw new ApiException('Format de photo non supporté');
                    }

                    // Vérifier la taille
                    if ($file['size'] > 5 * 1024 * 1024) {
                        throw new ApiException('La photo ne doit pas dépasser 5 Mo');
                    }

                    // Créer le répertoire si nécessaire
                    $photoUploadDir = '../uploads/photos/';
                    if (!file_exists($photoUploadDir)) {
                        mkdir($photoUploadDir, 0755, true);
                    }

                    // Générer un nom de fichier unique
                    $extension = pathinfo($file['name'], PATHINFO_EXTENSION);
                    $fileName = uniqid('photo_') . '_' . time() . '.' . $extension;
                    $filePath = $photoUploadDir . $fileName;

                    // Déplacer le fichier
                    if (!move_uploaded_file($file['tmp_name'], $filePath)) {
                        throw new ApiException('Erreur lors de l\'enregistrement de la photo');
                    }

                    // Supprimer l'ancienne photo
                    if (!empty($doc['file_path']) && file_exists(cheminDisque($doc['file_path']))) {
                        unlink(cheminDisque($doc['file_path']));
                    }

                    $updateFields['file_name'] = $file['name'];
                    $updateFields['file_path'] = $filePath;
                    $updateFields['file_size'] = $file['size'];
                }

                $this->updateDocumentFields($documentId, $personId, $updateFields);
            }

            $this->pdo->commit();

            return [
                'success' => true,
                'message' => 'Document mis à jour avec succès'
            ];

        } catch (Exception $e) {
            $this->pdo->rollBack();
            
            // Supprimer le nouveau fichier si l'insertion a échoué
            if (isset($filePath) && file_exists($filePath)) {
                unlink($filePath);
            }
            
            throw $e;
        }
    }

    private function deleteDocument() {
        $documentId = $_POST['document_id'] ?? '';

        if (!$documentId) {
            throw new ApiException('ID du document manquant');
        }

        // Si c'est une note dans membres ou mariages
        if (strpos($documentId, 'temp_membre') === 0) {
            // Extraire l'ID du membre
            preg_match('/temp_membre_(\d+)/', $documentId, $matches);
            if (isset($matches[1])) {
                $stmt = $this->pdo->prepare("UPDATE membres SET notes = NULL WHERE id = :id");
                $stmt->execute(['id' => $matches[1]]);
                
                return [
                    'success' => true,
                    'message' => 'Note du membre supprimée'
                ];
            }
        } elseif (strpos($documentId, 'temp_mariage_') === 0) {
            // Extraire l'ID du mariage
            preg_match('/temp_mariage_\d+_(\d+)/', $documentId, $matches);
            if (isset($matches[1])) {
                $stmt = $this->pdo->prepare("UPDATE mariages SET notes = NULL WHERE id = :id");
                $stmt->execute(['id' => $matches[1]]);
                
                return [
                    'success' => true,
                    'message' => 'Note du mariage supprimée'
                ];
            }
        }

        // Sinon, supprimer de la table documents (inclut les PDF)
        $this->pdo->beginTransaction();

        try {
            // Récupérer les informations du document
            $stmt = $this->pdo->prepare("SELECT type, file_path, file_name FROM documents WHERE id = :id");
            $stmt->execute(['id' => $documentId]);
            $doc = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$doc) {
                throw new ApiException('Document non trouvé dans la base de données');
            }

            // Si c'est un PDF ou une photo, supprimer le fichier physique
            if (($doc['type'] === 'pdf' || $doc['type'] === 'photo') && !empty($doc['file_path'])) {
                $cheminFichier = cheminDisque($doc['file_path']);
                if (file_exists($cheminFichier)) {
                    if (!unlink($cheminFichier)) {
                        error_log("Impossible de supprimer le fichier: " . $doc['file_path']);
                    }
                } else {
                    error_log("Fichier non trouvé: " . $doc['file_path']);
                }
            }

            // Supprimer l'enregistrement de la base de données
            $stmt = $this->pdo->prepare("DELETE FROM documents WHERE id = :id");
            $result = $stmt->execute(['id' => $documentId]);

            if (!$result) {
                throw new ApiException('Erreur lors de la suppression de l\'enregistrement');
            }

            $this->pdo->commit();

            return [
                'success' => true,
                'message' => 'Document supprimé avec succès'
            ];

        } catch (Exception $e) {
            $this->pdo->rollBack();
            // (int) : une valeur envoyée par le navigateur ne doit pas pouvoir ajouter de lignes au journal
            error_log("Erreur lors de la suppression du document ID " . (int)$documentId . ": " . $e->getMessage());
            throw $e;
        }
    }

    // ============================================
    // MÉTHODES EXISTANTES (reprises de l'API originale)
    // ============================================

    private function getMembres() {
        try {
            // Récupérer d'abord tous les membres
            $stmt = $this->pdo->query("
                SELECT * FROM membres
                ORDER BY nom, prenom
            ");
            
            $membres = $stmt->fetchAll(PDO::FETCH_ASSOC);
            
            if (empty($membres)) {
                return [];
            }
            
            // Récupérer toutes les relations
            $stmt = $this->pdo->query("
                SELECT
                    r.*,
                    m2.date_naissance as enfant_date_naissance,
                    m2.nom as enfant_nom,
                    m2.prenom as enfant_prenom,
                    m3.date_naissance as parent_date_naissance,
                    m3.nom as parent_nom,
                    m3.prenom as parent_prenom
                FROM relations r
                LEFT JOIN membres m2 ON r.enfant_id = m2.id
                LEFT JOIN membres m3 ON r.parent_id = m3.id
                WHERE r.enfant_id != r.parent_id
            ");
            
            $relations = $stmt->fetchAll(PDO::FETCH_ASSOC);
            
            // Créer un index des relations par membre
            $relationsParMembre = [];
            foreach ($relations as $relation) {
                // Relations pour l'enfant
                if ($relation['enfant_id']) {
                    if (!isset($relationsParMembre[$relation['enfant_id']])) {
                        $relationsParMembre[$relation['enfant_id']] = [];
                    }
                    
                    $relationsParMembre[$relation['enfant_id']][] = [
                        'type' => $relation['type'],
                        'id' => $relation['enfant_id'],
                        'relation_id' => $relation['parent_id'] ?? 0,
                        'mariage_id' => $relation['mariage_id'],
                        'date_naissance' => $relation['type'] == 'parent' ? $relation['parent_date_naissance'] : $relation['enfant_date_naissance'],
                        'nom' => $relation['type'] == 'parent' ? $relation['parent_nom'] : $relation['enfant_nom'],
                        'prenom' => $relation['type'] == 'parent' ? $relation['parent_prenom'] : $relation['enfant_prenom']
                    ];
                }
                
                // Relations pour le parent
                if ($relation['parent_id'] && $relation['type'] == 'parent') {
                    if (!isset($relationsParMembre[$relation['parent_id']])) {
                        $relationsParMembre[$relation['parent_id']] = [];
                    }
                    
                    $relationsParMembre[$relation['parent_id']][] = [
                        'type' => $relation['type'],
                        'id' => $relation['parent_id'],
                        'relation_id' => $relation['enfant_id'],
                        'mariage_id' => $relation['mariage_id'],
                        'date_naissance' => $relation['enfant_date_naissance'],
                        'nom' => $relation['enfant_nom'],
                        'prenom' => $relation['enfant_prenom']
                    ];
                }
            }
            
            // Ajouter les relations et masquer si confidentiel
            foreach ($membres as &$membre) {
                $membre['relations'] = isset($relationsParMembre[$membre['id']])
                    ? json_encode($relationsParMembre[$membre['id']])
                    : null;
                if (!isAdmin() && $this->isConfidential($membre)) {
                    $membre = $this->maskMembre($membre);
                }
            }
            unset($membre);

            return $membres;
            
        } catch (PDOException $e) {
            error_log("Erreur SQL getMembres: " . $e->getMessage());
            throw new ApiException("Erreur lors de la récupération des membres: " . $e->getMessage());
        }
    }

    private function getRelations() {
        $stmt = $this->pdo->query("
            SELECT r.*,
                   p.prenom as parent_prenom, p.nom as parent_nom,
                   e.prenom as enfant_prenom, e.nom as enfant_nom
            FROM relations r
            LEFT JOIN membres p ON r.parent_id = p.id
            LEFT JOIN membres e ON r.enfant_id = e.id
        ");
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    private function getFamilyData() {
        return [
            'membres' => $this->getMembres(),
            'relations' => $this->getRelations()
        ];
    }

    private function saveMember() {
        $data = $_POST;
        
        if (empty($data['lastName']) || empty($data['firstName'])) {
            throw new ApiException('Nom et prénom requis');
        }

        $this->pdo->beginTransaction();

        try {
            $memberId = $data['memberId'] ?? null;
            
            $stmt = $memberId ?
                $this->pdo->prepare("
                    UPDATE membres SET
                        nom = :nom, prenom = :prenom, surnom = :surnom, sex = :sex,
                        date_naissance = :date_naissance, lieu_naissance = :lieu_naissance,
                        date_deces = :date_deces, lieu_deces = :lieu_deces,
                        notes = :notes
                    WHERE id = :id
                ") :
                $this->pdo->prepare("
                    INSERT INTO membres (nom, prenom, surnom, sex, date_naissance, lieu_naissance,
                                       date_deces, lieu_deces, notes)
                    VALUES (:nom, :prenom, :surnom, :sex, :date_naissance, :lieu_naissance,
                           :date_deces, :lieu_deces, :notes)
                ");

            $params = [
                'nom' => $data['lastName'],
                'prenom' => $data['firstName'],
                'surnom' => $data['surnom'] ?? null,
                'sex' => $data['gender'] ?? 'U',
                'date_naissance' => $data['birthDate'] ?: null,
                'lieu_naissance' => $data['birthPlace'] ?: null,
                'date_deces' => $data['deathDate'] ?: null,
                'lieu_deces' => $data['deathPlace'] ?: null,
                'notes' => $data['notes'] ?? null
            ];

            if ($memberId) {
                $params['id'] = $memberId;
            }

            $stmt->execute($params);
            
            $finalId = $memberId ?: $this->pdo->lastInsertId();

            $this->pdo->commit();

            return [
                'success' => true,
                'message' => $memberId ? 'Membre modifié' : 'Membre créé',
                'id' => $finalId
            ];

        } catch (Exception $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    private function saveRelation() {
        $data = $_POST;
        
        if (empty($data['parentId']) || empty($data['childId'])) {
            throw new ApiException('Données de relation manquantes');
        }

        $stmt = $this->pdo->prepare("
            INSERT INTO relations (parent_id, enfant_id, type, mariage_id)
            VALUES (:parent_id, :enfant_id, :type, :mariage_id)
        ");

        $stmt->execute([
            'parent_id' => $data['parentId'],
            'enfant_id' => $data['childId'],
            'type' => $data['type'] ?? 'parent',
            'mariage_id' => $data['mariageId'] ?? null
        ]);

        return [
            'success' => true,
            'message' => 'Relation créée',
            'id' => $this->pdo->lastInsertId()
        ];
    }

    private function deleteMember() {
        $memberId = $_POST['memberId'] ?? null;
        
        if (!$memberId) {
            throw new ApiException('ID membre manquant');
        }

        $this->pdo->beginTransaction();

        try {
            $fichiers = preparerDocumentsMembre($this->pdo, (int)$memberId);

            // Supprimer les relations
            $stmt = $this->pdo->prepare("DELETE FROM relations WHERE parent_id = :id OR enfant_id = :id");
            $stmt->execute(['id' => $memberId]);

            // Supprimer les mariages
            $stmt = $this->pdo->prepare("DELETE FROM mariages WHERE epoux_id = :id OR epouse_id = :id");
            $stmt->execute(['id' => $memberId]);

            // Supprimer le membre
            $stmt = $this->pdo->prepare("DELETE FROM membres WHERE id = :id");
            $stmt->execute(['id' => $memberId]);

            $this->pdo->commit();
            supprimerFichiersDocuments($fichiers);

            return [
                'success' => true,
                'message' => 'Membre supprimé'
            ];

        } catch (Exception $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    private function deleteRelation() {
        $relationId = $_POST['relationId'] ?? null;
        
        if (!$relationId) {
            throw new ApiException('ID relation manquant');
        }

        $stmt = $this->pdo->prepare("DELETE FROM relations WHERE id = :id");
        $stmt->execute(['id' => $relationId]);

        return [
            'success' => true,
            'message' => 'Relation supprimée'
        ];
    }

    // ============================================
    // MÉTHODES POUR LES MARIAGES
    // ============================================

    private function addMariage() {
        $epouxId = $_POST['epoux_id'] ?? null;
        $epouseId = $_POST['epouse_id'] ?? null;

        if (!$epouxId || !$epouseId) {
            throw new ApiException('IDs des conjoints manquants');
        }

        $mariageId = $this->mariageManager->ajouterMariage(
            $epouxId,
            $epouseId,
            $_POST['date_mariage'] ?? null,
            $_POST['lieu_mariage'] ?? null,
            $_POST['date_fin'] ?? null,
            $_POST['type_fin'] ?? null,
            $_POST['notes'] ?? null
        );

        if ($mariageId) {
            return ['success' => true, 'message' => 'Mariage ajouté', 'id' => $mariageId];
        }
        
        return ['success' => false, 'message' => 'Erreur lors de l\'ajout du mariage'];
    }

    private function updateMariage() {
        $mariageId = $_POST['mariage_id'] ?? null;

        if (!$mariageId) {
            throw new ApiException(MESSAGE_MARIAGE_MANQUANT);
        }

        $data = [];
        if (isset($_POST['date_mariage'])) {
            $data['date_mariage'] = $_POST['date_mariage'];
        }
        if (isset($_POST['lieu_mariage'])) {
            $data['lieu_mariage'] = $_POST['lieu_mariage'];
        }
        if (isset($_POST['date_fin'])) {
            $data['date_fin'] = $_POST['date_fin'];
        }
        if (isset($_POST['type_fin'])) {
            $data['type_fin'] = $_POST['type_fin'];
        }
        if (isset($_POST['notes'])) {
            $data['notes'] = $_POST['notes'];
        }

        $result = $this->mariageManager->modifierMariage($mariageId, $data);
        
        if ($result) {
            return ['success' => true, 'message' => 'Mariage modifié'];
        }
        
        return ['success' => false, 'message' => 'Erreur lors de la modification'];
    }

    private function deleteMariage() {
        $mariageId = $_POST['mariage_id'] ?? null;

        if (!$mariageId) {
            throw new ApiException(MESSAGE_MARIAGE_MANQUANT);
        }

        $result = $this->mariageManager->supprimerMariage($mariageId);
        
        if ($result) {
            return ['success' => true, 'message' => 'Mariage supprimé'];
        }
        
        return ['success' => false, 'message' => 'Erreur lors de la suppression'];
    }

    private function getMariagesPersonne() {
        $personneId = $_GET['personne_id'] ?? null;

        if (!$personneId) {
            throw new ApiException('ID de la personne manquant');
        }

        $mariages = $this->mariageManager->getMariagesPersonne($personneId);
        
        // Formater pour l'affichage
        $mariagesFormates = [];
        foreach ($mariages as $mariage) {
            $conjoint_id = ($mariage['epoux_id'] == $personneId) ? $mariage['epouse_id'] : $mariage['epoux_id'];
            $conjoint_prenom = ($mariage['epoux_id'] == $personneId) ? $mariage['prenom_epouse'] : $mariage['prenom_epoux'];
            $conjoint_nom = ($mariage['epoux_id'] == $personneId) ? $mariage['nom_epouse'] : $mariage['nom_epoux'];
            
            $mariagesFormates[] = [
                'mariage_id' => $mariage['id'],
                'conjoint_id' => $conjoint_id,
                'conjoint_prenom' => $conjoint_prenom,
                'conjoint_nom' => $conjoint_nom,
                'date_mariage' => $mariage['date_mariage'],
                'lieu_mariage' => $mariage['lieu_mariage'],
                'date_fin' => $mariage['date_fin'],
                'type_fin' => $mariage['type_fin'],
                'notes' => $mariage['notes']
            ];
        }
        
        return ['success' => true, 'mariages' => $mariagesFormates];
    }

    private function getMariageDetails() {
        $mariageId = $_GET['mariage_id'] ?? null;

        if (!$mariageId) {
            throw new ApiException(MESSAGE_MARIAGE_MANQUANT);
        }

        $mariage = $this->mariageManager->getMariageComplet($mariageId);
        
        if (!$mariage) {
            return ['success' => false, 'message' => 'Mariage non trouvé'];
        }
        
        return ['success' => true, 'mariage' => $mariage];
    }

    private function updateMariageOrder() {
        $mariageId = $_POST['mariage_id'] ?? null;
        $ordre = $_POST['ordre'] ?? null;

        if (!$mariageId || $ordre === null) {
            throw new ApiException('Données manquantes pour la mise à jour de l\'ordre');
        }

        // Mettre à jour directement (numero_ordre n'est pas dans modifierMariage)
        $stmt = $this->pdo->prepare("UPDATE mariages SET numero_ordre = :ordre WHERE id = :id");
        $stmt->execute([
            'ordre' => $ordre,
            'id' => $mariageId
        ]);
        
        return ['success' => true, 'message' => 'Ordre mis à jour'];
    }

    // ============================================
    // MÉTHODES POUR LA GESTION DES LIEUX
    // ============================================

    public function getLieuxUniques() {
        $query = "
            SELECT DISTINCT lieu,
                   SUM(CASE WHEN type = 'naissance' THEN occurrences ELSE 0 END) as nb_naissances,
                   SUM(CASE WHEN type = 'décès' THEN occurrences ELSE 0 END) as nb_deces,
                   SUM(CASE WHEN type = 'mariage' THEN occurrences ELSE 0 END) as nb_mariages,
                   SUM(occurrences) as total
            FROM (
                SELECT lieu_naissance as lieu, 'naissance' as type, COUNT(*) as occurrences
                FROM membres
                WHERE lieu_naissance IS NOT NULL AND lieu_naissance != ''
                GROUP BY lieu_naissance
                UNION ALL
                SELECT lieu_deces as lieu, 'décès' as type, COUNT(*) as occurrences
                FROM membres
                WHERE lieu_deces IS NOT NULL AND lieu_deces != ''
                GROUP BY lieu_deces
                UNION ALL
                SELECT lieu_mariage as lieu, 'mariage' as type, COUNT(*) as occurrences
                FROM mariages
                WHERE lieu_mariage IS NOT NULL AND lieu_mariage != ''
                GROUP BY lieu_mariage
            ) as tous_lieux
            GROUP BY lieu
            ORDER BY lieu
        ";
        
        $stmt = $this->pdo->query($query);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function mettreAJourLieu(string $ancienLieu, string $nouveauLieu) {
        try {
            $this->pdo->beginTransaction();

            $stmt = $this->pdo->prepare("UPDATE membres SET lieu_naissance = :nouveau_lieu WHERE lieu_naissance = :ancien_lieu");
            $stmt->execute(['nouveau_lieu' => $nouveauLieu, 'ancien_lieu' => $ancienLieu]);

            $stmt = $this->pdo->prepare("UPDATE membres SET lieu_deces = :nouveau_lieu WHERE lieu_deces = :ancien_lieu");
            $stmt->execute(['nouveau_lieu' => $nouveauLieu, 'ancien_lieu' => $ancienLieu]);

            $stmt = $this->pdo->prepare("UPDATE mariages SET lieu_mariage = :nouveau_lieu WHERE lieu_mariage = :ancien_lieu");
            $stmt->execute(['nouveau_lieu' => $nouveauLieu, 'ancien_lieu' => $ancienLieu]);

            $this->pdo->commit();
            return ['success' => true, 'message' => 'Lieu mis à jour avec succès'];
        } catch (Exception $e) {
            $this->pdo->rollBack();
            return ['success' => false, 'message' => 'Erreur : ' . $e->getMessage()];
        }
    }

    public function supprimerLieu(string $lieu) {
        try {
            $this->pdo->beginTransaction();

            $stmt = $this->pdo->prepare("UPDATE membres SET lieu_naissance = NULL WHERE lieu_naissance = :lieu");
            $stmt->execute(['lieu' => $lieu]);

            $stmt = $this->pdo->prepare("UPDATE membres SET lieu_deces = NULL WHERE lieu_deces = :lieu");
            $stmt->execute(['lieu' => $lieu]);

            $stmt = $this->pdo->prepare("UPDATE mariages SET lieu_mariage = NULL WHERE lieu_mariage = :lieu");
            $stmt->execute(['lieu' => $lieu]);

            $this->pdo->commit();
            return ['success' => true, 'message' => 'Lieu supprimé avec succès'];
        } catch (Exception $e) {
            $this->pdo->rollBack();
            return ['success' => false, 'message' => 'Erreur : ' . $e->getMessage()];
        }
    }

    public function getDetailsLieu(string $lieu) {
        $details = [
            'naissances' => [],
            'deces' => [],
            'mariages' => []
        ];

        $stmt = $this->pdo->prepare("SELECT id, prenom, nom, date_naissance FROM membres WHERE lieu_naissance = :lieu ORDER BY date_naissance, nom, prenom");
        $stmt->execute(['lieu' => $lieu]);
        $details['naissances'] = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $stmt = $this->pdo->prepare("SELECT id, prenom, nom, date_deces FROM membres WHERE lieu_deces = :lieu ORDER BY date_deces, nom, prenom");
        $stmt->execute(['lieu' => $lieu]);
        $details['deces'] = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $stmt = $this->pdo->prepare("
            SELECT m.id, m.date_mariage, e1.prenom as epoux_prenom, e1.nom as epoux_nom, e2.prenom as epouse_prenom, e2.nom as epouse_nom
            FROM mariages m
            JOIN membres e1 ON m.epoux_id = e1.id
            JOIN membres e2 ON m.epouse_id = e2.id
            WHERE m.lieu_mariage = :lieu
            ORDER BY m.date_mariage
        ");
        $stmt->execute(['lieu' => $lieu]);
        $details['mariages'] = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return $details;
    }

    public function rechercherLieux(string $terme) {
        $stmt = $this->pdo->prepare("
            SELECT DISTINCT lieu,
                   SUM(CASE WHEN type = 'naissance' THEN occurrences ELSE 0 END) as nb_naissances,
                   SUM(CASE WHEN type = 'décès' THEN occurrences ELSE 0 END) as nb_deces,
                   SUM(CASE WHEN type = 'mariage' THEN occurrences ELSE 0 END) as nb_mariages,
                   SUM(occurrences) as total
            FROM (
                SELECT lieu_naissance as lieu, 'naissance' as type, COUNT(*) as occurrences
                FROM membres
                WHERE lieu_naissance IS NOT NULL AND lieu_naissance != '' AND lieu_naissance LIKE :terme
                GROUP BY lieu_naissance
                UNION ALL
                SELECT lieu_deces as lieu, 'décès' as type, COUNT(*) as occurrences
                FROM membres
                WHERE lieu_deces IS NOT NULL AND lieu_deces != '' AND lieu_deces LIKE :terme
                GROUP BY lieu_deces
                UNION ALL
                SELECT lieu_mariage as lieu, 'mariage' as type, COUNT(*) as occurrences
                FROM mariages
                WHERE lieu_mariage IS NOT NULL AND lieu_mariage != '' AND lieu_mariage LIKE :terme
                GROUP BY lieu_mariage
            ) as tous_lieux
            GROUP BY lieu
            ORDER BY lieu
        ");
        
        $stmt->execute(['terme' => '%' . $terme . '%']);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    private function getAllDocumentCounts() {
        try {
            // Compter les notes de mariage par personne
            $stmtMariages = $this->pdo->query("
                SELECT
                    m.epoux_id as person_id,
                    COUNT(*) as count
                FROM mariages m
                WHERE m.notes IS NOT NULL AND m.notes != ''
                GROUP BY m.epoux_id
                UNION ALL
                SELECT
                    m.epouse_id as person_id,
                    COUNT(*) as count
                FROM mariages m
                WHERE m.epouse_id IS NOT NULL
                  AND m.notes IS NOT NULL AND m.notes != ''
                GROUP BY m.epouse_id
            ");
            
            $mariageCounts = [];
            while ($row = $stmtMariages->fetch(PDO::FETCH_ASSOC)) {
                $personId = $row['person_id'];
                if (!isset($mariageCounts[$personId])) {
                    $mariageCounts[$personId] = 0;
                }
                $mariageCounts[$personId] += intval($row['count']);
            }
            
            // Compter les documents (notes et PDFs) par personne
            $stmtDocuments = $this->pdo->query("
                SELECT
                    person_id,
                    type,
                    COUNT(*) as count
                FROM documents
                WHERE source = 'document'
                  AND (id NOT LIKE 'temp_%')
                GROUP BY person_id, type
            ");
            
            $documentCounts = [];
            while ($row = $stmtDocuments->fetch(PDO::FETCH_ASSOC)) {
                $personId = $row['person_id'];
                if (!isset($documentCounts[$personId])) {
                    $documentCounts[$personId] = ['note' => 0, 'pdf' => 0, 'photo' => 0];
                }
                $documentCounts[$personId][$row['type']] = intval($row['count']);
            }

            // Totaux uniques calculés avant fusion des docs liés (pas de double comptage)
            $documentTotals = ['note' => 0, 'pdf' => 0, 'photo' => 0];
            foreach ($documentCounts as $counts) {
                $documentTotals['note']  += $counts['note'];
                $documentTotals['pdf']   += $counts['pdf'];
                $documentTotals['photo'] += $counts['photo'];
            }

            // Ajouter les documents liés via document_members (pour les personnes non propriétaires)
            $linkedCounts = [];
            $stmtLinked = $this->pdo->query("
                SELECT dm.member_id as person_id, d.type, COUNT(*) as count
                FROM document_members dm
                INNER JOIN documents d ON d.id = dm.document_id
                WHERE d.source = 'document'
                  AND d.person_id != dm.member_id
                GROUP BY dm.member_id, d.type
            ");
            while ($row = $stmtLinked->fetch(PDO::FETCH_ASSOC)) {
                $personId = $row['person_id'];
                if (!isset($documentCounts[$personId])) {
                    $documentCounts[$personId] = ['note' => 0, 'pdf' => 0, 'photo' => 0];
                }
                $documentCounts[$personId][$row['type']] += intval($row['count']);
                $linkedCounts[$personId] = ($linkedCounts[$personId] ?? 0) + intval($row['count']);
            }

            return [
                'success' => true,
                'mariageCounts' => $mariageCounts,
                'documentCounts' => $documentCounts,
                'documentTotals' => $documentTotals,
                'linkedCounts' => $linkedCounts
            ];
            
        } catch (Exception $e) {
            return [
                'success' => false,
                'message' => 'Erreur lors du chargement des compteurs: ' . $e->getMessage()
            ];
        }
    }

    // ============================================
    // MÉTHODES POUR LA LIAISON DOCUMENT ↔ MEMBRES
    // ============================================

    private function getLinkedMembers() {
        $documentId = $_GET['document_id'] ?? 0;
        if (!$documentId) {
            return ['success' => false, 'message' => 'document_id requis'];
        }
        try {
            $stmt = $this->pdo->prepare("
                SELECT m.id, m.prenom, m.nom, m.sex, m.date_naissance, m.date_deces,
                       dm.role, dm.lien
                FROM document_members dm
                JOIN membres m ON m.id = dm.member_id
                WHERE dm.document_id = :document_id
                ORDER BY m.nom, m.prenom
            ");
            $stmt->execute([':document_id' => $documentId]);
            $members = $stmt->fetchAll(PDO::FETCH_ASSOC);
            // Vrai propriétaire du document (documents.person_id)
            $own = $this->pdo->prepare("SELECT person_id FROM documents WHERE id = :document_id");
            $own->execute([':document_id' => $documentId]);
            $ownerId = $own->fetchColumn();
            return ['success' => true, 'members' => $members, 'owner_id' => $ownerId === false ? null : (int)$ownerId];
        } catch (Exception $e) {
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function addDocumentLink() {
        $data = json_decode(file_get_contents(CORPS_REQUETE), true) ?? [];
        $documentId = $data['document_id'] ?? 0;
        $memberId   = $data['member_id']   ?? 0;
        if (!$documentId || !$memberId) {
            return ['success' => false, 'message' => MESSAGE_LIEN_INCOMPLET];
        }
        try {
            // Suggestion : « son acte » pour le propriétaire, sinon « cité » avec le lien deviné d'après l'arbre
            $own = $this->pdo->prepare("SELECT person_id FROM documents WHERE id = ?");
            $own->execute([$documentId]);
            $ownerId = (int)$own->fetchColumn();
            if ($ownerId === (int)$memberId) {
                $role = 'concerne';
                $lien = null;
            } else {
                $role = 'cite';
                $lien = $this->devinerLien((int)$memberId, $ownerId);
            }
            $stmt = $this->pdo->prepare("
                INSERT IGNORE INTO document_members (document_id, member_id, role, lien)
                VALUES (:document_id, :member_id, :role, :lien)
            ");
            $stmt->execute([':document_id' => $documentId, ':member_id' => $memberId,
                            ':role' => $role, ':lien' => $lien]);
            return ['success' => true];
        } catch (Exception $e) {
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    // Lien de $memberId par rapport à $ownerId (père, mère, fils, fille, frère, sœur, époux, épouse), ou null
    private function devinerLien($memberId, $ownerId) {
        if (!$ownerId) {
            return null;
        }
        $sexe = $this->pdo->prepare("SELECT sex FROM membres WHERE id = ?");
        $sexe->execute([$memberId]);
        $f = $sexe->fetchColumn() === 'F';

        $q = $this->pdo->prepare("SELECT 1 FROM relations WHERE type = 'parent' AND enfant_id = ? AND parent_id = ? LIMIT 1");
        $q->execute([$ownerId, $memberId]);
        if ($q->fetchColumn()) {
            return $f ? 'mère' : 'père';
        }
        $q->execute([$memberId, $ownerId]);
        if ($q->fetchColumn()) {
            return $f ? 'fille' : 'fils';
        }

        $q = $this->pdo->prepare("
            SELECT 1 FROM relations
            WHERE (type = 'sibling' AND ((enfant_id = :a AND parent_id = :b) OR (enfant_id = :b2 AND parent_id = :a2)))
               OR (type = 'parent' AND enfant_id = :a3 AND parent_id IN
                   (SELECT parent_id FROM (SELECT parent_id FROM relations WHERE type = 'parent' AND enfant_id = :b3) x))
            LIMIT 1");
        $q->execute([':a' => $memberId, ':b' => $ownerId, ':b2' => $ownerId, ':a2' => $memberId,
                     ':a3' => $memberId, ':b3' => $ownerId]);
        if ($q->fetchColumn()) {
            return $f ? 'sœur' : 'frère';
        }

        $q = $this->pdo->prepare("SELECT 1 FROM mariages WHERE (epoux_id = ? AND epouse_id = ?) OR (epoux_id = ? AND epouse_id = ?) LIMIT 1");
        $q->execute([$memberId, $ownerId, $ownerId, $memberId]);
        if ($q->fetchColumn()) {
            return $f ? 'épouse' : 'époux';
        }

        return null;
    }

    private function updateDocumentLink() {
        $data = json_decode(file_get_contents(CORPS_REQUETE), true) ?? [];
        $documentId = $data['document_id'] ?? 0;
        $memberId   = $data['member_id']   ?? 0;
        $role = $data['role'] ?? null;
        $lien = trim((string)($data['lien'] ?? ''));
        if (!$documentId || !$memberId) {
            return ['success' => false, 'message' => MESSAGE_LIEN_INCOMPLET];
        }
        if (!in_array($role, ['concerne', 'cite'], true)) {
            $role = null;
        }
        if ($role !== 'cite' || $lien === '') {
            $lien = null;
        }
        if ($lien !== null) {
            $lien = mb_substr($lien, 0, 60);
        }
        try {
            $stmt = $this->pdo->prepare("
                UPDATE document_members SET role = :role, lien = :lien
                WHERE document_id = :document_id AND member_id = :member_id
            ");
            $stmt->execute([':role' => $role, ':lien' => $lien,
                            ':document_id' => $documentId, ':member_id' => $memberId]);
            return ['success' => true];
        } catch (Exception $e) {
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }

    private function removeDocumentLink() {
        $data = json_decode(file_get_contents(CORPS_REQUETE), true) ?? [];
        $documentId = $data['document_id'] ?? 0;
        $memberId   = $data['member_id']   ?? 0;
        if (!$documentId || !$memberId) {
            return ['success' => false, 'message' => MESSAGE_LIEN_INCOMPLET];
        }
        try {
            $stmt = $this->pdo->prepare("
                DELETE FROM document_members
                WHERE document_id = :document_id AND member_id = :member_id
            ");
            $stmt->execute([':document_id' => $documentId, ':member_id' => $memberId]);
            return ['success' => true];
        } catch (Exception $e) {
            return ['success' => false, 'message' => $e->getMessage()];
        }
    }
}

// Initialize and run
$api = new FamilyTreeAPI();
$api->handleRequest();
