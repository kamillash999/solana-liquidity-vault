// Неделя 11, шаг 3: со своего кошелька открываю позицию вокруг текущей цены,
// чтобы в пуле появилась ликвидность. Инструкцию Raydium собираю сама
// (open_position_with_token22_nft) — так же, как это делает моя программа на неделе 13.
//   RANGE=10      диапазон ±10% от цены
//   AMOUNT_A=10000 сколько tokenA положить
import crypto from "crypto";
import {
  Keypair, PublicKey, SYSVAR_RENT_PUBKEY, SystemProgram, TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { connection, explorerAddr, explorerTx, loadKeypair, pk, readDeployed, run, saveDeployed } from "./common";
import {
  CLMM_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, bitmapExtensionPda, fetchPool, liquidityForAmounts,
  personalPositionPda, priceToTick, protocolPositionPda, tickArrayPda, tickArrayStart, tickToPrice,
} from "./raydium";
import { send } from "./tx";

const disc = (name: string) => crypto.createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);

run(async () => {
  const conn = connection();
  const me = loadKeypair();
  const d = readDeployed();
  const pool = await fetchPool(conn, pk(d.pool, "pool"));

  const range = Number(process.env.RANGE ?? 10) / 100;
  const lowPrice = pool.price * (1 - range);
  const highPrice = pool.price * (1 + range);
  const tickLower = priceToTick(lowPrice, pool.decA, pool.decB, pool.tickSpacing);
  const tickUpper = priceToTick(highPrice, pool.decA, pool.decB, pool.tickSpacing);
  const startL = tickArrayStart(tickLower, pool.tickSpacing);
  const startU = tickArrayStart(tickUpper, pool.tickSpacing);

  const amountA = BigInt(Number(process.env.AMOUNT_A ?? 10_000) * 10 ** pool.decA);
  const est = liquidityForAmounts(pool.sqrtPriceX64, tickLower, tickUpper, amountA, amountA * 100n);
  const max0 = (est.needA * 102n) / 100n + 1n;
  const max1 = (est.needB * 102n) / 100n + 1n;

  console.log(`Текущая цена ${pool.price.toFixed(6)} (tick ${pool.tickCurrent})`);
  console.log(`Диапазон ${tickToPrice(tickLower, pool.decA, pool.decB).toFixed(6)} – ${tickToPrice(tickUpper, pool.decA, pool.decB).toFixed(6)}  (ticks ${tickLower}..${tickUpper})`);
  console.log(`Ликвидность ${est.liquidity}, нужно ≈ ${est.needA} A и ${est.needB} B`);

  const nft = Keypair.generate();
  const data = Buffer.alloc(8 + 4 * 4 + 16 + 8 + 8 + 1 + 1);
  disc("open_position_with_token22_nft").copy(data, 0);
  data.writeInt32LE(tickLower, 8);
  data.writeInt32LE(tickUpper, 12);
  data.writeInt32LE(startL, 16);
  data.writeInt32LE(startU, 20);
  data.writeBigUInt64LE(est.liquidity & ((1n << 64n) - 1n), 24);
  data.writeBigUInt64LE(est.liquidity >> 64n, 32);
  data.writeBigUInt64LE(max0, 40);
  data.writeBigUInt64LE(max1, 48);
  data.writeUInt8(0, 56); // with_metadata = false
  data.writeUInt8(0, 57); // base_flag = None

  const w = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
  const r = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
  const ix = new TransactionInstruction({
    programId: CLMM_PROGRAM_ID,
    data,
    keys: [
      w(me.publicKey, true), // payer
      r(me.publicKey), // position_nft_owner
      w(nft.publicKey, true), // position_nft_mint
      w(getAssociatedTokenAddressSync(nft.publicKey, me.publicKey, false, TOKEN_2022_PROGRAM_ID)),
      w(pool.address),
      w(protocolPositionPda(pool.address, tickLower, tickUpper)),
      w(tickArrayPda(pool.address, startL)),
      w(tickArrayPda(pool.address, startU)),
      w(personalPositionPda(nft.publicKey)),
      w(getAssociatedTokenAddressSync(pool.mintA, me.publicKey)),
      w(getAssociatedTokenAddressSync(pool.mintB, me.publicKey)),
      w(pool.vaultA),
      w(pool.vaultB),
      r(SYSVAR_RENT_PUBKEY),
      r(SystemProgram.programId),
      r(TOKEN_PROGRAM_ID),
      r(ASSOCIATED_TOKEN_PROGRAM_ID),
      r(TOKEN_2022_PROGRAM_ID),
      r(pool.mintA),
      r(pool.mintB),
      w(bitmapExtensionPda(pool.address)),
    ],
  });

  const { sig } = await send(conn, me, [ix], [nft]);
  saveDeployed({
    manualPosition: { nftMint: nft.publicKey.toBase58(), tickLower, tickUpper, lowPrice, highPrice },
    txs: { ...(readDeployed().txs ?? {}), manual_open_position: explorerTx(sig) },
  });
  console.log("Позиция открыта. NFT:", explorerAddr(nft.publicKey));
  console.log("tx:", explorerTx(sig));
});
