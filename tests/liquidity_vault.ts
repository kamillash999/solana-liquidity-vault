// Тесты Liquidity Vault на localnet (`anchor test --provider.cluster localnet`).
// Покрывают недели 8–10. Недели 12–13 проверяются скриптами в devnet,
// потому что там нужен настоящий пул Raydium.
import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { expect } from "chai";
import { vaultPdas, userCardPda } from "../scripts/pda";

describe("Liquidity Vault", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.liquidityVault as Program<any>;
  const conn = provider.connection;
  const admin = (provider.wallet as anchor.Wallet).payer;
  const alice = Keypair.generate();
  const bob = Keypair.generate();

  let baseMint: PublicKey;
  let p: ReturnType<typeof vaultPdas>;

  const ata = (owner: PublicKey, mint: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

  before(async () => {
    for (const u of [alice, bob]) {
      await conn.confirmTransaction(await conn.requestAirdrop(u.publicKey, 2 * LAMPORTS_PER_SOL));
    }
    baseMint = await createMint(conn, admin, admin.publicKey, null, 6);
    for (const u of [alice, bob]) {
      const a = await getOrCreateAssociatedTokenAccount(conn, admin, baseMint, u.publicKey);
      await mintTo(conn, admin, baseMint, a.address, admin, 10_000_000_000);
    }
    p = vaultPdas(program.programId, baseMint);
  });

  // ---------------- Неделя 8 ----------------
  it("W8: создаёт vault, share-mint и хранилище (все PDA)", async () => {
    await program.methods
      .initializeVault()
      .accountsPartial({
        admin: admin.publicKey,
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
    const v: any = await program.account.vault.fetch(p.vault);
    expect(v.admin.toBase58()).to.eq(admin.publicKey.toBase58());
    expect(v.shareMint.toBase58()).to.eq(p.shareMint.toBase58());
    const bv = await getAccount(conn, p.baseVault);
    expect(bv.owner.toBase58()).to.eq(p.vaultAuthority.toBase58()); // хранилищем владеет PDA
  });

  it("W8: пользователи открывают карточки", async () => {
    for (const u of [alice, bob]) {
      await program.methods
        .openUserCard()
        .accountsPartial({
          owner: u.publicKey,
          vault: p.vault,
          userCard: userCardPda(program.programId, p.vault, u.publicKey),
          systemProgram: SystemProgram.programId,
        })
        .signers([u])
        .rpc();
    }
    const v: any = await program.account.vault.fetch(p.vault);
    expect(v.usersCount.toNumber()).to.eq(2);
  });
});
