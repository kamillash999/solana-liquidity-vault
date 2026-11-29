// Неделя 8: пользователь открывает свою карточку (PDA ["user", vault, owner]).
// Для второго пользователя: WALLET=path/to/user2.json npm run w8:card
import { SystemProgram } from "@solana/web3.js";
import { explorerAddr, getProgram, pk, readDeployed, recordTx, run } from "./common";
import { userCardPda } from "./pda";

run(async () => {
  const { program, wallet } = getProgram();
  const d = readDeployed();
  const vault = pk(d.vault, "vault");
  const userCard = userCardPda(program.programId, vault, wallet.publicKey);

  const existing = await program.provider.connection.getAccountInfo(userCard);
  if (existing) {
    console.log("Карточка уже есть:", explorerAddr(userCard));
    return;
  }
  const sig = await program.methods
    .openUserCard()
    .accountsPartial({ owner: wallet.publicKey, vault, userCard, systemProgram: SystemProgram.programId })
    .rpc();
  recordTx(`open_user_card_${wallet.publicKey.toBase58().slice(0, 4)}`, sig);
  console.log("Карточка пользователя:", explorerAddr(userCard));
});
