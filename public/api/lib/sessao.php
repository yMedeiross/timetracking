<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

const TT_SESSAO_NOME = 'TTSESSID';
const TT_SESSAO_DURACAO = 2592000;  // 30 dias no total, contados do login
const TT_SESSAO_PARADA = 604800;    // 7 dias sem uso
const TT_PRE_DURACAO = 600;         // 10 min entre a senha e o código

/**
 * O cookie só dispensa o "Secure" em desenvolvimento (localhost). Não depende de o PHP perceber o HTTPS:
 * atrás de proxy (Cloudflare) a conexão até aqui pode ser HTTP mesmo com a pessoa em HTTPS.
 */
function sessao_segura(): bool
{
    return !http_local();
}

/** "__Host-" faz o navegador recusar cookie plantado por outro site do mesmo domínio; exige Secure e path "/". */
function sessao_nome(string $base): string
{
    return (sessao_segura() && $base === '/' ? '__Host-' : '') . TT_SESSAO_NOME;
}

function sessao_parametros(string $base): array
{
    return [
        'lifetime' => TT_SESSAO_DURACAO,
        'path' => $base,          // cookie restrito à pasta do sistema
        'domain' => '',
        'secure' => sessao_segura(),
        'httponly' => true,
        'samesite' => 'Strict',
    ];
}

function sessao_tem_cookie(string $base): bool
{
    $v = $_COOKIE[sessao_nome($base)] ?? null;
    return is_string($v) && $v !== '';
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
    session_name(sessao_nome($base));
    session_set_cookie_params(sessao_parametros($base));
    session_cache_limiter(''); // os cabeçalhos de cache são os da API
    session_start();
}

/** Sessão completa (senha + código): ['uid', 'ver'], ou null. Não cria sessão para quem não tem cookie. */
function sessao_atual(array $cfg, string $base): ?array
{
    if (!sessao_tem_cookie($base)) {
        return null;
    }
    sessao_iniciar($cfg, $base);
    if (isset($_SESSION['pre'])) {
        return null; // passou só pela senha: não vale como sessão, mas o login em andamento continua
    }
    $uid = $_SESSION['uid'] ?? null;
    $ver = $_SESSION['ver'] ?? null;
    $visto = $_SESSION['visto'] ?? 0;
    $criada = $_SESSION['criada'] ?? 0;
    $agora = time();
    if (!is_int($uid) || !is_int($ver) || !is_int($visto) || !is_int($criada)
        || $agora - $visto > TT_SESSAO_PARADA || $agora - $criada > TT_SESSAO_DURACAO) {
        sessao_encerrar($cfg, $base);
        return null;
    }
    $_SESSION['visto'] = $agora;
    return ['uid' => $uid, 'ver' => $ver];
}

/** Senha conferida, falta o código. $novo = segredo (cifrado) em cadastro, ou null se o 2FA já está ativo. */
function sessao_abrir_pre(array $cfg, string $base, int $uid, int $ver, ?string $novo): void
{
    sessao_iniciar($cfg, $base);
    session_regenerate_id(true);
    $_SESSION = ['pre' => $uid, 'ver' => $ver, 'pre_em' => time(), 'novo' => $novo];
}

/** Login em andamento: ['uid', 'ver', 'novo'], ou null se não há ou se o prazo passou. */
function sessao_pre(array $cfg, string $base): ?array
{
    if (!sessao_tem_cookie($base)) {
        return null;
    }
    sessao_iniciar($cfg, $base);
    if (!is_int($_SESSION['pre'] ?? null) || !is_int($_SESSION['ver'] ?? null)) {
        return null;
    }
    if (time() - (int) ($_SESSION['pre_em'] ?? 0) > TT_PRE_DURACAO) {
        sessao_encerrar($cfg, $base);
        return null;
    }
    return ['uid' => $_SESSION['pre'], 'ver' => $_SESSION['ver'], 'novo' => $_SESSION['novo'] ?? null];
}

/** Sessão completa. O id muda de novo aqui: o de antes do segundo fator deixa de existir. */
function sessao_abrir(array $cfg, string $base, int $uid, int $ver): void
{
    sessao_iniciar($cfg, $base);
    session_regenerate_id(true);
    $_SESSION = ['uid' => $uid, 'ver' => $ver, 'visto' => time(), 'criada' => time()];
}

function sessao_encerrar(array $cfg, string $base): void
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        if (!sessao_tem_cookie($base)) {
            return;
        }
        sessao_iniciar($cfg, $base);
    }
    $_SESSION = [];
    session_destroy();
    $p = sessao_parametros($base);
    unset($p['lifetime']);
    setcookie(sessao_nome($base), '', ['expires' => 1] + $p);
}
