import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useMeta } from '../api';
import { Icone } from './Icone';

/** Acima disso o popover ancorado não serve: vira diálogo centralizado. */
const LIMITE_POPOVER = 12;

/**
 * Os filtros vivem na URL, não em estado local: o link continua compartilhável, o
 * botão voltar desfaz a escolha e o cross-filter de um visual escreve no mesmo lugar.
 */
export function useFiltros(padroes = {}) {
  const [params, setParams] = useSearchParams();

  /**
   * `assinatura` entra na dependência do memo porque os padrões deixaram de ser
   * constantes: o período padrão vem do servidor (`usePeriodoPadrao`), e chega
   * uma volta depois da primeira renderização. Com a dependência só em `params`,
   * a tela congelava no valor de fábrica e a configuração de "período padrão"
   * não tinha efeito nenhum — um controle que não fazia nada.
   */
  const assinatura = JSON.stringify(padroes);

  const valores = useMemo(() => {
    const v = { ...padroes };
    for (const [k, valor] of params.entries()) v[k] = valor;
    return v;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, assinatura]);

  const vazio = (valor) => valor === null || valor === undefined || valor === ''
    || (Array.isArray(valor) && !valor.length);

  /**
   * Grava VÁRIOS filtros numa atualização só.
   *
   * Isto existe por causa de um bug que travava o filtro de período: as telas
   * chamavam `definir('de', x)` e `definir('ate', y)` em sequência no mesmo
   * evento, e as duas montavam a URL a partir do `params` capturado no closure —
   * o mesmo valor, o de antes do clique. A segunda chamada sobrescrevia a
   * primeira, o `de` era descartado e a tela voltava para o início do período
   * padrão. Na prática, escolher uma data não funcionava: só o fim mudava.
   *
   * A forma funcional de `setParams` recebe o estado corrente a cada aplicação,
   * então nem esta função nem chamadas encadeadas dependem mais do closure.
   */
  const definirVarios = (mudancas) => {
    setParams((atual) => {
      const novo = new URLSearchParams(atual);
      for (const [chave, valor] of Object.entries(mudancas)) {
        if (vazio(valor)) novo.delete(chave);
        else novo.set(chave, Array.isArray(valor) ? valor.join(',') : String(valor));
      }
      return novo;
    }, { replace: false });
  };

  const definir = (chave, valor) => definirVarios({ [chave]: valor });

  const limpar = () => setParams(new URLSearchParams());

  const lista = (chave) => (valores[chave] ? String(valores[chave]).split(',').filter(Boolean) : []);

  return { valores, definir, definirVarios, limpar, lista, temFiltro: [...params.keys()].length > 0 };
}

function Marcadores({ opcoes, marcados, alternar, busca }) {
  const filtradas = busca
    ? opcoes.filter((o) => String(o).toLowerCase().includes(busca.toLowerCase()))
    : opcoes;
  if (!filtradas.length) return <div className="nada">Nenhum valor encontrado</div>;
  return filtradas.map((o) => (
    <label key={o}>
      <input type="checkbox" checked={marcados.includes(o)} onChange={() => alternar(o)} />
      <span title={o}>{o}</span>
    </label>
  ));
}

