// Печатает текущее состояние vault и карточки текущего кошелька.
import { getAccount, getMint } from "@solana/spl-token";
import { getProgram, pk, readDeployed, run } from "./common";
import { userCardPda } from "./pda";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const vaultPk = pk(d.vault, "vault");
  const v: any = await (program.account as any).vault.fetch(vaultPk);
  const share = await getMint(conn, v.shareMint);
  const base = await getAccount(conn, v.baseVault);

  console.log("=== Vault", vaultPk.toBase58());
  console.log("admin          ", v.admin.toBase58());
  console.log("base_mint      ", v.baseMint.toBase58());
  console.log("в хранилище    ", base.amount.toString());
  console.log("share supply   ", share.supply.toString());
  console.log("total_deposited", v.totalDeposited.toString());
  console.log("users          ", v.usersCount.toString());
  if (share.supply > 0n) {
    console.log("цена 1 share   ", Number(base.amount) / Number(share.supply), "base");
  }
  for (const k of Object.keys(v)) {
    if (!["admin", "baseMint", "shareMint", "baseVault", "totalDeposited", "usersCount", "bump", "authorityBump"].includes(k)) {
      console.log(k.padEnd(15), v[k]?.toString?.() ?? v[k]);
    }
  }

  const card = userCardPda(program.programId, vaultPk, wallet.publicKey);
  const c: any = await (program.account as any).userCard.fetchNullable(card);
  console.log("\n=== Моя карточка", card.toBase58());
  console.log(c ? `deposited = ${c.deposited.toString()}` : "не открыта");
});
