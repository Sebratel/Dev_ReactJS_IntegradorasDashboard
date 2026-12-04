import { useRef, useState } from 'react';
import {
  useAnaliticoAtendimento, useAnaliticoCx, useAnaliticoCxCruzado, useAnaliticoDisparos,
  useAnaliticoHsm, useAnaliticoHsmFalhas, useAnaliticoIaComercial, useAnaliticosFiltros, useAnaliticoTags,
} from '../api';
import { CORES, ComboChart } from '../components/charts';
import { useAlturaNoCromo } from '../components/cromo';
import { Filtro, FiltroPeriodo, usePeriodoPadrao, useFiltros } from '../components/SlicerBar';
import { Tabela } from '../components/tables';
import { Icone } from '../components/Icone';
import { Erro, Kpi, Legenda, Loading, Vazio, Visual } from '../components/ui';
import { BotaoInsights } from '../components/InsightsIA';
import {
  Aviso, BarraOkNok, BarrasTempo, COR_FAMILIA, CartaoGrupo, ColunasHora, Donut,
  Funil, Jornada, Leituras, ListaBarras, Pilulas, Proporcao, Secao,
} from '../components/analiticos';
import { dataBr, horaBr, hmsSeg, int, pct } from '../format';

/**
 * As três telas que a aplicação `dev_ReactJs_DashboardUX` mostra hoje.
 *
 * Lá o analítico de atendimento e o de HSM são RASPADOS da interface web do
 * MatrixGO com Playwright e o CX vem da API do Data Hub (com token e limite de
 * requisição); depois o CSV é parseado no navegador. Os três já existem prontos no
 * MariaDB, atualizados até hoje, então aqui é SQL direto — sem navegador, sem CSV
 * e sem token, que é o "de forma automática" pedido. Ver `model/analiticos.js`.
 */

function FaixaKpis({ itens, refFaixa = null }) {
  return (
    <div className="kpi-faixa" ref={refFaixa}>
      {itens.map((k) => <Kpi key={k.label} value={k.value} label={k.label} desc={k.desc} title={k.title} />)}
    </div>
  );
}

function Painel({ titulo, sub, consulta, dados, colunas, ordemInicial, className = 'v-tabela', actions = null }) {
  return (
    <Visual className={className} title={titulo} sub={sub} actions={actions} flush>
      {consulta.isLoading ? <Loading />
        : consulta.isError ? <Erro erro={consulta.error} />
        : !dados?.length ? <Vazio />
        : <Tabela dados={dados.map((d, i) => ({ ...d, __key: `${d.chave}-${i}` }))} colunas={colunas} ordemInicial={ordemInicial} />}
    </Visual>
  );
}

/**
 * Card de altura automática, para as telas que rolam.
 *
 * As outras onze telas do dashboard derivam a altura de `--util`, para caber numa
 * tela sem rolagem. Estas três rolam de propósito (decisão do usuário em
 * 08/09/2026, por fidelidade à app de origem), então prender o card a uma fração
 * da tela só cortaria conteúdo por dentro — cada card ocupa o que precisa.
 */
function Card({ titulo, sub, consulta, children, actions = null, vazio = false }) {
  return (
    <Visual className="v-auto" title={titulo} sub={sub} actions={actions}>
      {consulta?.isLoading ? <Loading />
        : consulta?.isError ? <Erro erro={consulta.error} />
        : vazio ? <Vazio />
        : children}
    </Visual>
  );
}

/** Coluna de barra de dados sobre o maior valor da própria coluna. */
const colBarra = (key, titulo, fmt = int) => ({ key, titulo, fmt, databar: { cor: CORES.gold600 } });

