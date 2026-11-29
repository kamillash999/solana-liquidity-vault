// Неделя 13: vault выводит всю ликвидность и закрывает позицию.
//   SLIPPAGE_BPS=100 — минимумы = ожидаемое (по симуляции) − 1%
import { BN } from "@anchor-lang/core";
import { getAccount } from "@solana/spl-token";
import { getProgram, pk, readDeployed, recordTx, run, saveDeployed } from "./common";
import { vaultPdas } from "./pda";
import { fetchPool } from "./raydium";
import { bitmapRemaining, manageAccounts } from "./position-accounts";
import { send, simulateTokenBalances } from "./tx";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const baseMint = pk(d.baseMint, "baseMint");
  const p = vaultPdas(program.programId, baseMint);
  const pool = await fetchPool(conn, pk(d.pool, "pool"));
  const pos = d.vaultPosition;
  const acc = manageAccounts(wallet.publicKey, p, baseMint, pool, pk(pos?.nftMint, "vaultPosition.nftMint"), pos.tickLower, pos.tickUpper);

  const ix = (m0: bigint, m1: bigint) =>
    program.methods.closePosition(new BN(m0.toString()), new BN(m1.toString()))
      .accountsPartial(acc).remainingAccounts(bitmapRemaining(pool)).instruction();

  const b0 = (await getAccount(conn, acc.vaultToken0)).amount;
  const b1 = (await getAccount(conn, acc.vaultToken1)).amount;
  const [s0, s1] = await simulateTokenBalances(conn, wallet, [await ix(0n, 0n)], [acc.vaultToken0, acc.vaultToken1]);
  const bps = BigInt(process.env.SLIPPAGE_BPS ?? 100);
  const min0 = ((s0 - b0) * (10_000n - bps)) / 10_000n;
  const min1 = ((s1 - b1) * (10_000n - bps)) / 10_000n;
  console.log(`Ожидаем вернуть ${s0 - b0} / ${s1 - b1}, минимум ${min0} / ${min1}`);

  const { sig } = await send(conn, wallet, [await ix(min0, min1)]);
  recordTx(`close_position_${Date.now()}`, sig);
  const g0 = (await getAccount(conn, acc.vaultToken0)).amount - b0;
  const g1 = (await getAccount(conn, acc.vaultToken1)).amount - b1;
  console.log(`Вернулось: token0=${g0}, token1=${g1}`);
  saveDeployed({ closedPositions: [...(d.closedPositions ?? []), { ...pos, returned0: g0.toString(), returned1: g1.toString() }] });
});
