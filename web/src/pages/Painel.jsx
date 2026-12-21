import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { apiAdmin, usePainel, usePainelTimes } from '../api';
import { useSession } from '../auth/session.jsx';
import { estadoSessaoHub } from '../auth/hub';
import { CORES, ComboChart } from '../components/charts';
import { FiltroPeriodo } from '../components/SlicerBar';
import { Tabela } from '../components/tables';
import { Erro, Legenda, Loading, Vazio, Visual } from '../components/ui';
import { Icone } from '../components/Icone';
import { PersonalizarPainel } from '../components/PersonalizarPainel';
import { CHAVES_URL, chipsDasRegras, mudancasDeUrl } from '../components/painelRegras';
import { horaBr, hmsSeg, int } from '../format';
import '../painel.css';

/**
 * PAINEL DE ATENDIMENTO POR TIME — a tela que vai para o telão.
 *
 * Veio do painel do Grafana `integrating_communication_channels_vendas`: o mesmo
 * desenho (ranking por atendente, série do dia, cartões de TME/TMA) para o
 * MatrixGO e para o Native, agora para qualquer time. Três camadas de escolha:
 *
 *  1. o TIME (cadastro do admin): serviços, filas, regras e metas padrão;
 *  2. a PERSONALIZAÇÃO da pessoa: troca filas e regras para si — vai na URL,
 *     então o link do telão leva tudo e o botão voltar desfaz;
 *  3. as VISÕES SALVAS: atalhos da pessoa neste navegador.
 *
 * `?tv=1` é o modo telão: some o cabeçalho do sistema, as letras crescem, o
 * relógio aparece e a tela se recarrega sozinha a cada minuto. Sem datas na
 * URL o painel mostra HOJE — e vira o dia à meia-noite sem ninguém mexer.
 */

const dois = (n) => String(n).padStart(2, '0');
const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
};

/** Relógio de parede que também força a releitura da data (virada do dia). */
function useAgora(ms = 30000) {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return agora;
}

/* ----------------------------------------------------------- visões salvas */

const CHAVE_VISOES = 'painel.visoes.v1';
const lerVisoes = () => {
  try { return JSON.parse(localStorage.getItem(CHAVE_VISOES) || '[]'); } catch { return []; }
};

/**
 * Atalhos da pessoa, neste navegador. Guardam a querystring inteira (time,
 * filas, regras), menos o modo telão — quem salva no computador não quer abrir
 * em tela cheia.
 */
