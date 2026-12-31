<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

const TT_SYNC_MAX = 2000;

function sync_linha_lancamento(array $l): array
{
    return [
        'id' => (string) $l['id'], 'data' => (string) $l['data'], 'inicio' => (string) $l['inicio'], 'fim' => (string) $l['fim'],
        'processo' => (string) $l['processo'], 'atividade' => (string) $l['atividade'],
        'subiu' => (bool) $l['subiu'], 'updatedAt' => (int) $l['updated_at'], 'deleted' => (bool) $l['deleted'],
    ];
}

function sync_linha_folga(array $l): array
{
    return ['data' => (string) $l['data'], 'motivo' => (string) $l['motivo'], 'updatedAt' => (int) $l['updated_at'], 'deleted' => (bool) $l['deleted']];
}

function sync_config(PDO $db, int $uid): array
{
    $c = db_consulta($db, 'SELECT minimo, meta, nome, updated_at FROM config WHERE user_id = ?', [$uid])->fetch();
    if (!$c) {
        return ['minimo' => 120, 'meta' => 140, 'nome' => '', 'updatedAt' => 0];
    }
    return ['minimo' => v_num_saida($c['minimo']), 'meta' => v_num_saida($c['meta']), 'nome' => (string) $c['nome'], 'updatedAt' => (int) $c['updated_at']];
}

/** Busca linhas por lista de chaves, em blocos (limite de parâmetros do banco). */
function sync_buscar(PDO $db, string $tabela, string $colunas, string $chave, int $uid, array $valores): array
{
    $linhas = [];
    foreach (array_chunk(array_values(array_unique($valores)), 400) as $bloco) {
        $marcas = implode(',', array_fill(0, count($bloco), '?'));
        $st = db_consulta($db, "SELECT $colunas FROM $tabela WHERE user_id = ? AND $chave IN ($marcas)", array_merge([$uid], $bloco));
        foreach ($st as $l) {
            $linhas[] = $l;
        }
    }
    return $linhas;
}

/** Valida o corpo do sync. Devolve [since, entries, folgas, config|null]. */
function sync_validar(array $corpo, int $agoraMs): array
{
    $since = v_inteiro($corpo['since'] ?? 0);
    if ($since === null) {
        throw v_erro('Sync', 'since');
    }
    $entries = $corpo['entries'] ?? [];
    $folgas = $corpo['folgas'] ?? [];
    if (!is_array($entries) || !v_lista($entries)) throw v_erro('Sync', 'entries');
    if (!is_array($folgas) || !v_lista($folgas)) throw v_erro('Sync', 'folgas');
    if (count($entries) + count($folgas) > TT_SYNC_MAX) {
        throw new ErroHttp(413, 'grande', 'Mais de ' . TT_SYNC_MAX . ' registros num envio. Sincronize em partes menores.');
    }
    $e = [];
    foreach ($entries as $i => $r) {
        $e[] = v_lancamento($r, $i, $agoraMs);
    }
    $f = [];
    foreach ($folgas as $i => $r) {
        $f[] = v_folga($r, $i, $agoraMs);
    }
    $config = $corpo['config'] ?? null;
    return [$since, $e, $f, $config === null ? null : v_config($config, $agoraMs)];
}

/**
 * Sincroniza: grava o que veio (se updatedAt recebido >= guardado) e devolve o que mudou desde "since".
 * Tudo numa transação. Cada sincronização que grava algo recebe um "rev" novo, maior que todos os anteriores.
 */
