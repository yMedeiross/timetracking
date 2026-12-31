<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

/* Segundo fator: TOTP (RFC 6238, SHA-1, 6 dígitos, 30 s), cifra do segredo e códigos de recuperação. */

const TT_TOTP_PASSO = 30;
const TT_TOTP_TOLERANCIA = 1;          // aceita a janela anterior e a seguinte (relógio do celular um pouco fora)
const TT_RECUPERACAO_QTD = 10;
const TT_RECUPERACAO_ALFABETO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 símbolos, sem 0/O e 1/I

/** Base32 (RFC 4648) sem preenchimento, como os aplicativos autenticadores esperam. */
function totp_base32(string $bin): string
{
    $alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $saida = '';
    $acum = 0;
    $bits = 0;
    for ($i = 0, $n = strlen($bin); $i < $n; $i++) {
        $acum = ($acum << 8) | ord($bin[$i]);
        $bits += 8;
        while ($bits >= 5) {
            $bits -= 5;
            $saida .= $alfabeto[($acum >> $bits) & 31];
        }
        $acum &= (1 << $bits) - 1;
    }
    return $bits > 0 ? $saida . $alfabeto[($acum << (5 - $bits)) & 31] : $saida;
}

/** Código do passo informado (HOTP, RFC 4226). */
function totp_codigo(string $segredo, int $passo, int $digitos = 6): string
{
    $h = hash_hmac('sha1', pack('J', $passo), $segredo, true);
    $o = ord($h[19]) & 15;
    $n = unpack('N', substr($h, $o, 4))[1] & 0x7FFFFFFF;
    return str_pad((string) ($n % (10 ** $digitos)), $digitos, '0', STR_PAD_LEFT);
}

/** Passo em que o código vale, ou null. Passos já usados (<= $ultimo) são recusados. */
function totp_verificar(string $segredo, string $codigo, int $ultimo, int $agora): ?int
{
    $atual = intdiv($agora, TT_TOTP_PASSO);
    $achado = null;
    for ($p = $atual - TT_TOTP_TOLERANCIA; $p <= $atual + TT_TOTP_TOLERANCIA; $p++) {
        if (hash_equals(totp_codigo($segredo, $p), $codigo) && $p > $ultimo && $achado === null) {
            $achado = $p;
        }
    }
    return $achado;
}

function totp_uri(string $segredo, string $emissor, string $login): string
{
    return 'otpauth://totp/' . rawurlencode(str_replace(':', ' ', $emissor)) . ':' . rawurlencode($login)
        . '?secret=' . totp_base32($segredo) . '&issuer=' . rawurlencode($emissor) . '&algorithm=SHA1&digits=6&period=30';
}

/** Chave do 2FA (config "chave_2fa"). Sem ela ninguém entra: nunca cair para um login sem segundo fator. */
function cifra_chave(array $cfg, string $uso): string
{
    $c = config_token($cfg, 'chave_2fa');
    if ($c === null) {
        throw new ErroHttp(500, 'config', 'Falta configurar a chave do segundo fator (chave_2fa) no servidor.');
    }
    return hash_hkdf('sha256', $c, 32, 'timetracking:' . $uso);
}

/** AES-256-GCM. $contexto amarra o valor ao dono: copiado para outro usuário, não abre. */
function cifrar(array $cfg, string $claro, string $contexto): string
{
    $iv = random_bytes(12);
    $tag = '';
    $c = openssl_encrypt($claro, 'aes-256-gcm', cifra_chave($cfg, 'totp'), OPENSSL_RAW_DATA, $iv, $tag, $contexto, 16);
    if ($c === false) {
        throw new RuntimeException('Falha ao cifrar o segredo do 2FA.');
    }
    return 'v1:' . base64_encode($iv . $tag . $c);
}

function decifrar(array $cfg, string $guardado, string $contexto): string
{
    $b = strncmp($guardado, 'v1:', 3) === 0 ? base64_decode(substr($guardado, 3), true) : false;
    $claro = $b !== false && strlen($b) > 28
        ? openssl_decrypt(substr($b, 28), 'aes-256-gcm', cifra_chave($cfg, 'totp'), OPENSSL_RAW_DATA, substr($b, 0, 12), substr($b, 12, 16), $contexto)
        : false;
    if ($claro === false) {
        throw new RuntimeException('Segredo do 2FA ilegível: a chave_2fa do config.php mudou?');
    }
    return $claro;
}

/** Só letras e números, em maiúsculas; null se não tiver o formato de um código de recuperação. */
function recuperacao_normalizar(string $codigo): ?string
{
    $c = strtoupper((string) preg_replace('/[\s-]+/', '', $codigo));
    return preg_match('/^[2-9A-HJ-NP-Z]{12}$/D', $c) ? $c : null;
}

/** O banco guarda só este resumo com chave; o código em si aparece uma única vez, na tela. */
function recuperacao_resumo(array $cfg, int $uid, string $normalizado): string
{
    return hash_hmac('sha256', $uid . ':' . $normalizado, cifra_chave($cfg, 'recuperacao'));
}

/** Troca todos os códigos do usuário por novos e os devolve no formato XXXX-XXXX-XXXX (60 bits). */
function recuperacao_gerar(PDO $db, array $cfg, int $uid): array
{
    db_consulta($db, 'DELETE FROM recovery_codes WHERE user_id = ?', [$uid]);
    $st = $db->prepare('INSERT INTO recovery_codes (user_id, resumo, criado_em) VALUES (?, ?, ?)');
    $codigos = [];
    for ($i = 0; $i < TT_RECUPERACAO_QTD; $i++) {
        $c = '';
        for ($j = 0; $j < 12; $j++) {
            $c .= TT_RECUPERACAO_ALFABETO[random_int(0, 31)];
        }
        db_executar($st, [$uid, recuperacao_resumo($cfg, $uid, $c), time()]);
        $codigos[] = implode('-', str_split($c, 4));
    }
    return $codigos;
}
