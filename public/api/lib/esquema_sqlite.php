<?php
declare(strict_types=1);
if (!defined('TT_API')) { http_response_code(403); exit; }

/**
 * Estrutura equivalente a database/schema.sql, para SQLite (desenvolvimento e testes).
 * Mantenha os dois em sincronia.
 */
return [
    'CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        login TEXT NOT NULL UNIQUE,
        senha_hash TEXT NOT NULL,
        criado_em INTEGER NOT NULL,
        sessao_ver INTEGER NOT NULL DEFAULT 0,
        totp_segredo TEXT NULL,
        totp_ativo_em INTEGER NULL,
        totp_ultimo INTEGER NOT NULL DEFAULT 0
    )',
    'CREATE TABLE IF NOT EXISTS recovery_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        resumo TEXT NOT NULL,
        criado_em INTEGER NOT NULL,
        usado_em INTEGER NULL,
        UNIQUE (user_id, resumo)
    )',
    'CREATE TABLE IF NOT EXISTS revs (
        user_id INTEGER NOT NULL PRIMARY KEY,
        rev INTEGER NOT NULL DEFAULT 0
    )',
    'CREATE TABLE IF NOT EXISTS entries (
        user_id INTEGER NOT NULL,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        inicio TEXT NOT NULL,
        fim TEXT NOT NULL,
        processo TEXT NOT NULL,
        atividade TEXT NOT NULL,
        subiu INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        rev INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
    )',
    'CREATE INDEX IF NOT EXISTS ix_entries_user_rev ON entries (user_id, rev)',
    'CREATE INDEX IF NOT EXISTS ix_entries_user_data ON entries (user_id, data, inicio)',
    'CREATE TABLE IF NOT EXISTS folgas (
        user_id INTEGER NOT NULL,
        data TEXT NOT NULL,
        motivo TEXT NOT NULL DEFAULT \'\',
        updated_at INTEGER NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        rev INTEGER NOT NULL,
        PRIMARY KEY (user_id, data)
    )',
    'CREATE INDEX IF NOT EXISTS ix_folgas_user_rev ON folgas (user_id, rev)',
    'CREATE TABLE IF NOT EXISTS config (
        user_id INTEGER NOT NULL PRIMARY KEY,
        minimo REAL NOT NULL,
        meta REAL NOT NULL,
        nome TEXT NOT NULL DEFAULT \'\',
        updated_at INTEGER NOT NULL,
        rev INTEGER NOT NULL
    )',
    'CREATE INDEX IF NOT EXISTS ix_config_user_rev ON config (user_id, rev)',
    'CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        dia TEXT NOT NULL,
        criado_em INTEGER NOT NULL,
        dados TEXT NOT NULL,
        UNIQUE (user_id, dia)
    )',
    'CREATE TABLE IF NOT EXISTS login_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chave TEXT NOT NULL,
        criado_em INTEGER NOT NULL
    )',
    'CREATE INDEX IF NOT EXISTS ix_login_attempts_chave ON login_attempts (chave, criado_em)',
];