function VisoesSalvas({ params, aplicar }) {
  const [aberto, setAberto] = useState(false);
  const [visoes, setVisoes] = useState(lerVisoes);
  const [nome, setNome] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const gravar = (lista) => {
    setVisoes(lista);
    localStorage.setItem(CHAVE_VISOES, JSON.stringify(lista));
  };

  const salvar = () => {
    const qs = new URLSearchParams(params);
    qs.delete('tv');
    const n = nome.trim();
    if (!n) return;
    gravar([...visoes.filter((v) => v.nome !== n), { nome: n, qs: qs.toString() }]);
    setNome('');
  };

  return (
    <div className={`filtro${visoes.length ? '' : ''}`} ref={ref}>
      <button type="button" onClick={() => setAberto((a) => !a)} title="Atalhos para os seus recortes, guardados neste navegador">
        <span className="nome">Minhas visões</span>
        {visoes.length > 0 && <span className="contador">{visoes.length}</span>}
        <span className="seta">▾</span>
      </button>
      {aberto && (
        <div className="pop pop-visoes">
          {!visoes.length && <div className="nada">Nenhuma visão salva ainda.</div>}
          {visoes.map((v) => (
            <div key={v.nome} className="visao">
              <button type="button" className="abrir" onClick={() => { aplicar(v.qs); setAberto(false); }} title="Abrir esta visão">{v.nome}</button>
              <button type="button" className="remover" title="Remover esta visão" onClick={() => gravar(visoes.filter((x) => x.nome !== v.nome))}>
                <Icone nome="fechar" tamanho={12} />
              </button>
            </div>
          ))}
          <div className="nova">
            <input placeholder="Nome da visão atual" value={nome} maxLength={40} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') salvar(); }} />
            <button type="button" onClick={salvar} disabled={!nome.trim()}>Salvar</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- cartões */

/**
 * Estado pela meta do time: dentro, até 20% acima, ou acima disso. Sem meta o
 * cartão fica neutro — cor de estado inventada é pior que nenhuma.
 * Só o filete de cima muda de cor; fundo e texto ficam como no cartão comum.
 */
function estado(valor, meta) {
  if (!meta || valor === null || valor === undefined) return null;
  if (valor <= meta) return 'ok';
  if (valor <= meta * 1.2) return 'atencao';
  return 'critico';
}
const TEXTO_ESTADO = { ok: 'dentro da meta', atencao: 'até 20% acima da meta', critico: 'acima da meta' };

function Cartao({ label, valor, desc, est = null, meta = null }) {
  return (
    <div className={`kpi${est ? ` estado-${est}` : ''}`} title={est ? `Meta ${hmsSeg(meta)} · ${TEXTO_ESTADO[est]}` : undefined}>
      <div className="label">{label}</div>
      <div className="value">{valor}</div>
      {(desc || est) && <div className="desc">{est ? `meta ${hmsSeg(meta)} · ${TEXTO_ESTADO[est]}` : desc}</div>}
    </div>
  );
}

/* ---------------------------------------------------- uma faixa por canal */

function FaixaCanal({ nome, bloco, periodo, metas, estatistica, extra = null, unica }) {
  const { kpis, serie, ranking, bruto } = bloco;
  const rotEst = estatistica === 'mediana' ? 'mediana' : 'média';
  const porHora = periodo.granularidade === 'hora';
  const temDado = kpis.atendimentos > 0;

  return (
    <div className={`painel-faixa${unica ? ' unica' : ''}`}>
      <Visual
        className="v-painel"
        title={`${nome} · por atendente`}
        sub={`${int(kpis.atendimentos)} de ${int(bruto)} registros do período passam pelas regras`}
        flush
      >
        {!ranking.length ? <Vazio texto="Nenhum atendimento no período" /> : (
          <Tabela
            dados={ranking}
            ordemInicial={{ key: 'atendimentos', dir: 'desc' }}
            nomeExport={`painel-${nome}`}
            colunas={[
              // nome curto: sem o setor que se repete em todas as linhas (ver nomesCurtos no servidor)
              { key: 'agente', titulo: 'Atendente', align: 'left' },
              { key: 'atendimentos', titulo: 'Atend.', fmt: int, databar: { cor: CORES.gold600 } },
              { key: 'tmeSeg', titulo: 'TME', fmt: hmsSeg },
              { key: 'tmaSeg', titulo: 'TMA', fmt: hmsSeg },
            ]}
            totais={{ agente: 'Total', atendimentos: kpis.atendimentos, tmeSeg: kpis.tmeSeg, tmaSeg: kpis.tmaSeg }}
          />
        )}
      </Visual>

      <Visual
        className="v-painel"
        title={`${nome} · atendimentos por ${porHora ? 'hora' : 'dia'}`}
        sub={`Barras: atendimentos · linhas: TME e TMA em ${rotEst} (valores no tooltip)`}
      >
        {!temDado ? <Vazio texto="Nenhum atendimento no período" /> : (
          <>
            <Legenda
              itens={[
                { label: 'Atendimentos', cor: CORES.gold },
                { label: `TME (${rotEst})`, cor: CORES.blue, linha: true },
                { label: `TMA (${rotEst})`, cor: CORES.ink, linha: true },
              ]}
            />
            <ComboChart
              data={serie}
              barras={[{ key: 'atendimentos', nome: 'Atendimentos', cor: CORES.gold }]}
              linhas={[
                { key: 'tmeSeg', nome: `TME (${rotEst})`, cor: CORES.blue, fmt: hmsSeg },
                { key: 'tmaSeg', nome: `TMA (${rotEst})`, cor: CORES.ink, fmt: hmsSeg },
              ]}
              escalaSecundaria
            />
          </>
        )}
      </Visual>

      <div className="kpi-stack painel-kpis">
        <Cartao label="Atendimentos" valor={int(kpis.atendimentos)} desc={`depois das regras · ${int(bruto)} registros brutos`} />
        <Cartao
          label={`TME · ${rotEst}`}
          valor={hmsSeg(kpis.tmeSeg)}
          desc={nome === 'MatrixGO' ? 'até a primeira mensagem do atendente' : 'espera na fila'}
          est={estado(kpis.tmeSeg, metas?.tmeSeg)}
          meta={metas?.tmeSeg}
        />
        <Cartao
          label={`TMA · ${rotEst}`}
          valor={hmsSeg(kpis.tmaSeg)}
          desc={nome === 'MatrixGO' ? 'do atendimento à finalização' : 'duração da ligação'}
          est={estado(kpis.tmaSeg, metas?.tmaSeg)}
          meta={metas?.tmaSeg}
        />
        {extra}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tela */

export function Painel() {
  const [params, setParams] = useSearchParams();
  const { ehAdmin, hubOnly } = useSession();
  const qc = useQueryClient();
  const agora = useAgora();
  const [personalizar, setPersonalizar] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const tv = params.get('tv') === '1';
  const times = usePainelTimes();
  const lista = times.data?.times || [];
  const timeId = params.get('time') || lista[0]?.id || '';

  // sem datas na URL = hoje (a chave muda à meia-noite e o telão vira o dia)
  const hoje = hojeIso();
  const de = params.get('de') || hoje;
  const ate = params.get('ate') || hoje;

  const filtros = { time: timeId, de, ate };
  for (const k of CHAVES_URL) if (params.get(k)) filtros[k] = params.get(k);

  const painel = usePainel(filtros);
  const d = painel.data;

  // o "agora" entra na renderização: é ele que faz a data de hoje ser relida
  void agora;

  const mudar = (mudancas) => {
    setParams((atual) => {
      const novo = new URLSearchParams(atual);
      for (const [k, v] of Object.entries(mudancas)) {
        if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) novo.delete(k);
        else novo.set(k, Array.isArray(v) ? v.join(',') : String(v));
      }
      return novo;
    });
  };

  const semPersonalizacao = () => Object.fromEntries(CHAVES_URL.map((k) => [k, null]));
  const personalizado = CHAVES_URL.some((k) => params.get(k));

  const trocarTime = (id) => mudar({ time: id, ...semPersonalizacao() });

  const linkTelao = () => {
    const qs = new URLSearchParams(params);
    if (!qs.get('time') && timeId) qs.set('time', timeId);
    // "hoje" não vai no link: o telão precisa virar o dia sozinho
    if (qs.get('de') === hoje && qs.get('ate') === hoje) { qs.delete('de'); qs.delete('ate'); }
    qs.set('tv', '1');
    return `${window.location.origin}/painel?${qs.toString()}`;
  };

  const entrarTelao = () => {
    mudar({ tv: '1' });
    document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const sairTelao = () => {
    mudar({ tv: null });
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  };

  const copiarLink = async () => {
    try {
      await navigator.clipboard.writeText(linkTelao());
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2200);
    } catch {
      window.prompt('Copie o link do telão:', linkTelao());
    }
  };

  /* ações do admin no cadastro do time */
  const recarregar = () => qc.invalidateQueries({ queryKey: ['painel'] });
  const salvarTime = async (corpo) => {
    await apiAdmin(`/painel/times/${encodeURIComponent(timeId)}`, { method: 'PUT', body: JSON.stringify(corpo) });
    mudar(semPersonalizacao());
    await recarregar();
  };
  const criarTime = async (corpo) => {
    const { time } = await apiAdmin('/painel/times', { method: 'POST', body: JSON.stringify(corpo) });
    await recarregar();
    mudar({ time: time.id, ...semPersonalizacao() });
  };
  const arquivarTime = async () => {
    await apiAdmin(`/painel/times/${encodeURIComponent(timeId)}/arquivar`, { method: 'POST', body: JSON.stringify({ arquivado: true }) });
    await recarregar();
    const proximo = lista.find((t) => t.id !== timeId);
    mudar({ time: proximo?.id || null, ...semPersonalizacao() });
  };

  const chips = d ? chipsDasRegras(d.efetivo, d.padrao, { matrix: d.matrix.ativo, native: d.native.ativo }) : [];
  const ambos = d?.matrix.ativo && d?.native.ativo;
  const rotuloPeriodo = de === ate
    ? (de === hoje ? 'Hoje' : de.split('-').reverse().join('/'))
    : `${de.split('-').reverse().join('/')} a ${ate.split('-').reverse().join('/')}`;

  const barraChips = chips.length > 0 && (
    <div className="chips" aria-label="Regras em vigor">
      <span className="chips-rotulo">{personalizado ? 'Regras · personalizado' : 'Regras do time'}</span>
      {chips.map((c, i) => (
        <button
          key={`${c.grupo}-${c.texto}-${i}`}
          type="button"
          className={`chip${c.pers ? ' chip-pers' : ''}`}
          onClick={() => !tv && setPersonalizar(true)}
          title={c.pers ? 'Diferente do padrão do time' : 'Padrão do time'}
        >
          <span className="chip-campo">{c.grupo}</span>
          <span className="chip-valor">{c.texto}</span>
        </button>
      ))}
    </div>
  );

  if (times.isLoading) return <div className="page"><Loading texto="Carregando times…" /></div>;
  if (times.isError) return <div className="page"><Erro erro={times.error} /></div>;
  if (!lista.length) {
    return (
      <div className="page">
        <Vazio texto={ehAdmin ? 'Nenhum time cadastrado. Os times arquivados podem ser restaurados pelo arquivo painel-times.json.' : 'Nenhum time cadastrado ainda.'} />
      </div>
    );
  }

  return (
    <div className={`page painel${tv ? ' painel-tv' : ''}`}>
      {tv ? (
        <div className="filtros tv-topo">
          <img src="/logo-circular-sebratel.png" alt="" className="tv-logo" />
          <h1 className="tv-time">{d?.time.nome || lista.find((t) => t.id === timeId)?.nome}</h1>
          <span className="tv-periodo">{rotuloPeriodo}</span>
          <span className="tv-frescor" title="Registro mais recente de cada base">
            {d?.ultimo?.matrix && <>MatrixGO até <b>{horaBr(d.ultimo.matrix)}</b></>}
            {d?.ultimo?.matrix && d?.ultimo?.native && ' · '}
            {d?.ultimo?.native && <>Native até <b>{horaBr(d.ultimo.native)}</b></>}
            {painel.isFetching && <span className="spin tv-girando"><Icone nome="atualizar" tamanho={13} /></span>}
          </span>
          {(() => {
            // a renovação foi recusada (teto de 30 dias): avisa antes de cair, com a hora
            const sessao = estadoSessaoHub();
            if (!sessao?.recusada) return null;
            return (
              <span className="tv-aviso" title="A sessão aberta pelo HUBBI chegou ao limite de 30 dias">
                <Icone nome="alerta" tamanho={13} /> Sessão vence às {horaBr(new Date(sessao.expiraEm))} · abra de novo pelo HUBBI
              </span>
            );
          })()}
          <span className="tv-relogio">{dois(agora.getHours())}:{dois(agora.getMinutes())}</span>
          <button type="button" className="tv-sair" onClick={sairTelao} title="Sair do modo telão">
            <Icone nome="fechar" tamanho={14} /> Sair
          </button>
          {barraChips}
        </div>
      ) : (
        <div className="filtros">
          <span className="rotulo">Time</span>
          <select className="select-time" value={timeId} onChange={(e) => trocarTime(e.target.value)} title={d?.time.descricao || undefined}>
            {lista.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </select>
          <FiltroPeriodo
            de={de}
            ate={ate}
            onChange={(nde, nate) => mudar(nde === hoje && nate === hoje ? { de: null, ate: null } : { de: nde, ate: nate })}
          />
          <button type="button" className="btn-painel" onClick={() => setPersonalizar(true)} disabled={!d}>
            <Icone nome="config" tamanho={13} /> Personalizar
          </button>
          {personalizado && (
            <button type="button" className="limpar sem-margem" onClick={() => mudar(semPersonalizacao())} title="Descarta a sua personalização">
              Voltar ao padrão do time
            </button>
          )}
          <VisoesSalvas params={params} aplicar={(qs) => setParams(new URLSearchParams(qs))} />
          <span className="empurra" />
          <button
            type="button"
            className="btn-painel"
            onClick={copiarLink}
            title={hubOnly
              ? 'Link com o time, as filas e as regras atuais. A entrada é só pelo HUBBI: num computador novo, abra o painel pelo cartão do HUBBI e cole o link na mesma aba, ou use Modo telão.'
              : 'Link com o time, as filas e as regras atuais, já em modo telão'}
          >
            {copiado ? <><Icone nome="ok" tamanho={13} /> Copiado</> : 'Copiar link do telão'}
          </button>
          <button type="button" className="btn-painel principal" onClick={entrarTelao} title="Tela cheia, letras grandes, atualiza sozinho a cada minuto">
            <Icone nome="tela" tamanho={13} /> Modo telão
          </button>
          {barraChips}
        </div>
      )}

      {painel.isError && !d ? <Erro erro={painel.error} />
        : !d ? <Loading texto="Consultando o MatrixGO e o Native…" />
        : (
          <>
            {painel.isError && <Erro erro={painel.error} />}
            {d.matrix.ativo && (
              <FaixaCanal
                nome="MatrixGO"
                bloco={d.matrix}
                periodo={d.periodo}
                metas={d.time.metas}
                estatistica={d.efetivo.regras.estatistica}
                unica={!ambos}
              />
            )}
            {d.native.ativo && (
              <FaixaCanal
                nome="Native"
                bloco={d.native}
                periodo={d.periodo}
                metas={d.time.metas}
                estatistica={d.efetivo.regras.estatistica}
                unica={!ambos}
                extra={(
                  <Cartao
                    label="Perdidas"
                    valor={int(d.native.kpis.perdidas)}
                    desc={d.efetivo.regras.native.excluirPerdidas ? 'fora da contagem de atendimentos' : 'incluídas nos atendimentos'}
                  />
                )}
              />
            )}
            {!d.matrix.ativo && !d.native.ativo && <Vazio texto="Este time não tem serviço nem fila escolhidos." />}
          </>
        )}

      {d && (
        <PersonalizarPainel
          aberto={personalizar}
          onFechar={() => setPersonalizar(false)}
          time={d.time}
          padrao={d.padrao}
          efetivo={d.efetivo}
          ehAdmin={ehAdmin}
          onAplicar={(r) => mudar(mudancasDeUrl(r, d.padrao))}
          onRestaurar={() => mudar(semPersonalizacao())}
          onSalvarTime={salvarTime}
          onCriarTime={criarTime}
          onArquivarTime={arquivarTime}
        />
      )}
    </div>
  );
}
