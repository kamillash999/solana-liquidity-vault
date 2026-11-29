// Неделя 8: «создать vault» — настройки, share-токен и хранилище (все PDA).
import { SystemProgram, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { explorerAddr, getProgram, pk, readDeployed, recordTx, run, saveDeployed } from "./common";
import { vaultPdas } from "./pda";

run(async () => {
  const { program, wallet } = getProgram();
  const d = readDeployed();
  const baseMint = pk(process.env.BASE_MINT ?? d.baseMint, "baseMint");
  const p = vaultPdas(program.programId, baseMint);

  const sig = await program.methods
    .initializeVault()
    .accountsPartial({
      admin: wallet.publicKey,
      baseMint,
      vault: p.vault,
      vaultAuthority: p.vaultAuthority,
      shareMint: p.shareMint,
      baseVault: p.baseVault,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .rpc();

  saveDeployed({
    programId: program.programId.toBase58(),
    admin: wallet.publicKey.toBase58(),
    baseMint: baseMint.toBase58(),
    vault: p.vault.toBase58(),
    vaultAuthority: p.vaultAuthority.toBase58(),
    shareMint: p.shareMint.toBase58(),
    baseVault: p.baseVault.toBase58(),
  });
  recordTx("initialize_vault", sig);

  console.log("\nАккаунты vault в Explorer:");
  console.log("  Program        ", explorerAddr(program.programId));
  console.log("  Vault (config) ", explorerAddr(p.vault));
  console.log("  Vault authority", explorerAddr(p.vaultAuthority));
  console.log("  Share mint     ", explorerAddr(p.shareMint));
  console.log("  Base vault     ", explorerAddr(p.baseVault));
});
