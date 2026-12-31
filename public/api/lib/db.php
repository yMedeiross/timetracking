<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

/** Abre a conexão conforme o driver do config ("mysql" ou "sqlite"). */
function db_conectar(array $cfg): PDO
{
    $c = $cfg['db'];
    $driver = (string) ($c['driver'] ?? 'mysql');
    $opcoes = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ];

    if ($driver === 'sqlite') {
        $arquivo = (string) ($c['arquivo'] ?? '');
        if ($arquivo === '') {
            throw new RuntimeException('config db.arquivo vazio para o driver sqlite.');
        }
        $db = new PDO('sqlite:' . $arquivo, null, null, $opcoes);
        $db->exec('PRAGMA busy_timeout = 5000');
        $db->exec('PRAGMA foreign_keys = ON');
        foreach (require __DIR__ . '/esquema_sqlite.php' as $sql) {
            $db->exec($sql);
        }
        return $db;
    }

    if ($driver === 'mysql') {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            (string) ($c['host'] ?? 'localhost'),
            (int) ($c['porta'] ?? 3306),
            (string) ($c['banco'] ?? '')
        );
        return new PDO($dsn, (string) ($c['usuario'] ?? ''), (string) ($c['senha'] ?? ''), $opcoes);
    }

    throw new RuntimeException('config db.driver desconhecido: use "mysql" ou "sqlite".');
}

/** Liga os parâmetros pelo tipo do PHP e executa. Toda consulta do sistema passa por aqui. */
function db_executar(PDOStatement $st, array $params = []): PDOStatement
{
    $i = 1;
    foreach ($params as $v) {
        if (is_int($v)) {
            $st->bindValue($i, $v, PDO::PARAM_INT);
        } elseif (is_bool($v)) {
            $st->bindValue($i, $v ? 1 : 0, PDO::PARAM_INT);
        } elseif ($v === null) {
            $st->bindValue($i, null, PDO::PARAM_NULL);
        } else {
            $st->bindValue($i, (string) $v, PDO::PARAM_STR);
        }
        $i++;
    }
    $st->execute();
    return $st;
}

function db_consulta(PDO $db, string $sql, array $params = []): PDOStatement
{
    return db_executar($db->prepare($sql), $params);
}

/** Executa $fn dentro de uma transação; desfaz tudo se algo falhar. */
function db_transacao(PDO $db, callable $fn)
{
    $db->beginTransaction();
    try {
        $r = $fn();
        $db->commit();
        return $r;
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $e;
    }
}
