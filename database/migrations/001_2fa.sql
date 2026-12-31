-- Login em duas etapas (2FA). Importe UMA vez, no phpMyAdmin, com o banco selecionado,
-- se o banco foi criado com o schema.sql anterior ao 2FA (7 tabelas).
-- Banco criado com o schema.sql atual (8 tabelas) já tem tudo isto e não precisa.
-- Se aparecer "#1060 - Nome da coluna duplicado", a migração já tinha sido feita.

ALTER TABLE users
  ADD COLUMN sessao_ver    INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN totp_segredo  VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN totp_ativo_em INT UNSIGNED NULL,
  ADD COLUMN totp_ultimo   BIGINT UNSIGNED NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS recovery_codes (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  resumo     CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  criado_em  INT UNSIGNED NOT NULL,
  usado_em   INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recovery_user_resumo (user_id, resumo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
