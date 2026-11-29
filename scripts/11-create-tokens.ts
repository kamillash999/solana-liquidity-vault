// Неделя 11, шаг 1: два своих тестовых токена (TKA, TKB) по 1 000 000 каждого.
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { connection, explorerAddr, loadKeypair, run, saveDeployed } from "./common";

const DECIMALS = 6;

run(async () => {
  const conn = connection();
  const me = loadKeypair();
  const sol = (await conn.getBalance(me.publicKey)) / LAMPORTS_PER_SOL;
  console.log("Баланс:", sol, "SOL");
  if (sol < 2) console.log("⚠ Пополните кошелёк на https://faucet.solana.com (нужно ~3 SOL)");

  const out: Record<string, string> = {};
  for (const name of ["tokenX", "tokenY"]) {
    const mint = await createMint(conn, me, me.publicKey, null, DECIMALS);
    const ata = await getOrCreateAssociatedTokenAccount(conn, me, mint, me.publicKey);
    await mintTo(conn, me, mint, ata.address, me, 1_000_000n * 10n ** BigInt(DECIMALS));
    out[name] = mint.toBase58();
    console.log(name, explorerAddr(mint));
  }
  // Raydium сортирует mint-ы: mintA (token0) — меньший адрес
  const [a, b] = [out.tokenX, out.tokenY].sort((x, y) =>
    Buffer.compare(new PublicKey(x).toBuffer(), new PublicKey(y).toBuffer()),
  );
  saveDeployed({ tokenA: a, tokenB: b, tokenDecimals: DECIMALS });
  console.log("\ntokenA (mint0):", a, "\ntokenB (mint1):", b);
});
