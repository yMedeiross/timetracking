<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

/* Formatos de saída usados por GET api/export e pelo cron.php. */

function exp_horas(string $inicio, string $fim): float
{
    $min = static function (string $h): int {
        return (int) substr($h, 0, 2) * 60 + (int) substr($h, 3, 2);
    };
    return round(($min($fim) - $min($inicio)) / 60, 2);
}

function exp_usuarios(PDO $db): array
{
    $us = [];
    foreach (db_consulta($db, 'SELECT id, login FROM users ORDER BY login') as $u) {
        $us[] = ['id' => (int) $u['id'], 'login' => (string) $u['login']];
    }
    return $us;
}

/** Dados de um usuário no formato do contrato: só registros não removidos, por data e início. */
function exp_usuario(PDO $db, array $u): array
{
    $uid = $u['id'];
    $c = sync_config($db, $uid);
    $entries = [];
    foreach (db_consulta($db, 'SELECT id, data, inicio, fim, processo, atividade, subiu, updated_at FROM entries WHERE user_id = ? AND deleted = 0 ORDER BY data, inicio, id', [$uid]) as $l) {
        $entries[] = [
            'id' => (string) $l['id'], 'data' => (string) $l['data'], 'inicio' => (string) $l['inicio'], 'fim' => (string) $l['fim'],
            'horas' => exp_horas((string) $l['inicio'], (string) $l['fim']),
            'processo' => (string) $l['processo'], 'atividade' => (string) $l['atividade'], 'subiu' => (bool) $l['subiu'],
            'updatedAt' => (int) $l['updated_at'],
        ];
    }
    $folgas = [];
    foreach (db_consulta($db, 'SELECT data, motivo FROM folgas WHERE user_id = ? AND deleted = 0 ORDER BY data', [$uid]) as $l) {
        $folgas[] = ['data' => (string) $l['data'], 'motivo' => (string) $l['motivo']];
    }
    return [
        'login' => $u['login'],
        'config' => ['minimo' => $c['minimo'], 'meta' => $c['meta'], 'nome' => $c['nome']],
        'entries' => $entries,
        'folgas' => $folgas,
    ];
}

/** Corpo completo de GET api/export. */
function exp_montar(PDO $db): array
{
    return db_transacao($db, function () use ($db) {
        $usuarios = [];
        foreach (exp_usuarios($db) as $u) {
            $usuarios[] = exp_usuario($db, $u);
        }
        return ['geradoEm' => date('c'), 'usuarios' => $usuarios];
    });
}

/** Estado completo de um usuário para o snapshot: inclui removidos, updatedAt e o rev. */
function exp_snapshot(PDO $db, array $u): array
{
    $uid = $u['id'];
    $entries = [];
    foreach (db_consulta($db, 'SELECT id, data, inicio, fim, processo, atividade, subiu, updated_at, deleted FROM entries WHERE user_id = ? ORDER BY data, inicio, id', [$uid]) as $l) {
        $entries[] = sync_linha_lancamento($l);
    }
    $folgas = [];
    foreach (db_consulta($db, 'SELECT data, motivo, updated_at, deleted FROM folgas WHERE user_id = ? ORDER BY data', [$uid]) as $l) {
        $folgas[] = sync_linha_folga($l);
    }
    $r = db_consulta($db, 'SELECT rev FROM revs WHERE user_id = ?', [$uid])->fetch();
    return [
        'geradoEm' => date('c'), 'login' => $u['login'], 'rev' => $r ? (int) $r['rev'] : 0,
        'config' => sync_config($db, $uid), 'entries' => $entries, 'folgas' => $folgas,
    ];
}

/**
 * CSV igual ao "Exportar CSV" da interface:
 * Data;Início;Fim;Horas;Processo;Atividade;Subiu — BOM, vírgula decimal, linhas com CRLF.
 */
function exp_csv(array $entries): string
{
    $q = static function (string $v): string {
        // texto que começa como fórmula ganha um apóstrofo: o Excel não executa nada ao abrir o CSV
        return '"' . str_replace('"', '""', preg_match('/^\s*[=+\-@]|^[\t\r\n]/', $v) ? "'" . $v : $v) . '"';
    };
    $linhas = ['Data;Início;Fim;Horas;Processo;Atividade;Subiu'];
    foreach ($entries as $e) {
        [$a, $m, $d] = explode('-', $e['data']);
        $linhas[] = implode(';', [
            "$d/$m/$a", $e['inicio'], $e['fim'], number_format((float) $e['horas'], 2, ',', ''),
            $q($e['processo']), $q($e['atividade']), $e['subiu'] ? 'Sim' : 'Não',
        ]);
    }
    return "\xEF\xBB\xBF" . implode("\r\n", $linhas);
}
