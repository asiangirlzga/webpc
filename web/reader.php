<?php
// Safe "reader" for the Browser app: fetches a web page on the server, strips scripts/forms/etc,
// and returns clean HTML. Includes protections against server-side request forgery (SSRF).
require __DIR__ . '/lib.php';

function host_allowed($host) {
    if (BROWSER_MODE !== 'allowlist') return true;
    foreach (BROWSER_ALLOWED_SITES as $d) {
        $d = strtolower($d);
        if ($host === $d || substr($host, -strlen($d) - 1) === '.' . $d) return true;
    }
    return false;
}

function public_ip($ip) {
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) return false;
    $n = ip2long($ip);
    if ($n === false) return false;
    if ($n >= ip2long('100.64.0.0') && $n <= ip2long('100.127.255.255')) return false;  // carrier-grade NAT
    return true;
}

function abs_url($base, $rel) {
    $rel = trim((string)$rel);
    if ($rel === '' || $rel[0] === '#') return null;
    if (preg_match('#^https?://#i', $rel)) return $rel;
    $b = parse_url($base);
    if (!$b || empty($b['host'])) return null;
    if (substr($rel, 0, 2) === '//') return $b['scheme'] . ':' . $rel;
    if (preg_match('#^[a-z][a-z0-9+.\-]*:#i', $rel)) return null;   // javascript:, mailto:, data: ...
    $root = $b['scheme'] . '://' . $b['host'] . (isset($b['port']) ? ':' . $b['port'] : '');
    if ($rel[0] === '/') return $root . $rel;
    $path = $b['path'] ?? '/';
    if ($rel[0] === '?') return $root . $path . $rel;
    $pp = preg_split('/([?#])/', $rel, 2, PREG_SPLIT_DELIM_CAPTURE);
    $relPath = $pp[0];
    $suffix = isset($pp[1]) ? $pp[1] . ($pp[2] ?? '') : '';
    $dir = preg_replace('#/[^/]*$#', '/', $path);
    $segs = [];
    foreach (explode('/', $dir . $relPath) as $s) {
        if ($s === '' || $s === '.') continue;
        if ($s === '..') { array_pop($segs); continue; }
        $segs[] = $s;
    }
    $trail = (substr($relPath, -1) === '/') ? '/' : '';
    return $root . '/' . implode('/', $segs) . $trail . $suffix;
}

/** Returns an error string, or null on success (filling $body, $final, $ctype). */
function safe_fetch($url, &$body, &$final, &$ctype) {
    $max = 1500000;
    if (!function_exists('curl_init')) return 'This server cannot fetch web pages (cURL is missing).';
    for ($hop = 0; $hop < 6; $hop++) {
        $p = parse_url($url);
        if (!$p || empty($p['host']) || empty($p['scheme']) || !in_array(strtolower($p['scheme']), ['http', 'https'], true)) return 'That web address does not look right.';
        if (isset($p['user']) || isset($p['pass'])) return 'Addresses with passwords are not allowed.';
        $scheme = strtolower($p['scheme']);
        $host = strtolower($p['host']);
        $port = $p['port'] ?? ($scheme === 'https' ? 443 : 80);
        if (!in_array($port, [80, 443], true)) return 'Only normal web ports are allowed.';
        if (strpos($host, ':') !== false || $host[0] === '[') return 'IPv6 addresses are not supported.';
        if (!host_allowed($host)) return 'This website is not on the allowed list.';
        if (filter_var($host, FILTER_VALIDATE_IP)) {
            $ips = [$host];
        } else {
            $ips = @gethostbynamel($host);
            if (!$ips) return 'Could not find that website.';
        }
        foreach ($ips as $x) { if (!public_ip($x)) return 'That address is not allowed.'; }

        $body = ''; $loc = ''; $ctype = '';
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RESOLVE => ["$host:$port:" . $ips[0]],     // pin DNS so it cannot change after our check
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; WebPC-Reader/1.0)',
            CURLOPT_ENCODING => '',
            CURLOPT_HTTPHEADER => ['Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'Accept-Language: en'],
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_HEADERFUNCTION => function ($c, $hd) use (&$loc, &$ctype) {
                if (stripos($hd, 'location:') === 0) $loc = trim(substr($hd, 9));
                elseif (stripos($hd, 'content-type:') === 0) $ctype = trim(substr($hd, 13));
                return strlen($hd);
            },
            CURLOPT_WRITEFUNCTION => function ($c, $d) use (&$body, $max) {
                $body .= $d;
                return strlen($body) > $max ? -1 : strlen($d);
            },
        ]);
        $ok = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($ok === false && strlen($body) <= $max) return 'Could not load that page. The website may be down or blocking us.';
        if ($code >= 300 && $code < 400 && $loc !== '') {
            $url = abs_url($url, $loc);
            if (!$url) return 'The page sent us somewhere we cannot go.';
            continue;
        }
        if ($code >= 400 && trim($body) === '') return "The website answered with error $code.";
        $final = $url;
        $body = substr($body, 0, $max);
        return null;
    }
    return 'Too many redirects.';
}

