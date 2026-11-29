// Вся работа с блокчейном для веб-интерфейса.
// Переиспользуем те же модули, что и скрипты недель 8–13 (pda, raydium, position-accounts).
import { AnchorProvider, BN, Program } from "@anchor-lang/core";
import type { AnchorWallet } from "@solana/wallet-adapter-react";
import {
  ComputeBudgetProgram, Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SYSVAR_RENT_PUBKEY,
  SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAccount, getAssociatedTokenAddressSync, getMint,
} from "@solana/spl-token";
import idl from "../../target/idl/liquidity_vault.json";
import deployed from "../../deployed/devnet.json";
import { userCardPda, vaultPdas } from "../../scripts/pda";
import {
  CLMM_PROGRAM_ID, MEMO_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, bitmapExtensionPda,
  fetchPersonalPosition, fetchPool, liquidityForAmounts, priceToTick, swapTickArrays,
  tickArrayStart, tickToPrice,
} from "../../scripts/raydium";
import { bitmapRemaining, manageAccounts } from "../../scripts/position-accounts";

export const D: any = deployed;
export const PROGRAM_ID = new PublicKey(D.programId ?? (idl as any).address);
export const BASE_MINT = new PublicKey(D.baseMint);
export const P = vaultPdas(PROGRAM_ID, BASE_MINT);
export const explorerTx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
export const explorerAddr = (a: PublicKey | string) =>
  `https://explorer.solana.com/address/${a.toString()}?cluster=devnet`;
const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 });

export function getProgram(connection: Connection, wallet: AnchorWallet) {
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  return new Program({ ...(idl as any), address: PROGRAM_ID.toBase58() }, provider);
}

async function balance(conn: Connection, acc: PublicKey) {
  try {
    return (await getAccount(conn, acc)).amount;
  } catch {
    return 0n;
  }
}

// ---------------- чтение состояния ----------------
export async function loadState(program: Program, user?: PublicKey) {
  const conn = program.provider.connection;
  const v: any = await (program.account as any).vault.fetch(P.vault);
  const share = await getMint(conn, P.shareMint);
  const baseMintInfo = await getMint(conn, BASE_MINT);
  const dec = baseMintInfo.decimals;
  const inBase = await balance(conn, P.baseVault);
  const hasStrategy = !v.pool.equals(SystemProgram.programId);
  const inQuote = hasStrategy ? await balance(conn, v.quoteVault) : 0n;
  const pool = hasStrategy ? await fetchPool(conn, v.pool) : null;
  const position = v.positionOpen ? await fetchPersonalPosition(conn, v.positionNftMint) : null;

  let userInfo = null;
  if (user) {
    const card: any = await (program.account as any).userCard.fetchNullable(
      userCardPda(PROGRAM_ID, P.vault, user),
    );
    userInfo = {
      hasCard: !!card,
      deposited: card ? BigInt(card.deposited.toString()) : 0n,
      base: await balance(conn, getAssociatedTokenAddressSync(BASE_MINT, user)),
      shares: await balance(conn, getAssociatedTokenAddressSync(P.shareMint, user)),
      sol: (await conn.getBalance(user)) / LAMPORTS_PER_SOL,
    };
  }
  return {
    vault: v, dec, inBase, inQuote, shareSupply: share.supply, pool, position, user: userInfo,
    isAdmin: !!user && v.admin.equals(user),
    sharePrice: share.supply > 0n ? Number(inBase) / Number(share.supply) : 1,
  };
}
export type State = Awaited<ReturnType<typeof loadState>>;

// ---------------- пользователь ----------------
export async function openCard(program: Program, user: PublicKey) {
  return program.methods.openUserCard()
    .accountsPartial({ owner: user, vault: P.vault, userCard: userCardPda(PROGRAM_ID, P.vault, user), systemProgram: SystemProgram.programId })
    .rpc();
}

