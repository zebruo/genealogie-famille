<?php
/**
 * Sert les histoires de la famille (admin/histoires-data.js) aux personnes connectées.
 * L'accès direct au fichier de données est bloqué par admin/.htaccess.
 */

ini_set('display_errors', 0);

require_once 'auth.php';

header('Content-Type: application/javascript; charset=utf-8');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');

// Non connecté : aucune histoire (la page affiche « Aucune histoire pour le moment »)
if (!isLoggedIn()) {
    http_response_code(401);
    exit('window.STORIES = [];');
}

session_write_close();

$fichier = __DIR__ . '/histoires-data.js';
if (!is_file($fichier)) {
    exit('window.STORIES = [];');
}
readfile($fichier);
