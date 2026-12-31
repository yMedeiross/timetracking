<?php
declare(strict_types=1);

/* Roteador da API do Time Tracking. O contrato está em docs/api.md. */

define('TT_API', true);
ini_set('display_errors', '0');
error_reporting(E_ALL);

require __DIR__ . '/lib/http.php';
require __DIR__ . '/lib/validacao.php';
require __DIR__ . '/lib/configuracao.php';
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/sessao.php';
require __DIR__ . '/lib/totp.php';
require __DIR__ . '/lib/auth.php';
require __DIR__ . '/lib/sync.php';
require __DIR__ . '/lib/exportar.php';

set_error_handler(static function (int $nivel, string $msg, string $arquivo, int $linha): bool {
    if (!(error_reporting() & $nivel)) {
        return false;
    }
    throw new ErrorException($msg, 0, $nivel, $arquivo, $linha);
});

function tt_principal(): void
{
    $rotas = ['session' => 'GET', 'login' => 'POST', 'codigo' => 'POST', 'logout' => 'POST', 'sync' => 'POST', 'export' => 'GET', 'setup' => 'POST'];

    $cfg = config_carregar();
    [$base, $rota] = http_rota();
    $metodo = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));

    if (!isset($rotas[$rota])) {
        throw new ErroHttp(404, 'rota', 'Rota não encontrada.');
    }
    if ($metodo !== $rotas[$rota]) {
        header('Allow: ' . $rotas[$rota]);
        throw new ErroHttp(405, 'metodo', 'Método não permitido nesta rota.');
    }
    if ($metodo === 'POST' && http_cabecalho('X-Requested-With') !== 'TimeTracking') {
        throw new ErroHttp(403, 'proibido', 'Requisição recusada.');
    }

    if ($rota === 'logout') {
        sessao_encerrar($cfg, $base);
        http_responder(204, null);
        return;
    }

    $db = db_conectar($cfg);

    switch ($rota) {
        case 'session':
            $u = auth_exigir($db, $cfg, $base);
            session_write_close();
            http_responder(200, auth_resposta_sessao($u, $cfg));
            return;

        case 'login':
            http_responder(200, auth_login($db, $cfg, $base, http_ler_json(TT_CORPO_PEQUENO)));
            return;

        case 'codigo':
            http_responder(200, auth_codigo($db, $cfg, $base, http_ler_json(TT_CORPO_PEQUENO)));
            return;

        case 'setup':
            http_responder(201, auth_setup($db, $cfg, http_ler_json(TT_CORPO_PEQUENO)));
            return;

        case 'sync':
            $u = auth_exigir($db, $cfg, $base);
            session_write_close();
            http_responder(200, sync_executar($db, $u['id'], http_ler_json()));
            return;

        case 'export':
            $esperado = config_token($cfg, 'export_token');
            $token = http_cabecalho('X-Export-Token');
            if ($esperado === null || $token === null || !hash_equals($esperado, $token)) {
                throw new ErroHttp(403, 'proibido', 'Token de exportação inválido.');
            }
            http_responder(200, exp_montar($db));
            return;
    }
}

try {
    tt_principal();
} catch (ErroHttp $e) {
    http_responder($e->status, ['erro' => $e->codigo, 'mensagem' => $e->getMessage()]);
} catch (Throwable $e) {
    // detalhes só no log do servidor; o cliente recebe uma mensagem genérica
    error_log(sprintf('[timetracking] %s: %s em %s:%d', get_class($e), $e->getMessage(), $e->getFile(), $e->getLine()));
    if (!headers_sent()) {
        header_remove('Set-Cookie');
    }
    http_responder(500, ['erro' => 'interno', 'mensagem' => 'Falha no servidor. Tente de novo em instantes.']);
}
