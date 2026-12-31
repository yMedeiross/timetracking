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

function http_cabecalhos(): void
{
    header_remove('X-Powered-By');
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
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

function http_https(): bool
{
    $h = $_SERVER['HTTPS'] ?? '';
    return (is_string($h) && $h !== '' && strtolower($h) !== 'off') || (string) ($_SERVER['SERVER_PORT'] ?? '') === '443';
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
function http_ler_json(): array
{
    $tam = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($tam > TT_CORPO_MAX) {
        throw new ErroHttp(413, 'grande', 'Envio grande demais. Sincronize em partes menores.');
    }
    $bruto = file_get_contents('php://input', false, null, 0, TT_CORPO_MAX + 1);
    if ($bruto === false) {
        throw new ErroHttp(400, 'invalido', 'Não foi possível ler os dados enviados.');
    }
    if (strlen($bruto) > TT_CORPO_MAX) {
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
