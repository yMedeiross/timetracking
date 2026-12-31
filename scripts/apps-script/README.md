# Backup no Google Drive (Apps Script)

Este script roda sozinho, a cada 3 dias, na sua conta Google. Ele:

- baixa uma cópia completa dos dados do Time Tracking e guarda na pasta **Time Tracking — backups** do seu Drive, com o nome `backup_AAAA-MM-DD.json` (ficam os 60 mais recentes, cerca de 6 meses);
- mantém atualizada a planilha **Time Tracking — espelho**, com as abas `Lancamentos`, `Folgas` e `Config`;
- anota cada execução na aba `Registro` dessa planilha: data, quantidade de lançamentos e folgas, resultado (`OK` ou `FALHOU`) e detalhe. As linhas antigas nunca são apagadas;
- manda um e-mail para você **só se o backup falhar** ou vier vazio.

É a segunda cópia dos dados, fora do servidor. A terceira é o e-mail diário enviado pelo próprio servidor.

## Antes de começar

Você precisa de duas informações:

1. **O endereço do sistema**, por exemplo `https://seudominio.com.br/horas` (precisa ser `https`).
2. **O token de exportação**: o valor de `export_token` no arquivo `api/config.php` do servidor.

O token é uma senha. Não cole em e-mail, chat nem no código do script.

## Instalação (uma vez só)

1. Entre em <https://script.google.com> com a conta Google que vai guardar os backups e clique em **Novo projeto**.
2. Dê um nome ao projeto, por exemplo `Time Tracking backup`.
3. Apague o que estiver no editor e cole todo o conteúdo do arquivo `Backup.gs` desta pasta. Salve (Ctrl+S).
4. Clique na engrenagem **Configurações do projeto**, no menu da esquerda. Em **Propriedades do script**, clique em **Adicionar propriedade do script** e crie:

   | Propriedade | Valor |
   |---|---|
   | `TT_URL` | o endereço do sistema |
   | `TT_TOKEN` | o token de exportação |

   Opcionais: `TT_PASTA` (outro nome para a pasta do Drive) e `TT_EMAIL` (outro e-mail para os avisos; o padrão é o seu).
   Clique em **Salvar propriedades do script**.
5. Volte ao **Editor**. No seletor de função, no alto, escolha `executarBackup` e clique em **Executar**.
6. Na primeira vez o Google pede autorização. Clique em **Revisar permissões**, escolha sua conta, depois **Avançado** e **Acessar (nome do projeto)**, e por fim **Permitir**. O script pede acesso ao Drive, às Planilhas, ao envio de e-mail e a chamar o endereço do sistema.
7. Confira no Drive: deve existir a pasta **Time Tracking — backups** com o arquivo `backup_` do dia e a planilha **Time Tracking — espelho**, com uma linha `OK` na aba `Registro`.
8. De volta ao editor, escolha a função `instalarGatilho` e clique em **Executar**. A partir daí o backup roda a cada 3 dias, entre 21h e 22h.

Para conferir depois: menu **Acionadores** (o relógio) mostra o gatilho, e **Execuções** mostra o resultado de cada vez. A aba `Registro` da planilha traz o mesmo histórico.

Já usava a versão diária? Cole o `Backup.gs` novo por cima do antigo, salve e execute `instalarGatilho` de novo: ele troca o gatilho.

## Como restaurar os dados

1. Abra a planilha **Time Tracking — espelho** no Drive.
2. **Arquivo > Fazer download > Microsoft Excel (.xlsx)**.
3. No Time Tracking, clique em **Juntar planilhas** e escolha o arquivo baixado. Um resumo mostra o que vai entrar antes de gravar.
4. Se o que você procura foi removido no sistema, marque **Trazer de volta** no resumo. Depois clique em **Juntar**.

Juntar só acrescenta ou atualiza: nada do que está no sistema é apagado, e repetir não duplica. As metas (`Config`) não são restauradas.

Para voltar a um dia específico, use o `backup_AAAA-MM-DD.json` daquele dia: ele tem os mesmos dados e pode ser convertido de volta por quem dá suporte ao sistema.

## Se algo der errado

| Aviso recebido | O que fazer |
|---|---|
| "Faltam as propriedades TT_URL e/ou TT_TOKEN" | Refazer o passo 4. |
| "O servidor respondeu 403" | O token não confere. Copie de novo o `export_token` do `config.php` para `TT_TOKEN`. |
| "O servidor respondeu 404" ou "não é JSON" | O endereço em `TT_URL` está errado. Use o endereço da página do sistema, sem `/api` no fim. |
| "O servidor respondeu 500" | Problema no servidor. Tente mais tarde; se continuar, avise quem dá suporte. |
| "veio sem lançamentos, mas a planilha espelho tem…" | O script se recusou a apagar a planilha. Confira no sistema se os lançamentos sumiram antes de fazer qualquer coisa. |

## Trocar o token ou desligar

- **Trocar o token**: altere `export_token` no `config.php` do servidor e depois `TT_TOKEN` nas propriedades do script.
- **Desligar o backup**: execute a função `removerGatilho`.

## Observações

- Não edite a planilha espelho à mão: ela é regravada a cada backup.
- As colunas são gravadas como texto (menos `Horas`, `Minimo` e `Meta`) para o Google não alterar datas, horários e números de processo.
- O script guarda nas propriedades os identificadores da pasta e da planilha (`TT_PASTA_ID`, `TT_PLANILHA_ID_…`). Se você apagar a pasta ou a planilha, ele cria outras na execução seguinte.
