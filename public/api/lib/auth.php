<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

const TT_TENTATIVAS_MAX = 5;
const TT_TENTATIVAS_JANELA = 900; // 15 min
const TT_SENHA_CUSTO = 12;
const TT_SENHA_FALSA = '$2y$12$ly9GkjB8t6jBR1JJ59N8zOiVnvRGpcRVU3DqdsEfwYv6upW8HHVBy'; // hash de um valor aleatório descartado, no mesmo custo

function auth_bloqueado(PDO $db, array $chaves, int $limite): bool
{
    $desde = time() - TT_TENTATIVAS_JANELA;
    $st = $db->prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE chave = ? AND criado_em > ?');
    foreach ($chaves as $chave) {
        $n = (int) db_executar($st, [$chave, $desde])->fetch()['n'];
        $st->closeCursor();
        if ($n >= $limite) {
            return true;
        }
    }
    return false;
}

/**
 * Conta a tentativa ANTES de conferir a senha ou o código, e confere o limite de novo depois de contar:
 * pedidos disparados em paralelo não passam do limite. Quem acerta apaga a contagem com auth_acertou().
 * Pedido recusado por limite não conta, então o bloqueio não se renova sozinho.
 */
function auth_tentar(PDO $db, array $chaves): array
{
    $muitas = new ErroHttp(429, 'tentativas', 'Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.');
    if (auth_bloqueado($db, $chaves, TT_TENTATIVAS_MAX)) {
        throw $muitas;
    }
    $agora = time();
    // limpeza do que já saiu da janela há mais de um dia
    db_consulta($db, 'DELETE FROM login_attempts WHERE criado_em < ?', [$agora - 86400]);
    $ids = [];
    $st = $db->prepare('INSERT INTO login_attempts (chave, criado_em) VALUES (?, ?)');
    foreach ($chaves as $chave) {
        db_executar($st, [$chave, $agora]);
        $ids[] = (int) $db->lastInsertId();
    }
    if (auth_bloqueado($db, $chaves, TT_TENTATIVAS_MAX + 1)) {
        throw $muitas;
    }
    return $ids;
}

/** Desfaz a contagem desta tentativa e, se for o caso, zera a de uma chave inteira. */
function auth_acertou(PDO $db, array $ids, ?string $zerar = null): void
{
    foreach ($ids as $id) {
        db_consulta($db, 'DELETE FROM login_attempts WHERE id = ?', [$id]);
    }
    if ($zerar !== null) {
        db_consulta($db, 'DELETE FROM login_attempts WHERE chave = ?', [$zerar]);
    }
}

function auth_hash_senha(string $senha): string
{
    return password_hash($senha, PASSWORD_BCRYPT, ['cost' => TT_SENHA_CUSTO]);
}

/** Usuário da sessão atual; 401 "sessao" se não houver. */
function auth_exigir(PDO $db, array $cfg, string $base): array
{
    $s = sessao_atual($cfg, $base);
    $u = $s === null ? false : db_consulta($db, 'SELECT id, login, sessao_ver FROM users WHERE id = ?', [$s['uid']])->fetch();
    // sessao_ver sobe quando o autenticador é trocado: sessões de antes deixam de valer
    if (!$u || (int) $u['sessao_ver'] !== $s['ver']) {
        if ($s !== null) {
            sessao_encerrar($cfg, $base);
        }
        throw new ErroHttp(401, 'sessao', 'Sua sessão terminou. Entre de novo.');
    }
    return ['id' => (int) $u['id'], 'login' => (string) $u['login']];
}

function auth_resposta_sessao(array $u, array $cfg): array
{
    return ['user' => ['id' => $u['id'], 'login' => $u['login']], 'instancia' => config_instancia($cfg)];
}

