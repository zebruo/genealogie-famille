<?php
require_once 'auth.php';
requireAdmin();

header('Content-Type: application/json');

// Configuration de la base de données (partagée avec le reste de l'application)
require_once 'config.php';
define('BACKUP_DIR', __DIR__ . '/backups/');

// Formats de sauvegarde acceptés => extension du fichier créé
const EXTENSIONS_PAR_FORMAT = ['sql' => 'sql', 'json' => 'json', 'csv' => 'csv', 'gedcom' => 'ged'];

// Les noms de tables entrent dans les requêtes : seuls ceux-ci sont acceptés
const TABLES_AUTORISEES = ['membres', 'mariages', 'relations', 'documents', 'document_members', 'liens_verification'];

const SQL_SANS_CLES_ETRANGERES = "SET FOREIGN_KEY_CHECKS=0";
const SQL_AVEC_CLES_ETRANGERES = "SET FOREIGN_KEY_CHECKS=1";
const GEDCOM_LIGNE_DATE = "2 DATE ";
const GEDCOM_ID_INDIVIDU = '/@(I\d+)@/';
const GEDCOM_ID_FAMILLE = '/@(V?F\d+)@/';
const GEDCOM_SOURCE = "1 SOUR Ma Généalogie";
const MESSAGE_FORMAT_INCONNU = 'Format non supporté';

// Erreur propre à la sauvegarde et à la restauration
class BackupException extends Exception {}

function tablesAutorisees(mixed $tables): bool {
    if (!is_array($tables)) {
        return false;
    }
    foreach ($tables as $table) {
        if (!in_array($table, TABLES_AUTORISEES, true)) {
            return false;
        }
    }
    return true;
}

// Créer le dossier backups s'il n'existe pas
if (!file_exists(BACKUP_DIR)) {
    mkdir(BACKUP_DIR, 0755, true);
}

// Connexion à la base de données (utilise getConnection() de config.php)

// Router
$action = $_GET['action'] ?? $_POST['action'] ?? '';

switch ($action) {
    case 'getStats':
        getStats();
        break;
    case 'getHistory':
        getBackupHistory();
        break;
    case 'createBackup':
        createBackup();
        break;
    case 'restore':
        restoreBackup();
        break;
    case 'download':
        downloadBackup();
        break;
    case 'delete':
        deleteBackup();
        break;
    default:
        echo json_encode(['success' => false, 'message' => 'Action non reconnue']);
}

// Récupérer les statistiques
function getStats() {
    $pdo = getConnection();
    
    $stats = [
        'membres' => 0,
        'mariages' => 0,
        'relations' => 0,
        'documents' => 0,
        'documentLinks' => 0
    ];

    try {
        $stats['membres'] = $pdo->query("SELECT COUNT(*) FROM membres")->fetchColumn();
        $stats['mariages'] = $pdo->query("SELECT COUNT(*) FROM mariages")->fetchColumn();
        $stats['relations'] = $pdo->query("SELECT COUNT(*) FROM relations")->fetchColumn();
        $stats['documents'] = $pdo->query("SELECT COUNT(*) FROM documents")->fetchColumn();
        $stmtLinks = $pdo->query(
            "SELECT COUNT(*) FROM document_members dm" .
            " INNER JOIN documents d ON d.id = dm.document_id" .
            " WHERE dm.member_id != d.person_id"
        );
        $stats['documentLinks'] = $stmtLinks->fetchColumn();

        echo json_encode(['success' => true, 'stats' => $stats]);
    } catch (PDOException $e) {
        echo json_encode(['success' => false, 'message' => $e->getMessage()]);
    }
}

// Récupérer l'historique des sauvegardes
function getBackupHistory() {
    $backups = [];
    
    if (is_dir(BACKUP_DIR)) {
        $files = glob(BACKUP_DIR . '*.{sql,json,zip,gedcom,ged}', GLOB_BRACE);
        
        foreach ($files as $file) {
            $backups[] = [
                'filename' => basename($file),
                'date' => date('d/m/Y H:i:s', filemtime($file)),
                'size' => formatBytes(filesize($file)),
                'format' => pathinfo($file, PATHINFO_EXTENSION)
            ];
        }
        
        // Trier par date décroissante
        usort($backups, function(array $a, array $b) {
            return filemtime(BACKUP_DIR . $b['filename']) - filemtime(BACKUP_DIR . $a['filename']);
        });
    }
    
    echo json_encode(['success' => true, 'backups' => $backups]);
}

