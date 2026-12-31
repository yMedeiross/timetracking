/**
 * Time Tracking — backup no Google Drive, a cada 3 dias.
 *
 * Roda sozinho na conta Google do dono:
 *  1. chama GET <url>/api/export com o cabeçalho X-Export-Token;
 *  2. grava backup_AAAA-MM-DD.json numa pasta do Drive (mantém os 60 mais recentes);
 *  3. atualiza a planilha "Time Tracking — espelho" (abas Lancamentos, Folgas e Config),
 *     no formato que o botão "Juntar planilhas" do sistema lê depois de baixada como .xlsx;
 *  4. anota cada execução na aba "Registro" da planilha: data, quantidades e resultado;
 *  5. avisa o dono por e-mail só quando falha.
 *
 * A URL e o token ficam nas Propriedades do script, nunca neste código.
 * Instalação: veja o README.md desta pasta.
 *
 * Propriedades do script:
 *   TT_URL    endereço do sistema, ex.: https://seudominio.com.br/horas   (obrigatória)
 *   TT_TOKEN  o export_token do config.php do servidor                   (obrigatória)
 *   TT_PASTA  nome da pasta no Drive (opcional; padrão "Time Tracking — backups")
 *   TT_EMAIL  quem recebe os avisos (opcional; padrão: o dono do script)
 */

var TT_PASTA_PADRAO = 'Time Tracking — backups';
var TT_PLANILHA = 'Time Tracking — espelho';
var TT_MANTER = 60;      // arquivos guardados: cerca de 6 meses
var TT_DIAS = 3;         // intervalo entre os backups
var TT_ABA_REGISTRO = 'Registro';
var TT_FUSO = 'America/Sao_Paulo';

/** Função principal: é ela que o gatilho chama. */
function executarBackup() {
  try {
    var cfg = lerConfiguracao_();
    var dados = buscarExport_(cfg);
    var pasta = obterPasta_(cfg.pasta);
    var us = dados.json.usuarios, espelhos = [], i;
    for (i = 0; i < us.length; i++) {
      espelhos.push(abrirEspelho_(pasta, us[i], us.length > 1));
      conferirVazio_(espelhos[i], us[i]); // antes de gravar qualquer coisa
    }
    var nome = gravarJson_(pasta, dados.texto);
    for (i = 0; i < us.length; i++) atualizarEspelho_(espelhos[i], us[i]);
    limparAntigos_(pasta);
    for (i = 0; i < us.length; i++) registrar_(espelhos[i], us[i].entries.length, us[i].folgas.length, 'OK', nome);
    console.log('Backup concluído: ' + nome);
  } catch (e) {
    console.error(e);
    registrarFalha_(e);
    avisar_(e);
    throw e; // também aparece como falha na lista de execuções
  }
}

/** Rode uma vez, à mão, para criar o gatilho (a cada 3 dias, entre 21h e 22h). Rodar de novo troca o gatilho antigo. */
function instalarGatilho() {
  lerConfiguracao_(); // falha cedo se faltar URL ou token
  var gatilhos = ScriptApp.getProjectTriggers();
  for (var i = 0; i < gatilhos.length; i++) {
    if (gatilhos[i].getHandlerFunction() === 'executarBackup') ScriptApp.deleteTrigger(gatilhos[i]);
  }
  ScriptApp.newTrigger('executarBackup').timeBased().everyDays(TT_DIAS).atHour(21).inTimezone(TT_FUSO).create();
  console.log('Gatilho instalado. O backup roda a cada ' + TT_DIAS + ' dias, entre 21h e 22h.');
}

/** Remove o gatilho. */
function removerGatilho() {
  var gatilhos = ScriptApp.getProjectTriggers();
  for (var i = 0; i < gatilhos.length; i++) {
    if (gatilhos[i].getHandlerFunction() === 'executarBackup') ScriptApp.deleteTrigger(gatilhos[i]);
  }
  console.log('Gatilho removido.');
}

/* ---------- internas ---------- */

