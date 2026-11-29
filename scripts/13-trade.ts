// Неделя 13: обмены с ДРУГОГО кошелька (трейдер), чтобы позиция vault заработала комиссии.
// Трейдер вызывает Raydium swap_v2 напрямую (без нашей программы).
//   ROUNDS=6 AMOUNT=300   — 6 обменов туда-обратно по 300 токенов
//   PUSH=B AMOUNT=50000   — один большой обмен, чтобы вытолкнуть цену из диапазона
//                           (PUSH=A — продаём A, цена вниз; PUSH=B — продаём B, цена вверх)
import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, getOrCreateAssociatedTokenAccount, transfer,
} from "@solana/spl-token";
import { ROOT, connection, explorerTx, loadKeypair, pk, readDeployed, recordTx, run } from "./common";
import {
  CLMM_PROGRAM_ID, MEMO_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, bitmapExtensionPda, fetchPool, swapTickArrays,
} from "./raydium";
import { send } from "./tx";

const TRADER_FILE = path.join(ROOT, "deployed", "trader-keypair.json"); // в .gitignore

function trader(): Keypair {
  if (!fs.existsSync(TRADER_FILE)) {
    fs.writeFileSync(TRADER_FILE, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  }
  return loadKeypair(TRADER_FILE);
}

const disc = (name: string) => crypto.createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);

async function swapIx(conn: any, t: Keypair, poolPk: PublicKey, sellA: boolean, amount: bigint) {
  const pool = await fetchPool(conn, poolPk);
  const [inMint, outMint] = sellA ? [pool.mintA, pool.mintB] : [pool.mintB, pool.mintA];
  const [inVault, outVault] = sellA ? [pool.vaultA, pool.vaultB] : [pool.vaultB, pool.vaultA];
  const data = Buffer.alloc(8 + 8 + 8 + 16 + 1);
  disc("swap_v2").copy(data, 0);
  data.writeBigUInt64LE(amount, 8);
  data.writeBigUInt64LE(0n, 16); // минимум 0 — это тестовый трейдер
  // sqrt_price_limit_x64 = 0 (16 байт нулей), is_base_input = true
  data.writeUInt8(1, 40);
  const ticks = await swapTickArrays(conn, pool, sellA);
  const keys = [
    { pubkey: t.publicKey, isSigner: true, isWritable: false },
    { pubkey: pool.ammConfig, isSigner: false, isWritable: false },
    { pubkey: pool.address, isSigner: false, isWritable: true },
    { pubkey: getAssociatedTokenAddressSync(inMint, t.publicKey), isSigner: false, isWritable: true },
    { pubkey: getAssociatedTokenAddressSync(outMint, t.publicKey), isSigner: false, isWritable: true },
    { pubkey: inVault, isSigner: false, isWritable: true },
    { pubkey: outVault, isSigner: false, isWritable: true },
    { pubkey: pool.observation, isSigner: false, isWritable: true },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: MEMO_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: inMint, isSigner: false, isWritable: false },
    { pubkey: outMint, isSigner: false, isWritable: false },
    { pubkey: bitmapExtensionPda(pool.address), isSigner: false, isWritable: true },
    ...ticks.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })),
  ];
  return new TransactionInstruction({ programId: CLMM_PROGRAM_ID, keys, data });
}

run(async () => {
  const conn = connection();
  const me = loadKeypair();
  const t = trader();
  const d = readDeployed();
  const poolPk = pk(d.pool, "pool");
  const dec = 10 ** (d.tokenDecimals ?? 6);
  const amount = BigInt(Number(process.env.AMOUNT ?? 300) * dec);

  // финансируем трейдера: SOL на комиссии и токены обоих видов
  if ((await conn.getBalance(t.publicKey)) < 0.05 * LAMPORTS_PER_SOL) {
    await sendAndConfirmTransaction(conn, new Transaction().add(
      SystemProgram.transfer({ fromPubkey: me.publicKey, toPubkey: t.publicKey, lamports: 0.1 * LAMPORTS_PER_SOL }),
    ), [me]);
  }
  const need = process.env.PUSH ? amount : amount * 2n;
  for (const m of [pk(d.tokenA, "tokenA"), pk(d.tokenB, "tokenB")]) {
    const from = await getOrCreateAssociatedTokenAccount(conn, me, m, me.publicKey);
    const to = await getOrCreateAssociatedTokenAccount(conn, me, m, t.publicKey);
    if (to.amount < need) await transfer(conn, me, from.address, to.address, me, need - to.amount);
  }
  console.log("Трейдер:", t.publicKey.toBase58());

  const before = await fetchPool(conn, poolPk);
  if (process.env.PUSH) {
    // если в пуле не хватает ликвидности на всю сумму — пробуем меньше
    let done = false;
    for (const a of [amount, amount / 2n, amount / 4n, amount / 8n]) {
      try {
        const { sig } = await send(conn, t, [await swapIx(conn, t, poolPk, process.env.PUSH === "A", a)]);
        recordTx(`trader_push_${process.env.PUSH}`, sig);
        done = true;
        break;
      } catch (e: any) {
        console.log(`  обмен ${a} не прошёл (${String(e.message ?? e).slice(0, 80)}), пробую меньше`);
      }
    }
    if (!done) throw new Error("Не удалось сдвинуть цену");
  } else {
    const rounds = Number(process.env.ROUNDS ?? 6);
    for (let i = 0; i < rounds; i++) {
      const sellA = i % 2 === 0;
      try {
        const { sig } = await send(conn, t, [await swapIx(conn, t, poolPk, sellA, amount)]);
        console.log(`  обмен ${i + 1}/${rounds} (${sellA ? "A→B" : "B→A"}):`, explorerTx(sig));
      } catch (e: any) {
        console.log(`  обмен ${i + 1}/${rounds} пропущен: ${String(e.message ?? e).slice(0, 80)}`);
      }
    }
  }
  const after = await fetchPool(conn, poolPk);
  console.log(`Цена: ${before.price.toFixed(6)} → ${after.price.toFixed(6)} (tick ${before.tickCurrent} → ${after.tickCurrent})`);
});
