// Неделя 12, подготовка: новый vault для токена пула (base = tokenA),
// привязка к пулу (init_strategy → второе хранилище) и депозит.
// Vault недель 8–10 остаётся в devnet, его адрес сохраняется как legacyVault.
import { BN } from "@anchor-lang/core";
import { SystemProgram, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { explorerAddr, getProgram, pk, readDeployed, recordTx, run, saveDeployed } from "./common";
import { userCardPda, vaultPdas } from "./pda";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const useB = process.env.BASE === "B";
  const baseMint = pk(useB ? d.tokenB : d.tokenA, "tokenA");
  const quoteMint = pk(useB ? d.tokenA : d.tokenB, "tokenB");
  const pool = pk(d.pool, "pool");
  const p = vaultPdas(program.programId, baseMint);

  if (d.vault && d.vault !== p.vault.toBase58() && !d.legacyVault) {
    saveDeployed({ legacyVault: d.vault, legacyBaseMint: d.baseMint });
  }

  if (!(await conn.getAccountInfo(p.vault))) {
    const sig = await program.methods
      .initializeVault()
      .accountsPartial({
        admin: wallet.publicKey, baseMint, vault: p.vault, vaultAuthority: p.vaultAuthority,
        shareMint: p.shareMint, baseVault: p.baseVault, tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId, rent: SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    recordTx("initialize_vault_pool_token", sig);
  }

  const v: any = await (program.account as any).vault.fetch(p.vault);
  if (v.pool.equals(SystemProgram.programId)) {
    const sig = await program.methods
      .initStrategy()
      .accountsPartial({
        admin: wallet.publicKey, vault: p.vault, vaultAuthority: p.vaultAuthority, pool,
        quoteMint, quoteVault: p.quoteVault, tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId, rent: SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    recordTx("init_strategy", sig);
  }

  const card = userCardPda(program.programId, p.vault, wallet.publicKey);
  if (!(await conn.getAccountInfo(card))) {
    await program.methods.openUserCard()
      .accountsPartial({ owner: wallet.publicKey, vault: p.vault, userCard: card, systemProgram: SystemProgram.programId })
      .rpc();
  }

  const amount = Number(process.env.AMOUNT ?? 5_000) * 10 ** (d.tokenDecimals ?? 6);
  const sig = await program.methods
    .deposit(new BN(amount))
    .accountsPartial({
      user: wallet.publicKey, vault: p.vault, vaultAuthority: p.vaultAuthority, userCard: card,
      baseVault: p.baseVault, shareMint: p.shareMint,
      userBaseAccount: getAssociatedTokenAddressSync(baseMint, wallet.publicKey),
      userShareAccount: getAssociatedTokenAddressSync(p.shareMint, wallet.publicKey),
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  recordTx("deposit_pool_token", sig);

  saveDeployed({
    baseMint: baseMint.toBase58(), quoteMint: quoteMint.toBase58(), vault: p.vault.toBase58(),
    vaultAuthority: p.vaultAuthority.toBase58(), shareMint: p.shareMint.toBase58(),
    baseVault: p.baseVault.toBase58(), quoteVault: p.quoteVault.toBase58(),
  });
  console.log("Vault:", explorerAddr(p.vault));
  console.log("Quote vault (второе хранилище):", explorerAddr(p.quoteVault));
});