function lerConfiguracao_() {
  var p = PropertiesService.getScriptProperties();
  var url = (p.getProperty('TT_URL') || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
  var token = (p.getProperty('TT_TOKEN') || '').trim();
  if (!url || !token) {
    throw new Error('Faltam as propriedades TT_URL e/ou TT_TOKEN (Configurações do projeto > Propriedades do script).');
  }
  if (!/^https:\/\//i.test(url)) {
    throw new Error('TT_URL precisa começar com https:// para o token não trafegar sem criptografia.');
  }
  return { url: url, token: token, pasta: (p.getProperty('TT_PASTA') || '').trim() || TT_PASTA_PADRAO };
}

function buscarExport_(cfg) {
  var resp = UrlFetchApp.fetch(cfg.url + '/api/export', {
    method: 'get',
    headers: { 'X-Export-Token': cfg.token },
    muteHttpExceptions: true,
    followRedirects: false
  });
  var status = resp.getResponseCode();
  if (status !== 200) {
    throw new Error('O servidor respondeu ' + status + ' em /api/export' +
      (status === 403 ? ' (token recusado: confira TT_TOKEN e o export_token do config.php).' : '.'));
  }
  var texto = resp.getContentText('UTF-8');
  var json;
  try {
    json = JSON.parse(texto);
  } catch (e) {
    throw new Error('A resposta de /api/export não é JSON. Confira a TT_URL.');
  }
  if (!json || !Array.isArray(json.usuarios) || json.usuarios.length === 0) {
    throw new Error('O backup veio vazio (nenhum usuário). Nada foi gravado.');
  }
  for (var i = 0; i < json.usuarios.length; i++) {
    var u = json.usuarios[i];
    if (!u || !Array.isArray(u.entries) || !Array.isArray(u.folgas)) {
      throw new Error('O backup veio em formato inesperado. Nada foi gravado.');
    }
  }
  return { texto: texto, json: json };
}

function obterPasta_(nome) {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('TT_PASTA_ID');
  if (id) {
    try {
      var pasta = DriveApp.getFolderById(id);
      if (!pasta.isTrashed()) return pasta;
    } catch (e) { /* pasta apagada: cria outra */ }
  }
  var achadas = DriveApp.getFoldersByName(nome);
  var nova = achadas.hasNext() ? achadas.next() : DriveApp.createFolder(nome);
  p.setProperty('TT_PASTA_ID', nova.getId());
  return nova;
}

function gravarJson_(pasta, texto) {
  var nome = 'backup_' + Utilities.formatDate(new Date(), TT_FUSO, 'yyyy-MM-dd') + '.json';
  var existentes = pasta.getFilesByName(nome);
  if (existentes.hasNext()) {
    existentes.next().setContent(texto); // segunda execução no mesmo dia: atualiza o arquivo
  } else {
    pasta.createFile(nome, texto, 'application/json');
  }
  return nome;
}

/** Mantém só os TT_MANTER arquivos backup_*.json mais recentes (os demais vão para a lixeira). */
function limparAntigos_(pasta) {
  var arquivos = [];
  var it = pasta.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (/^backup_\d{4}-\d{2}-\d{2}\.json$/.test(f.getName())) arquivos.push(f);
  }
  arquivos.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  for (var i = TT_MANTER; i < arquivos.length; i++) arquivos[i].setTrashed(true);
}

function obterPlanilha_(pasta, nome, chave) {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty(chave);
  if (id) {
    try {
      if (!DriveApp.getFileById(id).isTrashed()) return SpreadsheetApp.openById(id);
    } catch (e) { /* planilha apagada: cria outra */ }
  }
  var achadas = pasta.getFilesByName(nome);
  var ss;
  if (achadas.hasNext()) {
    ss = SpreadsheetApp.openById(achadas.next().getId());
  } else {
    ss = SpreadsheetApp.create(nome);
    DriveApp.getFileById(ss.getId()).moveTo(pasta);
  }
  p.setProperty(chave, ss.getId());
  return ss;
}

