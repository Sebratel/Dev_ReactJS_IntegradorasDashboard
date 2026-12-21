import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePainelOpcoes } from '../api';
import { Icone } from './Icone';
import { int } from '../format';
import {
  ESTATISTICA, EIXO_MATRIX, REGRAS_MATRIX, REGRAS_NATIVE, SENTIDO_MATRIX, SENTIDO_NATIVE,
} from './painelRegras';

/**
 * Diálogo de personalização do painel por time.
 *
 * Duas saídas, com alcance diferente, e os botões dizem qual é qual:
 *  - "Aplicar só para mim" escreve na URL. Vale para esta aba, para o link
 *    copiado e para a visão salva; o time não muda.
 *  - "Salvar no time" (admin) grava o padrão do time no servidor. Muda o telão
 *    de todo mundo que não personalizou aquela regra.
 *
 * Diálogo com portal, e não popover: são ~40 serviços e ~40 filas com busca,
 * mais as regras — num popover ancorado na barra isso seria cortado.
 */

const copia = (o) => JSON.parse(JSON.stringify(o));
const minutos = (seg) => (seg ? String(Math.round((seg / 60) * 10) / 10).replace('.', ',') : '');
const segundosDe = (texto) => {
  const n = Number(String(texto || '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 60) : null;
};

function Escolha({ opcoes, valor, onChange }) {
  return (
    <span className="escolha" role="radiogroup">
      {opcoes.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={valor === o.id}
          className={valor === o.id ? 'on' : ''}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}

function Regra({ regra, marcado, padrao, onChange }) {
  return (
    <label className="regra" title={regra.dica}>
      <input type="checkbox" checked={!!marcado} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <b>{regra.rotulo}</b>
        {marcado !== padrao && <em className="mudou">alterado</em>}
        <small>{regra.dica}</small>
      </span>
    </label>
  );
}

/**
 * Lista de marcar com busca e volume. Os marcados sobem para o topo — com 40
 * itens, achar o que está escolhido não pode depender de rolar.
 * O que está marcado e não apareceu nos últimos 60 dias continua na lista, com
 * volume zero: some do banco, mas não pode sumir da escolha sem ninguém ver.
 */
function ListaMarcar({ titulo, opcoes, marcados, onChange, carregando }) {
  const [busca, setBusca] = useState('');
  const todas = useMemo(() => {
    const conhecidas = new Set(opcoes.map((o) => o.nome));
    const extras = marcados.filter((m) => !conhecidas.has(m)).map((nome) => ({ nome, n: 0 }));
    return [...extras, ...opcoes];
  }, [opcoes, marcados]);
  const visiveis = todas
    .filter((o) => !busca || o.nome.toLowerCase().includes(busca.toLowerCase()))
    .sort((a, b) => Number(marcados.includes(b.nome)) - Number(marcados.includes(a.nome)) || b.n - a.n);

  const alternar = (nome) => onChange(marcados.includes(nome) ? marcados.filter((x) => x !== nome) : [...marcados, nome]);

  return (
    <div className="lista-marcar">
      <div className="lista-topo">
        <b>{titulo}</b>
        <span>{marcados.length} marcado(s)</span>
        {marcados.length > 0 && <button type="button" onClick={() => onChange([])}>desmarcar todos</button>}
      </div>
      <input className="busca-dialogo" placeholder="Buscar…" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div className="lista-itens">
        {carregando ? <div className="nada">Carregando…</div>
          : !visiveis.length ? <div className="nada">Nenhum valor encontrado</div>
          : visiveis.map((o) => (
            <label key={o.nome} className={marcados.includes(o.nome) ? 'on' : ''}>
              <input type="checkbox" checked={marcados.includes(o.nome)} onChange={() => alternar(o.nome)} />
              <span title={o.nome}>{o.nome}</span>
              <small title="Registros nos últimos 60 dias">{int(o.n)}</small>
            </label>
          ))}
      </div>
    </div>
  );
}

export function PersonalizarPainel({
  aberto, onFechar, time, padrao, efetivo, ehAdmin,
  onAplicar, onRestaurar, onSalvarTime, onCriarTime, onArquivarTime,
}) {
  const opcoes = usePainelOpcoes(aberto);
  const [r, setR] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    if (!aberto) return;
    setErro(null);
    setR({
      servicos: [...efetivo.servicos],
      filas: [...efetivo.filas],
      regras: copia(efetivo.regras),
      nome: time.nome,
      descricao: time.descricao || '',
      tmeMin: minutos(time.metas?.tmeSeg),
      tmaMin: minutos(time.metas?.tmaSeg),
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return undefined;
    const esc = (e) => { if (e.key === 'Escape') onFechar(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberto, onFechar]);

  if (!aberto || !r) return null;

  const regraM = (chave, v) => setR((x) => ({ ...x, regras: { ...x.regras, matrix: { ...x.regras.matrix, [chave]: v } } }));
  const regraN = (chave, v) => setR((x) => ({ ...x, regras: { ...x.regras, native: { ...x.regras.native, [chave]: v } } }));
  const semNada = !r.servicos.length && !r.filas.length;

  const doTime = () => ({
    nome: r.nome.trim(),
    descricao: r.descricao.trim(),
    matrix: { servicos: r.servicos },
    native: { filas: r.filas },
    regras: r.regras,
    metas: { tmeSeg: segundosDe(r.tmeMin), tmaSeg: segundosDe(r.tmaMin) },
  });

  const executar = async (fn) => {
    setOcupado(true);
    setErro(null);
    try {
      await fn();
      onFechar();
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setOcupado(false);
    }
  };

  return createPortal(
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <div className="dialogo dialogo-painel" role="dialog" aria-label={`Personalizar o painel ${time.nome}`}>
        <header>
          <Icone nome="config" tamanho={14} />
          Personalizar · {time.nome}
          <button type="button" className="fechar" onClick={onFechar} title="Fechar (Esc)"><Icone nome="fechar" tamanho={16} /></button>
        </header>

        <div className="dialogo-corpo">
          {ehAdmin && (
            <section className="bloco-admin">
              <h3>Cadastro do time <small>só administradores · vale para todos</small></h3>
              <div className="campos">
                <label>Nome<input value={r.nome} maxLength={60} onChange={(e) => setR({ ...r, nome: e.target.value })} /></label>
                <label className="largo">Descrição<input value={r.descricao} onChange={(e) => setR({ ...r, descricao: e.target.value })} /></label>
                <label title="Vazio = cartão sem cor de meta">Meta TME (min)<input inputMode="decimal" value={r.tmeMin} placeholder="sem meta" onChange={(e) => setR({ ...r, tmeMin: e.target.value })} /></label>
                <label title="Vazio = cartão sem cor de meta">Meta TMA (min)<input inputMode="decimal" value={r.tmaMin} placeholder="sem meta" onChange={(e) => setR({ ...r, tmaMin: e.target.value })} /></label>
              </div>
            </section>
          )}

          <section>
            <h3>MatrixGO</h3>
            <div className="duas-colunas">
              <ListaMarcar
                titulo="Serviços"
                opcoes={opcoes.data?.servicos || []}
                marcados={r.servicos}
                carregando={opcoes.isLoading}
                onChange={(v) => setR({ ...r, servicos: v })}
              />
              <div className="regras">
                <div className="linha-escolha"><span>Sentido</span><Escolha opcoes={SENTIDO_MATRIX} valor={r.regras.matrix.sentido} onChange={(v) => regraM('sentido', v)} /></div>
                <div className="linha-escolha" title="Em que dia e hora o atendimento é contado"><span>Data do atendimento</span><Escolha opcoes={EIXO_MATRIX} valor={r.regras.matrix.eixo} onChange={(v) => regraM('eixo', v)} /></div>
                {REGRAS_MATRIX
                  .filter((g) => !(g.chave === 'excluirIniciadoAtivo' && r.regras.matrix.sentido === 'ativo'))
                  .map((g) => (
                    <Regra key={g.chave} regra={g} marcado={r.regras.matrix[g.chave]} padrao={padrao.regras.matrix[g.chave]} onChange={(v) => regraM(g.chave, v)} />
                  ))}
              </div>
            </div>
          </section>

          <section>
            <h3>Native Infinity</h3>
            <div className="duas-colunas">
              <ListaMarcar
                titulo="Filas"
                opcoes={opcoes.data?.filas || []}
                marcados={r.filas}
                carregando={opcoes.isLoading}
                onChange={(v) => setR({ ...r, filas: v })}
              />
              <div className="regras">
                <div className="linha-escolha"><span>Sentido</span><Escolha opcoes={SENTIDO_NATIVE} valor={r.regras.native.sentido} onChange={(v) => regraN('sentido', v)} /></div>
                {REGRAS_NATIVE.map((g) => (
                  <Regra key={g.chave} regra={g} marcado={r.regras.native[g.chave]} padrao={padrao.regras.native[g.chave]} onChange={(v) => regraN(g.chave, v)} />
                ))}
              </div>
            </div>
          </section>

          <section>
            <h3>Tempos</h3>
            <div className="linha-escolha">
              <span title="A mediana não é puxada por conversa esquecida aberta; a média é o que a plataforma mostra">TME e TMA em</span>
              <Escolha opcoes={ESTATISTICA} valor={r.regras.estatistica} onChange={(v) => setR({ ...r, regras: { ...r.regras, estatistica: v } })} />
            </div>
          </section>

          {erro && <div className="banner error"><Icone nome="alerta" tamanho={14} />{erro}</div>}
        </div>

        <footer>
          <span className="contagem">{r.servicos.length} serviço(s) · {r.filas.length} fila(s)</span>
          {ehAdmin && (
            <>
              <button
                type="button"
                className="discreto"
                disabled={ocupado}
                title="Some da lista para todos. Não apaga: dá para restaurar."
                onClick={() => {
                  if (window.confirm(`Arquivar o time "${time.nome}"? Ele some da lista para todos.`)) executar(() => onArquivarTime());
                }}
              >
                Arquivar time
              </button>
              <button type="button" disabled={ocupado || semNada || !r.nome.trim()} title="Cria um time novo com o nome e as escolhas acima" onClick={() => executar(() => onCriarTime({ ...doTime(), nome: r.nome.trim() === time.nome ? `${time.nome} (cópia)` : r.nome.trim() }))}>
                Criar time novo
              </button>
              <button type="button" disabled={ocupado || semNada || !r.nome.trim()} title="Muda o padrão deste time para todos" onClick={() => executar(() => onSalvarTime(doTime()))}>
                Salvar no time
              </button>
            </>
          )}
          <button type="button" disabled={ocupado} title="Descarta a sua personalização e volta ao padrão do time" onClick={() => { onRestaurar(); onFechar(); }}>
            Padrão do time
          </button>
          <button type="button" className="principal" disabled={ocupado || semNada} title="Vale para você, nesta aba e no link copiado" onClick={() => { onAplicar(r); onFechar(); }}>
            Aplicar só para mim
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