/** Um filtro de lista. Popover para listas curtas, diálogo para as longas. */
export function Filtro({ nome, opcoes = [], marcados = [], onChange }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [rascunho, setRascunho] = useState(marcados);
  const ref = useRef(null);
  const usaDialogo = opcoes.length > LIMITE_POPOVER;

  useEffect(() => setRascunho(marcados), [marcados.join(',')]);

  useEffect(() => {
    if (!aberto || usaDialogo) return undefined;
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto, usaDialogo]);

  useEffect(() => {
    if (!aberto) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberto]);

  const alternarPopover = (o) => {
    const novo = marcados.includes(o) ? marcados.filter((x) => x !== o) : [...marcados, o];
    onChange(novo);
  };
  const alternarRascunho = (o) => {
    setRascunho((r) => (r.includes(o) ? r.filter((x) => x !== o) : [...r, o]));
  };

  const rotulo = marcados.length === 1 ? marcados[0] : marcados.length ? `${marcados.length} selecionados` : 'Todos';

  const abrir = () => { setRascunho(marcados); setBusca(''); setAberto(true); };

  return (
    <div className={`filtro${marcados.length ? ' ativo' : ''}`} ref={ref}>
      <button type="button" onClick={() => (aberto ? setAberto(false) : abrir())}>
        <span className="nome">{nome}</span>
        <span className="valor">{rotulo}</span>
        {marcados.length > 1 && <span className="contador">{marcados.length}</span>}
        <span className="seta">▾</span>
      </button>

      {aberto && !usaDialogo && (
        <div className="pop">
          <div className="lista">
            <Marcadores opcoes={opcoes} marcados={marcados} alternar={alternarPopover} busca="" />
          </div>
          <div className="acoes">
            <span>{marcados.length ? `${marcados.length} de ${opcoes.length}` : `${opcoes.length} valores`}</span>
            <button type="button" onClick={() => onChange([])}>Limpar</button>
          </div>
        </div>
      )}

      {aberto && usaDialogo && createPortal(
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setAberto(false)}>
          <div className="dialogo" role="dialog" aria-label={nome}>
            <header>
              {nome}
              <button type="button" className="fechar" onClick={() => setAberto(false)} title="Fechar">
                <Icone nome="fechar" tamanho={15} />
              </button>
            </header>
            <input
              className="busca-dialogo"
              placeholder="Buscar…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoFocus
            />
            <div className="itens">
              <Marcadores opcoes={opcoes} marcados={rascunho} alternar={alternarRascunho} busca={busca} />
            </div>
            <footer>
              <span className="contagem">{rascunho.length} de {opcoes.length} selecionados</span>
              <button type="button" onClick={() => setRascunho([])}>Limpar</button>
              <button type="button" className="principal" onClick={() => { onChange(rascunho); setAberto(false); }}>
                Aplicar
              </button>
            </footer>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

const hoje = () => new Date();
/**
 * Data ISO na hora LOCAL. Era `toISOString()`, que converte para UTC: depois das
 * 21h (UTC-3) "hoje" virava amanhã. Com o período guardado entre telas, um "Hoje"
 * escolhido à noite apontaria para o dia seguinte.
 */
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const menosDias = (n) => new Date(Date.now() - n * 864e5);
const inicioDoMes = () => iso(new Date(hoje().getFullYear(), hoje().getMonth(), 1));

const PRESETS = [
  { id: 'hoje', label: 'Hoje', de: () => iso(hoje()), ate: () => iso(hoje()) },
  { id: 'ontem', label: 'Ontem', de: () => iso(menosDias(1)), ate: () => iso(menosDias(1)) },
  { id: '7d', label: 'Últimos 7 dias', de: () => iso(menosDias(6)), ate: () => iso(hoje()) },
  { id: '30d', label: 'Últimos 30 dias', de: () => iso(menosDias(29)), ate: () => iso(hoje()) },
  // 60 dias é o padrão desde 08/09/2026; o preset deixa voltar a ele com um clique
  { id: '60d', label: 'Últimos 60 dias', de: () => iso(menosDias(59)), ate: () => iso(hoje()) },
  {
    id: 'mes',
    label: 'Este mês',
    de: inicioDoMes,
    ate: () => iso(hoje()),
  },
  {
    id: 'mespassado',
    label: 'Mês passado',
    de: () => iso(new Date(hoje().getFullYear(), hoje().getMonth() - 1, 1)),
    ate: () => iso(new Date(hoje().getFullYear(), hoje().getMonth(), 0)),
  },
];

/**
 * PERÍODO ESCOLHIDO, compartilhado entre as telas.
 *
 * Quando a pessoa muda a data numa tela, a escolha vale para todas as outras até
 * ela sair (botão Sair) ou fechar a aba. Fica no `sessionStorage`, que é da aba e
 * some com ela; o Sair apaga na hora (`esquecerPeriodo`, chamado pela sessão).
 *
 * Guarda o ATALHO, não as datas, quando a escolha foi um atalho: "Últimos 30 dias"
 * escolhido hoje continua sendo os últimos 30 dias amanhã. Datas digitadas e meses
 * fechados ficam fixos.
 *
 * A URL continua mandando: um link com `de`/`ate` abre naquele período. A escolha
 * só entra quando a URL não traz datas, no lugar do padrão da tela.
 */
const CHAVE_PERIODO = 'integradoras.periodo';

export function gravarPeriodo(escolha) {
  try { sessionStorage.setItem(CHAVE_PERIODO, JSON.stringify(escolha)); } catch { /* aba sem storage: vale só nesta tela */ }
}

export function esquecerPeriodo() {
  try { sessionStorage.removeItem(CHAVE_PERIODO); } catch { /* idem */ }
}

/** `{ de, ate }` da escolha guardada, ou null se não houver escolha válida. */
export function periodoEscolhido() {
  let e = null;
  try { e = JSON.parse(sessionStorage.getItem(CHAVE_PERIODO)); } catch { return null; }
  if (!e) return null;
  if (e.atalho) {
    const p = PRESETS.find((x) => x.id === e.atalho);
    return p ? { de: p.de(), ate: p.ate() } : null;
  }
  const valida = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  return valida(e.de) && valida(e.ate) && e.de <= e.ate ? { de: e.de, ate: e.ate } : null;
}

/**
 * Período com presets — quase ninguém quer digitar data.
 *
 * `min` é o piso da tela (as do GERAL começam em 01/01/2026, D-11): o calendário não
 * deixa escolher antes dele e um preset que começaria antes é cortado no piso.
 */
export function FiltroPeriodo({ de, ate, onChange, min = null }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const rotulo = `${de.split('-').reverse().join('/')} — ${ate.split('-').reverse().join('/')}`;

  return (
    <div className="filtro ativo" ref={ref}>
      <button type="button" onClick={() => setAberto((a) => !a)}>
        <span className="nome">Data</span>
        <span className="valor" style={{ maxWidth: 180 }}>{rotulo}</span>
        <span className="seta">▾</span>
      </button>
      {aberto && (
        <div className="pop pop-periodo">
          <div className="datas">
            <input
              type="date"
              value={de}
              min={min || undefined}
              max={ate}
              onChange={(e) => {
                if (!e.target.value) return;
                gravarPeriodo({ de: e.target.value, ate });
                onChange(e.target.value, ate);
              }}
            />
            <span>até</span>
            <input
              type="date"
              value={ate}
              min={de}
              onChange={(e) => {
                if (!e.target.value) return;
                gravarPeriodo({ de, ate: e.target.value });
                onChange(de, e.target.value);
              }}
            />
          </div>
          <div className="presets">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={de === noPiso(p.de(), min) && ate === p.ate() ? 'on' : ''}
                onClick={() => {
                  gravarPeriodo({ atalho: p.id });
                  onChange(noPiso(p.de(), min), p.ate());
                  setAberto(false);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Período com que a tela abre, quando a URL não traz datas.
 *
 * 1. A escolha que a pessoa já fez em qualquer tela nesta sessão (`periodoEscolhido`).
 * 2. Sem escolha, o `padrao` da tela. Para quase todas é o MÊS ATUAL (do dia 1 a
 *    hoje); Quartis e Report Executivo passam o deles (último mês fechado e ontem).
 *
 * O "Período padrão (dias)" de Configurações não define mais a abertura das telas:
 * ele segue valendo só para chamadas à API sem datas.
 *
 * Sem `useMemo`: a escolha mora fora do React e precisa ser relida a cada
 * renderização. O `useFiltros` compara pelo conteúdo, não pela identidade.
 */
export function usePeriodoPadrao({ geral = false, padrao = null } = {}) {
  const { data: meta } = useMeta();
  const piso = geral ? (meta?.periodo?.inicioGeral || INICIO_GERAL) : null;
  const base = periodoEscolhido() || padrao || { de: inicioDoMes(), ate: iso(hoje()) };
  return { de: noPiso(base.de, piso), ate: base.ate };
}

/**
 * Primeiro dia das telas do GERAL (D-11). Vem de `/meta` (params.js do servidor);
 * a constante só cobre a primeira renderização, antes de `/meta` responder.
 */
const INICIO_GERAL = '2026-01-01';

/** Data ISO nunca anterior ao piso. */
const noPiso = (data, piso) => (piso && data < piso ? piso : data);

export function useInicioGeral() {
  const { data: meta } = useMeta();
  return meta?.periodo?.inicioGeral || INICIO_GERAL;
}

/**
 * Filtro de texto livre — o PROTOCOLO das telas de CSAT (D-08). Lista de protocolos
 * não cabe num slicer de marcar (são dezenas de milhares no mês), então a pessoa
 * digita um ou mais números, separados por vírgula, espaço ou quebra de linha.
 */
export function FiltroTexto({ nome, valores = [], onChange, dica = 'Um ou mais, separados por vírgula' }) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState(valores.join(', '));
  const ref = useRef(null);

  useEffect(() => setTexto(valores.join(', ')), [valores.join(',')]);

  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const aplicar = () => {
    const lista = [...new Set(texto.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];
    onChange(lista);
    setAberto(false);
  };

  const rotulo = valores.length === 1 ? valores[0] : valores.length ? `${valores.length} informados` : 'Todos';

  return (
    <div className={`filtro${valores.length ? ' ativo' : ''}`} ref={ref}>
      <button type="button" onClick={() => setAberto((a) => !a)}>
        <span className="nome">{nome}</span>
        <span className="valor">{rotulo}</span>
        <span className="seta">▾</span>
      </button>
      {aberto && (
        <div className="pop">
          <div className="lista" style={{ padding: 8 }}>
            <input
              className="busca-dialogo"
              style={{ width: '100%', boxSizing: 'border-box' }}
              placeholder={dica}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') aplicar(); }}
              autoFocus
            />
          </div>
          <div className="acoes">
            <button type="button" onClick={() => { setTexto(''); onChange([]); setAberto(false); }}>Limpar</button>
            <button type="button" onClick={aplicar}>Aplicar</button>
          </div>
        </div>
      )}
    </div>
  );
}
