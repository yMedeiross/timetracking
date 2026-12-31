<?php
/**
 * Modelo de configuração da instância.
 *
 * Copie para "config.php" (na mesma pasta, direto no servidor) e preencha.
 * O config.php real NUNCA vai para o Git nem é enviado pelo script de publicação.
 *
 * Para gerar os tokens: php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
 */
return [
    // Banco de dados. Em produção (cPanel): mysql. Em desenvolvimento: sqlite.
    'db' => [
        'driver'  => 'mysql',          // 'mysql' ou 'sqlite'
        'host'    => 'localhost',
        'porta'   => 3306,
        'banco'   => '',               // ex.: usuario_timetracking
        'usuario' => '',
        'senha'   => '',
        // Só para sqlite: caminho do arquivo, de preferência FORA da pasta publicada.
        // As tabelas são criadas sozinhas na primeira chamada.
        'arquivo' => '',
    ],

    // Token do backup (cabeçalho X-Export-Token em GET api/export). Mínimo de 32 caracteres.
    // Vazio = exportação desligada.
    'export_token' => '',

    // Token para criar o primeiro usuário (POST api/setup). Mínimo de 32 caracteres.
    // Depois de criar o usuário, pode deixar vazio.
    'setup_token' => '',

    // Chave que protege o login em duas etapas no banco. Obrigatória: sem ela ninguém entra. Mínimo de 32 caracteres.
    // NÃO troque depois de criar o usuário: o aplicativo autenticador e os códigos de recuperação deixariam de valer.
    'chave_2fa' => '',

    // E-mail diário do cron.php (CSV + JSON em anexo).
    'mail_to'   => '',                 // quem recebe
    'mail_from' => '',                 // remetente: use um endereço do próprio domínio da hospedagem

    // Dados da instância (white label), entregues à interface em GET api/session.
    'instancia' => [
        'nomeApp'    => 'Time Tracking',
        'atividades' => [
            'Peticionamento',
            'Análise dos autos',
        ],
    ],

    // Fuso usado em datas de snapshot, e-mail e exportação.
    'fuso' => 'America/Sao_Paulo',

    // Opcional: pasta só deste sistema para os arquivos de sessão, fora da pasta publicada
    // (ex.: /home/USUARIO/timetracking_sessoes). Em hospedagem compartilhada evita que a
    // limpeza de sessões de outros sites derrube o login. Vazio = padrão do PHP.
    'sessao_dir' => '',
];
