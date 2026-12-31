<?php
declare(strict_types=1);

/*
 * Rotina diária (cron do cPanel). Só roda por linha de comando:
 *
 *   php public/api/cron.php             grava o snapshot do dia e envia o e-mail com CSV + JSON
 *   php public/api/cron.php --dry-run   não grava nem envia: salva os anexos numa pasta temporária
 *   php public/api/cron.php --dry-run --dir=/caminho   idem, na pasta indicada
 *
 * No cPanel (Tarefas cron), uma vez por dia, por exemplo às 20h:
 *   0 20 * * * /usr/local/bin/php /home/USUARIO/public_html/PASTA/api/cron.php
 */

// Recusa qualquer chamada pela web (além do bloqueio no .htaccess).
if (PHP_SAPI !== 'cli' && (isset($_SERVER['REQUEST_METHOD']) || isset($_SERVER['REMOTE_ADDR']) || isset($_SERVER['HTTP_HOST']))) {
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo '{"erro":"proibido","mensagem":"Disponível só por linha de comando."}';
    exit;
}

define('TT_API', true);
error_reporting(E_ALL);
ini_set('display_errors', 'stderr');
set_time_limit(300);

require __DIR__ . '/lib/http.php';
require __DIR__ . '/lib/validacao.php';
require __DIR__ . '/lib/configuracao.php';
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/sync.php';
require __DIR__ . '/lib/exportar.php';

const TT_SNAPSHOT_DIAS = 90;

function cron_dizer(string $msg): void
{
    fwrite(STDOUT, $msg . PHP_EOL);
}

/** Cabeçalho com texto UTF-8 (RFC 2047). */
function cron_cab_utf8(string $texto): string
{
    return preg_match('/[^\x20-\x7E]/', $texto) ? '=?UTF-8?B?' . base64_encode($texto) . '?=' : $texto;
}

function cron_email_valido($v): bool
{
    return is_string($v) && !preg_match('/[\r\n]/', $v) && filter_var($v, FILTER_VALIDATE_EMAIL) !== false;
}

/**
 * Monta a mensagem multipart/mixed à mão.
 * Devolve [cabeçalhos (texto), corpo]. $anexos: lista de ['nome', 'tipo', 'conteudo'].
 */
function cron_montar_email(string $de, string $nomeApp, string $texto, array $anexos): array
{
    $limite = 'tt-' . bin2hex(random_bytes(12));
    $nl = "\r\n";

    $cab = [
        'From: ' . cron_cab_utf8($nomeApp) . ' <' . $de . '>',
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="' . $limite . '"',
        'X-Mailer: TimeTracking',
    ];

    $corpo = 'Mensagem em várias partes (MIME).' . $nl . $nl;
    $corpo .= '--' . $limite . $nl
        . 'Content-Type: text/plain; charset=UTF-8' . $nl
        . 'Content-Transfer-Encoding: base64' . $nl . $nl
        . chunk_split(base64_encode($texto), 76, $nl);

    foreach ($anexos as $a) {
        $nome = preg_replace('/[^A-Za-z0-9._-]/', '_', $a['nome']);
        $corpo .= '--' . $limite . $nl
            . 'Content-Type: ' . $a['tipo'] . '; name="' . $nome . '"' . $nl
            . 'Content-Transfer-Encoding: base64' . $nl
            . 'Content-Disposition: attachment; filename="' . $nome . '"' . $nl . $nl
            . chunk_split(base64_encode($a['conteudo']), 76, $nl);
    }
    $corpo .= '--' . $limite . '--' . $nl;

    return [implode($nl, $cab), $corpo];
}

