<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

/**
 * Carrega o config.php da instância.
 * Só em desenvolvimento (servidor embutido do PHP ou linha de comando), se não houver
 * config.php, aceita um arquivo alternativo indicado pela variável de ambiente TT_CONFIG.
 */
function config_carregar(): array
{
    $arquivo = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'config.php';
    if (!is_file($arquivo)) {
        $alt = getenv('TT_CONFIG');
        if (is_string($alt) && $alt !== '' && in_array(PHP_SAPI, ['cli', 'cli-server'], true) && is_file($alt)) {
            $arquivo = $alt;
        } else {
            throw new RuntimeException('config.php não encontrado em public/api (copie config.example.php e preencha).');
        }
    }
    $cfg = require $arquivo;
    if (!is_array($cfg) || !isset($cfg['db']) || !is_array($cfg['db'])) {
        throw new RuntimeException('config.php inválido: precisa retornar um array com a chave "db".');
    }
    $fuso = isset($cfg['fuso']) && is_string($cfg['fuso']) && $cfg['fuso'] !== '' ? $cfg['fuso'] : 'America/Sao_Paulo';
    if (!@date_default_timezone_set($fuso)) {
        date_default_timezone_set('America/Sao_Paulo');
    }
    return $cfg;
}

/** Dados da instância (white label) no formato do contrato. */
function config_instancia(array $cfg): array
{
    $i = isset($cfg['instancia']) && is_array($cfg['instancia']) ? $cfg['instancia'] : [];
    $nome = isset($i['nomeApp']) && is_string($i['nomeApp']) && $i['nomeApp'] !== '' ? $i['nomeApp'] : 'Time Tracking';
    $ativ = [];
    foreach ((isset($i['atividades']) && is_array($i['atividades']) ? $i['atividades'] : []) as $a) {
        if (is_string($a) && $a !== '') {
            $ativ[] = $a;
        }
    }
    return ['nomeApp' => $nome, 'atividades' => $ativ];
}

/** Token configurado, ou null se ausente/curto demais (nesse caso o recurso fica desligado). */
function config_token(array $cfg, string $chave): ?string
{
    $t = $cfg[$chave] ?? null;
    return is_string($t) && strlen($t) >= 32 ? $t : null;
}
