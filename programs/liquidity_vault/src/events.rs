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

#[event]
pub struct Deposited {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub shares: u64,
    pub total_assets_after: u64,
    pub total_shares_after: u64,
}

#[event]
pub struct Withdrawn {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub shares: u64,
    pub amount: u64,
}

#[event]
pub struct StrategyConfigured {
    pub vault: Pubkey,
    pub pool: Pubkey,
    pub quote_mint: Pubkey,
}

#[event]
pub struct Swapped {
    pub vault: Pubkey,
    pub base_to_quote: bool,
    pub amount_in: u64,
    pub amount_out: u64,
    pub minimum_amount_out: u64,
}

#[event]
pub struct PositionOpened {
    pub vault: Pubkey,
    pub nft_mint: Pubkey,
    pub tick_lower: i32,
    pub tick_upper: i32,
    pub liquidity: u128,
    pub amount_0: u64,
    pub amount_1: u64,
}

#[event]
pub struct FeesCollected {
    pub vault: Pubkey,
    pub fee_0: u64,
    pub fee_1: u64,
}

#[event]
pub struct PositionClosed {
    pub vault: Pubkey,
    pub liquidity: u128,
    pub amount_0: u64,
    pub amount_1: u64,
}
