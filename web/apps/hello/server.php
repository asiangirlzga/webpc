<?php
// Example plug-in server part. It runs inside app.php for a logged-in user.
// Available: $me (username, display, admin, ...), plugin_dir($username, 'hello') for private storage.
$dir = plugin_dir($me['username'], 'hello');
$f = $dir . '/visits.txt';
$n = (int)@file_get_contents($f) + 1;
file_put_contents($f, (string)$n);
echo json_encode(['user' => $me['display'], 'time' => date('Y-m-d H:i:s'), 'visits' => $n]);
