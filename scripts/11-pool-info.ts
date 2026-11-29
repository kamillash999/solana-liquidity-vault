// Неделя 11: состояние пула — цена, tick, ликвидность, балансы хранилищ пула.
import { getAccount } from "@solana/spl-token";
import { connection, explorerAddr, pk, readDeployed, run } from "./common";
import { fetchPersonalPosition, fetchPool, tickToPrice } from "./raydium";
import { PublicKey } from "@solana/web3.js";

run(async () => {
  const conn = connection();
  const d = readDeployed();
  const pool = await fetchPool(conn, pk(d.pool, "pool"));
  const va = await getAccount(conn, pool.vaultA);
  const vb = await getAccount(conn, pool.vaultB);
  console.log("Пул         ", explorerAddr(pool.address));
  console.log("mintA/mintB ", pool.mintA.toBase58(), "/", pool.mintB.toBase58());
  console.log("Цена        ", pool.price.toFixed(6), "B за 1 A");
  console.log("tickCurrent ", pool.tickCurrent, " tickSpacing", pool.tickSpacing);
  console.log("Ликвидность ", pool.liquidity.toString());
  console.log("В пуле      ", Number(va.amount) / 10 ** pool.decA, "A  |", Number(vb.amount) / 10 ** pool.decB, "B");
  for (const [name, pos] of [["ручная позиция", d.manualPosition], ["позиция vault", d.vaultPosition]] as const) {
    if (!pos?.nftMint) continue;
    const p = await fetchPersonalPosition(conn, new PublicKey(pos.nftMint));
    if (!p) { console.log(`${name}: закрыта`); continue; }
    const inRange = pool.tickCurrent >= p.tickLower && pool.tickCurrent < p.tickUpper;
    console.log(`\n${name}: [${tickToPrice(p.tickLower, pool.decA, pool.decB).toFixed(4)} – ${tickToPrice(p.tickUpper, pool.decA, pool.decB).toFixed(4)}]`,
      inRange ? "✅ в диапазоне" : "⛔ вне диапазона", " L =", p.liquidity.toString());
  }
});