/** Primeira etapa: confere a senha. Nunca devolve sessão pronta, só diz qual é a etapa seguinte. */
function auth_login(PDO $db, array $cfg, string $base, array $corpo): array
{
    cifra_chave($cfg, 'totp'); // servidor sem a chave do 2FA não aceita login nenhum
    $loginBruto = $corpo['login'] ?? null;
    $senha = $corpo['senha'] ?? null;
    if (!is_string($loginBruto) || !is_string($senha) || $loginBruto === '' || $senha === ''
        || strlen($loginBruto) > 200 || strlen($senha) > 1000) {
        throw new ErroHttp(400, 'invalido', 'Informe login e senha.');
    }
    $login = v_login($loginBruto);
    // a chave por login usa um resumo: nunca guarda texto arbitrário digitado no campo
    $chaves = ['ip:' . http_ip(), 'login:' . hash('sha256', $login ?? strtolower(trim($loginBruto)))];
    $ids = auth_tentar($db, $chaves);

    $u = $login === null ? false
        : db_consulta($db, 'SELECT id, login, senha_hash, sessao_ver, totp_segredo FROM users WHERE login = ?', [$login])->fetch();
    // sem usuário, compara com um hash do mesmo custo para o tempo de resposta não denunciar que o login não existe
    $hash = $u ? (string) $u['senha_hash'] : TT_SENHA_FALSA;
    if (!password_verify($senha, $hash) || !$u) {
        throw new ErroHttp(401, 'credenciais', 'Login ou senha incorretos.');
    }

    auth_acertou($db, $ids, $chaves[1]); // senha certa zera só o contador daquele login
    $uid = (int) $u['id'];
    if (password_needs_rehash($hash, PASSWORD_BCRYPT, ['cost' => TT_SENHA_CUSTO])) {
        db_consulta($db, 'UPDATE users SET senha_hash = ? WHERE id = ?', [auth_hash_senha($senha), $uid]);
    }
    if ($u['totp_segredo'] !== null) {
        sessao_abrir_pre($cfg, $base, $uid, (int) $u['sessao_ver'], null);
        return ['etapa' => 'codigo'];
    }
    return auth_iniciar_cadastro($cfg, $base, $uid, (int) $u['sessao_ver'], (string) $u['login']);
}

/** Sorteia um segredo novo. Ele só vai para o banco depois de um código certo. */
function auth_iniciar_cadastro(array $cfg, string $base, int $uid, int $ver, string $login): array
{
    $segredo = random_bytes(20);
    sessao_abrir_pre($cfg, $base, $uid, $ver, cifrar($cfg, $segredo, 'usuario:' . $uid));
    return ['etapa' => 'cadastro', 'segredo' => totp_base32($segredo), 'uri' => totp_uri($segredo, config_instancia($cfg)['nomeApp'], $login)];
}