function sync_executar(PDO $db, int $uid, array $corpo): array
{
    $agoraMs = (int) floor(microtime(true) * 1000);
    [$since, $entries, $folgas, $config] = sync_validar($corpo, $agoraMs);

    return db_transacao($db, function () use ($db, $uid, $since, $entries, $folgas, $config) {
        $ignE = [];
        $ignF = [];

        if ($entries || $folgas || $config !== null) {
            // Reserva o próximo rev. Este UPDATE também trava a linha do usuário até o fim da
            // transação, então duas sincronizações simultâneas nunca se cruzam.
            $st = db_consulta($db, 'UPDATE revs SET rev = rev + 1 WHERE user_id = ?', [$uid]);
            if ($st->rowCount() === 0) {
                db_consulta($db, 'INSERT INTO revs (user_id, rev) VALUES (?, 1)', [$uid]);
            }
            $rev = (int) db_consulta($db, 'SELECT rev FROM revs WHERE user_id = ?', [$uid])->fetch()['rev'];
            $gravou = false;

            if ($entries) {
                $atual = [];
                foreach (sync_buscar($db, 'entries', 'id, updated_at', 'id', $uid, array_column($entries, 'id')) as $l) {
                    $atual[(string) $l['id']] = (int) $l['updated_at'];
                }
                $ins = $db->prepare('INSERT INTO entries (user_id, id, data, inicio, fim, processo, atividade, subiu, updated_at, deleted, rev) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
                $upd = $db->prepare('UPDATE entries SET data = ?, inicio = ?, fim = ?, processo = ?, atividade = ?, subiu = ?, updated_at = ?, deleted = ?, rev = ? WHERE user_id = ? AND id = ?');
                foreach ($entries as $e) {
                    $id = $e['id'];
                    if (!isset($atual[$id])) {
                        db_executar($ins, [$uid, $id, $e['data'], $e['inicio'], $e['fim'], $e['processo'], $e['atividade'], $e['subiu'], $e['updatedAt'], $e['deleted'], $rev]);
                    } elseif ($e['updatedAt'] >= $atual[$id]) {
                        db_executar($upd, [$e['data'], $e['inicio'], $e['fim'], $e['processo'], $e['atividade'], $e['subiu'], $e['updatedAt'], $e['deleted'], $rev, $uid, $id]);
                    } else {
                        $ignE[] = $id;
                        continue;
                    }
                    $atual[$id] = $e['updatedAt'];
                    $gravou = true;
                }
            }

            if ($folgas) {
                $atual = [];
                foreach (sync_buscar($db, 'folgas', 'data, updated_at', 'data', $uid, array_column($folgas, 'data')) as $l) {
                    $atual[(string) $l['data']] = (int) $l['updated_at'];
                }
                $ins = $db->prepare('INSERT INTO folgas (user_id, data, motivo, updated_at, deleted, rev) VALUES (?, ?, ?, ?, ?, ?)');
                $upd = $db->prepare('UPDATE folgas SET motivo = ?, updated_at = ?, deleted = ?, rev = ? WHERE user_id = ? AND data = ?');
                foreach ($folgas as $f) {
                    $d = $f['data'];
                    if (!isset($atual[$d])) {
                        db_executar($ins, [$uid, $d, $f['motivo'], $f['updatedAt'], $f['deleted'], $rev]);
                    } elseif ($f['updatedAt'] >= $atual[$d]) {
                        db_executar($upd, [$f['motivo'], $f['updatedAt'], $f['deleted'], $rev, $uid, $d]);
                    } else {
                        $ignF[] = $d;
                        continue;
                    }
                    $atual[$d] = $f['updatedAt'];
                    $gravou = true;
                }
            }

            if ($config !== null) {
                $c = db_consulta($db, 'SELECT updated_at FROM config WHERE user_id = ?', [$uid])->fetch();
                $p = [(string) $config['minimo'], (string) $config['meta'], $config['nome'], $config['updatedAt'], $rev, $uid];
                if (!$c) {
                    db_consulta($db, 'INSERT INTO config (minimo, meta, nome, updated_at, rev, user_id) VALUES (?, ?, ?, ?, ?, ?)', $p);
                    $gravou = true;
                } elseif ($config['updatedAt'] >= (int) $c['updated_at']) {
                    db_consulta($db, 'UPDATE config SET minimo = ?, meta = ?, nome = ?, updated_at = ?, rev = ? WHERE user_id = ?', $p);
                    $gravou = true;
                }
            }

            if (!$gravou) {
                // nada foi aceito: devolve o número reservado (a linha continua travada por esta transação)
                db_consulta($db, 'UPDATE revs SET rev = rev - 1 WHERE user_id = ?', [$uid]);
            }
        }

        $r = db_consulta($db, 'SELECT rev FROM revs WHERE user_id = ?', [$uid])->fetch();
        $revAtual = $r ? (int) $r['rev'] : 0;
        if ($since > $revAtual) {
            $since = 0; // o aparelho está à frente do servidor (banco restaurado): manda tudo de novo
        }

        $colsE = 'id, data, inicio, fim, processo, atividade, subiu, updated_at, deleted';
        $outE = [];
        foreach (db_consulta($db, "SELECT $colsE FROM entries WHERE user_id = ? AND rev > ? ORDER BY rev, data, inicio, id", [$uid, $since]) as $l) {
            $outE[(string) $l['id']] = sync_linha_lancamento($l);
        }
        // registros recebidos e recusados pelo conflito voltam com a versão do servidor, mesmo que antiga
        foreach (sync_buscar($db, 'entries', $colsE, 'id', $uid, $ignE) as $l) {
            $outE[(string) $l['id']] = $outE[(string) $l['id']] ?? sync_linha_lancamento($l);
        }

        $outF = [];
        foreach (db_consulta($db, 'SELECT data, motivo, updated_at, deleted FROM folgas WHERE user_id = ? AND rev > ? ORDER BY rev, data', [$uid, $since]) as $l) {
            $outF[(string) $l['data']] = sync_linha_folga($l);
        }
        foreach (sync_buscar($db, 'folgas', 'data, motivo, updated_at, deleted', 'data', $uid, $ignF) as $l) {
            $outF[(string) $l['data']] = $outF[(string) $l['data']] ?? sync_linha_folga($l);
        }

        return ['rev' => $revAtual, 'entries' => array_values($outE), 'folgas' => array_values($outF), 'config' => sync_config($db, $uid)];
    });
}