/** Segundos -> "3min 20s" / "1h 12m", como a app original escreve. */
function tempoCurto(seg) {
  if (seg === null || seg === undefined || seg <= 0) return '—';
  const m = Math.floor(seg / 60);
  const s = Math.round(seg % 60);
  if (m < 60) return m ? `${m}min ${s}s` : `${s}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

// -------------------------------------------------------------- ATENDIMENTO

export function AnaliticoAtendimento() {
  const padrao = usePeriodoPadrao();
  const { valores, definir, definirVarios, limpar, lista, temFiltro } = useFiltros({ de: padrao.de, ate: padrao.ate });
  const periodo = { de: valores.de, ate: valores.ate };
  const filtros = {
    ...periodo,
    status: lista('status'),
    canal: lista('canal'),
    ativoReceptivo: lista('ativoReceptivo'),
  };

  const opcoes = useAnaliticosFiltros(periodo);
  const consulta = useAnaliticoAtendimento(filtros);
  const d = consulta.data;
  const k = d?.kpis || {};

  const refKpis = useRef(null);
  useAlturaNoCromo(refKpis, '--h-kpis');

  return (
    <div className="page rola">
      <div className="filtros">
        <span className="rotulo">Filtros</span>
        <FiltroPeriodo de={valores.de} ate={valores.ate} onChange={(de, ate) => { definirVarios({ de, ate }); }} />
        <Filtro nome="Status" opcoes={opcoes.data?.status || []} marcados={lista('status')} onChange={(v) => definir('status', v)} />
        <Filtro nome="Canal" opcoes={opcoes.data?.canal || []} marcados={lista('canal')} onChange={(v) => definir('canal', v)} />
        <Filtro nome="Ativo/Receptivo" opcoes={opcoes.data?.ativoReceptivo || []} marcados={lista('ativoReceptivo')} onChange={(v) => definir('ativoReceptivo', v)} />
        {temFiltro && <button type="button" className="limpar" onClick={limpar}>Limpar filtros</button>}
      </div>

      <FaixaKpis
        refFaixa={refKpis}
        itens={[
          { label: 'Atendimentos', value: int(k.total ?? 0), desc: 'Total no período' },
          { label: 'Finalizados', value: int(k.finalizados ?? 0), desc: k.total ? `${pct(k.finalizados / k.total, 1)} do total` : '—' },
          { label: 'Transferidos', value: int(k.transferidos ?? 0), desc: 'Inclui fila prioritária' },
          { label: 'Automáticos', value: int(k.automatico ?? 0), desc: 'Status "Automático"' },
          { label: 'Por inatividade', value: int(k.inatividade ?? 0), desc: 'Cliente não respondeu' },
          { label: 'Sem tag', value: int(k.semTag ?? 0), desc: k.total ? `${pct(k.semTag / k.total, 1)} sem categoria` : '—' },
        ]}
      />

      <Aviso tom="neutro">
        <b>{int(k.passouSuporte ?? 0)}</b> atendimentos passaram por Suporte ou Financeiro no bot antes de
        encerrar · <b>{int(k.isaTotal ?? 0)}</b> foram encerrados automaticamente pela ISA
        {k.total ? ` (${pct(k.isaTotal / k.total, 1)} do total)` : ''}
      </Aviso>

      <Visual
        className="v-grafico"
        title="Atendimentos por dia"
        sub="Total e finalizados"
        actions={<BotaoInsights visual="analiticos-atendimento:geral" titulo="Analítico de Atendimento" filtros={filtros} />}
      >
        {consulta.isLoading ? <Loading />
          : consulta.isError ? <Erro erro={consulta.error} />
          : !d?.porDia?.length ? <Vazio />
          : (
            <>
              <Legenda itens={[{ label: 'Total', cor: CORES.gold }, { label: 'Finalizados', cor: CORES.primary }]} />
              <ComboChart
                data={d.porDia}
                barras={[
                  { key: 'total', nome: 'Total', cor: CORES.gold },
                  { key: 'finalizados', nome: 'Finalizados', cor: CORES.primary },
                ]}
              />
            </>
          )}
      </Visual>

      {/* ---------------- o que o bot resolveu ---------------- */}
      <Secao
        titulo="Resolução pelo bot"
        sub="Quanto a ISA fecha sozinha, em quais assuntos, e quanto ainda chega a um atendente."
      >
        <div className="grid linha-dupla">
          <CartaoGrupo
            titulo="Encerramentos ISA · Suporte Técnico"
            total={d?.isa?.total ?? 0}
            sub={d?.isa?.pct !== null && d?.isa?.pct !== undefined
              ? `${pct(d.isa.pct, 1)} dos atendimentos encerrados automaticamente pela ISA`
              : 'sem dados no período'}
            itens={d?.isa?.categorias}
            cor={CORES.primary}
          />
          <CartaoGrupo
            titulo="Marketing e MelhorPlano"
            total={d?.marketing?.total ?? 0}
            sub={d?.marketing?.pct !== null && d?.marketing?.pct !== undefined
              ? `${pct(d.marketing.pct, 1)} dos atendimentos · tags de campanha`
              : 'sem dados no período'}
            itens={d?.marketing?.itens?.slice(0, 8)}
            cor={CORES.gold600}
            vazio="Nenhuma tag de campanha no período. Elas existem na base desde jan/2026, mas em janelas específicas."
          />
        </div>

        {d?.efetividade && (
          <Proporcao
            titulo="Efetividade automática"
            valor={d.efetividade.taxa}
            sub={`${int(d.efetividade.automatico)} de ${int(k.total)} sem nenhum agente`}
            cor={CORES.gold}
            blocos={[
              { chave: 'Automático', n: d.efetividade.automatico, pct: k.total ? d.efetividade.automatico / k.total : 0, cor: CORES.gold },
              { chave: 'Misto', n: d.efetividade.misto, pct: k.total ? d.efetividade.misto / k.total : 0, cor: CORES.orange },
              { chave: 'Humano', n: d.efetividade.humano, pct: k.total ? d.efetividade.humano / k.total : 0, cor: CORES.primary },
              { chave: 'Notificação', n: d.efetividade.notificacao, pct: k.total ? d.efetividade.notificacao / k.total : 0, cor: CORES.blue },
            ]}
          />
        )}
      </Secao>

      {/* ---------------- motivo e composição ---------------- */}
      <Secao
        titulo="Motivo do contato e desfecho"
        sub="O assunto vem das tags: as ISA_* de pedido, as de menu e as de transbordo para humano. As tags de controle (encerramento, início, erro) ficam de fora — elas dizem o que o bot fez, não o que o cliente queria."
      >
        <div className="grid linha-dupla">
          <Card
            titulo="Motivo do contato"
            sub={`${d?.motivos?.length ? d.motivos.length - 1 : 0} assuntos distintos no período`}
            consulta={consulta}
            vazio={!d?.motivos?.length}
          >
            <ListaBarras
              itens={d?.motivos}
              max={12}
              corDe={(i) => COR_FAMILIA[i.familia] || CORES.gold}
            />
          </Card>

          <Card titulo="Status dos atendimentos" sub="Composição dos desfechos" consulta={consulta} vazio={!d?.porStatus?.length}>
            <Donut dados={d?.porStatus || []} />
          </Card>
        </div>

        <Card
          titulo="Volume de entradas por hora"
          sub="Hora de entrada no atendimento — mostra o pico de demanda do dia"
          consulta={consulta}
          vazio={!d?.porHora?.length}
        >
          <ColunasHora horas={d?.porHora} />
        </Card>
      </Secao>

      {/* ---------------- jornada e recorrência ---------------- */}
      <Secao
        titulo="Jornada e recorrência"
        sub="Cada linha é um caminho distinto de tags — a sequência que o cliente percorreu no bot — com o desfecho mais comum daquele caminho."
      >
        <Card
          titulo="Jornada do cliente no bot"
          sub="Caminho de cliques, do mais frequente ao menos"
          consulta={consulta}
          vazio={!d?.jornada?.length}
        >
          <Jornada caminhos={d?.jornada} max={12} />
          {/* O recorte precisa estar à vista: sem ele a lista passa por completa,
              e quem procura um caminho pequeno conclui que ele não existe. */}
          {d?.jornadaResumo?.caminhos > d?.jornadaResumo?.mostrados && (
            <Aviso tom="neutro">
              Esta lista mostra os <b>{int(d.jornadaResumo.mostrados)}</b> caminhos mais
              frequentes, de <b>{int(d.jornadaResumo.caminhos)}</b> combinações distintas no
              período — os outros {int(d.jornadaResumo.caminhos - d.jornadaResumo.mostrados)}{' '}
              somam {int(d.jornadaResumo.atendimentos - d.jornadaResumo.atendimentosMostrados)}{' '}
              atendimentos e ficam de fora, aqui e no CSV. Para contar um assunto inteiro, use
              os cartões de motivo e de encerramento, que somam todas as combinações.
            </Aviso>
          )}
        </Card>

        <div className="grid linha-dupla">
          <Card
            titulo="Perfil de recorrência"
            sub={d?.recorrencia?.total
              ? `${int(d.recorrencia.total)} atendimentos com recorrência registrada`
              : 'sem recorrência no período'}
            consulta={consulta}
            vazio={!d?.porRecorrencia?.length}
          >
            <Pilulas itens={d?.porRecorrencia} base={d?.recorrencia?.total} />
            <Aviso tom="neutro">
              A base grava a ocorrência no nome — <code>Reincidente (1)</code>, <code>(2)</code>, <code>(3)</code>.
              Aqui elas somam no mesmo grupo; a app de origem compara o nome exato e só conta as sem número.
            </Aviso>
          </Card>

          <Card titulo="Canal e tipo de atendimento" consulta={consulta} vazio={!d?.porCanal?.length}>
            <div className="an-secao">
              <h3>Canal</h3>
              {/* Os dois `nomeExport` existem porque este cartao tem DOIS
                  conjuntos: sem rotulo os botoes sairiam ambos como "CSV" e
                  gerariam o mesmo nome de arquivo. */}
              <ListaBarras
                itens={d?.porCanal?.map((c) => ({ ...c, pct: k.total ? c.n / k.total : null }))}
                max={6}
                nomeExport="Canal"
              />
              <h3>Tipo</h3>
              <ListaBarras
                itens={d?.porTipo?.map((t) => ({ ...t, pct: k.total ? t.n / k.total : null }))}
                max={6}
                corDe={(_, i) => [CORES.gold, CORES.orange, CORES.primary, CORES.blue][i % 4]}
                nomeExport="Tipo"
              />
            </div>
          </Card>
        </div>
      </Secao>

      {/* ---------------- tempos e leituras ---------------- */}
      <Secao titulo="Tempos e leituras" sub="Onde o tempo é gasto, e o que os números do período dizem.">
        <div className="grid linha-dupla">
          <Card
            titulo="Tempo médio de atendimento por status"
            sub="Média da duração, entre os que têm tempo registrado"
            consulta={consulta}
            vazio={!d?.tempoPorStatus?.length}
          >
            <BarrasTempo itens={d?.tempoPorStatus} fmt={tempoCurto} />
          </Card>

          <Painel
            titulo="Por fila"
            sub="Espera e atendimento médios de cada fila"
            className="v-auto"
            consulta={consulta}
            dados={d?.porFila?.slice(0, 12)}
            ordemInicial={{ key: 'n', dir: 'desc' }}
            colunas={[
              { key: 'chave', titulo: 'Fila', align: 'left', largura: 240 },
              colBarra('n', 'Atend.'),
              { key: 'esperaSeg', titulo: 'Espera', fmt: hmsSeg },
              { key: 'atendimentoSeg', titulo: 'Atendimento', fmt: hmsSeg },
            ]}
          />
        </div>

        <Card
          titulo="Leituras automáticas"
          sub="Contas fixas sobre os números desta tela — não é a leitura de IA, que fica no botão Insights do gráfico"
          consulta={consulta}
          vazio={!d?.insights}
        >
          <Leituras itens={leiturasDoAtendimento(d, k)} />
        </Card>
      </Secao>
    </div>
  );
}

/**
 * As seis leituras da app original, recalculadas sobre os agregados do servidor.
 *
 * Cada uma cita o número que a sustenta — leitura sem número é opinião. As que
 * dão zero são descartadas pelo componente, para o card não virar uma lista de
 * "nada aconteceu".
 */
function leiturasDoAtendimento(d, k) {
  if (!d?.insights) return [];
  const i = d.insights;
  const total = k.total || 1;
  return [
    {
      titulo: 'Inatividade noturna',
      valor: i.inatividadeNoturna,
      cor: CORES.critico,
      gravidade: 'critico',
      texto: `${int(i.inatividadeNoturna)} atendimentos entre 0h e 6h terminaram por inatividade — o cliente abre e não responde fora do horário comercial.`,
    },
    {
      titulo: 'Custo da inatividade',
      valor: i.mediaInatividadeSeg || 0,
      cor: CORES.orange,
      gravidade: 'atencao',
      texto: `Cada atendimento encerrado por inatividade ocupa o bot por ${tempoCurto(i.mediaInatividadeSeg)} em média, sem resolver nada.`,
    },
    {
      titulo: 'Resolução automática',
      valor: i.tipoAutomatico,
      cor: CORES.green,
      gravidade: 'positivo',
      texto: `${int(i.tipoAutomatico)} atendimentos (${pct(i.tipoAutomatico / total, 1)}) foram do tipo Automático — resolvidos sem nenhum agente.`,
    },
    {
      titulo: 'Passagem pelo suporte no bot',
      valor: i.passouSuporte,
      cor: CORES.primary,
      gravidade: 'atencao',
      texto: `${int(i.passouSuporte)} clientes passaram por Suporte ou Financeiro no bot antes de encerrar.`,
    },
    {
      titulo: 'Sem tag: lacuna de análise',
      valor: i.semTag,
      cor: CORES.blue,
      gravidade: 'atencao',
      texto: `${int(i.semTag)} atendimentos (${pct(i.semTag / total, 1)}) não receberam tag — sem ela não há como saber o motivo real do contato.`,
    },
    {
      titulo: 'Reincidência',
      valor: i.reincidentes,
      cor: CORES.nativeRed,
      gravidade: 'atencao',
      texto: `${int(i.reincidentes)} contatos são reincidentes ou rechamadas (${pct(i.reincidentes / total, 1)} do período) — problema que não fechou na primeira interação.`,
    },
  ];
}

// ---------------------------------------------------------------------- TAGS

/** Onde a tag é contada na aba Atendimento (`usoNaTela` no servidor). */
const ROTULO_USO = {
  motivo: 'Motivo do contato',
  controle: 'Controle (fora)',
  bot: 'Bot (fora)',
  marketing: 'Marketing',
  cx: 'CX',
};
const ROTULO_FAMILIA = {
  isa: 'ISA', humano: 'Transbordo', menu: 'Menu/atendente', marketing: 'Marketing', cx: 'CX', bot: 'Bot',
};
const foraDosCartoes = (t) => t.uso === 'controle' || t.uso === 'bot';
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** `AAAA-MM-DD` -> `DD/MM/AAAA` sem passar por Date: `new Date('2026-11-27')` é meia-noite UTC e vira 26/11 aqui. */
const dataCurta = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—');
const pctPequeno = (v) => (!v ? '—' : v < 0.001 ? '<0,1%' : pct(v, 1));

/**
 * Toda tag do período, sem regra de exclusão.
 *
 * A aba Atendimento reparte as tags em cartões e descarta as de controle e as de
 * bot — de propósito, porque `ISA_GERAL_ENCERRAMENTO` afogaria o motivo do
 * contato. O efeito colateral apareceu em 03/12/2026: `ISA_IA_COMERCIAL`, nova e
 * com sete atendimentos, não aparecia em lugar nenhum, e a pergunta "por que não
 * acho essa tag?" não tinha resposta na tela. Aqui cada tag tem uma linha, e a
 * coluna "Contada em" responde onde ela entra na outra aba.
 *
 * Mesmos filtros da aba Atendimento, para o total e o "sem tag" baterem.
 */
export function AnaliticoTags() {
  const padrao = usePeriodoPadrao();
  const { valores, definir, definirVarios, limpar, lista, temFiltro } = useFiltros({ de: padrao.de, ate: padrao.ate });
  const periodo = { de: valores.de, ate: valores.ate };
  const filtros = {
    ...periodo,
    status: lista('status'),
    canal: lista('canal'),
    ativoReceptivo: lista('ativoReceptivo'),
  };

  const opcoes = useAnaliticosFiltros(periodo);
  const consulta = useAnaliticoTags(filtros);
  const d = consulta.data;

  // filtros locais da tabela: recortam as linhas, não a consulta
  const [busca, setBusca] = useState('');
  const [uso, setUso] = useState('');
  const [familia, setFamilia] = useState('');
  const [comSemUso, setComSemUso] = useState(false);

  const refKpis = useRef(null);
  useAlturaNoCromo(refKpis, '--h-kpis');

  const usadas = d?.tags || [];
  const todas = comSemUso ? [...usadas, ...(d?.semUso || [])] : usadas;
  const termo = semAcento(busca.trim());
  const linhas = todas.filter((t) => (!uso || t.uso === uso)
    && (!familia || t.familia === familia)
    && (!termo || semAcento(t.chave).includes(termo) || semAcento(t.label).includes(termo)));

  const fora = usadas.filter(foraDosCartoes);
  const novas = usadas.filter((t) => t.nova);
  const catalogo = d?.catalogo;
  const temFiltroLocal = busca || uso || familia || comSemUso;

  return (
    <div className="page rola">
      <div className="filtros">
        <span className="rotulo">Filtros</span>
        <FiltroPeriodo de={valores.de} ate={valores.ate} onChange={(de, ate) => { definirVarios({ de, ate }); }} />
        <Filtro nome="Status" opcoes={opcoes.data?.status || []} marcados={lista('status')} onChange={(v) => definir('status', v)} />
        <Filtro nome="Canal" opcoes={opcoes.data?.canal || []} marcados={lista('canal')} onChange={(v) => definir('canal', v)} />
        <Filtro nome="Ativo/Receptivo" opcoes={opcoes.data?.ativoReceptivo || []} marcados={lista('ativoReceptivo')} onChange={(v) => definir('ativoReceptivo', v)} />
        {temFiltro && <button type="button" className="limpar" onClick={limpar}>Limpar filtros</button>}
      </div>

      <FaixaKpis
        refFaixa={refKpis}
        itens={[
          {
            label: 'Tags no período',
            value: int(usadas.length),
            desc: catalogo?.disponivel ? `${int(novas.length)} cadastradas desde ${dataCurta(d?.novaDesde)}` : 'Tags distintas usadas',
          },
          {
            label: 'Atendimentos com tag',
            value: int(d?.comTag ?? 0),
            desc: d?.total ? `${pct(d.comTag / d.total, 1)} de ${int(d.total)}` : '—',
          },
          {
            label: 'Sem tag',
            value: int(d?.semTag?.n ?? 0),
            desc: d?.semTag ? `${int(d.semTag.notificacao)} notificação · ${int(d.semTag.humano)} humano` : '—',
            title: 'Disparos (Notificação) nunca recebem tag; atendimentos que vão direto para um atendente quase nunca recebem.',
          },
          {
            label: 'Fora dos cartões',
            value: int(fora.length),
            desc: 'Controle e bot: só aparecem aqui',
            title: 'Tags que a aba Atendimento descarta de propósito — encerramento, início de fluxo, erro, reboot. Só aparecem nesta aba e dentro da Jornada.',
          },
          {
            label: 'Cadastradas sem uso',
            value: catalogo?.disponivel ? int(d?.semUso?.length ?? 0) : '—',
            desc: catalogo?.disponivel ? 'No MatrixGO, sem atendimento no período' : 'Cadastro indisponível',
          },
        ]}
      />

      <Aviso tom="neutro">
        Toda tag que aparece nos atendimentos do período, sem regra de exclusão. <b>Contada em</b> diz
        onde ela entra na aba Atendimento: as de <b>controle</b> e de <b>bot</b> não entram em nenhum
        cartão de lá. A base traz toda tag usada; o cadastro do MatrixGO acrescenta a data de cadastro
        e as tags que ninguém usou.
      </Aviso>
      {catalogo && !catalogo.disponivel && (
        <Aviso>
          Cadastro de tags do MatrixGO indisponível ({catalogo.erro}). As contagens vêm da base e estão
          completas; faltam só a data de cadastro e as tags sem uso.
        </Aviso>
      )}

      <Card
        titulo="Todas as tags"
        sub="Atendimentos com a tag, uma vez cada, por tipo · clique no cabeçalho para ordenar · o CSV leva as linhas filtradas"
        consulta={consulta}
        vazio={!usadas.length && !d?.semUso?.length}
      >
        <div className="an-filtros-card">
          <input type="text" placeholder="Buscar tag…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <select value={uso} onChange={(e) => setUso(e.target.value)}>
            <option value="">Contada em: todas</option>
            {Object.entries(ROTULO_USO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={familia} onChange={(e) => setFamilia(e.target.value)}>
            <option value="">Grupo: todos</option>
            {Object.entries(ROTULO_FAMILIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label
            className={`an-check${catalogo?.disponivel ? '' : ' desligado'}`}
            title={catalogo?.disponivel ? undefined : 'Precisa do cadastro de tags do MatrixGO, que não respondeu'}
          >
            <input
              type="checkbox"
              checked={comSemUso}
              disabled={!catalogo?.disponivel}
              onChange={(e) => setComSemUso(e.target.checked)}
            />
            Incluir cadastradas sem uso ({int(d?.semUso?.length ?? 0)})
          </label>
          {temFiltroLocal && (
            <button
              type="button"
              className="an-mais"
              onClick={() => { setBusca(''); setUso(''); setFamilia(''); setComSemUso(false); }}
            >
              limpar
            </button>
          )}
          <span className="an-conta">{int(linhas.length)} tag(s)</span>
        </div>

        <div className="an-tabela-wrap alta">
          {!linhas.length ? <Vazio texto="Nenhuma tag para estes filtros" /> : (
            <Tabela
              nomeExport="Tags"
              dados={linhas.map((t) => ({ ...t, __key: `${t.semUso ? 'cad' : 'uso'}-${t.chave}` }))}
              ordemInicial={{ key: 'n', dir: 'desc' }}
              colunas={[
                {
                  key: 'chave',
                  titulo: 'Tag',
                  align: 'left',
                  fmt: (v, t) => (
                    <span className="an-tag-nome" title={`${v}${t.cod ? ` · código ${t.cod} no MatrixGO` : ''}`}>
                      <span className="an-corta">{v}</span>
                      {t.nova && <span className="an-nova">nova</span>}
                    </span>
                  ),
                },
                {
                  key: 'uso',
                  titulo: 'Contada em',
                  align: 'left',
                  fmt: (v) => ROTULO_USO[v] || v,
                  corFundo: (t) => (foraDosCartoes(t) ? CORES.fundoNeutro : null),
                },
                { key: 'familia', titulo: 'Grupo', align: 'left', fmt: (v) => ROTULO_FAMILIA[v] || v },
                colBarra('n', 'Atend.'),
                { key: 'pct', titulo: '% do total', fmt: pctPequeno },
                { key: 'automatico', titulo: 'Automático', fmt: int },
                { key: 'misto', titulo: 'Misto', fmt: int },
                { key: 'humano', titulo: 'Humano', fmt: int },
                { key: 'notificacao', titulo: 'Notificação', fmt: int },
                {
                  key: 'junto',
                  titulo: 'Anda junto com',
                  align: 'left',
                  fmt: (v) => <span className="an-corta largo" title={v}>{v}</span>,
                },
                { key: 'cadastro', titulo: 'Cadastro', align: 'center', fmt: dataCurta },
              ]}
            />
          )}
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------- IA COMERCIAL

/** Cor por grupo de desfecho, na ordem fixa da marca: atendente, sem atendente, fila. */
const COR_GRUPO_IA = { atendente: CORES.gold, sem: CORES.orange, fila: CORES.ink };
/** `AAAA-MM-DD HH:MM:SS` -> `DD/MM HH:MM`, sem passar por Date. */
const diaHora = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : '—');
const minutosCurto = (m) => (m === null || m === undefined ? '—' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`);