// Créer une sauvegarde
function createBackup() {
    $tables = json_decode($_POST['tables'] ?? '[]', true);
    $format = $_POST['format'] ?? 'sql';

    if (!is_string($format) || !isset(EXTENSIONS_PAR_FORMAT[$format])) {
        echo json_encode(['success' => false, 'message' => MESSAGE_FORMAT_INCONNU]);
        return;
    }

    if ($format !== 'gedcom' && empty($tables)) {
        echo json_encode(['success' => false, 'message' => 'Aucune table sélectionnée']);
        return;
    }

    if ($format !== 'gedcom' && !tablesAutorisees($tables)) {
        echo json_encode(['success' => false, 'message' => 'Table non autorisée']);
        return;
    }

    // L'extension et les noms de tables utilisés ensuite viennent des listes du code, pas de la requête
    $tables = ($format !== 'gedcom') ? array_values(array_intersect(TABLES_AUTORISEES, $tables)) : [];
    $ext = EXTENSIONS_PAR_FORMAT[$format];
    $filename = 'backup_' . date('Y-m-d_H-i-s') . '.' . $ext;
    $filepath = BACKUP_DIR . $filename;
    
    try {
        switch ($format) {
            case 'sql':
                createSQLBackup($filepath, $tables);
                break;
            case 'json':
                createJSONBackup($filepath, $tables);
                break;
            case 'csv':
                createCSVBackup($filepath, $tables);
                break;
            case 'gedcom':
                createGEDCOMBackup($filepath);
                break;
            default:
                throw new BackupException(MESSAGE_FORMAT_INCONNU);
        }

        echo json_encode([
            'success' => true,
            'filename' => $filename,
            'downloadUrl' => 'api-backup.php?action=download&file=' . urlencode($filename)
        ]);
    } catch (Exception $e) {
        echo json_encode(['success' => false, 'message' => $e->getMessage()]);
    }
}

// Créer une sauvegarde SQL
function createSQLBackup(string $filepath, array $tables) {
    $pdo = getConnection();
    
    $sql = "-- Sauvegarde Base de Données Généalogie\n";
    $sql .= "-- Date: " . date('Y-m-d H:i:s') . "\n\n";
    $sql .= "SET SQL_MODE = \"NO_AUTO_VALUE_ON_ZERO\";\n";
    $sql .= "SET FOREIGN_KEY_CHECKS=0;\n";
    $sql .= "START TRANSACTION;\n";
    $sql .= "SET time_zone = \"+00:00\";\n\n";
    
    foreach ($tables as $table) {
        // Structure de la table
        $result = $pdo->query("SHOW CREATE TABLE `$table`");
        $row = $result->fetch(PDO::FETCH_ASSOC);
        
        $sql .= "\n\n-- Structure de la table `$table`\n";
        $sql .= "DROP TABLE IF EXISTS `$table`;\n";
        $sql .= $row['Create Table'] . ";\n\n";
        
        // Données de la table
        $result = $pdo->query("SELECT * FROM `$table`");
        $rows = $result->fetchAll(PDO::FETCH_ASSOC);
        
        if (!empty($rows)) {
            $sql .= "-- Données de la table `$table`\n";
            
            foreach ($rows as $row) {
                $values = array_map(function(mixed $value) use ($pdo) {
                    return $value === null ? 'NULL' : $pdo->quote($value);
                }, $row);
                
                $sql .= "INSERT INTO `$table` VALUES (" . implode(', ', $values) . ");\n";
            }
        }
    }
    
    $sql .= "\nCOMMIT;\n";
    $sql .= "SET FOREIGN_KEY_CHECKS=1;\n";

    file_put_contents($filepath, $sql);
}

