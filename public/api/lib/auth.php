<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

const TT_TENTATIVAS_MAX = 5;
const TT_TENTATIVAS_JANELA = 900; // 15 min

function auth_ip(): string
{
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    return preg_match('/^[0-9A-Fa-f:.]{2,45}$/', $ip) ? strtolower($ip) : 'desconhecido';
}

function auth_bloqueado(PDO $db, array $chaves): bool
{
    $desde = time() - TT_TENTATIVAS_JANELA;
    $st = $db->prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE chave = ? AND criado_em > ?');
    foreach ($chaves as $chave) {
        $n = (int) db_executar($st, [$chave, $desde])->fetch()['n'];
        $st->closeCursor();
        if ($n >= TT_TENTATIVAS_MAX) {
            return true;
        }
    }
    return false;
}

function auth_registrar_falha(PDO $db, array $chaves): void
{
    $agora = time();
    $st = $db->prepare('INSERT INTO login_attempts (chave, criado_em) VALUES (?, ?)');
    foreach ($chaves as $chave) {
        db_executar($st, [$chave, $agora]);
    }
    // limpeza do que já saiu da janela há mais de um dia
    db_consulta($db, 'DELETE FROM login_attempts WHERE criado_em < ?', [$agora - 86400]);
}

function auth_limpar_falhas(PDO $db, array $chaves): void
{
    $st = $db->prepare('DELETE FROM login_attempts WHERE chave = ?');
    foreach ($chaves as $chave) {
        db_executar($st, [$chave]);
    }
}

function auth_usuario_por_id(PDO $db, int $id): ?array
{
    $u = db_consulta($db, 'SELECT id, login FROM users WHERE id = ?', [$id])->fetch();
    return $u ? ['id' => (int) $u['id'], 'login' => (string) $u['login']] : null;
}

/** Usuário da sessão atual; 401 "sessao" se não houver. */
function auth_exigir(PDO $db, array $cfg, string $base): array
{
    $uid = sessao_usuario_id($cfg, $base);
    $u = $uid === null ? null : auth_usuario_por_id($db, $uid);
    if ($u === null) {
        if ($uid !== null) {
            sessao_encerrar($cfg, $base);
        }
        throw new ErroHttp(401, 'sessao', 'Sua sessão terminou. Entre de novo.');
    }
    return $u;
}

function auth_resposta_sessao(array $u, array $cfg): array
{
    return ['user' => ['id' => $u['id'], 'login' => $u['login']], 'instancia' => config_instancia($cfg)];
}

function auth_login(PDO $db, array $cfg, string $base, array $corpo): array
{
    $loginBruto = $corpo['login'] ?? null;
    $senha = $corpo['senha'] ?? null;
    if (!is_string($loginBruto) || !is_string($senha) || $loginBruto === '' || $senha === ''
        || strlen($loginBruto) > 200 || strlen($senha) > 1000) {
        throw new ErroHttp(400, 'invalido', 'Informe login e senha.');
    }
    $login = v_login($loginBruto);
    // a chave por login usa um resumo: nunca guarda texto arbitrário digitado no campo
    $chaves = ['ip:' . auth_ip(), 'login:' . hash('sha256', $login ?? strtolower(trim($loginBruto)))];

    if (auth_bloqueado($db, $chaves)) {
        throw new ErroHttp(429, 'tentativas', 'Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.');
    }

    $u = $login === null ? false
        : db_consulta($db, 'SELECT id, login, senha_hash FROM users WHERE login = ?', [$login])->fetch();
    // sem usuário, compara com um hash qualquer para o tempo de resposta não denunciar que o login não existe
    $hash = $u ? (string) $u['senha_hash'] : '$2y$10$Kqi.c/eECDX9fAqSeE1RPuptUzAkfMdDDvq/2RrK9F64LUrTdUSXe';
    $ok = password_verify($senha, $hash) && $u;

    if (!$ok) {
        auth_registrar_falha($db, $chaves);
        throw new ErroHttp(401, 'credenciais', 'Login ou senha incorretos.');
    }

    auth_limpar_falhas($db, [$chaves[1]]); // login certo zera só o contador daquele login
    if (password_needs_rehash($hash, PASSWORD_DEFAULT)) {
        db_consulta($db, 'UPDATE users SET senha_hash = ? WHERE id = ?', [password_hash($senha, PASSWORD_DEFAULT), (int) $u['id']]);
    }
    sessao_abrir($cfg, $base, (int) $u['id']);
    return auth_resposta_sessao(['id' => (int) $u['id'], 'login' => (string) $u['login']], $cfg);
}

/** Cria o primeiro usuário. Só funciona com o setup_token certo e a tabela users vazia. */
function auth_setup(PDO $db, array $cfg, array $corpo): array
{
    $negado = new ErroHttp(403, 'proibido', 'Configuração inicial não permitida.');
    $chaves = ['setup:' . auth_ip()];
    if (auth_bloqueado($db, $chaves)) {
        throw new ErroHttp(429, 'tentativas', 'Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.');
    }

    $esperado = config_token($cfg, 'setup_token');
    $token = $corpo['token'] ?? null;
    if ($esperado === null || !is_string($token) || !hash_equals($esperado, $token)) {
        auth_registrar_falha($db, $chaves);
        throw $negado;
    }

    $login = v_login($corpo['login'] ?? null);
    if ($login === null) {
        throw new ErroHttp(400, 'invalido', 'Login inválido: use de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado.');
    }
    $senha = $corpo['senha'] ?? null;
    if (!is_string($senha) || mb_strlen($senha, 'UTF-8') < 10 || strlen($senha) > 72) {
        // 72 bytes é o limite do bcrypt: acima disso o resto da senha seria ignorado em silêncio
        throw new ErroHttp(400, 'invalido', 'A senha precisa ter de 10 a 72 caracteres.');
    }

    return db_transacao($db, function () use ($db, $login, $senha, $negado) {
        $n = (int) db_consulta($db, 'SELECT COUNT(*) AS n FROM users')->fetch()['n'];
        if ($n > 0) {
            throw $negado;
        }
        db_consulta($db, 'INSERT INTO users (login, senha_hash, criado_em) VALUES (?, ?, ?)',
            [$login, password_hash($senha, PASSWORD_DEFAULT), time()]);
        $id = (int) $db->lastInsertId();
        db_consulta($db, 'INSERT INTO revs (user_id, rev) VALUES (?, 0)', [$id]);
        return ['ok' => true];
    });
}
