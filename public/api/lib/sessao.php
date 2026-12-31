<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

const TT_SESSAO_NOME = 'TTSESSID';
const TT_SESSAO_DURACAO = 2592000; // 30 dias

function sessao_parametros(string $base): array
{
    return [
        'lifetime' => TT_SESSAO_DURACAO,
        'path' => $base,          // cookie restrito à pasta do sistema
        'domain' => '',
        'secure' => http_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ];
}

function sessao_tem_cookie(): bool
{
    return isset($_COOKIE[TT_SESSAO_NOME]) && is_string($_COOKIE[TT_SESSAO_NOME]) && $_COOKIE[TT_SESSAO_NOME] !== '';
}

function sessao_iniciar(array $cfg, string $base): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $dir = $cfg['sessao_dir'] ?? '';
    if (is_string($dir) && $dir !== '') {
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        if (is_dir($dir) && is_writable($dir)) {
            session_save_path($dir);
        } else {
            error_log('[timetracking] sessao_dir não existe ou não permite escrita; usando o padrão do PHP.');
        }
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.gc_maxlifetime', (string) TT_SESSAO_DURACAO);
    session_name(TT_SESSAO_NOME);
    session_set_cookie_params(sessao_parametros($base));
    session_cache_limiter(''); // os cabeçalhos de cache são os da API
    session_start();
}

/** Id do usuário da sessão, ou null. Não cria sessão para quem não tem cookie. */
function sessao_usuario_id(array $cfg, string $base): ?int
{
    if (!sessao_tem_cookie()) {
        return null;
    }
    sessao_iniciar($cfg, $base);
    $uid = $_SESSION['uid'] ?? null;
    $visto = $_SESSION['visto'] ?? 0;
    if (!is_int($uid) || !is_int($visto) || time() - $visto > TT_SESSAO_DURACAO) {
        sessao_encerrar($cfg, $base);
        return null;
    }
    $_SESSION['visto'] = time();
    return $uid;
}

function sessao_abrir(array $cfg, string $base, int $uid): void
{
    sessao_iniciar($cfg, $base);
    session_regenerate_id(true);
    $_SESSION = ['uid' => $uid, 'visto' => time()];
}

function sessao_encerrar(array $cfg, string $base): void
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        if (!sessao_tem_cookie()) {
            return;
        }
        sessao_iniciar($cfg, $base);
    }
    $_SESSION = [];
    session_destroy();
    $p = sessao_parametros($base);
    unset($p['lifetime']);
    setcookie(TT_SESSAO_NOME, '', ['expires' => 1] + $p);
}
