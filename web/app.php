<?php
// Gateway for plug-in apps: apps/<id>/server.php runs here, for logged-in users only.
require __DIR__ . '/lib.php';
ensure_data();
boot_session();
$me = current_user();
if (!$me) json_out(['error' => 'login'], 401);
if ($_SERVER['REQUEST_METHOD'] === 'POST') require_csrf();

$id = (string)($_GET['app'] ?? '');
if (!preg_match('/^[a-z0-9_\-]{1,40}$/', $id)) json_out(['error' => 'Bad app id.']);
$file = __DIR__ . '/apps/' . $id . '/server.php';
if (!is_file($file)) json_out(['error' => 'This app has no server part.']);

header('Content-Type: application/json; charset=utf-8');
// The plug-in sees: $me (the logged-in user array), $_GET, php://input, and helpers from lib.php
(function () use ($me, $file) { include $file; })();
