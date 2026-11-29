// Неделя 13: vault открывает позицию в CLMM-пуле.
//   RANGE=5   диапазон: текущая цена ±5%
// Перед этим у vault должны быть оба токена (см. npm run w12:swap).
import { BN } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, SYSVAR_RENT_PUBKEY, SystemProgram } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAccount } from "@solana/spl-token";
import { explorerAddr, getProgram, pk, readDeployed, recordTx, run, saveDeployed } from "./common";
import { vaultPdas } from "./pda";
import {
  CLMM_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, fetchPool, liquidityForAmounts,
  priceToTick, tickArrayStart, tickToPrice,
} from "./raydium";
import { bitmapRemaining, manageAccounts } from "./position-accounts";
import { send } from "./tx";

run(async () => {
  const { program, wallet } = getProgram();
  const conn = program.provider.connection;
  const d = readDeployed();
  const baseMint = pk(d.baseMint, "baseMint");
  const p = vaultPdas(program.programId, baseMint);
  const pool = await fetchPool(conn, pk(d.pool, "pool"));

  // 1) диапазон вокруг текущей цены
  const range = Number(process.env.RANGE ?? 5) / 100;
  const tickLower = priceToTick(pool.price * (1 - range), pool.decA, pool.decB, pool.tickSpacing);
  const tickUpper = priceToTick(pool.price * (1 + range), pool.decA, pool.decB, pool.tickSpacing);

  // 2) сколько токенов у vault (в порядке token0/token1 пула)
  const nftMint = Keypair.generate();
  const acc = manageAccounts(wallet.publicKey, p, baseMint, pool, nftMint.publicKey, tickLower, tickUpper);
  const bal0 = (await getAccount(conn, acc.vaultToken0)).amount;
  const bal1 = (await getAccount(conn, acc.vaultToken1)).amount;
  if (bal0 === 0n || bal1 === 0n) throw new Error("У vault должны быть оба токена — сначала npm run w12:swap");
  const est = liquidityForAmounts(pool.sqrtPriceX64, tickLower, tickUpper, bal0, bal1);

  // 3) SOL на rent новых аккаунтов Raydium (tick arrays ~0.075 SOL каждый, если их ещё нет)
  const startL = tickArrayStart(tickLower, pool.tickSpacing);
  const startU = tickArrayStart(tickUpper, pool.tickSpacing);
  const infos = await conn.getMultipleAccountsInfo([acc.tickArrayLower, acc.tickArrayUpper]);
  const unique = startL === startU ? [infos[0]] : infos;
  const missing = unique.filter((i) => !i).length;
  const topup = Math.round((0.02 + missing * 0.08) * LAMPORTS_PER_SOL);

  console.log(`Цена ${pool.price.toFixed(6)}; диапазон ${tickToPrice(tickLower, pool.decA, pool.decB).toFixed(6)} – ${tickToPrice(tickUpper, pool.decA, pool.decB).toFixed(6)} (ticks ${tickLower}..${tickUpper})`);
  console.log(`У vault: token0=${bal0} token1=${bal1}; L=${est.liquidity}; нужно ≈ ${est.needA} / ${est.needB}`);

  const ix = await program.methods
    .openPosition(tickLower, tickUpper, startL, startU, new BN(est.liquidity.toString()),
      new BN(bal0.toString()), new BN(bal1.toString()), new BN(topup))
    .accountsPartial({
      admin: wallet.publicKey,
      vault: p.vault,
      vaultAuthority: p.vaultAuthority,
      positionNftMint: nftMint.publicKey,
      positionNftAccount: acc.positionNftAccount,
      pool: pool.address,
      protocolPosition: acc.protocolPosition,
      tickArrayLower: acc.tickArrayLower,
      tickArrayUpper: acc.tickArrayUpper,
      personalPosition: acc.personalPosition,
      vaultToken0: acc.vaultToken0,
      vaultToken1: acc.vaultToken1,
      poolTokenVault0: pool.vaultA,
      poolTokenVault1: pool.vaultB,
      vault0Mint: pool.mintA,
      vault1Mint: pool.mintB,
      clmmProgram: CLMM_PROGRAM_ID,
      rent: SYSVAR_RENT_PUBKEY,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      tokenProgram2022: TOKEN_2022_PROGRAM_ID,
    })
    .remainingAccounts(bitmapRemaining(pool))
    .instruction();
  const { sig } = await send(conn, wallet, [ix], [nftMint]);
  recordTx(`open_position_${Date.now()}`, sig);

  const after0 = (await getAccount(conn, acc.vaultToken0)).amount;
  const after1 = (await getAccount(conn, acc.vaultToken1)).amount;
  saveDeployed({
    vaultPosition: {
      nftMint: nftMint.publicKey.toBase58(), tickLower, tickUpper,
      lowPrice: tickToPrice(tickLower, pool.decA, pool.decB),
      highPrice: tickToPrice(tickUpper, pool.decA, pool.decB),
      deposited0: (bal0 - after0).toString(), deposited1: (bal1 - after1).toString(),
    },
  });
  console.log(`В позицию ушло: token0=${bal0 - after0}, token1=${bal1 - after1}`);
  console.log("NFT позиции (владелец — vault_authority):", explorerAddr(nftMint.publicKey));
});
