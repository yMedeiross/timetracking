<?php
declare(strict_types=1);

/*
 * Roteador do servidor embutido do PHP, só para desenvolvimento:
 *
 *   php -S localhost:8080 scripts/dev-router.php
 *
 * Serve a pasta public/ e encaminha api/* para public/api/index.php, como o .htaccess faz em produção.
 *
 * Banco: se não existir public/api/config.php, aponte um config de teste (SQLite) pela variável
 * de ambiente TT_CONFIG, guardado fora do repositório:
 *
 *   TT_CONFIG=/caminho/config.php php -S localhost:8080 scripts/dev-router.php
 */

if (PHP_SAPI !== 'cli-server') {
    fwrite(STDERR, "Use: php -S localhost:8080 scripts/dev-router.php\n");
    exit(1);
}

$publico = realpath(__DIR__ . '/../public');
$caminho = rawurldecode((string) (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/'));

// API: tudo que começa com /api vai para o roteador (nenhum arquivo de lá é servido direto)
if ($caminho === '/api' || strncmp($caminho, '/api/', 5) === 0) {
    $_SERVER['SCRIPT_NAME'] = '/api/index.php';
    $_SERVER['SCRIPT_FILENAME'] = $publico . DIRECTORY_SEPARATOR . 'api' . DIRECTORY_SEPARATOR . 'index.php';
    require $publico . '/api/index.php';
    return true;
}

$negar = static function (int $status, string $texto): bool {
    http_response_code($status);
    header('Content-Type: text/plain; charset=utf-8');
    echo $texto;
    return true;
};

$alvo = realpath($publico . $caminho);
if ($alvo !== false && is_dir($alvo)) {
    $alvo = realpath($alvo . DIRECTORY_SEPARATOR . 'index.html');
}
if ($alvo === false || strncmp($alvo, $publico . DIRECTORY_SEPARATOR, strlen($publico) + 1) !== 0 || !is_file($alvo)) {
    return $negar(404, 'Não encontrado');
}
$nome = basename($alvo);
if ($nome[0] === '.' || preg_match('/\.(php|sqlite[^.]*)$/i', $nome)) {
    return $negar(403, 'Proibido');
}

// mesmos cabeçalhos de segurança do .htaccess (menos HSTS, que não se aplica a localhost)
if (preg_match_all('/^\s*Header always set (\S+) "([^"]*)"/m', (string) file_get_contents($publico . '/.htaccess'), $cab, PREG_SET_ORDER)) {
    foreach ($cab as $c) {
        if ($c[1] !== 'Strict-Transport-Security') {
            header($c[1] . ': ' . $c[2]);
        }
    }
}

$tipos = [
    'html' => 'text/html; charset=utf-8', 'css' => 'text/css; charset=utf-8', 'js' => 'text/javascript; charset=utf-8',
    'mjs' => 'text/javascript; charset=utf-8', 'json' => 'application/json; charset=utf-8', 'svg' => 'image/svg+xml',
    'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'webp' => 'image/webp', 'ico' => 'image/x-icon',
    'woff2' => 'font/woff2', 'woff' => 'font/woff', 'txt' => 'text/plain; charset=utf-8', 'webmanifest' => 'application/manifest+json',
];
$ext = strtolower(pathinfo($alvo, PATHINFO_EXTENSION));
header('Content-Type: ' . ($tipos[$ext] ?? 'application/octet-stream'));
header('Content-Length: ' . filesize($alvo));
header('Cache-Control: no-cache');
readfile($alvo);
return true;
