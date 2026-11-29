// Неделя 12: vault меняет токены через свой CLMM-пул.
//   AMOUNT=500          сколько отдать (в целых токенах)
//   DIR=quote           обмен quote → base (по умолчанию base → quote)
//   SLIPPAGE_BPS=100    минимум = ожидаемое − 1%
//   FORCE_FAIL=1        минимум = ожидаемое + 5% → Raydium отклонит обмен (для отчёта)
import { BN } from "@anchor-lang/core";
import { TOKEN_PROGRAM_ID, getAccount } from "@solana/spl-token";
import { getProgram, pk, readDeployed, recordTx, run, explorerTx, saveDeployed } from "./common";
import { vaultPdas } from "./pda";
import {
  CLMM_PROGRAM_ID, MEMO_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  bitmapExtensionPda, fetchPool, swapTickArrays,
} from "./raydium";
import { send, simulateTokenBalance } from "./tx";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const baseMint = pk(d.baseMint, "baseMint");
  const quoteMint = pk(d.quoteMint, "quoteMint");
  const p = vaultPdas(program.programId, baseMint);
  const pool = await fetchPool(conn, pk(d.pool, "pool"));

  const baseToQuote = process.env.DIR !== "quote";
  const inputMint = baseToQuote ? baseMint : quoteMint;
  const zeroForOne = inputMint.equals(pool.mintA);
  const inputPoolVault = zeroForOne ? pool.vaultA : pool.vaultB;
  const outputPoolVault = zeroForOne ? pool.vaultB : pool.vaultA;
  const outputVault = baseToQuote ? p.quoteVault : p.baseVault;
  const amountIn = new BN(Number(process.env.AMOUNT ?? 500) * 10 ** (d.tokenDecimals ?? 6));

  const tickArrays = await swapTickArrays(conn, pool, zeroForOne);
  const remaining = [bitmapExtensionPda(pool.address), ...tickArrays].map((pubkey) => ({
    pubkey, isSigner: false, isWritable: true,
  }));

  const ix = (minOut: BN) =>
    program.methods
      .swap(amountIn, minOut, baseToQuote)
      .accountsPartial({
        admin: wallet.publicKey, vault: p.vault, vaultAuthority: p.vaultAuthority,
        baseVault: p.baseVault, quoteVault: p.quoteVault, baseMint, quoteMint,
        clmmProgram: CLMM_PROGRAM_ID, ammConfig: pool.ammConfig, pool: pool.address,
        inputPoolVault, outputPoolVault, observationState: pool.observation,
        tokenProgram: TOKEN_PROGRAM_ID, tokenProgram2022: TOKEN_2022_PROGRAM_ID, memoProgram: MEMO_PROGRAM_ID,
      })
      .remainingAccounts(remaining)
      .instruction();

  // 1) ожидаемая сумма: симулируем тот же обмен с минимумом 0
  const before = (await getAccount(conn, outputVault)).amount;
  const after = await simulateTokenBalance(conn, wallet, [await ix(new BN(0))], outputVault);
  const expected = after - before;
  const bps = BigInt(process.env.SLIPPAGE_BPS ?? 100);
  const minOut = process.env.FORCE_FAIL ? (expected * 105n) / 100n : (expected * (10_000n - bps)) / 10_000n;

  console.log(`Цена до: ${pool.price.toFixed(6)} B за 1 A (tick ${pool.tickCurrent})`);
  console.log(`Отдаём ${amountIn.toString()}, ожидаем ${expected}, минимум ${minOut}`);

  // 2) реальный обмен
  const { sig, err } = await send(conn, wallet, [await ix(new BN(minOut.toString()))], [], !!process.env.FORCE_FAIL);
  if (err) {
    console.log("❌ Обмен отклонён (slippage):", explorerTx(sig));
    saveDeployed({ txs: { ...(readDeployed().txs ?? {}), swap_rejected_slippage: explorerTx(sig) } });
    return;
  }
  recordTx(`swap_${baseToQuote ? "base_to_quote" : "quote_to_base"}_${Date.now()}`, sig);
  const got = (await getAccount(conn, outputVault)).amount - before;
  const poolAfter = await fetchPool(conn, pool.address);
  console.log(`Получено ${got}`);
  if (!readDeployed().firstSwap) {
    saveDeployed({ firstSwap: { amountIn: amountIn.toString(), expected: expected.toString(), got: got.toString(), priceBefore: pool.price, priceAfter: (await fetchPool(conn, pool.address)).price } });
  }
  console.log(`Цена после: ${poolAfter.price.toFixed(6)} (tick ${poolAfter.tickCurrent}), сдвиг ${(((poolAfter.price - pool.price) / pool.price) * 100).toFixed(3)}%`);
});