function dataBr_(iso) {
  var p = String(iso).split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

function abrirEspelho_(pasta, usuario, varios) {
  return obterPlanilha_(pasta, varios ? TT_PLANILHA + ' — ' + usuario.login : TT_PLANILHA, 'TT_PLANILHA_ID_' + usuario.login);
}

/** Recusa um backup sem lançamentos quando a planilha tem: algo está errado no sistema. */
function conferirVazio_(ss, usuario) {
  var abaL = ss.getSheetByName('Lancamentos');
  var tinha = abaL ? Math.max(0, abaL.getLastRow() - 1) : 0;
  if (usuario.entries.length === 0 && tinha > 0) {
    throw new Error('O backup de "' + usuario.login + '" veio sem lançamentos, mas a planilha espelho tem ' + tinha +
      '. A planilha NÃO foi alterada. Confira o sistema antes de qualquer coisa.');
  }
}

/** Acrescenta uma linha na aba Registro. As linhas antigas nunca são apagadas. */
function registrar_(ss, lancamentos, folgas, resultado, detalhe) {
  var aba = ss.getSheetByName(TT_ABA_REGISTRO);
  if (!aba) {
    aba = ss.insertSheet(TT_ABA_REGISTRO);
    aba.appendRow(['Data', 'Lançamentos', 'Folgas', 'Resultado', 'Detalhe']);
    aba.setFrozenRows(1);
  }
  aba.appendRow([Utilities.formatDate(new Date(), TT_FUSO, 'dd/MM/yyyy HH:mm'), lancamentos, folgas, resultado, detalhe]);
}

/** Anota a falha em toda planilha espelho que já existe. Se nem isso der, fica o e-mail. */
function registrarFalha_(erro) {
  try {
    var props = PropertiesService.getScriptProperties().getProperties();
    for (var k in props) {
      if (k.indexOf('TT_PLANILHA_ID_') !== 0) continue;
      try {
        if (!DriveApp.getFileById(props[k]).isTrashed()) registrar_(SpreadsheetApp.openById(props[k]), '', '', 'FALHOU', String(erro && erro.message || erro));
      } catch (e) { console.error('Não foi possível anotar a falha na planilha: ' + e); }
    }
  } catch (e) { console.error(e); }
}

/**
 * Regrava as três abas de dados com o estado atual.
 * A aba Registro não é tocada aqui.
 * Tudo vai como texto (menos Horas, Minimo e Meta) para o Google não converter
 * datas, horas nem números de processo.
 */
function atualizarEspelho_(ss, usuario) {
  var lanc = usuario.entries.map(function (e) {
    return [dataBr_(e.data), e.inicio, e.fim, Number(e.horas), e.processo, e.atividade, e.subiu ? 'Sim' : 'Não', e.id, e.updatedAt ? String(e.updatedAt) : ''];
  });
  escreverAba_(ss, 'Lancamentos', ['Data', 'Início', 'Fim', 'Horas', 'Processo', 'Atividade', 'Subiu', 'ID', 'Versão'], lanc, [4]);

  var folgas = usuario.folgas.map(function (f) { return [dataBr_(f.data), f.motivo]; });
  escreverAba_(ss, 'Folgas', ['Data', 'Motivo'], folgas, []);

  var c = usuario.config || {};
  escreverAba_(ss, 'Config', ['Minimo', 'Meta'], [[Number(c.minimo) || 120, Number(c.meta) || 140]], [1, 2]);

  // remove a aba vazia criada junto com a planilha
  var abas = ss.getSheets();
  for (var i = 0; i < abas.length; i++) {
    var n = abas[i].getName();
    if (n !== 'Lancamentos' && n !== 'Folgas' && n !== 'Config' && n !== TT_ABA_REGISTRO && abas[i].getLastRow() === 0 && ss.getSheets().length > 3) {
      ss.deleteSheet(abas[i]);
    }
  }
  SpreadsheetApp.flush();
}

/** colunasNumero: posições (1 = primeira) que ficam como número; o resto é texto puro. */
function escreverAba_(ss, nome, cabecalho, linhas, colunasNumero) {
  var aba = ss.getSheetByName(nome) || ss.insertSheet(nome);
  aba.clearContents();
  var total = linhas.length + 1;
  var largura = cabecalho.length;
  if (aba.getMaxRows() < total) aba.insertRowsAfter(aba.getMaxRows(), total - aba.getMaxRows());
  if (aba.getMaxColumns() < largura) aba.insertColumnsAfter(aba.getMaxColumns(), largura - aba.getMaxColumns());

  aba.getRange(1, 1, aba.getMaxRows(), largura).setNumberFormat('@');
  for (var i = 0; i < colunasNumero.length; i++) {
    aba.getRange(2, colunasNumero[i], Math.max(1, aba.getMaxRows() - 1), 1).setNumberFormat('0.00');
  }
  aba.getRange(1, 1, 1, largura).setValues([cabecalho]).setFontWeight('bold');
  if (linhas.length) aba.getRange(2, 1, linhas.length, largura).setValues(linhas);
  aba.setFrozenRows(1);
}

function avisar_(erro) {
  try {
    var p = PropertiesService.getScriptProperties();
    var para = (p.getProperty('TT_EMAIL') || '').trim() || Session.getEffectiveUser().getEmail();
    if (!para) return;
    MailApp.sendEmail(
      para,
      'Time Tracking — o backup no Drive falhou',
      'O backup do Time Tracking no Google Drive não foi concluído.\n\n' +
      'Motivo: ' + (erro && erro.message ? erro.message : String(erro)) + '\n\n' +
      'Os backups anteriores continuam na pasta do Drive. ' +
      'Para tentar de novo, abra o projeto no Apps Script e execute a função executarBackup.'
    );
  } catch (e) {
    console.error('Não foi possível enviar o aviso por e-mail: ' + e);
  }
}
