// Неделя 11, шаг 2: CLMM-пул Raydium из своих токенов в devnet.
// PRICE — начальная цена: сколько tokenB за 1 tokenA (по умолчанию 1).
import { Decimal } from "decimal.js";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { connection, explorerAddr, loadKeypair, pk, readDeployed, run, saveDeployed, explorerTx } from "./common";
import { CLMM_PROGRAM_ID, fetchPool, initSdk, poolPda, txVersion } from "./raydium";

run(async () => {
  const conn = connection();
  const owner = loadKeypair();
  const d = readDeployed();
  const raydium = await initSdk(conn, owner);

  const mint = (address: string) => ({
    address,
    programId: TOKEN_PROGRAM_ID.toBase58(),
    decimals: d.tokenDecimals ?? 6,
  });

  // Конфиги комиссий devnet: https://api-v3-devnet.raydium.io/main/clmm-config
  const configs = await raydium.api.getClmmConfigs();
  const cfg = configs.find((c: any) => c.tickSpacing === 10) ?? configs[0];
  console.log(`AMM config: ${cfg.id}  tickSpacing=${cfg.tickSpacing}  fee=${cfg.tradeFeeRate / 10_000}%`);

  // если пул из этих токенов с этим конфигом уже создан — не создаём второй раз
  const existing = poolPda(new PublicKey(cfg.id), pk(d.tokenA, "tokenA"), pk(d.tokenB, "tokenB"));
  if (await conn.getAccountInfo(existing)) {
    const pool = await fetchPool(conn, existing);
    saveDeployed({
      pool: existing.toBase58(), poolAmmConfig: pool.ammConfig.toBase58(), poolVaultA: pool.vaultA.toBase58(),
      poolVaultB: pool.vaultB.toBase58(), poolObservation: pool.observation.toBase58(),
      poolTickSpacing: pool.tickSpacing, poolPrice: pool.price,
    });
    console.log("Пул уже создан:", explorerAddr(existing), "цена", pool.price);
    return;
  }

  const { execute, extInfo } = await raydium.clmm.createPool({
    programId: CLMM_PROGRAM_ID,
    mint1: mint(pk(d.tokenA, "tokenA").toBase58()) as any,
    mint2: mint(pk(d.tokenB, "tokenB").toBase58()) as any,
    ammConfig: { ...cfg, id: new PublicKey(cfg.id), fundOwner: "", description: "" } as any,
    initialPrice: new Decimal(process.env.PRICE ?? 1),
    txVersion,
  });
  const { txId } = await execute({ sendAndConfirm: true });
  const poolId: string =
    (extInfo as any).address?.id?.toString() ??
    poolPda(new PublicKey(cfg.id), pk(d.tokenA, "tokenA"), pk(d.tokenB, "tokenB")).toBase58();

  const pool = await fetchPool(conn, new PublicKey(poolId));
  saveDeployed({
    pool: poolId,
    poolAmmConfig: pool.ammConfig.toBase58(),
    poolVaultA: pool.vaultA.toBase58(),
    poolVaultB: pool.vaultB.toBase58(),
    poolObservation: pool.observation.toBase58(),
    poolTickSpacing: pool.tickSpacing,
    poolPrice: pool.price,
    txs: { ...(readDeployed().txs ?? {}), create_pool: explorerTx(txId) },
  });
  console.log("Пул создан:", explorerAddr(poolId));
  console.log("tx:", explorerTx(txId));
  console.log("Цена:", pool.price, "tokenB за 1 tokenA, tick =", pool.tickCurrent);
});
