use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::StrategyConfigured;
use crate::raydium::{read_pool, CLMM_PROGRAM_ID};
use crate::state::Vault;

/// Неделя 12: админ привязывает vault к CLMM-пулу и создаёт второе хранилище —
/// для второго токена пула.
#[derive(Accounts)]
pub struct InitStrategy<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [VAULT_SEED, vault.base_mint.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized,
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: PDA-подписант vault, проверяется seeds
    #[account(seeds = [AUTHORITY_SEED, vault.key().as_ref()], bump = vault.authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    /// CHECK: PoolState Raydium CLMM — владелец должен быть программа Raydium,
    /// а поля пула я проверяю вручную в handler
    #[account(owner = CLMM_PROGRAM_ID @ VaultError::InvalidPool)]
    pub pool: UncheckedAccount<'info>,

    pub quote_mint: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = admin,
        seeds = [QUOTE_VAULT_SEED, vault.key().as_ref()],
        bump,
        token::mint = quote_mint,
        token::authority = vault_authority,
    )]
    pub quote_vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitStrategy>) -> Result<()> {
    let base = ctx.accounts.vault.base_mint;
    let quote = ctx.accounts.quote_mint.key();
    require!(ctx.accounts.vault.pool == Pubkey::default(), VaultError::StrategyAlreadySet);
    require!(quote != base, VaultError::SameMint);

    // пул должен состоять ровно из base и quote
    let data = ctx.accounts.pool.try_borrow_data()?;
    let pool = read_pool(&data).ok_or(VaultError::InvalidPool)?;
    let ok = (pool.mint_0 == base && pool.mint_1 == quote) || (pool.mint_0 == quote && pool.mint_1 == base);
    require!(ok, VaultError::InvalidPool);
    drop(data);

    let vault = &mut ctx.accounts.vault;
    vault.pool = ctx.accounts.pool.key();
    vault.quote_mint = quote;
    vault.quote_vault = ctx.accounts.quote_vault.key();

    emit!(StrategyConfigured { vault: vault.key(), pool: vault.pool, quote_mint: quote });
    Ok(())
}