function cron_principal(array $args): int
{
    $dry = in_array('--dry-run', $args, true);
    $dir = null;
    foreach ($args as $a) {
        if (strncmp($a, '--dir=', 6) === 0) {
            $dir = substr($a, 6);
        }
    }

    $cfg = config_carregar();
    $db = db_conectar($cfg);
    $hoje = date('Y-m-d');
    $nomeApp = config_instancia($cfg)['nomeApp'];

    $usuarios = exp_usuarios($db);
    if (!$usuarios) {
        cron_dizer('Nenhum usuário cadastrado ainda. Nada a fazer.');
        return 0;
    }

    // 1) Snapshot do estado completo de cada usuário
    $export = exp_montar($db);
    foreach ($usuarios as $u) {
        $json = json_encode(exp_snapshot($db, $u), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        if ($dry) {
            cron_dizer(sprintf('[dry-run] snapshot de "%s" teria %d bytes (não gravado).', $u['login'], strlen($json)));
            continue;
        }
        db_transacao($db, function () use ($db, $u, $hoje, $json) {
            db_consulta($db, 'DELETE FROM snapshots WHERE user_id = ? AND dia = ?', [$u['id'], $hoje]);
            db_consulta($db, 'INSERT INTO snapshots (user_id, dia, criado_em, dados) VALUES (?, ?, ?, ?)', [$u['id'], $hoje, time(), $json]);
            $corte = date('Y-m-d', strtotime('-' . TT_SNAPSHOT_DIAS . ' days'));
            db_consulta($db, 'DELETE FROM snapshots WHERE user_id = ? AND dia < ?', [$u['id'], $corte]);
        });
        cron_dizer(sprintf('Snapshot de "%s" gravado (%d bytes).', $u['login'], strlen($json)));
    }
    if (!$dry) {
        db_consulta($db, 'DELETE FROM login_attempts WHERE criado_em < ?', [time() - 86400]);
    }

    // 2) Anexos: um CSV por usuário (formato do "Exportar CSV") e o JSON no formato de GET api/export
    $anexos = [];
    $resumo = [];
    $varios = count($export['usuarios']) > 1;
    foreach ($export['usuarios'] as $u) {
        $anexos[] = [
            'nome' => $varios ? "horas_{$u['login']}_{$hoje}.csv" : "horas_{$hoje}.csv",
            'tipo' => 'text/csv; charset=UTF-8',
            'conteudo' => exp_csv($u['entries']),
        ];
        $total = 0.0;
        foreach ($u['entries'] as $e) {
            $total += $e['horas'];
        }
        $resumo[] = sprintf('%s: %d lançamento(s), %s h no total, %d folga(s).', $u['login'], count($u['entries']), number_format($total, 2, ',', '.'), count($u['folgas']));
    }
    $anexos[] = [
        'nome' => "backup_{$hoje}.json",
        'tipo' => 'application/json',
        'conteudo' => json_encode($export, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR),
    ];

    $assunto = sprintf('%s — backup de %s', $nomeApp, date('d/m/Y'));
    $texto = "Backup diário do {$nomeApp}, gerado em " . date('d/m/Y') . ' às ' . date('H:i') . ".\r\n\r\n"
        . implode("\r\n", $resumo) . "\r\n\r\n"
        . "Anexos:\r\n"
        . "- CSV: abre no Excel, no mesmo formato do botão Exportar CSV.\r\n"
        . "- JSON: cópia completa dos dados, usada para restaurar.\r\n\r\n"
        . "Guarde este e-mail. Ele é uma das cópias de segurança dos lançamentos.\r\n";

    $de = $cfg['mail_from'] ?? '';
    $para = $cfg['mail_to'] ?? '';
    $deOk = cron_email_valido($de);
    [$cab, $corpo] = cron_montar_email($deOk ? $de : 'timetracking@localhost', $nomeApp, $texto, $anexos);

    if ($dry) {
        $dir = $dir ?: sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'timetracking-dry-run-' . $hoje;
        if (!is_dir($dir) && !mkdir($dir, 0700, true)) {
            fwrite(STDERR, "Não foi possível criar a pasta $dir" . PHP_EOL);
            return 1;
        }
        foreach ($anexos as $a) {
            file_put_contents($dir . DIRECTORY_SEPARATOR . $a['nome'], $a['conteudo']);
        }
        file_put_contents(
            $dir . DIRECTORY_SEPARATOR . 'mensagem.eml',
            'To: ' . $para . "\r\n" . 'Subject: ' . cron_cab_utf8($assunto) . "\r\n" . $cab . "\r\n\r\n" . $corpo
        );
        cron_dizer('[dry-run] Nenhum e-mail enviado. Assunto: ' . $assunto);
        cron_dizer('[dry-run] Anexos e mensagem.eml gravados em: ' . $dir);
        if (!$deOk || !cron_email_valido($para)) {
            cron_dizer('[dry-run] Atenção: mail_to/mail_from ainda não estão preenchidos com e-mails válidos no config.php.');
        }
        return 0;
    }

    if (!$deOk || !cron_email_valido($para)) {
        fwrite(STDERR, 'E-mail não enviado: preencha mail_to e mail_from com e-mails válidos no config.php.' . PHP_EOL);
        return 1;
    }
    // "-f" define o remetente do envelope, o que ajuda o e-mail a não cair no spam
    $ok = @mail($para, cron_cab_utf8($assunto), $corpo, $cab, '-f' . $de);
    if (!$ok) {
        fwrite(STDERR, 'Falha ao enviar o e-mail de backup (a função mail() recusou o envio).' . PHP_EOL);
        return 1;
    }
    cron_dizer('E-mail de backup enviado para ' . $para . '.');
    return 0;
}

try {
    exit(cron_principal(array_slice($_SERVER['argv'] ?? [], 1)));
} catch (Throwable $e) {
    $msg = sprintf('[timetracking cron] %s: %s em %s:%d', get_class($e), $e->getMessage(), $e->getFile(), $e->getLine());
    error_log($msg);
    fwrite(STDERR, 'Falha no cron. Detalhes no log de erros do PHP.' . PHP_EOL);
    exit(1);
}
