import { useCallback, useEffect, useMemo, useState } from "react";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import {
  BASE_MINT, D, P, State, closePosition, collectFees, deposit, explorerAddr, explorerTx, getProgram,
  loadState, openCard, openPosition, swap, withdraw,
} from "./chain";
import { tickToPrice } from "../../scripts/raydium";

type Status = { kind: "idle" | "pending" | "ok" | "err"; text: string; sig?: string };

const fmt = (v: bigint | number, dec: number, digits = 4) =>
  (Number(v) / 10 ** dec).toLocaleString("ru-RU", { maximumFractionDigits: digits });
const toUnits = (s: string, dec: number) => BigInt(Math.round(Number(s.replace(",", ".")) * 10 ** dec));

export default function App() {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  const program = useMemo(() => (wallet ? getProgram(connection, wallet) : null), [connection, wallet]);
  const [state, setState] = useState<State | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle", text: "" });
  const [tab, setTab] = useState<"user" | "admin">("user");
  const [amount, setAmount] = useState("100");
  const [shares, setShares] = useState("");
  const [swapAmt, setSwapAmt] = useState("500");
  const [swapDir, setSwapDir] = useState<"b2q" | "q2b">("b2q");
  const [range, setRange] = useState("5");

  const refresh = useCallback(async () => {
    if (!program) return;
    try {
      setState(await loadState(program, wallet?.publicKey));
    } catch (e: any) {
      setStatus({ kind: "err", text: "Не удалось загрузить vault: " + e.message });
    }
  }, [program, wallet]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 15_000);
    return () => clearInterval(id);
  }, [refresh]);

  async function act(label: string, fn: () => Promise<any>) {
    setStatus({ kind: "pending", text: `${label}: подпишите транзакцию в кошельке…` });
    try {
      const r = await fn();
      const sig = typeof r === "string" ? r : r.sig;
      const extra = typeof r === "object" ? describe(r) : "";
      setStatus({ kind: "ok", text: `${label}: готово ${extra}`, sig });
      await refresh();
    } catch (e: any) {
      const logs = e?.logs ? "\n" + e.logs.slice(-4).join("\n") : "";
      setStatus({ kind: "err", text: `${label}: ${e?.error?.errorMessage ?? e.message}${logs}` });
    }
  }
  const dec = state?.dec ?? 6;
  const describe = (r: any) => {
    if (r.expected !== undefined) return `(ожидали ${fmt(r.expected, dec)}, минимум ${fmt(r.min, dec)})`;
    if (r.fee0 !== undefined) return `(комиссии: ${fmt(r.fee0, dec, 6)} / ${fmt(r.fee1, dec, 6)})`;
    if (r.got0 !== undefined) return `(вернулось: ${fmt(r.got0, dec)} / ${fmt(r.got1, dec)})`;
    if (r.range) return `(диапазон ${r.range})`;
    return "";
  };

  const u = state?.user;
  const v = state?.vault;
  const inRange =
    state?.pool && state.position
      ? state.pool.tickCurrent >= state.position.tickLower && state.pool.tickCurrent < state.position.tickUpper
      : null;

  return (
    <div className="page">
      <header>
        <div>
          <h1>💧 Liquidity Vault</h1>
          <p className="muted">Solana devnet · общий котёл, share-токены и стратегия в Raydium CLMM</p>
        </div>
        <WalletMultiButton />
      </header>

      {!wallet && (
        <div className="card center">
          Подключите Phantom или Solflare (в настройках кошелька включите <b>Devnet</b>).
        </div>
      )}

      {state && (
        <section className="grid">
          <Stat label="Всего в vault" value={`${fmt(state.inBase, dec)} base`} sub={state.inQuote > 0n ? `+ ${fmt(state.inQuote, dec)} quote` : undefined} />
          <Stat label="Выпущено share" value={fmt(state.shareSupply, dec)} />
          <Stat label="Цена 1 share" value={`${state.sharePrice.toFixed(6)} base`} />
          <Stat label="Пользователей" value={v.usersCount.toString()} />
          <Stat
            label="Позиция CLMM"
            value={v.positionOpen ? (inRange ? "✅ в диапазоне" : "⛔ вне диапазона") : "закрыта"}
            sub={state.position && state.pool ? `${tickToPrice(state.position.tickLower, state.pool.decA, state.pool.decB).toFixed(4)} – ${tickToPrice(state.position.tickUpper, state.pool.decA, state.pool.decB).toFixed(4)}` : undefined}
          />
          <Stat label="Цена пула" value={state.pool ? state.pool.price.toFixed(6) : "—"} sub="tokenB за 1 tokenA" />
        </section>
      )}

      {wallet && state && (
        <>
          <nav className="tabs">
            <button className={tab === "user" ? "active" : ""} onClick={() => setTab("user")}>Пользователь</button>
            <button className={tab === "admin" ? "active" : ""} onClick={() => setTab("admin")}>
              Администратор {state.isAdmin ? "" : "🔒"}
            </button>
          </nav>

          {tab === "user" && u && (
            <section className="card">
              <div className="row">
                <Stat label="Мой base" value={fmt(u.base, dec)} />
                <Stat label="Мои share" value={fmt(u.shares, dec)} sub={`≈ ${fmt(Number(u.shares) * state.sharePrice, dec)} base`} />
                <Stat label="Внесено" value={fmt(u.deposited, dec)} />
                <Stat label="SOL" value={u.sol.toFixed(3)} />
              </div>

              {!u.hasCard ? (
                <button className="primary" onClick={() => act("Открыть карточку", () => openCard(program!, wallet.publicKey))}>
                  Открыть карточку в vault
                </button>
              ) : (
                <div className="actions">
                  <div className="action">
                    <label>Внести base</label>
                    <input value={amount} onChange={(e) => setAmount(e.target.value)} />
                    <button className="primary" disabled={v.positionOpen}
                      onClick={() => act("Депозит", () => deposit(program!, wallet.publicKey, toUnits(amount, dec)))}>
                      Внести
                    </button>
                  </div>
                  <div className="action">
                    <label>Вывести share (пусто = все)</label>
                    <input value={shares} placeholder={fmt(u.shares, dec)} onChange={(e) => setShares(e.target.value)} />
                    <button disabled={v.positionOpen || u.shares === 0n}
                      onClick={() => act("Вывод", () => withdraw(program!, wallet.publicKey, shares ? toUnits(shares, dec) : u.shares))}>
                      Вывести
                    </button>
                  </div>
                </div>
              )}
              {v.positionOpen && <p className="warn">Средства сейчас работают в пуле — депозит и вывод откроются, когда администратор закроет позицию.</p>}
            </section>
          )}

          {tab === "admin" && (
            <section className="card">
              {!state.isAdmin ? (
                <p className="muted">Эти действия доступны только администратору vault ({v.admin.toBase58().slice(0, 8)}…). Программа всё равно отклонит чужую подпись.</p>
              ) : !state.pool ? (
                <p className="muted">Vault ещё не привязан к пулу — выполните <code>npm run w12:setup</code>.</p>
              ) : (
                <div className="actions">
                  <div className="action">
                    <label>Обмен через Raydium (минимум −1%)</label>
                    <input value={swapAmt} onChange={(e) => setSwapAmt(e.target.value)} />
                    <select value={swapDir} onChange={(e) => setSwapDir(e.target.value as any)}>
                      <option value="b2q">base → quote</option>
                      <option value="q2b">quote → base</option>
                    </select>
                    <button onClick={() => act("Обмен", () => swap(program!, state, wallet.publicKey, toUnits(swapAmt, dec), swapDir === "b2q"))}>
                      Обменять
                    </button>
                  </div>
                  <div className="action">
                    <label>Открыть позицию: ± % от цены</label>
                    <input value={range} onChange={(e) => setRange(e.target.value)} />
                    <button disabled={v.positionOpen} onClick={() => act("Открыть позицию", () => openPosition(program!, state, wallet.publicKey, Number(range)))}>
                      Открыть позицию
                    </button>
                  </div>
                  <div className="action">
                    <label>Позиция</label>
                    <button disabled={!v.positionOpen} onClick={() => act("Сбор комиссий", () => collectFees(program!, state, wallet.publicKey))}>
                      Собрать комиссии
                    </button>
                    <button disabled={!v.positionOpen} onClick={() => act("Закрыть позицию", () => closePosition(program!, state, wallet.publicKey))}>
                      Закрыть позицию
                    </button>
                  </div>
                  <p className="muted">
                    Собрано комиссий за всё время: {fmt(BigInt(v.feesCollected0.toString()), dec, 6)} token0 /{" "}
                    {fmt(BigInt(v.feesCollected1.toString()), dec, 6)} token1
                  </p>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {status.kind !== "idle" && (
        <div className={`status ${status.kind}`}>
          <pre>{status.text}</pre>
          {status.sig && (
            <a href={explorerTx(status.sig)} target="_blank" rel="noreferrer">Открыть транзакцию в Explorer ↗</a>
          )}
        </div>
      )}

      <footer className="muted">
        Program <a href={explorerAddr(D.programId)} target="_blank" rel="noreferrer">{String(D.programId).slice(0, 8)}…</a> ·
        Vault <a href={explorerAddr(P.vault)} target="_blank" rel="noreferrer">{P.vault.toBase58().slice(0, 8)}…</a> ·
        Base mint <a href={explorerAddr(BASE_MINT)} target="_blank" rel="noreferrer">{BASE_MINT.toBase58().slice(0, 8)}…</a>
        {D.pool && <> · Pool <a href={explorerAddr(D.pool)} target="_blank" rel="noreferrer">{String(D.pool).slice(0, 8)}…</a></>}
      </footer>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}
