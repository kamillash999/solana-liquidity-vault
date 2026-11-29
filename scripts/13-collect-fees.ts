// Неделя 13: vault забирает накопленные комиссии позиции.
import { getAccount } from "@solana/spl-token";
import { getProgram, pk, readDeployed, recordTx, run, saveDeployed } from "./common";
import { vaultPdas } from "./pda";
import { fetchPersonalPosition, fetchPool } from "./raydium";
import { bitmapRemaining, manageAccounts } from "./position-accounts";
import { send } from "./tx";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const baseMint = pk(d.baseMint, "baseMint");
  const p = vaultPdas(program.programId, baseMint);
  const pool = await fetchPool(conn, pk(d.pool, "pool"));
  const pos = d.vaultPosition;
  const acc = manageAccounts(wallet.publicKey, p, baseMint, pool, pk(pos?.nftMint, "vaultPosition.nftMint"), pos.tickLower, pos.tickUpper);

  const b0 = (await getAccount(conn, acc.vaultToken0)).amount;
  const b1 = (await getAccount(conn, acc.vaultToken1)).amount;
  const ix = await program.methods.collectFees().accountsPartial(acc).remainingAccounts(bitmapRemaining(pool)).instruction();
  const { sig } = await send(conn, wallet, [ix]);
  recordTx(`collect_fees_${Date.now()}`, sig);
  const f0 = (await getAccount(conn, acc.vaultToken0)).amount - b0;
  const f1 = (await getAccount(conn, acc.vaultToken1)).amount - b1;
  console.log(`Комиссии: token0=${f0}, token1=${f1}`);
  saveDeployed({ lastFees: { token0: f0.toString(), token1: f1.toString() } });
  const left = await fetchPersonalPosition(conn, acc.positionNftMint);
  console.log("Ликвидность позиции не изменилась:", left?.liquidity.toString());
});
