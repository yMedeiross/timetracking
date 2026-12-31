<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

/* Validação estrita dos tipos do contrato (docs/api.md). Qualquer desvio: 400 "invalido". */

function v_erro(string $onde, string $campo): ErroHttp
{
    return new ErroHttp(400, 'invalido', sprintf('%s: campo "%s" ausente ou inválido.', $onde, $campo));
}

/** true se o array é uma lista (chaves 0..n-1). Equivale a array_is_list do PHP 8.1. */
function v_lista(array $a): bool
{
    $i = 0;
    foreach ($a as $k => $_) {
        if ($k !== $i++) {
            return false;
        }
    }
    return true;
}

/** Texto UTF-8 válido, sem caracteres de controle, com tamanho (em caracteres) dentro da faixa. */
function v_texto($v, int $min, int $max): ?string
{
    if (!is_string($v) || !mb_check_encoding($v, 'UTF-8')) {
        return null;
    }
    if (preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', $v)) {
        return null;
    }
    $n = mb_strlen($v, 'UTF-8');
    if ($n > $max || mb_strlen(trim($v), 'UTF-8') < $min) {
        return null;
    }
    return $v;
}

function v_data($v): ?string
{
    if (!is_string($v) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $v, $m)) {
        return null;
    }
    return checkdate((int) $m[2], (int) $m[3], (int) $m[1]) && (int) $m[1] >= 1900 ? $v : null;
}

function v_hora($v): ?string
{
    return is_string($v) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/D', $v) ? $v : null;
}

/** Inteiro não negativo (aceita 12.0 vindo do JSON). */
function v_inteiro($v, int $max = 9007199254740991): ?int
{
    if (is_float($v) && is_finite($v) && floor($v) === $v && abs($v) <= 9007199254740991) {
        $v = (int) $v;
    }
    return is_int($v) && $v >= 0 && $v <= $max ? $v : null;
}

function v_numero($v, float $min, float $max): ?float
{
    if (!is_int($v) && !is_float($v)) {
        return null;
    }
    $f = (float) $v;
    return is_finite($f) && $f >= $min && $f <= $max ? $f : null;
}

/** updatedAt em ms: precisa ser inteiro positivo; acima de agora + 5 min é rebaixado para agora. */
function v_updated_at($v, int $agoraMs): ?int
{
    $n = v_inteiro($v);
    if ($n === null || $n <= 0) {
        return null;
    }
    return $n > $agoraMs + 300000 ? $agoraMs : $n;
}

function v_bool(array $r, string $campo, ?bool $padrao, string $onde): bool
{
    if (!array_key_exists($campo, $r)) {
        if ($padrao === null) {
            throw v_erro($onde, $campo);
        }
        return $padrao;
    }
    if (!is_bool($r[$campo])) {
        throw v_erro($onde, $campo);
    }
    return $r[$campo];
}

function v_lancamento($r, int $i, int $agoraMs): array
{
    $onde = 'Lançamento ' . ($i + 1);
    if (!is_array($r)) {
        throw new ErroHttp(400, 'invalido', $onde . ': precisa ser um objeto.');
    }
    $id = $r['id'] ?? null;
    if (!is_string($id) || !preg_match('/^[A-Za-z0-9-]{8,64}$/D', $id)) {
        throw v_erro($onde, 'id');
    }
    $data = v_data($r['data'] ?? null);
    if ($data === null) throw v_erro($onde, 'data');
    $inicio = v_hora($r['inicio'] ?? null);
    if ($inicio === null) throw v_erro($onde, 'inicio');
    $fim = v_hora($r['fim'] ?? null);
    if ($fim === null || $fim <= $inicio) throw v_erro($onde, 'fim');
    $processo = v_texto($r['processo'] ?? null, 1, 120);
    if ($processo === null) throw v_erro($onde, 'processo');
    $atividade = v_texto($r['atividade'] ?? null, 1, 300);
    if ($atividade === null) throw v_erro($onde, 'atividade');
    $upd = v_updated_at($r['updatedAt'] ?? null, $agoraMs);
    if ($upd === null) throw v_erro($onde, 'updatedAt');

    return [
        'id' => $id, 'data' => $data, 'inicio' => $inicio, 'fim' => $fim,
        'processo' => $processo, 'atividade' => $atividade,
        'subiu' => v_bool($r, 'subiu', null, $onde),
        'updatedAt' => $upd,
        'deleted' => v_bool($r, 'deleted', false, $onde),
    ];
}

function v_folga($r, int $i, int $agoraMs): array
{
    $onde = 'Folga ' . ($i + 1);
    if (!is_array($r)) {
        throw new ErroHttp(400, 'invalido', $onde . ': precisa ser um objeto.');
    }
    $data = v_data($r['data'] ?? null);
    if ($data === null) throw v_erro($onde, 'data');
    $motivo = v_texto($r['motivo'] ?? '', 0, 200);
    if ($motivo === null) throw v_erro($onde, 'motivo');
    $upd = v_updated_at($r['updatedAt'] ?? null, $agoraMs);
    if ($upd === null) throw v_erro($onde, 'updatedAt');

    return ['data' => $data, 'motivo' => $motivo, 'updatedAt' => $upd, 'deleted' => v_bool($r, 'deleted', false, $onde)];
}

function v_config($r, int $agoraMs): array
{
    $onde = 'Config';
    if (!is_array($r)) {
        throw new ErroHttp(400, 'invalido', 'Config: precisa ser um objeto ou null.');
    }
    $minimo = v_numero($r['minimo'] ?? null, 1, 744);
    if ($minimo === null) throw v_erro($onde, 'minimo');
    $meta = v_numero($r['meta'] ?? null, 1, 744);
    if ($meta === null) throw v_erro($onde, 'meta');
    $nome = v_texto($r['nome'] ?? '', 0, 40);
    if ($nome === null) throw v_erro($onde, 'nome');
    $upd = v_updated_at($r['updatedAt'] ?? null, $agoraMs);
    if ($upd === null) throw v_erro($onde, 'updatedAt');

    return ['minimo' => $minimo, 'meta' => $meta, 'nome' => $nome, 'updatedAt' => $upd];
}

/** Login normalizado (minúsculas) ou null. */
function v_login($v): ?string
{
    if (!is_string($v)) {
        return null;
    }
    $l = strtolower(trim($v));
    return preg_match('/^[a-z0-9._-]{3,40}$/D', $l) ? $l : null;
}

/** Número sem ".0" quando é inteiro (120 em vez de 120.0 no JSON). */
function v_num_saida($v)
{
    $f = (float) $v;
    return floor($f) === $f ? (int) $f : $f;
}