export async function deposit(program: Program, user: PublicKey, amount: bigint) {
  return program.methods.deposit(new BN(amount.toString()))
    .accountsPartial({
      user, vault: P.vault, vaultAuthority: P.vaultAuthority, userCard: userCardPda(PROGRAM_ID, P.vault, user),
      baseVault: P.baseVault, shareMint: P.shareMint,
      userBaseAccount: getAssociatedTokenAddressSync(BASE_MINT, user),
      userShareAccount: getAssociatedTokenAddressSync(P.shareMint, user),
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
}

export async function withdraw(program: Program, user: PublicKey, shares: bigint) {
  return program.methods.withdraw(new BN(shares.toString()))
    .accountsPartial({
      user, vault: P.vault, vaultAuthority: P.vaultAuthority, userCard: userCardPda(PROGRAM_ID, P.vault, user),
      baseVault: P.baseVault, shareMint: P.shareMint,
      userBaseAccount: getAssociatedTokenAddressSync(BASE_MINT, user),
      userShareAccount: getAssociatedTokenAddressSync(P.shareMint, user),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
}

// ---------------- администратор ----------------
async function simulateBalances(conn: Connection, payer: PublicKey, ixs: TransactionInstruction[], accs: PublicKey[]) {
  const { blockhash } = await conn.getLatestBlockhash();
  const tx = new VersionedTransaction(
    new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: [CU, ...ixs] }).compileToV0Message(),
  );
  const sim = await conn.simulateTransaction(tx, {
    sigVerify: false, replaceRecentBlockhash: true,
    accounts: { encoding: "base64", addresses: accs.map((a) => a.toBase58()) },
  });
  if (sim.value.err) throw new Error("Симуляция: " + JSON.stringify(sim.value.err) + "\n" + sim.value.logs?.join("\n"));
  return sim.value.accounts!.map((a: any) => Buffer.from(a.data[0], "base64").readBigUInt64LE(64));
}

export async function swap(program: Program, s: State, admin: PublicKey, amountIn: bigint, baseToQuote: boolean, slippageBps = 100n) {
  const conn = program.provider.connection;
  const pool = s.pool!;
  const v = s.vault;
  const inputMint: PublicKey = baseToQuote ? v.baseMint : v.quoteMint;
  const zeroForOne = inputMint.equals(pool.mintA);
  const outVault: PublicKey = baseToQuote ? v.quoteVault : v.baseVault;
  const ticks = await swapTickArrays(conn, pool, zeroForOne);
  const remaining = [bitmapExtensionPda(pool.address), ...ticks].map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }));
  const accounts = {
    admin, vault: P.vault, vaultAuthority: P.vaultAuthority, baseVault: v.baseVault, quoteVault: v.quoteVault,
    baseMint: v.baseMint, quoteMint: v.quoteMint, clmmProgram: CLMM_PROGRAM_ID, ammConfig: pool.ammConfig,
    pool: pool.address, inputPoolVault: zeroForOne ? pool.vaultA : pool.vaultB,
    outputPoolVault: zeroForOne ? pool.vaultB : pool.vaultA, observationState: pool.observation,
    tokenProgram: TOKEN_PROGRAM_ID, tokenProgram2022: TOKEN_2022_PROGRAM_ID, memoProgram: MEMO_PROGRAM_ID,
  };
  const build = (min: bigint) =>
    program.methods.swap(new BN(amountIn.toString()), new BN(min.toString()), baseToQuote).accountsPartial(accounts).remainingAccounts(remaining);
  const before = await balance(conn, outVault);
  const [after] = await simulateBalances(conn, admin, [await build(0n).instruction()], [outVault]);
  const expected = after - before;
  const min = (expected * (10_000n - slippageBps)) / 10_000n;
  const sig = await build(min).preInstructions([CU]).rpc();
  return { sig, expected, min };
}