/**
 * Monitor da IA de vendas: quem entrou no agente de IA que a ISA aciona e não
 * chegou a um atendente (pedido de 03/12/2026: "esses caras são um problema").
 *
 * A lista de casos é o centro da aba: o volume hoje é de poucos por semana, e o
 * que se faz com eles é abrir um a um no MatrixGO pelo protocolo. Os indicadores e
 * o gráfico dizem se o problema está crescendo.
 *
 * Só o período filtra: status e canal partiriam o funil ao meio.
 */
export function AnaliticoIaComercial() {
  const padrao = usePeriodoPadrao();
  const { valores, definirVarios, limpar, temFiltro } = useFiltros({ de: padrao.de, ate: padrao.ate });
  const filtros = { de: valores.de, ate: valores.ate };
  const consulta = useAnaliticoIaComercial(filtros);
  const d = consulta.data;

  const [desfecho, setDesfecho] = useState('');
  const [busca, setBusca] = useState('');

  const refKpis = useRef(null);
  useAlturaNoCromo(refKpis, '--h-kpis');

  const total = d?.total || 0;
  const casos = (d?.casos || []).filter((c) => (!desfecho || c.desfecho === desfecho)
    && (!busca.trim() || String(c.protocolo || '').includes(busca.trim()) || c.tags.toLowerCase().includes(busca.trim().toLowerCase())));
  const desfechosComCaso = (d?.porDesfecho || []).filter((x) => x.grupo !== 'atendente' && x.n > 0);

  return (
    <div className="page rola">
      <div className="filtros">
        <span className="rotulo">Filtros</span>
        <FiltroPeriodo de={valores.de} ate={valores.ate} onChange={(de, ate) => { definirVarios({ de, ate }); }} />
        {temFiltro && <button type="button" className="limpar" onClick={limpar}>Limpar filtros</button>}
      </div>

      <FaixaKpis
        refFaixa={refKpis}
        itens={[
          {
            label: 'Entraram na IA',
            value: int(total),
            desc: (d?.porEntrada || []).map((e) => `${int(e.n)} ${e.chave}`).join(' · ') || 'Nenhuma entrada no período',
          },
          {
            label: 'Foram para atendente',
            value: int(d?.atendente ?? 0),
            desc: total ? `${pct(d.atendente / total, 1)} · ${int(d.atendenteDepois)} só vistos na db_matrix` : '—',
            title: 'Inclui quem estava na fila na hora da carga e recebeu mensagem de atendente depois, segundo a db_matrix.',
          },
          {
            label: 'Sem atendente',
            value: int(d?.semAtendente ?? 0),
            desc: total ? `${pct(d.semAtendente / total, 1)} · erro, sem viabilidade, inatividade, IA` : '—',
            title: 'Entraram na IA e terminaram sem nenhuma mensagem de atendente, nem na analítica nem na db_matrix.',
          },
          {
            label: 'Na fila, sem resposta',
            value: int(d?.fila ?? 0),
            desc: 'Passados para a fila; nenhum atendente respondeu',
          },
        ]}
      />

      <Aviso tom="neutro">
        Entrada na IA = tag <code>ISA_IA_COMERCIAL</code> (atual), <code>ISA_MORPHEUS_COMERCIAL</code> ou{' '}
        <code>morpheus_ia_comercial</code>. <code>comercial_IA_inicio</code> fica de fora: é o bot do
        Departamento Pessoal. A base analítica é uma foto da carga diária, então quem aparece sem
        atendente é conferido na <code>db_matrix</code>, atualizada minuto a minuto.
      </Aviso>
      {d?.conferencia?.erro && (
        <Aviso>
          {d.conferencia.erro} Quem estava na fila na hora da carga pode ter sido atendido depois e
          aparecer aqui como sem resposta.
        </Aviso>
      )}

      <Visual className="v-grafico" title="Entradas por semana" sub="Semana começando na segunda-feira">
        {consulta.isLoading ? <Loading />
          : consulta.isError ? <Erro erro={consulta.error} />
          : !d?.porSemana?.length ? <Vazio texto="Ninguém entrou na IA comercial neste período" />
          : (
            <>
              <Legenda itens={[
                { label: 'Foram para atendente', cor: COR_GRUPO_IA.atendente },
                { label: 'Sem atendente', cor: COR_GRUPO_IA.sem },
                { label: 'Na fila, sem resposta', cor: COR_GRUPO_IA.fila },
              ]}
              />
              <ComboChart
                data={d.porSemana}
                barras={[
                  { key: 'atendente', nome: 'Foram para atendente', cor: COR_GRUPO_IA.atendente },
                  { key: 'sem', nome: 'Sem atendente', cor: COR_GRUPO_IA.sem },
                  { key: 'fila', nome: 'Na fila, sem resposta', cor: COR_GRUPO_IA.fila },
                ]}
              />
            </>
          )}
      </Visual>

      <div className="grid linha-dupla">
        <Card titulo="Desfecho" sub="Cada entrada uma vez, no desfecho mais forte" consulta={consulta} vazio={!total}>
          <ListaBarras
            itens={(d?.porDesfecho || []).filter((x) => x.n > 0).map((x) => ({ id: x.chave, chave: x.label, n: x.n, pct: x.pct, grupo: x.grupo }))}
            corDe={(i) => COR_GRUPO_IA[i.grupo]}
            nomeExport="Desfecho"
          />
        </Card>
        <Card
          titulo="Tabulação do vendedor"
          sub="De quem chegou a um atendente — o que ele registrou ao fechar"
          consulta={consulta}
          vazio={!d?.tabulacoes?.length}
        >
          <ListaBarras itens={d?.tabulacoes} corDe={() => CORES.gold} nomeExport="Tabulação" />
        </Card>
      </div>

      <Card
        titulo="Casos sem atendente"
        sub={d && d.casosTotal > d.casos.length
          ? `Os ${int(d.casos.length)} mais recentes de ${int(d.casosTotal)} — os indicadores contam todos`
          : 'Do mais recente ao mais antigo · procure o protocolo no MatrixGO'}
        consulta={consulta}
        vazio={!d?.casosTotal}
      >
        <div className="an-filtros-card">
          <input type="text" placeholder="Buscar protocolo ou tag…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <select value={desfecho} onChange={(e) => setDesfecho(e.target.value)}>
            <option value="">Desfecho: todos</option>
            {desfechosComCaso.map((x) => <option key={x.chave} value={x.chave}>{x.label} ({int(x.n)})</option>)}
          </select>
          {(busca || desfecho) && (
            <button type="button" className="an-mais" onClick={() => { setBusca(''); setDesfecho(''); }}>limpar</button>
          )}
          <span className="an-conta">{int(casos.length)} caso(s)</span>
        </div>
        <div className="an-tabela-wrap">
          {!casos.length ? <Vazio texto="Nenhum caso para estes filtros" /> : (
            <Tabela
              nomeExport="Casos sem atendente"
              dados={casos.map((c, i) => ({ ...c, __key: `${c.protocolo}-${i}` }))}
              ordemInicial={{ key: 'entrada', dir: 'desc' }}
              colunas={[
                { key: 'entrada', titulo: 'Entrada', align: 'left', fmt: diaHora },
                { key: 'protocolo', titulo: 'Protocolo', align: 'left', fmt: (v) => v || '—' },
                {
                  key: 'desfechoLabel',
                  titulo: 'Desfecho',
                  align: 'left',
                  corFundo: (c) => (c.desfecho === 'sem_viabilidade' ? CORES.fundoNeutro : CORES.fundoAtencao),
                },
                { key: 'status', titulo: 'Status na carga', align: 'left' },
                { key: 'msgCliente', titulo: 'Msg cliente', fmt: int },
                { key: 'msgIa', titulo: 'Msg IA', fmt: int },
                { key: 'duracaoMin', titulo: 'Duração', fmt: minutosCurto },
                { key: 'tagEntrada', titulo: 'Entrada por', align: 'left' },
                { key: 'tags', titulo: 'Tags', align: 'left', fmt: (v) => <span className="an-corta largo" title={v}>{v}</span> },
              ]}
            />
          )}
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------- HSM

export function AnaliticoHsm() {
  const padrao = usePeriodoPadrao();
  const { valores, definir, definirVarios, limpar, lista, temFiltro } = useFiltros({ de: padrao.de, ate: padrao.ate });
  const periodo = { de: valores.de, ate: valores.ate };
  const filtros = { ...periodo, template: lista('template'), categoria: lista('categoria') };

  // qual motivo de não entrega está aberto; null = nenhum
  const [motivoAberto, setMotivoAberto] = useState(null);

  const opcoes = useAnaliticosFiltros(periodo);
  const consulta = useAnaliticoHsm(filtros);
  // só busca o detalhamento quando alguém abre um motivo
  const falhas = useAnaliticoHsmFalhas({ ...filtros, motivo: motivoAberto }, !!motivoAberto);
  // os disparos do n8n: a outra metade do funil, que não depende dos filtros de template
  const disp = useAnaliticoDisparos({ ...periodo, fluxo: lista('fluxo') });
  const d = consulta.data;
  const k = d?.kpis || {};
  const dp = disp.data;
  const dk = dp?.kpis || {};

  const refKpis = useRef(null);
  useAlturaNoCromo(refKpis, '--h-kpis');

  return (
    <div className="page rola">
      <div className="filtros">
        <span className="rotulo">Filtros</span>
        <FiltroPeriodo de={valores.de} ate={valores.ate} onChange={(de, ate) => { definirVarios({ de, ate }); }} />
        <Filtro nome="Template" opcoes={opcoes.data?.template || []} marcados={lista('template')} onChange={(v) => definir('template', v)} />
        <Filtro nome="Categoria" opcoes={opcoes.data?.categoria || []} marcados={lista('categoria')} onChange={(v) => definir('categoria', v)} />
        {/* o fluxo só recorta a seção do n8n: a Meta não conhece esse conceito */}
        <Filtro nome="Fluxo n8n" opcoes={opcoes.data?.fluxo || []} marcados={lista('fluxo')} onChange={(v) => definir('fluxo', v)} />
        {temFiltro && <button type="button" className="limpar" onClick={limpar}>Limpar filtros</button>}
      </div>

      <FaixaKpis
        refFaixa={refKpis}
        itens={[
          { label: 'Enviadas', value: int(k.enviadas ?? 0), desc: `${k.diasComEnvio ?? 0} dias com envio` },
          { label: 'Entregues', value: int(k.entregues ?? 0), desc: k.taxaEntrega === null || k.taxaEntrega === undefined ? '—' : `${pct(k.taxaEntrega, 1)} das enviadas` },
          {
            label: 'Lidas',
            value: int(k.lidas ?? 0),
            desc: k.taxaLeituraDoEntregue ? `${pct(k.taxaLeituraDoEntregue, 1)} do entregue` : '—',
            title: k.taxaLeitura ? `${pct(k.taxaLeitura, 1)} do total enviado` : undefined,
          },
          { label: 'Não entregues', value: int(k.falhas ?? 0), desc: k.enviadas ? `${pct(k.falhas / k.enviadas, 1)} de falha` : '—' },
        ]}
      />

      <Visual
        className="v-grafico"
        title="Mensagens por dia"
        sub="Enviadas, entregues e lidas"
        actions={<BotaoInsights visual="analiticos-hsm:geral" titulo="Mensagens HSM" filtros={filtros} />}
      >
        {consulta.isLoading ? <Loading />
          : consulta.isError ? <Erro erro={consulta.error} />
          : !d?.porDia?.length ? <Vazio />
          : (
            <>
              <Legenda
                itens={[
                  { label: 'Enviadas', cor: CORES.gold },
                  { label: 'Entregues', cor: CORES.primary },
                  { label: 'Lidas', cor: CORES.ink, linha: true },
                ]}
              />
              <ComboChart
                data={d.porDia}
                barras={[
                  { key: 'enviadas', nome: 'Enviadas', cor: CORES.gold },
                  { key: 'entregues', nome: 'Entregues', cor: CORES.primary },
                ]}
                linhas={[{ key: 'lidas', nome: 'Lidas', cor: CORES.ink }]}
              />
            </>
          )}
      </Visual>

      {/* ---------------- funil de entrega ---------------- */}
      <Secao
        titulo="Funil de entrega"
        sub="Cada etapa é medida sobre o ENVIADO, que é a base que não muda de degrau para degrau — é o que deixa as etapas comparáveis entre si."
      >
        <div className="grid linha-dupla">
          <Card titulo="Enviadas → Entregues → Lidas" consulta={consulta} vazio={!d?.funil?.length}>
            <Funil etapas={d?.funil} />
          </Card>
          <Card titulo="Distribuição por status da mensagem" sub="Como a plataforma classificou cada disparo" consulta={consulta} vazio={!d?.porStatus?.length}>
            <ListaBarras
              itens={d?.porStatus}
              max={10}
              corDe={(i) => (i.entregou ? CORES.green : CORES.critico)}
            />
          </Card>
        </div>
      </Secao>

      {/* ---------------- desempenho por template ---------------- */}
      <Secao
        titulo="Desempenho por template"
        sub="A taxa de ENTREGA mede o cadastro do número e a política da Meta; a de LEITURA mede o interesse de quem recebeu. Separar as duas é o que distingue template ruim de público ruim."
      >
        <Painel
          titulo="Por template"
          sub="Ordenado por volume enviado"
          className="v-auto"
          consulta={consulta}
          dados={d?.porTemplate}
          ordemInicial={{ key: 'enviadas', dir: 'desc' }}
          colunas={[
            { key: 'chave', titulo: 'Template', align: 'left', largura: 250 },
            { key: 'categoria', titulo: 'Categoria', align: 'left', largura: 96 },
            colBarra('enviadas', 'Enviadas'),
            { key: 'entregues', titulo: 'Entregues', fmt: int },
            {
              key: 'taxaEntrega',
              titulo: '% entrega',
              fmt: (v) => (v === null ? '—' : pct(v, 1)),
              // polaridade: verde bate a régua de 85%, atenção abaixo dela
              corFundo: (r) => (r.taxaEntrega === null ? null : r.taxaEntrega >= 0.85 ? CORES.fundoPositivo : CORES.fundoAtencao),
            },
            { key: 'lidas', titulo: 'Lidas', fmt: int },
            { key: 'taxaLeitura', titulo: '% leitura', fmt: (v) => (v === null ? '—' : pct(v, 1)) },
            { key: 'falhas', titulo: 'Não entregues', fmt: (v) => (v ? int(v) : '—') },
          ]}
        />

        <div className="grid linha-dupla">
          <Painel
            titulo="Evolução por data"
            sub="Volume e taxas de cada dia"
            className="v-auto"
            consulta={consulta}
            dados={d?.porDia}
            colunas={[
              { key: 'label', titulo: 'Data', align: 'left', largura: 74 },
              colBarra('enviadas', 'Enviadas'),
              { key: 'entregues', titulo: 'Entregues', fmt: int },
              { key: 'taxaEntrega', titulo: '% entrega', fmt: (v) => (v === null ? '—' : pct(v, 1)) },
              { key: 'lidas', titulo: 'Lidas', fmt: int },
              { key: 'taxaLeitura', titulo: '% leitura', fmt: (v) => (v === null ? '—' : pct(v, 1)) },
            ]}
          />
          <Card titulo="Por categoria" sub="Como a Meta classifica o template" consulta={consulta} vazio={!d?.porCategoria?.length}>
            <ListaBarras itens={d?.porCategoria} max={8} />
          </Card>
        </div>
      </Secao>

      {/* ---------------- motivos de não entrega ---------------- */}
      <Secao
        titulo="Motivos de não entrega"
        sub="O motivo é o próprio status devolvido pela plataforma. Clique num motivo para ver as mensagens que caíram nele."
      >
        <Card
          titulo="Motivos"
          sub={`${int(k.falhas ?? 0)} mensagens não entregues no período`}
          consulta={consulta}
          vazio={!d?.falhas?.length}
        >
          <div className="an-barras">
            {(d?.falhas || []).map((f) => (
              <div
                key={f.chave}
                className={`an-barra an-clicavel${motivoAberto === f.chave ? ' an-selecionado' : ''}`}
                onClick={() => setMotivoAberto(motivoAberto === f.chave ? null : f.chave)}
              >
                <div className="an-barra-lbl" title={f.chave}>{f.chave}</div>
                <div className="an-barra-trilha">
                  <div
                    className="an-barra-preenche"
                    style={{ width: `${Math.max((f.n / (d.falhas[0]?.n || 1)) * 100, 1.5)}%`, background: CORES.critico }}
                  />
                </div>
                <div className="an-barra-n">{int(f.n)}</div>
                <div className="an-barra-pct">{f.pct === null ? '' : pct(f.pct, 0)}</div>
              </div>
            ))}
          </div>

          {motivoAberto && (
            <>
              <Aviso tom="neutro">
                Mostrando as mensagens mais recentes com o motivo <b>{motivoAberto}</b>
                {falhas.data ? ` — ${int(falhas.data.length)} de ${int((d?.falhas || []).find((f) => f.chave === motivoAberto)?.n ?? 0)}` : ''}
              </Aviso>
              <div className="an-tabela-wrap">
                {falhas.isLoading ? <Loading />
                  : falhas.isError ? <Erro erro={falhas.error} />
                  : !falhas.data?.length ? <Vazio />
                  : (
                    <Tabela
                      dados={falhas.data.map((f, i) => ({ ...f, __key: `${f.protocolo}-${i}` }))}
                      colunas={[
                        { key: 'enviadaEm', titulo: 'Enviada', align: 'left', fmt: (v) => `${dataBr(v)} ${horaBr(v)}` },
                        { key: 'template', titulo: 'Template', align: 'left', largura: 200 },
                        { key: 'contato', titulo: 'Contato', align: 'left', largura: 150 },
                        { key: 'telefone', titulo: 'Telefone', align: 'left' },
                        { key: 'protocolo', titulo: 'Protocolo', align: 'left' },
                      ]}
                    />
                  )}
              </div>
            </>
          )}
        </Card>
      </Secao>

      {/* ---------------- os disparos do n8n ---------------- */}
      <Secao
        titulo="Disparos automáticos · n8n"
        sub="A outra metade do funil. As seções acima vêm do relatório da META (o que ela entregou e o cliente leu); esta vem da tabela do n8n no MariaDB (o que a automação conseguiu pedir). São etapas em sequência, não o mesmo número visto de dois jeitos."
      >
        <Aviso tom="neutro">
          A Meta reporta <b>todo</b> HSM da conta — inclusive o que sai da mão de um atendente — e o
          n8n só as automações dele. No período, <b>{int(k.enviadas ?? 0)}</b> mensagens na Meta contra
          {' '}<b>{int(dk.disparos ?? 0)}</b> disparos do n8n. Por isso os totais das duas seções não
          fecham entre si, e não deveriam.
        </Aviso>

        {disp.isLoading ? <Loading texto="Consultando os disparos do n8n…" />
          : disp.isError ? <Erro erro={disp.error} />
          : !dp ? <Vazio />
          : (
            <>
              <FaixaKpis
                itens={[
                  { label: 'Disparos (n8n)', value: int(dk.disparos ?? 0), desc: `${dk.fluxos ?? 0} automação(ões) no período` },
                  { label: 'Pedido aceito', value: int(dk.sucesso ?? 0), desc: dk.taxaSucesso === null || dk.taxaSucesso === undefined ? '—' : `${pct(dk.taxaSucesso, 1)} dos disparos` },
                  { label: 'Erro no disparo', value: int(dk.erros ?? 0), desc: 'Token, contato já em atendimento…' },
                  {
                    label: 'Confirmados pela Meta',
                    value: int(dk.naMeta ?? 0),
                    desc: dk.disparos ? `${pct(dk.naMeta / dk.disparos, 1)} apareceram no relatório` : '—',
                  },
                ]}
              />

              <Painel
                titulo="Por automação"
                sub="Cada fluxo do n8n, o que ele pediu e o que a Meta confirmou"
                className="v-auto"
                consulta={disp}
                dados={dp.porFluxo}
                ordemInicial={{ key: 'disparos', dir: 'desc' }}
                colunas={[
                  {
                    key: 'chave',
                    titulo: 'Fluxo n8n',
                    align: 'left',
                    largura: 250,
                    // o fluxo de CX ganha destaque: é o que tem tela própria
                    corFundo: (r) => (r.ehCx ? CORES.fundoPositivo : null),
                  },
                  colBarra('disparos', 'Disparos'),
                  { key: 'sucesso', titulo: 'Aceitos', fmt: int },
                  {
                    key: 'taxaSucesso',
                    titulo: '% aceite',
                    fmt: (v) => (v === null ? '—' : pct(v, 1)),
                    corFundo: (r) => (r.taxaSucesso === null ? null : r.taxaSucesso >= 0.85 ? CORES.fundoPositivo : CORES.fundoAtencao),
                  },
                  { key: 'naMeta', titulo: 'Na Meta', fmt: (v) => (v ? int(v) : '—') },
                  { key: 'taxaReconciliacao', titulo: '% na Meta', fmt: (v) => (v === null || v === 0 ? '—' : pct(v, 1)) },
                  { key: 'entregues', titulo: 'Entregues', fmt: (v) => (v ? int(v) : '—') },
                  { key: 'lidas', titulo: 'Lidas', fmt: (v) => (v ? int(v) : '—') },
                  { key: 'cidades', titulo: 'Cidades', fmt: (v) => (v ? int(v) : '—') },
                ]}
              />

              <div className="grid linha-dupla">
                <Card
                  titulo="Disparos por dia"
                  sub="Aceitos e recusados no momento do pedido"
                  consulta={disp}
                  vazio={!dp.porDia?.length}
                >
                  <Legenda itens={[{ label: 'Aceitos', cor: CORES.gold }, { label: 'Erro', cor: CORES.critico }]} />
                  {/* o card é de altura automática, então a área do gráfico
                      precisa de uma altura própria — o AutoSizer mediria zero */}
                  <div style={{ height: 210 }}>
                    <ComboChart
                      data={dp.porDia}
                      barras={[
                        { key: 'sucesso', nome: 'Aceitos', cor: CORES.gold },
                        { key: 'erros', nome: 'Erro', cor: CORES.critico },
                      ]}
                    />
                  </div>
                </Card>

                <Card
                  titulo="Erros do disparo"
                  sub="Retorno da API na hora do pedido, agrupado pelo código"
                  consulta={disp}
                  vazio={!dp.erros?.length}
                >
                  <ListaBarras
                    itens={dp.erros.map((e) => ({
                      ...e,
                      label: `${e.codigoErro ? `[${e.codigoErro}] ` : ''}${e.chave}`
                        + (e.fluxos?.length > 1 ? ` · ${e.fluxos.length} fluxos` : ''),
                    }))}
                    max={8}
                    corDe={() => CORES.critico}
                  />
                </Card>
              </div>

              <Painel
                titulo="Qual template cada automação usa"
                sub="O mapa entre os dois relatórios. Um fluxo pode aparecer com mais de um template porque o mesmo protocolo recebe outras mensagens além da dele — o primeiro de cada fluxo é o template da automação."
                className="v-auto"
                consulta={disp}
                dados={dp.templates}
                ordemInicial={{ key: 'n', dir: 'desc' }}
                colunas={[
                  {
                    key: 'fluxo',
                    titulo: 'Fluxo n8n',
                    align: 'left',
                    largura: 230,
                    corFundo: (r) => (r.fluxo === dp.fluxoCx ? CORES.fundoPositivo : null),
                  },
                  { key: 'chave', titulo: 'Template na Meta', align: 'left', largura: 260 },
                  { key: 'categoria', titulo: 'Categoria', align: 'left', fmt: (v) => v || '—' },
                  colBarra('n', 'Mensagens'),
                ]}
              />
            </>
          )}
      </Secao>
    </div>
  );
}

// ----------------------------------------------------------------------- CX

export function AnaliticoCx() {
  const padrao = usePeriodoPadrao();
  const { valores, definir, definirVarios, limpar, lista, temFiltro } = useFiltros({ de: padrao.de, ate: padrao.ate });
  const periodo = { de: valores.de, ate: valores.ate };
  /**
   * Sem filtro de FLUXO: esta tela é a da pesquisa pós-instalação, e o servidor
   * fixa `cs_cx_72hrs`. O filtro existia e deixava a tela descrever sobretudo a
   * cobrança — três quartos dos disparos da tabela. A visão dos quatro fluxos
   * mudou para a tela de Mensagens HSM.
   */
  const filtros = { ...periodo, cidade: lista('cidade') };

  // filtros locais da lista de envios, como na app de origem
  const [busca, setBusca] = useState('');
  const [resultado, setResultado] = useState('');
  const [erroAberto, setErroAberto] = useState(null);

  const opcoes = useAnaliticosFiltros(periodo);
  const consulta = useAnaliticoCx(filtros);
  const cruzado = useAnaliticoCxCruzado(filtros);
  const d = consulta.data;
  const k = d?.kpis || {};
  const cz = cruzado.data;
  const r = cz?.resumo || {};

  const refKpis = useRef(null);
  useAlturaNoCromo(refKpis, '--h-kpis');

  const itensFiltrados = (cz?.itens || []).filter((i) => {
    if (resultado === 'gerado' && !i.gerado) return false;
    if (resultado === 'erro' && i.gerado) return false;
    if (resultado === 'ok' && i.resposta !== 'ok') return false;
    if (resultado === 'nok' && i.resposta !== 'nok') return false;
    if (resultado === 'semresposta' && i.resposta === 'ok') return false;
    if (erroAberto && i.motivoErro !== erroAberto) return false;
    const q = busca.trim().toLowerCase();
    if (q && ![i.cliente, i.telefone, i.protocolo, i.contrato, i.bairro, i.cidade]
      .join(' ').toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <div className="page rola">
      <div className="filtros">
        <span className="rotulo">Filtros</span>
        <FiltroPeriodo de={valores.de} ate={valores.ate} onChange={(de, ate) => { definirVarios({ de, ate }); }} />
        <Filtro nome="Cidade" opcoes={opcoes.data?.cidade || []} marcados={lista('cidade')} onChange={(v) => definir('cidade', v)} />
        <span className="filtro-fixo" title="Esta tela é da pesquisa pós-instalação. Os outros fluxos do n8n ficam em Mensagens HSM.">
          <Icone nome="cadeado" tamanho={11} /> fluxo <b>cs_cx_72hrs</b>
        </span>
        {temFiltro && <button type="button" className="limpar" onClick={limpar}>Limpar filtros</button>}
      </div>

      <FaixaKpis
        refFaixa={refKpis}
        itens={[
          { label: 'Disparos', value: int(k.disparos ?? 0), desc: `${k.cidades ?? 0} cidade(s) alcançada(s)` },
          { label: 'Sucesso', value: int(k.sucesso ?? 0), desc: k.taxaSucesso === null || k.taxaSucesso === undefined ? '—' : `${pct(k.taxaSucesso, 1)} dos disparos` },
          { label: 'Avaliações CX', value: int(k.avaliacoes ?? 0), desc: 'Respostas OK + NOK' },
          {
            label: 'CX Score',
            value: k.score === null || k.score === undefined ? '—' : pct(k.score, 1),
            desc: 'Satisfação pós-instalação',
          },
          {
            label: 'Taxa de resposta',
            value: k.taxaResposta === null || k.taxaResposta === undefined ? '—' : pct(k.taxaResposta, 1),
            desc: 'Respostas sobre disparos com sucesso',
          },
        ]}
      />

      <Aviso tom="neutro">
        Só o fluxo <b>cs_cx_72hrs</b> entra nesta tela — os outros três do n8n (cobrança, massiva e
        pix) estão em <b>Mensagens HSM</b>. A pesquisa é medida pelas tags <code>CS_CX_72HRS_OK</code>
        {' '}e <code>CS_CX_72HRS_NOK</code> do atendimento: quem responde gera um atendimento marcado
        no MatrixGO, e é daí que sai o CX Score.
      </Aviso>

      <Visual
        className="v-grafico"
        title="Disparos por dia"
        sub="A tabela guarda três fluxos do n8n — use o filtro para isolar o CX pós-instalação (cs_cx_72hrs)"
        actions={<BotaoInsights visual="analiticos-cx:geral" titulo="CX Pós-Instalação" filtros={filtros} />}
      >
        {consulta.isLoading ? <Loading />
          : consulta.isError ? <Erro erro={consulta.error} />
          : !d?.porDia?.length ? <Vazio />
          : (
            <>
              <Legenda itens={[{ label: 'Sucesso', cor: CORES.gold }, { label: 'Falha', cor: CORES.critico }]} />
              <ComboChart
                data={d.porDia}
                barras={[
                  { key: 'sucesso', nome: 'Sucesso', cor: CORES.gold },
                  { key: 'falha', nome: 'Falha', cor: CORES.critico },
                ]}
              />
            </>
          )}
      </Visual>

      {/* ---------------- a pesquisa ---------------- */}
      <Secao
        titulo="Customer Success · CX Score"
        sub="A satisfação de quem respondeu, e como ela se distribui pelos dias do período."
      >
        {k.avaliacoes ? (
          <Proporcao
            titulo="CX Score"
            valor={k.score}
            sub={`${int(k.ok)} OK · ${int(k.nok)} NOK · ${int(k.avaliacoes)} avaliações`}
            cor={k.score >= 0.8 ? CORES.green : k.score >= 0.5 ? CORES.orange : CORES.critico}
            blocos={[
              { chave: 'CX OK', n: k.ok, pct: k.avaliacoes ? k.ok / k.avaliacoes : 0, cor: CORES.green },
              { chave: 'CX NOK', n: k.nok, pct: k.avaliacoes ? k.nok / k.avaliacoes : 0, cor: CORES.critico },
            ]}
          />
        ) : (
          <Aviso>Nenhuma resposta de pesquisa no período — as tags CS_CX_72HRS não apareceram nestes dias.</Aviso>
        )}

        <div className="grid linha-dupla">
          <Card titulo="Respostas por dia" sub="Divisão entre OK e NOK em cada dia" consulta={consulta} vazio={!d?.respostas?.porDia?.length}>
            <BarraOkNok dias={d?.respostas?.porDia} />
          </Card>
          <Card
            titulo="Tags de pós-instalação"
            sub="O funil da pesquisa: quem recebeu, quem respondeu e como"
            consulta={consulta}
            vazio={!d?.tagsCx?.length}
          >
            <ListaBarras
              itens={d?.tagsCx?.map((t) => ({ ...t, pct: k.avaliacoes ? t.n / k.avaliacoes : null }))}
              max={8}
              corDe={(i) => (i.resultado === 'ok' ? CORES.green : i.resultado === 'nok' ? CORES.critico : CORES.blue)}
            />
          </Card>
        </div>
      </Secao>

      {/* ---------------- os disparos ---------------- */}
      <Secao
        titulo="Envios da pesquisa"
        sub="Cada automação do n8n, a cobertura geográfica e o que os erros de disparo dizem."
      >
        <div className="grid linha-dupla">
          <Painel
            titulo="Por fluxo"
            sub="Cada automação do n8n e sua taxa de sucesso"
            className="v-auto"
            consulta={consulta}
            dados={d?.porFluxo}
            ordemInicial={{ key: 'disparos', dir: 'desc' }}
            colunas={[
              { key: 'chave', titulo: 'Fluxo', align: 'left', largura: 250 },
              colBarra('disparos', 'Disparos'),
              { key: 'sucesso', titulo: 'Sucesso', fmt: int },
              { key: 'taxa', titulo: '% sucesso', fmt: (v) => (v === null ? '—' : pct(v, 1)) },
            ]}
          />
          <Painel
            titulo="Cobertura por cidade"
            className="v-auto"
            consulta={consulta}
            dados={d?.porCidade}
            ordemInicial={{ key: 'disparos', dir: 'desc' }}
            colunas={[
              { key: 'chave', titulo: 'Cidade', align: 'left', largura: 170 },
              colBarra('disparos', 'Disparos'),
              { key: 'sucesso', titulo: 'Sucesso', fmt: int },
              { key: 'taxa', titulo: '% sucesso', fmt: (v) => (v === null ? '—' : pct(v, 1)) },
            ]}
          />
        </div>

        <Painel
          titulo="Bairros com mais envios"
          sub="Os 25 maiores; o Billing_Collection não traz cidade nem bairro, e cai em '(sem bairro)'"
          className="v-auto"
          consulta={consulta}
          dados={d?.porBairro}
          ordemInicial={{ key: 'disparos', dir: 'desc' }}
          colunas={[
            { key: 'chave', titulo: 'Bairro · Cidade', align: 'left', largura: 280 },
            colBarra('disparos', 'Disparos'),
            { key: 'sucesso', titulo: 'Sucesso', fmt: int },
            { key: 'taxa', titulo: '% sucesso', fmt: (v) => (v === null ? '—' : pct(v, 1)) },
          ]}
        />
      </Secao>

      {/* ---------------- cruzamento ---------------- */}
      <Secao
        titulo="Disparo → atendimento → resposta"
        sub="Cada disparo é ligado ao atendimento que ele gerou (por protocolo e, quando falha, por telefone) e à resposta da pesquisa. É o que permite dizer quantos dos que receberam realmente responderam."
      >
        {cruzado.isLoading ? <Loading texto="Cruzando disparos com atendimentos…" />
          : cruzado.isError ? <Erro erro={cruzado.error} />
          : !cz ? <Vazio />
          : (
            <>
              <FaixaKpis
                itens={[
                  { label: 'Envios', value: int(r.disparos ?? 0), desc: `${int(r.gerados ?? 0)} geraram atendimento` },
                  { label: 'Erros no disparo', value: int(r.erros ?? 0), desc: r.disparos ? `${pct(r.erros / r.disparos, 1)} dos envios` : '—' },
                  { label: 'Localizados', value: int(r.localizados ?? 0), desc: `${int(r.porProtocolo ?? 0)} por protocolo · ${int(r.porTelefone ?? 0)} por telefone` },
                  { label: 'Responderam', value: int(r.respostas ?? 0), desc: `${int(r.ok ?? 0)} OK · ${int(r.nok ?? 0)} NOK` },
                  {
                    label: 'Score do disparo',
                    value: r.score === null || r.score === undefined ? '—' : pct(r.score, 1),
                    desc: 'Entre quem respondeu',
                  },
                ]}
              />

              {!!r.aguardandoJanela && (
                <Aviso>
                  <b>{int(r.aguardandoJanela)}</b> disparos são recentes e ainda estão dentro da janela de 72 h da
                  pesquisa — eles ficam fora da base da taxa de resposta, senão o período mais novo pareceria
                  sempre pior só por ser novo.
                </Aviso>
              )}

              {!!cz.erros?.length && (
                <Card titulo="Erros do disparo" sub="Agrupados pelo código de retorno; clique para filtrar a lista abaixo">
                  <div className="an-barras">
                    {cz.erros.map((e) => (
                      <div
                        key={e.id}
                        className={`an-barra an-clicavel${erroAberto === e.chave ? ' an-selecionado' : ''}`}
                        onClick={() => setErroAberto(erroAberto === e.chave ? null : e.chave)}
                      >
                        <div className="an-barra-lbl" title={e.chave}>
                          {e.codigos.map((c) => <code key={c} style={{ marginRight: 5 }}>{c}</code>)}
                          {e.chave}
                        </div>
                        <div className="an-barra-trilha">
                          <div
                            className="an-barra-preenche"
                            style={{ width: `${Math.max((e.n / (cz.erros[0]?.n || 1)) * 100, 1.5)}%`, background: CORES.critico }}
                          />
                        </div>
                        <div className="an-barra-n">{int(e.n)}</div>
                        <div className="an-barra-pct">{r.erros ? pct(e.n / r.erros, 0) : ''}</div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              <Card
                titulo="Sequência dos envios"
                sub={r.truncado
                  ? `Mostrando ${int(r.mostrando)} dos ${int(r.disparos)} envios do período — os indicadores acima consideram todos`
                  : `${int(r.disparos)} envios no período`}
              >
                <div className="an-filtros-card">
                  <input
                    type="text"
                    placeholder="Buscar cliente, telefone, protocolo, contrato ou bairro…"
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                  />
                  <select value={resultado} onChange={(e) => setResultado(e.target.value)}>
                    <option value="">Todos os resultados</option>
                    <option value="gerado">Atendimento gerado</option>
                    <option value="erro">Não gerado (erro)</option>
                    <option value="ok">Respondeu OK</option>
                    <option value="nok">Respondeu NOK</option>
                    <option value="semresposta">Sem resposta</option>
                  </select>
                  {(busca || resultado || erroAberto) && (
                    <button
                      type="button"
                      className="an-mais"
                      onClick={() => { setBusca(''); setResultado(''); setErroAberto(null); }}
                    >
                      limpar
                    </button>
                  )}
                  <span className="an-conta">{int(itensFiltrados.length)} linha(s)</span>
                </div>

                <div className="an-tabela-wrap">
                  {!itensFiltrados.length ? <Vazio texto="Nenhum envio para estes filtros" /> : (
                    <Tabela
                      dados={itensFiltrados.map((i, idx) => ({ ...i, __key: `${i.protocolo}-${idx}` }))}
                      colunas={[
                        { key: 'disparadoEm', titulo: 'Disparo', align: 'left', fmt: (v) => `${dataBr(v)} ${horaBr(v)}` },
                        { key: 'protocolo', titulo: 'Protocolo', align: 'left', fmt: (v) => v || '—' },
                        { key: 'cliente', titulo: 'Cliente', align: 'left', largura: 165 },
                        { key: 'cidade', titulo: 'Cidade', align: 'left', largura: 110 },
                        {
                          key: 'gerado',
                          titulo: 'Disparo',
                          align: 'center',
                          fmt: (v) => (v ? 'gerado' : 'erro'),
                          corFundo: (x) => (x.gerado ? CORES.fundoPositivo : CORES.fundoAtencao),
                        },
                        {
                          key: 'resposta',
                          titulo: 'Resposta CX',
                          align: 'center',
                          fmt: (v) => ROTULO_RESPOSTA[v] || v,
                          corFundo: (x) => (x.resposta === 'ok' ? CORES.fundoPositivo
                            : x.resposta === 'nok' ? CORES.fundoAtencao : null),
                        },
                        { key: 'via', titulo: 'Casou por', align: 'left', fmt: (v) => v || '—' },
                      ]}
                    />
                  )}
                </div>
              </Card>
            </>
          )}
      </Secao>
    </div>
  );
}

const ROTULO_RESPOSTA = {
  ok: 'OK',
  nok: 'NOK',
  semresposta: 'sem resposta',
  naoachado: 'não localizado',
};
