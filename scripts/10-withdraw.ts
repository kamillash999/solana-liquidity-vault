// Неделя 10: вернуть share-токены и забрать свою долю. SHARES — в целых share (по умолчанию все).
// После выполнения печатает inner instructions (CPI) транзакции.
import { TOKEN_PROGRAM_ID, getAccount, getAssociatedTokenAddressSync, getMint } from "@solana/spl-token";
import { BN } from "@anchor-lang/core";
import { getProgram, pk, readDeployed, recordTx, run } from "./common";
import { userCardPda, vaultPdas } from "./pda";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const baseMint = pk(d.baseMint, "baseMint");
  const p = vaultPdas(program.programId, baseMint);
  const decimals = (await getMint(conn, p.shareMint)).decimals;
  const userShare = getAssociatedTokenAddressSync(p.shareMint, wallet.publicKey);
  const userBase = getAssociatedTokenAddressSync(baseMint, wallet.publicKey);
  const myShares = (await getAccount(conn, userShare)).amount;
  const shares = process.env.SHARES
    ? new BN(Number(process.env.SHARES) * 10 ** decimals)
    : new BN(myShares.toString());

  const before = (await getAccount(conn, userBase)).amount;
  const sig = await program.methods
    .withdraw(shares)
    .accountsPartial({
      user: wallet.publicKey,
      vault: p.vault,
      vaultAuthority: p.vaultAuthority,
      userCard: userCardPda(program.programId, p.vault, wallet.publicKey),
      baseVault: p.baseVault,
      shareMint: p.shareMint,
      userBaseAccount: userBase,
      userShareAccount: userShare,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
  recordTx(`withdraw_${Date.now()}`, sig);
  const after = (await getAccount(conn, userBase)).amount;
  console.log(`Сожжено ${shares.toString()} share → получено ${(after - before).toString()} base`);

  // Разбор CPI
  const tx = await conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0 });
  console.log("\nInner instructions (CPI из liquidity_vault):");
  for (const inner of tx?.meta?.innerInstructions ?? []) {
    for (const ix of inner.instructions as any[]) {
      console.log(`  ${ix.program ?? ix.programId.toBase58()}: ${ix.parsed?.type ?? ""}`, ix.parsed?.info ?? "");
    }
  }
});