/** Segunda etapa: código do aplicativo ou de recuperação. Só aqui nasce uma sessão de verdade. */
function auth_codigo(PDO $db, array $cfg, string $base, array $corpo): array
{
    $expirou = new ErroHttp(401, 'sessao', 'O prazo para informar o código terminou. Entre de novo com login e senha.');
    $pre = sessao_pre($cfg, $base);
    if ($pre === null) {
        throw $expirou;
    }
    $codigo = $corpo['codigo'] ?? null;
    $trocar = $corpo['trocar'] ?? false;
    if (!is_string($codigo) || strlen($codigo) > 40 || !is_bool($trocar)) {
        throw new ErroHttp(400, 'invalido', 'Informe o código.');
    }
    $uid = $pre['uid'];
    $u = db_consulta($db, 'SELECT id, login, sessao_ver, totp_segredo, totp_ultimo FROM users WHERE id = ?', [$uid])->fetch();
    if (!$u || (int) $u['sessao_ver'] !== $pre['ver']) {
        sessao_encerrar($cfg, $base);
        throw $expirou;
    }
    $user = ['id' => $uid, 'login' => (string) $u['login']];
    $chave = '2fa:' . $uid;
    $ids = auth_tentar($db, [$chave]);
    $errado = new ErroHttp(401, 'codigo', 'Código incorreto ou já usado. Confira o aplicativo e tente o próximo código.');
    $digitos = (string) preg_replace('/\s+/', '', $codigo);
    $ehTotp = preg_match('/^\d{6}$/D', $digitos) === 1;
    $contexto = 'usuario:' . $uid;

    // cadastro (primeiro acesso ou troca de aplicativo)
    if ($pre['novo'] !== null) {
        $passo = $ehTotp ? totp_verificar(decifrar($cfg, $pre['novo'], $contexto), $digitos, 0, time()) : null;
        if ($passo === null) {
            throw $errado;
        }
        $ver = $pre['ver'] + 1;
        $codigos = db_transacao($db, function () use ($db, $cfg, $uid, $pre, $passo, $ver, $expirou) {
            // a condição em sessao_ver garante que só um cadastro vence se dois correrem ao mesmo tempo
            $st = db_consulta($db, 'UPDATE users SET totp_segredo = ?, totp_ativo_em = ?, totp_ultimo = ?, sessao_ver = ? WHERE id = ? AND sessao_ver = ?',
                [$pre['novo'], time(), $passo, $ver, $uid, $pre['ver']]);
            if ($st->rowCount() !== 1) {
                throw $expirou;
            }
            return recuperacao_gerar($db, $cfg, $uid);
        });
        auth_acertou($db, $ids, $chave);
        sessao_abrir($cfg, $base, $uid, $ver);
        return auth_resposta_sessao($user, $cfg) + ['recuperacao' => $codigos];
    }

    if ($u['totp_segredo'] === null) {
        sessao_encerrar($cfg, $base);
        throw $expirou;
    }

    if ($ehTotp) {
        $passo = totp_verificar(decifrar($cfg, (string) $u['totp_segredo'], $contexto), $digitos, (int) $u['totp_ultimo'], time());
        // o UPDATE condicional impede que o mesmo código entre duas vezes, mesmo em pedidos simultâneos
        if ($passo === null || db_consulta($db, 'UPDATE users SET totp_ultimo = ? WHERE id = ? AND totp_ultimo < ?', [$passo, $uid, $passo])->rowCount() !== 1) {
            throw $errado;
        }
        auth_acertou($db, $ids, $chave);
        sessao_abrir($cfg, $base, $uid, $pre['ver']);
        return auth_resposta_sessao($user, $cfg);
    }

    $rec = recuperacao_normalizar($codigo);
    if ($rec === null || db_consulta($db, 'UPDATE recovery_codes SET usado_em = ? WHERE user_id = ? AND resumo = ? AND usado_em IS NULL',
        [time(), $uid, recuperacao_resumo($cfg, $uid, $rec)])->rowCount() !== 1) {
        throw $errado;
    }
    auth_acertou($db, $ids, $chave);
    if ($trocar) {
        // o aplicativo antigo continua valendo até o novo ser confirmado com um código
        return auth_iniciar_cadastro($cfg, $base, $uid, $pre['ver'], $user['login']);
    }
    sessao_abrir($cfg, $base, $uid, $pre['ver']);
    $restam = (int) db_consulta($db, 'SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND usado_em IS NULL', [$uid])->fetch()['n'];
    return auth_resposta_sessao($user, $cfg) + ['recuperacaoRestantes' => $restam];
}

/** Cria o primeiro usuário. Só funciona com o setup_token certo e a tabela users vazia. */
function auth_setup(PDO $db, array $cfg, array $corpo): array
{
    $negado = new ErroHttp(403, 'proibido', 'Configuração inicial não permitida.');
    $ids = auth_tentar($db, ['setup:' . http_ip()]);

    $esperado = config_token($cfg, 'setup_token');
    $token = $corpo['token'] ?? null;
    if ($esperado === null || !is_string($token) || !hash_equals($esperado, $token)) {
        throw $negado;
    }
    auth_acertou($db, $ids);
    cifra_chave($cfg, 'totp'); // sem a chave do 2FA o usuário criado não conseguiria entrar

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
            [$login, auth_hash_senha($senha), time()]);
        $id = (int) $db->lastInsertId();
        db_consulta($db, 'INSERT INTO revs (user_id, rev) VALUES (?, 0)', [$id]);
        return ['ok' => true];
    });
}
