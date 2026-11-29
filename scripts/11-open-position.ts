// Неделя 11, шаг 3: вручную, со своего кошелька, открываем позицию вокруг текущей цены,
// чтобы в пуле появилась ликвидность. RANGE — ширина в % (по умолчанию ±10%),
// AMOUNT_A — сколько tokenA положить (по умолчанию 10 000).
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { connection, explorerAddr, explorerTx, loadKeypair, pk, readDeployed, run, saveDeployed } from "./common";
import { fetchPool, initSdk, liquidityForAmounts, priceToTick, tickToPrice, txVersion } from "./raydium";

run(async () => {
  const conn = connection();
  const owner = loadKeypair();
  const d = readDeployed();
  const raydium = await initSdk(conn, owner);
  const poolId = pk(d.pool, "pool");
  const pool = await fetchPool(conn, poolId);

  const range = Number(process.env.RANGE ?? 10) / 100;
  const lowPrice = pool.price * (1 - range);
  const highPrice = pool.price * (1 + range);
  const tickLower = priceToTick(lowPrice, pool.decA, pool.decB, pool.tickSpacing);
  const tickUpper = priceToTick(highPrice, pool.decA, pool.decB, pool.tickSpacing);
  const amountA = BigInt(Number(process.env.AMOUNT_A ?? 10_000) * 10 ** pool.decA);
  const est = liquidityForAmounts(pool.sqrtPriceX64, tickLower, tickUpper, amountA, amountA * 100n);
  const otherMax = (est.needB * 105n) / 100n; // +5% запас

  console.log(`Текущая цена ${pool.price.toFixed(6)} (tick ${pool.tickCurrent})`);
  console.log(`Диапазон ${tickToPrice(tickLower, pool.decA, pool.decB).toFixed(6)} – ${tickToPrice(tickUpper, pool.decA, pool.decB).toFixed(6)}  (ticks ${tickLower}..${tickUpper})`);

  const { poolInfo, poolKeys } = await raydium.clmm.getPoolInfoFromRpc(poolId.toBase58());
  const { execute, extInfo } = await raydium.clmm.openPositionFromBase({
    poolInfo,
    poolKeys,
    tickUpper: Math.max(tickLower, tickUpper),
    tickLower: Math.min(tickLower, tickUpper),
    base: "MintA",
    ownerInfo: { useSOLBalance: true },
    baseAmount: new BN(amountA.toString()),
    otherAmountMax: new BN(otherMax.toString()),
    txVersion,
    computeBudgetConfig: { units: 600_000, microLamports: 100_000 },
  } as any);
  const { txId } = await execute({ sendAndConfirm: true });
  const nft = (extInfo as any).nftMint?.toBase58?.() ?? String((extInfo as any).nftMint);

  saveDeployed({
    manualPosition: { nftMint: nft, tickLower, tickUpper, lowPrice, highPrice },
    txs: { ...(readDeployed().txs ?? {}), manual_open_position: explorerTx(txId) },
  });
  console.log("Позиция открыта. NFT:", explorerAddr(nft));
  console.log("tx:", explorerTx(txId));
});
