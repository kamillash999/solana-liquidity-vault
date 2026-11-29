// Вычисление всех PDA программы — те же seeds, что в constants.rs.
import { PublicKey } from "@solana/web3.js";

const find = (seeds: (Buffer | Uint8Array)[], programId: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds, programId)[0];

export function vaultPdas(programId: PublicKey, baseMint: PublicKey) {
  const vault = find([Buffer.from("vault"), baseMint.toBuffer()], programId);
  return {
    vault,
    vaultAuthority: find([Buffer.from("authority"), vault.toBuffer()], programId),
    shareMint: find([Buffer.from("share_mint"), vault.toBuffer()], programId),
    baseVault: find([Buffer.from("base_vault"), vault.toBuffer()], programId),
    quoteVault: find([Buffer.from("quote_vault"), vault.toBuffer()], programId),
  };
}

export function userCardPda(programId: PublicKey, vault: PublicKey, owner: PublicKey) {
  return find([Buffer.from("user"), vault.toBuffer(), owner.toBuffer()], programId);
}
