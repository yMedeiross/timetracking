-- Time Tracking — estrutura do banco (MySQL 5.7+ / MariaDB 10.3+, utf8mb4).
--
-- Como usar no cPanel: crie o banco e o usuário em "Bancos de dados MySQL",
-- abra o phpMyAdmin, selecione o banco e importe este arquivo.
-- Pode ser importado de novo sem perder dados (CREATE TABLE IF NOT EXISTS).
--
-- Em desenvolvimento (driver sqlite) nada disto é necessário: as tabelas
-- equivalentes são criadas sozinhas por public/api/lib/esquema_sqlite.php.
--
-- Toda tabela de dados tem user_id e toda consulta da API filtra por ele.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  login       VARCHAR(40)  NOT NULL,
  senha_hash  VARCHAR(255) NOT NULL,
  criado_em   INT UNSIGNED NOT NULL,
  sessao_ver    INT UNSIGNED NOT NULL DEFAULT 0,     -- sobe na troca do autenticador e derruba as sessões antigas
  totp_segredo  VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL, -- cifrado com a chave_2fa do config.php
  totp_ativo_em INT UNSIGNED NULL,
  totp_ultimo   BIGINT UNSIGNED NOT NULL DEFAULT 0,  -- último código aceito (impede reuso)
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_login (login)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Códigos de recuperação do 2FA: uso único, guardados só como resumo.
CREATE TABLE IF NOT EXISTS recovery_codes (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  resumo     CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  criado_em  INT UNSIGNED NOT NULL,
  usado_em   INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recovery_user_resumo (user_id, resumo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Contador "rev" por usuário: sobe a cada sincronização que grava algo.
CREATE TABLE IF NOT EXISTS revs (
  user_id  INT UNSIGNED    NOT NULL,
  rev      BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entries (
  user_id     INT UNSIGNED    NOT NULL,
  id          VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  data        CHAR(10)  CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  inicio      CHAR(5)   CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  fim         CHAR(5)   CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  processo    VARCHAR(120) NOT NULL,
  atividade   VARCHAR(300) NOT NULL,
  subiu       TINYINT(1)   NOT NULL DEFAULT 0,
  updated_at  BIGINT       NOT NULL,
  deleted     TINYINT(1)   NOT NULL DEFAULT 0,
  rev         BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, id),
  KEY ix_entries_user_rev (user_id, rev),
  KEY ix_entries_user_data (user_id, data, inicio)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS folgas (
  user_id     INT UNSIGNED NOT NULL,
  data        CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  motivo      VARCHAR(200) NOT NULL DEFAULT '',
  updated_at  BIGINT       NOT NULL,
  deleted     TINYINT(1)   NOT NULL DEFAULT 0,
  rev         BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, data),
  KEY ix_folgas_user_rev (user_id, rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS config (
  user_id     INT UNSIGNED NOT NULL,
  minimo      DECIMAL(7,2) NOT NULL,
  meta        DECIMAL(7,2) NOT NULL,
  nome        VARCHAR(40) NOT NULL DEFAULT '',
  updated_at  BIGINT       NOT NULL,
  rev         BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id),
  KEY ix_config_user_rev (user_id, rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cópia diária do estado completo de cada usuário (cron.php mantém 90 dias).
CREATE TABLE IF NOT EXISTS snapshots (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  dia        CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  criado_em  INT UNSIGNED NOT NULL,
  dados      LONGTEXT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_snapshots_user_dia (user_id, dia)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Logins errados (limite por IP e por login).
CREATE TABLE IF NOT EXISTS login_attempts (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chave      VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  criado_em  INT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY ix_login_attempts_chave (chave, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
