# Time Tracking

Controle de horas por atividade, com metas mensais e dashboard. Feito para quem precisa registrar o tempo gasto em cada processo ou tarefa e acompanhar quanto falta para fechar o mês.

Hoje o sistema é um único arquivo (`index.html`) que roda direto no navegador, sem instalação e sem servidor.

## Funcionalidades

**Lançar**
- Registro com data, início, fim, nº do processo e atividade
- Atalhos de duração (+15 min, +30 min, +45 min, +1h) e "Minuto rápido" (`00:45`, `1h20`, `24`)
- Autocomplete de atividades e de processos já usados
- Aviso de sobreposição de horários
- Lista por dia ou por mês, com marcação "Subiu" para o que já foi lançado no sistema oficial

**Dashboard**
- Horas do mês contra o mínimo e a meta
- Média por dia, média necessária nos dias restantes, horas para repor e quanto falta
- Feriados calculados automaticamente e folgas manuais, que redistribuem a meta
- Calendário do mês e gráfico da semana
- Exportação em CSV

**Dados**
- Salvos no navegador (`localStorage`)
- Opcionalmente gravados em `horas.xlsx` numa pasta escolhida (Chrome ou Edge)
- Backup diário em `backups/`, importação e junção de planilhas

## Como usar

1. Baixe o `index.html` e abra no Chrome ou no Edge.
2. Clique no nome ao lado de "Olá" para dizer como quer ser chamado.
3. Opcional: em "Escolher pasta de dados", aponte a pasta onde a planilha e os backups serão gravados.

A leitura e a escrita de planilhas usam a biblioteca [SheetJS](https://sheetjs.com/) carregada por CDN, então é preciso internet na primeira abertura.

## Estrutura

```
index.html    aplicação completa (HTML, CSS, JS e fontes embutidas)
README.md
.gitignore
```

## Configuração atual

| Item | Valor | Onde muda |
|---|---|---|
| Mínimo mensal | 120h | aba `Config` do `horas.xlsx` |
| Meta mensal | 140h | aba `Config` do `horas.xlsx` |
| Feriados | nacionais + São Paulo (cidade e estado) | função `feriados()` |
| Atividades sugeridas | lista fixa + as já usadas | constante `ATIVIDADES` |

## Roadmap

- [ ] Versão web hospedada, com publicação por FTP
- [ ] Dados gravados no servidor, com cópia no Google Drive
- [ ] Login de usuário
- [ ] Tela para editar mínimo, meta, feriados e atividades
- [ ] Separar o `index.html` em arquivos de CSS e JS

## Privacidade

Planilhas, backups e credenciais estão no `.gitignore` e não devem ser versionados: os lançamentos contêm números de processo e descrições de atividade.

## Autor

[Vinicius Medeiros](https://www.linkedin.com/in/vinimmedeiros/)
