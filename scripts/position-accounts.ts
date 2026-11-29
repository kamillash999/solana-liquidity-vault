// Аккаунты для инструкций позиции (неделя 13).
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { SystemProgram } from "@solana/web3.js";
import {
  CLMM_PROGRAM_ID, MEMO_PROGRAM_ID, PoolState, TOKEN_2022_PROGRAM_ID,
  bitmapExtensionPda, personalPositionPda, protocolPositionPda, tickArrayPda, tickArrayStart,
} from "./raydium";
import { vaultPdas } from "./pda";

/** Хранилища vault в порядке token0/token1 пула */
export function vaultTokensInPoolOrder(p: ReturnType<typeof vaultPdas>, baseMint: PublicKey, pool: PoolState) {
  return baseMint.equals(pool.mintA)
    ? { vaultToken0: p.baseVault, vaultToken1: p.quoteVault }
    : { vaultToken0: p.quoteVault, vaultToken1: p.baseVault };
}

export function manageAccounts(
  admin: PublicKey,
  p: ReturnType<typeof vaultPdas>,
  baseMint: PublicKey,
  pool: PoolState,
  nftMint: PublicKey,
  tickLower: number,
  tickUpper: number,
) {
  return {
    admin,
    vault: p.vault,
    vaultAuthority: p.vaultAuthority,
    positionNftMint: nftMint,
    positionNftAccount: getAssociatedTokenAddressSync(nftMint, p.vaultAuthority, true, TOKEN_2022_PROGRAM_ID),
    personalPosition: personalPositionPda(nftMint),
    pool: pool.address,
    protocolPosition: protocolPositionPda(pool.address, tickLower, tickUpper),
    tickArrayLower: tickArrayPda(pool.address, tickArrayStart(tickLower, pool.tickSpacing)),
    tickArrayUpper: tickArrayPda(pool.address, tickArrayStart(tickUpper, pool.tickSpacing)),
    ...vaultTokensInPoolOrder(p, baseMint, pool),
    poolTokenVault0: pool.vaultA,
    poolTokenVault1: pool.vaultB,
    vault0Mint: pool.mintA,
    vault1Mint: pool.mintB,
    clmmProgram: CLMM_PROGRAM_ID,
    tokenProgram: TOKEN_PROGRAM_ID,
    tokenProgram2022: TOKEN_2022_PROGRAM_ID,
    memoProgram: MEMO_PROGRAM_ID,
    systemProgram: SystemProgram.programId,
  };
}

export const bitmapRemaining = (pool: PoolState) => [
  { pubkey: bitmapExtensionPda(pool.address), isSigner: false, isWritable: true },
];