export async function openPosition(program: Program, s: State, admin: PublicKey, rangePct: number) {
  const conn = program.provider.connection;
  const pool = s.pool!;
  const tickLower = priceToTick(pool.price * (1 - rangePct / 100), pool.decA, pool.decB, pool.tickSpacing);
  const tickUpper = priceToTick(pool.price * (1 + rangePct / 100), pool.decA, pool.decB, pool.tickSpacing);
  const nft = Keypair.generate();
  const acc = manageAccounts(admin, P, BASE_MINT, pool, nft.publicKey, tickLower, tickUpper);
  const b0 = await balance(conn, acc.vaultToken0);
  const b1 = await balance(conn, acc.vaultToken1);
  if (b0 === 0n || b1 === 0n) throw new Error("У vault должны быть оба токена — сначала сделайте обмен");
  const est = liquidityForAmounts(pool.sqrtPriceX64, tickLower, tickUpper, b0, b1);
  const startL = tickArrayStart(tickLower, pool.tickSpacing);
  const startU = tickArrayStart(tickUpper, pool.tickSpacing);
  const infos = await conn.getMultipleAccountsInfo([acc.tickArrayLower, acc.tickArrayUpper]);
  const missing = (startL === startU ? [infos[0]] : infos).filter((i) => !i).length;
  const topup = Math.round((0.02 + missing * 0.08) * LAMPORTS_PER_SOL);

  const sig = await program.methods
    .openPosition(tickLower, tickUpper, startL, startU, new BN(est.liquidity.toString()),
      new BN(b0.toString()), new BN(b1.toString()), new BN(topup))
    .accountsPartial({
      admin, vault: P.vault, vaultAuthority: P.vaultAuthority, positionNftMint: nft.publicKey,
      positionNftAccount: acc.positionNftAccount, pool: pool.address,
      protocolPosition: acc.protocolPosition, tickArrayLower: acc.tickArrayLower, tickArrayUpper: acc.tickArrayUpper,
      personalPosition: acc.personalPosition, vaultToken0: acc.vaultToken0, vaultToken1: acc.vaultToken1,
      poolTokenVault0: pool.vaultA, poolTokenVault1: pool.vaultB, vault0Mint: pool.mintA, vault1Mint: pool.mintB,
      clmmProgram: CLMM_PROGRAM_ID, rent: SYSVAR_RENT_PUBKEY, systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, tokenProgram2022: TOKEN_2022_PROGRAM_ID,
    })
    .remainingAccounts(bitmapRemaining(pool))
    .preInstructions([CU])
    .signers([nft])
    .rpc();
  return {
    sig,
    range: `${tickToPrice(tickLower, pool.decA, pool.decB).toFixed(4)} – ${tickToPrice(tickUpper, pool.decA, pool.decB).toFixed(4)}`,
  };
}

function manage(s: State, admin: PublicKey) {
  const v = s.vault;
  return manageAccounts(admin, P, BASE_MINT, s.pool!, v.positionNftMint, v.tickLower, v.tickUpper);
}

export async function collectFees(program: Program, s: State, admin: PublicKey) {
  const conn = program.provider.connection;
  const acc = manage(s, admin);
  const b0 = await balance(conn, acc.vaultToken0);
  const b1 = await balance(conn, acc.vaultToken1);
  const sig = await program.methods.collectFees().accountsPartial(acc).remainingAccounts(bitmapRemaining(s.pool!)).preInstructions([CU]).rpc();
  return { sig, fee0: (await balance(conn, acc.vaultToken0)) - b0, fee1: (await balance(conn, acc.vaultToken1)) - b1 };
}

export async function closePosition(program: Program, s: State, admin: PublicKey, slippageBps = 100n) {
  const conn = program.provider.connection;
  const acc = manage(s, admin);
  const build = (m0: bigint, m1: bigint) =>
    program.methods.closePosition(new BN(m0.toString()), new BN(m1.toString())).accountsPartial(acc).remainingAccounts(bitmapRemaining(s.pool!));
  const b0 = await balance(conn, acc.vaultToken0);
  const b1 = await balance(conn, acc.vaultToken1);
  const [s0, s1] = await simulateBalances(conn, admin, [await build(0n, 0n).instruction()], [acc.vaultToken0, acc.vaultToken1]);
  const k = 10_000n - slippageBps;
  const sig = await build(((s0 - b0) * k) / 10_000n, ((s1 - b1) * k) / 10_000n).preInstructions([CU]).rpc();
  return { sig, got0: (await balance(conn, acc.vaultToken0)) - b0, got1: (await balance(conn, acc.vaultToken1)) - b1 };
}
