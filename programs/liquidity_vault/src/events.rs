use anchor_lang::prelude::*;

#[event]
pub struct VaultInitialized {
    pub vault: Pubkey,
    pub admin: Pubkey,
    pub base_mint: Pubkey,
    pub share_mint: Pubkey,
}

#[event]
pub struct UserCardOpened {
    pub vault: Pubkey,
    pub owner: Pubkey,
}
