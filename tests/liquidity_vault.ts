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
  const D = 1_000_000; // 6 decimals

  const deposit = (u: Keypair, amount: number) =>
    program.methods
      .deposit(new anchor.BN(amount))
      .accountsPartial({
        user: u.publicKey,
        vault: p.vault,
        vaultAuthority: p.vaultAuthority,
        userCard: userCardPda(program.programId, p.vault, u.publicKey),
        baseVault: p.baseVault,
        shareMint: p.shareMint,
        userBaseAccount: ata(u.publicKey, baseMint),
        userShareAccount: ata(u.publicKey, p.shareMint),
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([u])
      .rpc();
  const shares = async (u: Keypair) => Number((await getAccount(conn, ata(u.publicKey, p.shareMint))).amount);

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

  // ---------------- Неделя 9 ----------------
  it("W9: первый вкладчик получает share 1:1", async () => {
    await deposit(alice, 1_000 * D);
    expect(await shares(alice)).to.eq(1_000 * D);
  });

  it("W9: поздний вкладчик получает меньше share, если vault заработал (пример из методички)", async () => {
    // имитируем доход vault: +100 токенов прямо в хранилище
    await mintTo(conn, admin, baseMint, p.baseVault, admin, 100 * D);
    await deposit(bob, 110 * D); // 110 / 1100 * 1000 = 100
    expect(await shares(bob)).to.eq(100 * D);
    const card: any = await program.account.userCard.fetch(userCardPda(program.programId, p.vault, bob.publicKey));
    expect(card.deposited.toNumber()).to.eq(110 * D);
  });

  it("W9: внести ноль нельзя", async () => {
    try {
      await deposit(alice, 0);
      expect.fail("должна быть ошибка");
    } catch (e: any) {
      expect(e.toString()).to.match(/ZeroAmount/);
    }
  });

  // ---------------- Неделя 10 ----------------
  const withdraw = (u: Keypair, sh: number) =>
    program.methods
      .withdraw(new anchor.BN(sh))
      .accountsPartial({
        user: u.publicKey,
        vault: p.vault,
        vaultAuthority: p.vaultAuthority,
        userCard: userCardPda(program.programId, p.vault, u.publicKey),
        baseVault: p.baseVault,
        shareMint: p.shareMint,
        userBaseAccount: ata(u.publicKey, baseMint),
        userShareAccount: ata(u.publicKey, p.shareMint),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([u])
      .rpc();
  const base = async (u: Keypair) => Number((await getAccount(conn, ata(u.publicKey, baseMint))).amount);

  it("W10: Alice выводит всё и получает свои 1000 + доход 100", async () => {
    const before = await base(alice);
    await withdraw(alice, 1_000 * D); // в vault 1210, share 1100 → 1000/1100*1210 = 1100
    expect((await base(alice)) - before).to.eq(1_100 * D);
    expect(await shares(alice)).to.eq(0);
  });

  it("W10: Bob выводит половину своих share", async () => {
    const before = await base(bob);
    await withdraw(bob, 50 * D);
    expect((await base(bob)) - before).to.eq(55 * D);
    const card: any = await program.account.userCard.fetch(userCardPda(program.programId, p.vault, bob.publicKey));
    expect(card.deposited.toNumber()).to.eq(55 * D);
  });

  it("W10: нельзя вывести больше своих share", async () => {
    try {
      await withdraw(bob, 1_000 * D);
      expect.fail("должна быть ошибка");
    } catch (e: any) {
      expect(e.toString()).to.match(/InsufficientShares/);
    }
  });

  it("W10: админ не может забрать токены из хранилища своей подписью", async () => {
    const { createTransferInstruction } = await import("@solana/spl-token");
    const adminAta = await getOrCreateAssociatedTokenAccount(conn, admin, baseMint, admin.publicKey);
    const ix = createTransferInstruction(p.baseVault, adminAta.address, admin.publicKey, 1);
    try {
      await provider.sendAndConfirm(new anchor.web3.Transaction().add(ix));
      expect.fail("должна быть ошибка");
    } catch (e: any) {
      // Token Program: OwnerMismatch (0x4) — authority хранилища PDA, а не админ
      expect(e.toString()).to.match(/0x4|owner|failed/i);
    }
  });
});
