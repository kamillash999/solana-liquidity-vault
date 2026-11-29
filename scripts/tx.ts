// Отправка/симуляция транзакций с compute budget (нужно для CPI в Raydium).
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

async function build(conn: Connection, payer: Keypair, ixs: TransactionInstruction[], signers: Keypair[] = []) {
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }), ...ixs],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([payer, ...signers]);
  return tx;
}

/** Отправляет транзакцию. allowFail=true — отправить без preflight, чтобы
 *  неудачная транзакция попала в блокчейн (для отчёта о slippage). */
export async function send(
  conn: Connection,
  payer: Keypair,
  ixs: TransactionInstruction[],
  signers: Keypair[] = [],
  allowFail = false,
) {
  const tx = await build(conn, payer, ixs, signers);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: allowFail });
  const res = await conn.confirmTransaction(sig, "confirmed");
  if (res.value.err && !allowFail) {
    const t = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    console.error(t?.meta?.logMessages?.join("\n"));
    throw new Error("Транзакция не прошла: " + JSON.stringify(res.value.err));
  }
  return { sig, err: res.value.err };
}

/** Симулирует и возвращает балансы token-аккаунтов ПОСЛЕ транзакции. */
export async function simulateTokenBalances(
  conn: Connection,
  payer: Keypair,
  ixs: TransactionInstruction[],
  tokenAccounts: PublicKey[],
  signers: Keypair[] = [],
) {
  const tx = await build(conn, payer, ixs, signers);
  const sim = await conn.simulateTransaction(tx, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    accounts: { encoding: "base64", addresses: tokenAccounts.map((a) => a.toBase58()) },
  });
  if (sim.value.err) {
    console.error(sim.value.logs?.join("\n"));
    throw new Error("Симуляция не прошла: " + JSON.stringify(sim.value.err));
  }
  // SPL token account: amount (u64 LE) по смещению 64
  return sim.value.accounts!.map((a: any) => Buffer.from(a.data[0], "base64").readBigUInt64LE(64));
}

export async function simulateTokenBalance(
  conn: Connection,
  payer: Keypair,
  ixs: TransactionInstruction[],
  tokenAccount: PublicKey,
  signers: Keypair[] = [],
) {
  return (await simulateTokenBalances(conn, payer, ixs, [tokenAccount], signers))[0];
}
