// Неделя 9: внести base-токены в vault и получить share-токены.
// AMOUNT — в целых токенах (по умолчанию 1000). Для второго пользователя: WALLET=...
import { SystemProgram } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
} from "@solana/spl-token";
import { BN } from "@anchor-lang/core";
import { getProgram, pk, readDeployed, recordTx, run } from "./common";
import { userCardPda, vaultPdas } from "./pda";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const baseMint = pk(d.baseMint, "baseMint");
  const p = vaultPdas(program.programId, baseMint);
  const decimals = (await getMint(conn, baseMint)).decimals;
  const amount = new BN(Number(process.env.AMOUNT ?? 1000) * 10 ** decimals);

  const userShare = getAssociatedTokenAddressSync(p.shareMint, wallet.publicKey);
  const before = (await conn.getAccountInfo(userShare))
    ? (await getAccount(conn, userShare)).amount
    : 0n;

  const sig = await program.methods
    .deposit(amount)
    .accountsPartial({
      user: wallet.publicKey,
      vault: p.vault,
      vaultAuthority: p.vaultAuthority,
      userCard: userCardPda(program.programId, p.vault, wallet.publicKey),
      baseVault: p.baseVault,
      shareMint: p.shareMint,
      userBaseAccount: getAssociatedTokenAddressSync(baseMint, wallet.publicKey),
      userShareAccount: userShare,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  recordTx(`deposit_${wallet.publicKey.toBase58().slice(0, 4)}_${Date.now()}`, sig);

  const after = (await getAccount(conn, userShare)).amount;
  console.log(`Внесено ${amount.toString()} base, получено ${(after - before).toString()} share`);
});
