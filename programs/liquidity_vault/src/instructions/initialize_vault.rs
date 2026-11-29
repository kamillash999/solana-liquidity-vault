use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::events::VaultInitialized;
use crate::state::Vault;

/// «Создать vault»: один раз создаёт настройки, share-токен и хранилище.
/// Все три аккаунта — PDA, поэтому распоряжаться ими может только программа.
#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    /// Токен, который будет принимать vault
    pub base_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = admin,
        space = 8 + Vault::INIT_SPACE,
        seeds = [VAULT_SEED, base_mint.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, Vault>,

    /// CHECK: PDA без данных и без приватного ключа. Подписывает от имени vault
    /// через invoke_signed. Адрес проверяется seeds.
    #[account(seeds = [AUTHORITY_SEED, vault.key().as_ref()], bump)]
    pub vault_authority: UncheckedAccount<'info>,

    /// Share-токен: выпускать его может только vault_authority (т.е. программа)
    #[account(
        init,
        payer = admin,
        seeds = [SHARE_MINT_SEED, vault.key().as_ref()],
        bump,
        mint::decimals = base_mint.decimals,
        mint::authority = vault_authority,
    )]
    pub share_mint: Account<'info, Mint>,

    /// Хранилище, где физически лежат внесённые токены
    #[account(
        init,
        payer = admin,
        seeds = [BASE_VAULT_SEED, vault.key().as_ref()],
        bump,
        token::mint = base_mint,
        token::authority = vault_authority,
    )]
    pub base_vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handler(ctx: Context<InitializeVault>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    vault.admin = ctx.accounts.admin.key();
    vault.base_mint = ctx.accounts.base_mint.key();
    vault.share_mint = ctx.accounts.share_mint.key();
    vault.base_vault = ctx.accounts.base_vault.key();
    vault.total_deposited = 0;
    vault.users_count = 0;
    vault.bump = ctx.bumps.vault;
    vault.authority_bump = ctx.bumps.vault_authority;
    vault.pool = Pubkey::default();
    vault.quote_mint = Pubkey::default();
    vault.quote_vault = Pubkey::default();
    vault.position_open = false;
    vault.position_nft_mint = Pubkey::default();
    vault.tick_lower = 0;
    vault.tick_upper = 0;
    vault.fees_collected_0 = 0;
    vault.fees_collected_1 = 0;

    emit!(VaultInitialized {
        vault: vault.key(),
        admin: vault.admin,
        base_mint: vault.base_mint,
        share_mint: vault.share_mint,
    });
    msg!("Vault создан. share_mint = {}", vault.share_mint);
    Ok(())
}
