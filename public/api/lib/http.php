<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

/** Erro previsto pelo contrato: vira { "erro": codigo, "mensagem": texto } com o status dado. */
final class ErroHttp extends RuntimeException
{
    public int $status;
    public string $codigo;

    public function __construct(int $status, string $codigo, string $mensagem)
    {
        parent::__construct($mensagem);
        $this->status = $status;
        $this->codigo = $codigo;
    }
}

const TT_CORPO_MAX = 8388608; // 8 MB: folga para 2000 registros com texto longo
const TT_CORPO_PEQUENO = 16384; // rotas abertas a quem ainda não entrou

function http_cabecalhos(): void
{
    header_remove('X-Powered-By');
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
}

/** Envia a resposta. $dados null = sem corpo (204). */
function http_responder(int $status, ?array $dados): void
{
    http_response_code($status);
    http_cabecalhos();
    if ($dados !== null) {
        echo json_encode($dados, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }
}

function http_cabecalho(string $nome): ?string
{
    $chave = 'HTTP_' . strtoupper(str_replace('-', '_', $nome));
    $v = $_SERVER[$chave] ?? null;
    return is_string($v) ? $v : null;
}

/** Desenvolvimento: endereço local E conexão vinda desta máquina. */
function http_local(): bool
{
    $host = strtolower((string) preg_replace('/:\d+$/', '', (string) ($_SERVER['HTTP_HOST'] ?? '')));
    return in_array($host, ['localhost', '127.0.0.1', '[::1]'], true)
        && in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
}

// Faixas de saída da Cloudflare (https://www.cloudflare.com/ips/).
const TT_CLOUDFLARE = [
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
    '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
    '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
    '2a06:98c0::/29', '2c0f:f248::/32',
];

function http_ip_na_faixa(string $ip, string $faixa): bool
{
    [$rede, $bits] = explode('/', $faixa);
    $a = @inet_pton($ip);
    $b = inet_pton($rede);
    if ($a === false || strlen($a) !== strlen($b)) {
        return false;
    }
    $bits = (int) $bits;
    $inteiros = intdiv($bits, 8);
    if (substr($a, 0, $inteiros) !== substr($b, 0, $inteiros)) {
        return false;
    }
    $resto = $bits % 8;
    if ($resto === 0) {
        return true;
    }
    $mascara = (0xFF << (8 - $resto)) & 0xFF;
    return (ord($a[$inteiros]) & $mascara) === (ord($b[$inteiros]) & $mascara);
}

/**
 * IP de quem acessa. O cabeçalho CF-Connecting-IP só vale se a conexão vier mesmo da Cloudflare;
 * de qualquer outro lugar ele pode ser inventado e é ignorado.
 */
function http_ip(): string
{
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    foreach (TT_CLOUDFLARE as $faixa) {
        if (http_ip_na_faixa($ip, $faixa)) {
            $real = http_cabecalho('CF-Connecting-IP');
            if ($real !== null && filter_var($real, FILTER_VALIDATE_IP) !== false) {
                $ip = $real;
            }
            break;
        }
    }
    $bin = @inet_pton($ip);
    if ($bin === false) {
        return 'desconhecido';
    }
    // em IPv6 cada pessoa recebe um bloco /64 inteiro: conta o bloco, não o endereço
    return strlen($bin) === 16 ? inet_ntop(substr($bin, 0, 8) . str_repeat("\0", 8)) . '/64' : inet_ntop($bin);
}

/**
 * Descobre a pasta do sistema e a rota pedida.
 * Retorna [base, rota]: base "/" ou "/subpasta/", rota "session", "login" etc.
 */
function http_rota(): array
{
    $caminho = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
    $caminho = is_string($caminho) ? $caminho : '/';
    $script = (string) ($_SERVER['SCRIPT_NAME'] ?? '');
    $fim = 'api/index.php';

    if (substr($script, -strlen('/' . $fim)) === '/' . $fim) {
        $base = substr($script, 0, -strlen($fim));
    } else {
        $pos = strpos($caminho . '/', '/api/');
        $base = $pos === false ? '/' : substr($caminho, 0, $pos + 1);
    }

    $prefixo = $base . 'api';
    $rota = '';
    if (strncmp($caminho, $prefixo, strlen($prefixo)) === 0) {
        $rota = trim(substr($caminho, strlen($prefixo)), '/');
    }
    if ($rota === 'index.php') {
        $rota = '';
    }
    return [$base, $rota];
}

/** Lê o corpo JSON (objeto). 400 se malformado, 413 se grande demais. */
function http_ler_json(int $max = TT_CORPO_MAX): array
{
    $tam = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($tam > $max) {
        throw new ErroHttp(413, 'grande', 'Envio grande demais. Sincronize em partes menores.');
    }
    $bruto = file_get_contents('php://input', false, null, 0, $max + 1);
    if ($bruto === false) {
        throw new ErroHttp(400, 'invalido', 'Não foi possível ler os dados enviados.');
    }
    if (strlen($bruto) > $max) {
        throw new ErroHttp(413, 'grande', 'Envio grande demais. Sincronize em partes menores.');
    }
    try {
        $dados = json_decode($bruto, true, 16, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        throw new ErroHttp(400, 'invalido', 'Os dados enviados não estão em JSON válido.');
    }
    if (!is_array($dados) || ($dados !== [] && v_lista($dados))) {
        throw new ErroHttp(400, 'invalido', 'Os dados enviados precisam ser um objeto JSON.');
    }
    return $dados;
}