// Créer une sauvegarde JSON
function createJSONBackup(string $filepath, array $tables) {
    $pdo = getConnection();
    $data = [];
    
    foreach ($tables as $table) {
        $result = $pdo->query("SELECT * FROM `$table`");
        $data[$table] = $result->fetchAll(PDO::FETCH_ASSOC);
    }
    
    file_put_contents($filepath, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
}

// Créer une sauvegarde CSV
function createCSVBackup(string $filepath, array $tables) {
    $pdo = getConnection();
    
    // Créer un fichier ZIP contenant tous les CSV
    $zip = new ZipArchive();
    $zipPath = str_replace('.csv', '.zip', $filepath);
    
    if ($zip->open($zipPath, ZipArchive::CREATE) !== true) {
        throw new BackupException("Impossible de créer le fichier ZIP");
    }
    
    foreach ($tables as $table) {
        $result = $pdo->query("SELECT * FROM `$table`");
        $rows = $result->fetchAll(PDO::FETCH_ASSOC);
        
        if (!empty($rows)) {
            $csv = '';
            
            // En-têtes
            $csv .= implode(';', array_keys($rows[0])) . "\n";
            
            // Données
            foreach ($rows as $row) {
                $csv .= implode(';', array_map(function(mixed $value) {
                    return '"' . str_replace('"', '""', $value ?? '') . '"';
                }, $row)) . "\n";
            }
            
            $zip->addFromString($table . '.csv', $csv);
        }
    }
    
    $zip->close();
    
    // Renommer le fichier
    rename($zipPath, $filepath);
}

// Créer une sauvegarde GEDCOM
function createGEDCOMBackup(string $filepath) {
    $pdo = getConnection();

    $gedcom = "0 HEAD\n";
    $gedcom .= GEDCOM_SOURCE . "\n";
    $gedcom .= "2 VERS 1.0\n";
    $gedcom .= "1 GEDC\n";
    $gedcom .= "2 VERS 5.5.1\n";
    $gedcom .= "1 CHAR UTF-8\n";

    $membres = $pdo->query("SELECT * FROM membres ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);
    $mariages = $pdo->query("SELECT * FROM mariages ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);

    // Inclure parent_id pour gérer les relations sans mariage_id
    $relations = $pdo->query("
        SELECT enfant_id, parent_id, mariage_id
        FROM relations
        WHERE type = 'parent'
        ORDER BY enfant_id
    ")->fetchAll(PDO::FETCH_ASSOC);

    // Index sexe par membre (pour les familles virtuelles)
    $membreSex = [];
    foreach ($membres as $m) {
        $membreSex[$m['id']] = $m['sex'];
    }

    // Index mariage par paire de parents (bidirectionnel)
    $mariageParPaire = [];
    foreach ($mariages as $m) {
        if ($m['epoux_id'] && $m['epouse_id']) {
            $mariageParPaire[$m['epoux_id']][$m['epouse_id']] = $m['id'];
            $mariageParPaire[$m['epouse_id']][$m['epoux_id']] = $m['id'];
        }
    }

    // Index: mariage_id => [enfant_ids]
    $mariageEnfants = [];
    foreach ($mariages as $m) {
        $mariageEnfants[$m['id']] = [];
    }

    // Grouper parents et mariage_id par enfant
    $enfantData = [];
    foreach ($relations as $rel) {
        $eid = $rel['enfant_id'];
        if (!isset($enfantData[$eid])) {
            $enfantData[$eid] = ['mariage_id' => null, 'parents' => []];
        }
        if ($rel['mariage_id'] && !$enfantData[$eid]['mariage_id']) {
            $enfantData[$eid]['mariage_id'] = $rel['mariage_id'];
        }
        if ($rel['parent_id'] && !in_array($rel['parent_id'], $enfantData[$eid]['parents'])) {
            $enfantData[$eid]['parents'][] = $rel['parent_id'];
        }
    }

    // Familles virtuelles (enfants sans mariage enregistré)
    $virtualFamilies = [];
    $virtualCounter = 0;

    foreach ($enfantData as $enfantId => $data) {
        $famId = null;

        if ($data['mariage_id'] && isset($mariageEnfants[$data['mariage_id']])) {
            // Lien direct via mariage_id
            $famId = $data['mariage_id'];
        } else {
            // Chercher un mariage entre les parents connus
            $parents = $data['parents'];
            for ($i = 0; $i < count($parents); $i++) {
                for ($j = $i + 1; $j < count($parents); $j++) {
                    if (isset($mariageParPaire[$parents[$i]][$parents[$j]])) {
                        $famId = $mariageParPaire[$parents[$i]][$parents[$j]];
                        break 2;
                    }
                }
            }
            // Un seul parent et aucune paire : prendre son premier mariage
            if (!$famId && count($parents) === 1) {
                $p = $parents[0];
                foreach ($mariages as $m) {
                    if ($m['epoux_id'] == $p || $m['epouse_id'] == $p) {
                        $famId = $m['id'];
                        break;
                    }
                }
            }
        }

        if ($famId) {
            if (!in_array($enfantId, $mariageEnfants[$famId])) {
                $mariageEnfants[$famId][] = $enfantId;
            }
        } else {
            // Aucun mariage trouvé → famille virtuelle regroupée par ensemble de parents
            $key = implode('_', $data['parents']);
            if (!isset($virtualFamilies[$key])) {
                $virtualCounter++;
                $virtualFamilies[$key] = [
                    'gedId' => 'VF' . $virtualCounter,
                    'parents' => $data['parents'],
                    'children' => []
                ];
            }
            $virtualFamilies[$key]['children'][] = $enfantId;
        }
    }

    // Index FAMS et FAMC (mariages réels)
    $personFams = [];
    $personFamc = [];

    foreach ($mariages as $mariage) {
        $famId = 'F' . $mariage['id'];
        if ($mariage['epoux_id']) {
            $personFams[$mariage['epoux_id']][] = $famId;
        }
        if ($mariage['epouse_id']) {
            $personFams[$mariage['epouse_id']][] = $famId;
        }
        foreach ($mariageEnfants[$mariage['id']] as $enfantId) {
            $personFamc[$enfantId] = $famId;
        }
    }

    // Index FAMS et FAMC (familles virtuelles)
    foreach ($virtualFamilies as $vfam) {
        foreach ($vfam['parents'] as $parentId) {
            $personFams[$parentId][] = $vfam['gedId'];
        }
        foreach ($vfam['children'] as $enfantId) {
            $personFamc[$enfantId] = $vfam['gedId'];
        }
    }

    // INDIVIDUS
    foreach ($membres as $membre) {
        $id = $membre['id'];
        $gedcom .= "0 @I{$id}@ INDI\n";

        if ($membre['prenom'] || $membre['nom']) {
            $prenom = $membre['prenom'] ?: '';
            $nom = $membre['nom'] ?: '';
            $gedcom .= "1 NAME {$prenom} /{$nom}/\n";
            if ($nom) {
                $gedcom .= "2 SURN {$nom}\n";
            }
            if ($prenom) {
                $gedcom .= "2 GIVN {$prenom}\n";
            }
        }

        if ($membre['sex'] && $membre['sex'] !== 'U') {
            $gedcom .= "1 SEX {$membre['sex']}\n";
        }

        if ($membre['date_naissance'] || $membre['lieu_naissance']) {
            $gedcom .= "1 BIRT\n";
            if ($membre['lieu_naissance']) {
                $gedcom .= "2 PLAC {$membre['lieu_naissance']}\n";
            }
            if ($membre['date_naissance']) {
                $gedcom .= GEDCOM_LIGNE_DATE . formatGedcomDate($membre['date_naissance']) . "\n";
            }
        }

        if ($membre['date_deces'] || $membre['lieu_deces']) {
            $gedcom .= "1 DEAT\n";
            if ($membre['lieu_deces']) {
                $gedcom .= "2 PLAC {$membre['lieu_deces']}\n";
            }
            if ($membre['date_deces']) {
                $gedcom .= GEDCOM_LIGNE_DATE . formatGedcomDate($membre['date_deces']) . "\n";
            }
        }

        if ($membre['occupation']) {
            $gedcom .= "1 OCCU {$membre['occupation']}\n";
        }

        if ($membre['notes']) {
            $notes = str_replace(["\r\n", "\n", "\r"], " ", trim($membre['notes']));
            $gedcom .= "1 NOTE {$notes}\n";
        }

        if (isset($personFams[$id])) {
            foreach (array_unique($personFams[$id]) as $famId) {
                $gedcom .= "1 FAMS @{$famId}@\n";
            }
        }

        if (isset($personFamc[$id])) {
            $gedcom .= "1 FAMC @{$personFamc[$id]}@\n";
        }
    }

    // FAMILLES RÉELLES
    foreach ($mariages as $mariage) {
        $famId = 'F' . $mariage['id'];
        $gedcom .= "0 @{$famId}@ FAM\n";

        if ($mariage['epoux_id']) {
            $gedcom .= "1 HUSB @I{$mariage['epoux_id']}@\n";
        }
        if ($mariage['epouse_id']) {
            $gedcom .= "1 WIFE @I{$mariage['epouse_id']}@\n";
        }

        if ($mariage['date_mariage'] || $mariage['lieu_mariage']) {
            $gedcom .= "1 MARR\n";
            if ($mariage['lieu_mariage']) {
                $gedcom .= "2 PLAC {$mariage['lieu_mariage']}\n";
            }
            if ($mariage['date_mariage']) {
                $gedcom .= GEDCOM_LIGNE_DATE . formatGedcomDate($mariage['date_mariage']) . "\n";
            }
        }

        if ($mariage['date_fin'] && $mariage['type_fin'] === 'divorce') {
            $gedcom .= "1 DIV\n";
            $gedcom .= GEDCOM_LIGNE_DATE . formatGedcomDate($mariage['date_fin']) . "\n";
        }

        if ($mariage['notes']) {
            $notes = str_replace(["\r\n", "\n", "\r"], " ", trim($mariage['notes']));
            $gedcom .= "1 NOTE {$notes}\n";
        }

        foreach ($mariageEnfants[$mariage['id']] as $enfantId) {
            $gedcom .= "1 CHIL @I{$enfantId}@\n";
        }
    }

    // FAMILLES VIRTUELLES (parents sans mariage enregistré)
    foreach ($virtualFamilies as $vfam) {
        $gedcom .= "0 @{$vfam['gedId']}@ FAM\n";
        foreach ($vfam['parents'] as $parentId) {
            $tag = (($membreSex[$parentId] ?? '') === 'F') ? 'WIFE' : 'HUSB';
            $gedcom .= "1 {$tag} @I{$parentId}@\n";
        }
        foreach ($vfam['children'] as $enfantId) {
            $gedcom .= "1 CHIL @I{$enfantId}@\n";
        }
    }

    $gedcom .= "0 TRLR\n";
    file_put_contents($filepath, $gedcom);
}

function formatGedcomDate(?string $date) {
    if (empty($date)) {
        return '';
    }
    
    // Convertir la date MySQL (YYYY-MM-DD) en format GEDCOM (DD MMM YYYY)
    $months = [
        '01' => 'JAN', '02' => 'FEB', '03' => 'MAR', '04' => 'APR',
        '05' => 'MAY', '06' => 'JUN', '07' => 'JUL', '08' => 'AUG',
        '09' => 'SEP', '10' => 'OCT', '11' => 'NOV', '12' => 'DEC'
    ];
    
    $parts = explode('-', $date);
    
    if (count($parts) === 3) {
        $year = $parts[0];
        $month = $months[$parts[1]] ?? '';
        $day = ltrim($parts[2], '0');
        
        return trim("{$day} {$month} {$year}");
    }
    
    return $date;
}

// Restaurer une sauvegarde
function restoreBackup() {
    if (!isset($_FILES['file'])) {
        echo json_encode(['success' => false, 'message' => 'Aucun fichier fourni']);
        return;
    }
    
    $file = $_FILES['file'];
    $ext = pathinfo($file['name'], PATHINFO_EXTENSION);
    
    try {
        $content = file_get_contents($file['tmp_name']);
        
        switch ($ext) {
            case 'sql':
                restoreSQLBackup($content);
                break;
            case 'json':
                restoreJSONBackup($content);
                break;
            case 'gedcom':
            case 'ged':
                restoreGEDCOMBackup($content);
                break;
            default:
                throw new BackupException(MESSAGE_FORMAT_INCONNU);
        }

        echo json_encode(['success' => true]);
    } catch (Exception $e) {
        echo json_encode(['success' => false, 'message' => $e->getMessage()]);
    }
}

// Restaurer depuis SQL
function restoreSQLBackup(string $content) {
    $pdo = getConnection();

    $pdo->exec(SQL_SANS_CLES_ETRANGERES);
    $pdo->exec($content);
    $pdo->exec(SQL_AVEC_CLES_ETRANGERES);
}

// La base contient des dates « 0000-00-00 » que le mode strict de MySQL 8 refuse à l'insertion.
// Seuls ces deux contrôles sont levés, pour la connexion en cours.
function accepterDatesAZero(PDO $pdo) {
    $mode = explode(',', (string)$pdo->query("SELECT @@SESSION.sql_mode")->fetchColumn());
    $mode = array_diff($mode, ['NO_ZERO_DATE', 'NO_ZERO_IN_DATE']);
    $mode[] = 'NO_AUTO_VALUE_ON_ZERO';
    $pdo->exec("SET SESSION sql_mode = " . $pdo->quote(implode(',', array_filter($mode))));
}

// Restaurer depuis JSON
function restoreJSONBackup(string $content) {
    $pdo = getConnection();
    $data = json_decode($content, true);
    
    if (!$data) {
        throw new BackupException("JSON invalide");
    }

    // Tout vérifier avant de vider la moindre table : les noms viennent du fichier importé
    if (!is_array($data) || !tablesAutorisees(array_keys($data))) {
        throw new BackupException("Le fichier contient une table non autorisée");
    }
    foreach ($data as $rows) {
        foreach ((array)$rows as $row) {
            foreach (array_keys((array)$row) as $colonne) {
                if (!preg_match('/^\w+$/D', (string)$colonne)) {
                    throw new BackupException("Le fichier contient un nom de colonne non valide");
                }
            }
        }
    }

    accepterDatesAZero($pdo);
    $pdo->beginTransaction();

    try {
        $pdo->exec(SQL_SANS_CLES_ETRANGERES);
        foreach ($data as $table => $rows) {
            // Vider la table
            $pdo->exec("DELETE FROM `$table`");
            
            // Insérer les données
            if (!empty($rows)) {
                foreach ($rows as $row) {
                    $columns = array_keys($row);
                    $placeholders = array_fill(0, count($columns), '?');
                    
                    $sql = "INSERT INTO `$table` (`" . implode('`, `', $columns) . "`) VALUES (" . implode(', ', $placeholders) . ")";
                    $stmt = $pdo->prepare($sql);
                    $stmt->execute(array_values($row));
                }
            }
        }

        $pdo->exec(SQL_AVEC_CLES_ETRANGERES);
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->exec(SQL_AVEC_CLES_ETRANGERES);
        $pdo->rollBack();
        throw $e;
    }
}

// Restaurer depuis GEDCOM
function restoreGEDCOMBackup(string $content) {
    // Tout lire et vérifier avant de vider la moindre table
    if (!preg_match('/^0 TRLR\s*$/m', $content)) {
        throw new BackupException("Fichier GEDCOM incomplet (ligne de fin « 0 TRLR » absente) : rien n'a été modifié");
    }
    [$individus, $familles] = lireGEDCOM($content);
    if (empty($individus)) {
        throw new BackupException("Aucune personne trouvée dans le fichier GEDCOM : rien n'a été modifié");
    }
    // Nos propres exports gardent leurs numéros : documents et liens vérifiés restent rattachés
    $garderNumeros = str_contains($content, GEDCOM_SOURCE);

    $pdo = getConnection();
    $pdo->beginTransaction();

    try {
        $pdo->exec(SQL_SANS_CLES_ETRANGERES);
        // Vider les tables
        $pdo->exec("DELETE FROM relations");
        $pdo->exec("DELETE FROM mariages");
        $pdo->exec("DELETE FROM membres");

        $idMembres = importerIndividus($pdo, $individus, $garderNumeros);
        importerFamilles($pdo, $familles, $idMembres, $garderNumeros);

        $pdo->exec(SQL_AVEC_CLES_ETRANGERES);
        $pdo->commit();
    } catch (Exception $e) {
        $pdo->exec(SQL_AVEC_CLES_ETRANGERES);
        $pdo->rollBack();
        throw $e;
    }
}

// Découper un fichier GEDCOM en personnes et en familles
function lireGEDCOM(string $content): array {
    $enregistrements = [];
    $courant = null;

    foreach (explode("\n", $content) as $line) {
        $parts = explode(' ', trim($line), 3);
        $level = (int)$parts[0];
        $tag = $parts[1] ?? '';
        $value = $parts[2] ?? '';

        if ($tag === '') {
            continue;
        }
        if ($level === 0) {
            // Chaque ligne de niveau 0 termine l'enregistrement précédent
            $enregistrements[] = $courant;
            $courant = nouvelEnregistrement($tag);
        } elseif ($courant) {
            lireLigneGEDCOM($courant, $level, $tag, $value);
        }
    }
    $enregistrements[] = $courant;
    $enregistrements = array_filter($enregistrements);

    return [
        array_filter($enregistrements, fn(array $e) => $e['type'] === 'INDI'),
        array_filter($enregistrements, fn(array $e) => $e['type'] === 'FAM'),
    ];
}

// Enregistrement vide pour une personne ou une famille, null pour le reste (en-tête, fin…)
function nouvelEnregistrement(string $tag): ?array {
    $enregistrement = null;
    if (preg_match(GEDCOM_ID_INDIVIDU, $tag, $matches)) {
        $enregistrement = ['type' => 'INDI', 'id' => $matches[1], 'data' => []];
    } elseif (preg_match(GEDCOM_ID_FAMILLE, $tag, $matches)) {
        $enregistrement = ['type' => 'FAM', 'id' => $matches[1], 'data' => []];
    }
    return $enregistrement;
}

function lireLigneGEDCOM(array &$record, int $level, string $tag, string $value) {
    if ($level === 2) {
        parseSubLine($record, $tag, $value);
    } elseif ($level === 1 && $record['type'] === 'INDI') {
        parseIndividualLine($record, $tag, $value);
    } elseif ($level === 1) {
        parseFamilyLine($record, $tag, $value);
    }
}

// Insérer les personnes ; renvoie la correspondance « I12 » => numéro en base
function importerIndividus(PDO $pdo, array $individus, bool $garderNumeros): array {
    $stmt = $pdo->prepare("
        INSERT INTO membres (id, prenom, nom, sex, date_naissance, lieu_naissance,
                             date_deces, lieu_deces, occupation, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ");
    $idMembres = [];
    foreach ($individus as $indi) {
        $data = $indi['data'];
        $numero = $garderNumeros ? (int)substr($indi['id'], 1) : null;
        $stmt->execute([
            $numero,
            $data['GIVN'] ?? null,
            $data['SURN'] ?? null,
            $data['SEX'] ?? 'U',
            $data['BIRT_DATE'] ?? null,
            $data['BIRT_PLAC'] ?? null,
            $data['DEAT_DATE'] ?? null,
            $data['DEAT_PLAC'] ?? null,
            $data['OCCU'] ?? null,
            $data['NOTE'] ?? null
        ]);
        $idMembres[$indi['id']] = $numero ?? $pdo->lastInsertId();
    }
    return $idMembres;
}

// Insérer les mariages et les relations parent-enfant
function importerFamilles(PDO $pdo, array $familles, array $idMembres, bool $garderNumeros) {
    $relation = $pdo->prepare("
        INSERT INTO relations (enfant_id, parent_id, mariage_id, type)
        VALUES (?, ?, ?, 'parent')
    ");
    foreach ($familles as $famille) {
        $data = $famille['data'];
        $epoux = $idMembres[$data['HUSB'] ?? ''] ?? null;
        $epouse = $idMembres[$data['WIFE'] ?? ''] ?? null;
        // « VF » : parents sans mariage enregistré. Un mariage exige les deux conjoints.
        $mariageId = null;
        if (!str_starts_with($famille['id'], 'VF') && $epoux && $epouse) {
            $mariageId = importerMariage($pdo, $famille, $epoux, $epouse, $garderNumeros);
        }
        foreach ($data['CHIL'] ?? [] as $enfant) {
            foreach (array_filter([$epoux, $epouse]) as $parent) {
                if (isset($idMembres[$enfant])) {
                    $relation->execute([$idMembres[$enfant], $parent, $mariageId]);
                }
            }
        }
    }
}

function importerMariage(PDO $pdo, array $famille, int|string $epoux, int|string $epouse, bool $garderNumeros): int|string {
    $data = $famille['data'];
    $typeFin = '';
    if (isset($data['DIV_DATE'])) {
        $typeFin = 'divorce';
    } elseif (isset($data['ANUL_DATE'])) {
        $typeFin = 'annulation';
    }
    $numero = $garderNumeros ? (int)substr($famille['id'], 1) : null;
    $stmt = $pdo->prepare("
        INSERT INTO mariages (id, epoux_id, epouse_id, date_mariage, lieu_mariage,
                              date_fin, type_fin, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ");
    $stmt->execute([
        $numero,
        $epoux,
        $epouse,
        $data['MARR_DATE'] ?? null,
        $data['MARR_PLAC'] ?? null,
        $data['DIV_DATE'] ?? $data['ANUL_DATE'] ?? null,
        $typeFin,
        $data['NOTE'] ?? null
    ]);
    return $numero ?? $pdo->lastInsertId();
}

// Parser une ligne d'individu GEDCOM
function parseIndividualLine(array &$record, string $tag, string $value) {
    switch ($tag) {
        case 'NAME':
            // Extraire prénom et nom de "Prénom /Nom/"
            if (preg_match('/(.+?)\/(.+?)\//', $value, $matches)) {
                $record['data']['GIVN'] = trim($matches[1]);
                $record['data']['SURN'] = trim($matches[2]);
            }
            break;
        case 'SEX':
            $record['data']['SEX'] = $value;
            break;
        case 'BIRT':
            $record['currentEvent'] = 'BIRT';
            break;
        case 'DEAT':
            $record['currentEvent'] = 'DEAT';
            break;
        case 'OCCU':
            $record['data']['OCCU'] = $value;
            break;
        case 'NOTE':
            $record['data']['NOTE'] = $value;
            break;
        default:
            // Balise non reprise à l'import
            break;
    }
}

// Parser une ligne de famille GEDCOM
function parseFamilyLine(array &$record, string $tag, string $value) {
    switch ($tag) {
        case 'HUSB':
            if (preg_match(GEDCOM_ID_INDIVIDU, $value, $matches)) {
                $record['data']['HUSB'] = $matches[1];
            }
            break;
        case 'WIFE':
            if (preg_match(GEDCOM_ID_INDIVIDU, $value, $matches)) {
                $record['data']['WIFE'] = $matches[1];
            }
            break;
        case 'CHIL':
            if (preg_match(GEDCOM_ID_INDIVIDU, $value, $matches)) {
                if (!isset($record['data']['CHIL'])) {
                    $record['data']['CHIL'] = [];
                }
                $record['data']['CHIL'][] = $matches[1];
            }
            break;
        case 'MARR':
            $record['currentEvent'] = 'MARR';
            break;
        case 'DIV':
            $record['currentEvent'] = 'DIV';
            break;
        case 'ANUL':
            $record['currentEvent'] = 'ANUL';
            break;
        case 'NOTE':
            $record['data']['NOTE'] = $value;
            break;
        default:
            // Balise non reprise à l'import
            break;
    }
}

// Parser une sous-ligne GEDCOM
function parseSubLine(array &$record, string $tag, string $value) {
    $event = $record['currentEvent'] ?? '';
    
    switch ($tag) {
        case 'GIVN':
            $record['data']['GIVN'] = $value;
            break;
        case 'SURN':
            $record['data']['SURN'] = $value;
            break;
        case 'DATE':
            if ($event) {
                $record['data'][$event . '_DATE'] = parseGedcomDateToMySQL($value);
            }
            break;
        case 'PLAC':
            if ($event) {
                $record['data'][$event . '_PLAC'] = $value;
            }
            break;
        case 'CONT':
            if (isset($record['data']['NOTE'])) {
                $record['data']['NOTE'] .= "\n" . $value;
            }
            break;
        default:
            // Balise non reprise à l'import
            break;
    }
}

// Convertir une date GEDCOM en format MySQL
function parseGedcomDateToMySQL(string $gedcomDate) {
    // « 0000 » : date inconnue (0000-00-00 à l'export). L'an 0 rendrait la personne publique.
    if (empty($gedcomDate) || trim($gedcomDate) === '0000') {
        return null;
    }
    
    $months = [
        'JAN' => '01', 'FEB' => '02', 'MAR' => '03', 'APR' => '04',
        'MAY' => '05', 'JUN' => '06', 'JUL' => '07', 'AUG' => '08',
        'SEP' => '09', 'OCT' => '10', 'NOV' => '11', 'DEC' => '12'
    ];
    
    // Format: "DD MMM YYYY" ou "MMM YYYY" ou "YYYY"
    $parts = explode(' ', trim($gedcomDate));
    
    if (count($parts) === 3) {
        // DD MMM YYYY
        $day = str_pad($parts[0], 2, '0', STR_PAD_LEFT);
        $month = $months[$parts[1]] ?? '01';
        $year = $parts[2];
        return "{$year}-{$month}-{$day}";
    } elseif (count($parts) === 2) {
        // MMM YYYY
        $month = $months[$parts[0]] ?? '01';
        $year = $parts[1];
        return "{$year}-{$month}-01";
    } elseif (count($parts) === 1) {
        // YYYY
        return "{$parts[0]}-01-01";
    }
    
    return null;
}

// Télécharger une sauvegarde
function downloadBackup() {
    $filename = $_GET['file'] ?? '';
    $filepath = BACKUP_DIR . basename($filename);
    
    if (!file_exists($filepath)) {
        header('HTTP/1.0 404 Not Found');
        echo json_encode(['success' => false, 'message' => 'Fichier non trouvé']);
        return;
    }
    
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . basename($filename) . '"');
    header('Content-Length: ' . filesize($filepath));
    readfile($filepath);
    exit;
}

// Supprimer une sauvegarde
function deleteBackup() {
    $filename = $_GET['file'] ?? '';
    $filepath = BACKUP_DIR . basename($filename);
    
    if (file_exists($filepath) && unlink($filepath)) {
        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'message' => 'Impossible de supprimer le fichier']);
    }
}

// Formater la taille des fichiers
function formatBytes(int $bytes, int $precision = 2) {
    $units = ['o', 'Ko', 'Mo', 'Go'];
    $bytes = max($bytes, 0);
    $pow = floor(($bytes ? log($bytes) : 0) / log(1024));
    $pow = min($pow, count($units) - 1);
    $bytes /= pow(1024, $pow);
    return round($bytes, $precision) . ' ' . $units[$pow];
}