function sanitize_html($body, $baseUrl, &$title) {
    libxml_use_internal_errors(true);
    $dom = new DOMDocument();
    $dom->loadHTML('<?xml encoding="UTF-8">' . $body, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
    libxml_clear_errors();
    $title = '';
    $t = $dom->getElementsByTagName('title')->item(0);
    if ($t) $title = substr(trim(preg_replace('/\s+/', ' ', $t->textContent)), 0, 120);

    $xp = new DOMXPath($dom);
    $kill = ['script', 'style', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button',
             'select', 'textarea', 'link', 'meta', 'base', 'svg', 'canvas', 'audio', 'video', 'source', 'template', 'head'];
    foreach ($kill as $tag) {
        foreach ($xp->query('//' . $tag) as $n) { if ($n->parentNode) $n->parentNode->removeChild($n); }
    }
    foreach ($xp->query('//*') as $n) {
        $tag = strtolower($n->nodeName);
        $names = [];
        foreach ($n->attributes as $at) $names[] = $at->name;
        $lazy = '';
        if ($tag === 'img') {
            foreach (['data-src', 'data-original', 'data-lazy-src'] as $k) { if ($lazy === '' && $n->hasAttribute($k)) $lazy = $n->getAttribute($k); }
        }
        foreach ($names as $nm) {
            $keep = ($tag === 'a' && $nm === 'href') || ($tag === 'img' && $nm === 'src') || in_array($nm, ['alt', 'title', 'colspan', 'rowspan'], true);
            if (!$keep) $n->removeAttribute($nm);
        }
        if ($tag === 'img') {
            $src = $n->getAttribute('src');
            if ($src === '' && $lazy !== '') $src = $lazy;
            $abs = $src !== '' ? abs_url($baseUrl, $src) : null;
            if ($abs) $n->setAttribute('src', $abs); else $n->removeAttribute('src');
        }
        if ($tag === 'a' && $n->hasAttribute('href')) {
            $abs = abs_url($baseUrl, $n->getAttribute('href'));
            if ($abs) { $n->setAttribute('href', $abs); $n->setAttribute('rel', 'noreferrer noopener'); }
            else $n->removeAttribute('href');
        }
    }
    $out = '';
    $bodyNode = $dom->getElementsByTagName('body')->item(0);
    if ($bodyNode) { foreach ($bodyNode->childNodes as $c) $out .= $dom->saveHTML($c); }
    return substr($out, 0, 1200000);
}

if (!defined('WEBPC_NO_RUN')) {
    ensure_data();
    boot_session();
    $me = current_user();
    if (!$me) json_out(['error' => 'login'], 401);
    $csrf = $_SERVER['HTTP_X_CSRF'] ?? '';
    if (!hash_equals($_SESSION['csrf'], $csrf)) json_out(['error' => 'Please reload the page.'], 403);

    if (BROWSER_MODE === 'off') json_out(['error' => 'The browser is turned off by the administrator.']);
    if (!class_exists('DOMDocument')) json_out(['error' => 'This server cannot read web pages (DOM extension missing).']);

    // simple rate limit: 60 pages per 10 minutes per session
    $now = time();
    $hits = array_values(array_filter($_SESSION['rd'] ?? [], function ($t) use ($now) { return $now - $t < 600; }));
    if (count($hits) >= 60) json_out(['error' => 'Slow down a little - too many pages. Try again in a few minutes.']);
    $hits[] = $now;
    $_SESSION['rd'] = $hits;

    $url = trim((string)($_GET['url'] ?? ''));
    if (strlen($url) > 2000) json_out(['error' => 'That address is too long.']);
    $body = ''; $final = ''; $ctype = '';
    $err = safe_fetch($url, $body, $final, $ctype);
    if ($err) json_out(['error' => $err]);
    if ($ctype !== '' && !preg_match('#(text/html|application/xhtml)#i', $ctype)) {
        json_out(['error' => 'That is not a normal web page (' . substr($ctype, 0, 60) . '). Try "Open in new tab".']);
    }
    // convert to UTF-8 if needed
    $cs = '';
    if (preg_match('/charset=["\']?([A-Za-z0-9_\-]+)/i', $ctype, $m)) $cs = $m[1];
    elseif (preg_match('/<meta[^>]+charset=["\']?([A-Za-z0-9_\-]+)/i', substr($body, 0, 3000), $m)) $cs = $m[1];
    if ($cs !== '' && !preg_match('/^utf-?8$/i', $cs) && function_exists('mb_convert_encoding')) {
        $conv = @mb_convert_encoding($body, 'UTF-8', $cs);
        if ($conv !== false) $body = $conv;
    }
    $title = '';
    $html = sanitize_html($body, $final, $title);
    json_out(['ok' => true, 'title' => $title, 'url' => $final, 'html' => $html]);
}
