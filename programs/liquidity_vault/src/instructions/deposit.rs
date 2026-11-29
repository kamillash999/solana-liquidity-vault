use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::Deposited;
use crate::math;
use crate::state::{UserCard, Vault};

/// «Внести токены»: пользователь переводит base в хранилище и получает share-токены.
#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        seeds = [VAULT_SEED, vault.base_mint.as_ref()],
        bump = vault.bump,
        has_one = base_vault,
        has_one = share_mint,
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: PDA-подписант vault, проверяется seeds
    #[account(seeds = [AUTHORITY_SEED, vault.key().as_ref()], bump = vault.authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [USER_SEED, vault.key().as_ref(), user.key().as_ref()],
        bump = user_card.bump,
        constraint = user_card.owner == user.key() @ VaultError::Unauthorized,
    )]
    pub user_card: Box<Account<'info, UserCard>>,

    #[account(mut)]
    pub base_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub share_mint: Box<Account<'info, Mint>>,

    /// Кошелёк пользователя с base-токенами
    #[account(
        mut,
        token::mint = vault.base_mint,
        token::authority = user,
    )]
    pub user_base_account: Box<Account<'info, TokenAccount>>,

    /// Сюда придут share-токены (ATA создаётся при первом депозите)
    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = share_mint,
        associated_token::authority = user,
    )]
    pub user_share_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<Deposit>, amount: u64) -> Result<()> {
    // 0) запрещаем вносить ноль
    require!(amount > 0, VaultError::ZeroAmount);
    // неделя 13: пока средства в позиции CLMM, стоимость доли не посчитать по хранилищу
    require!(!ctx.accounts.vault.position_open, VaultError::PositionOpen);

    // 1) считаем, сколько share положено (до перевода!)
    let total_assets = ctx.accounts.base_vault.amount;
    let total_shares = ctx.accounts.share_mint.supply;
    let shares = math::shares_for_deposit(amount, total_assets, total_shares)
        .ok_or(VaultError::MathOverflow)?;
    require!(shares > 0, VaultError::ZeroShares);

    // 2) перевод base: пользователь -> хранилище. Подписывает ПОЛЬЗОВАТЕЛЬ,
    //    его подпись передаётся дальше в Token Program (CPI).
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.user_base_account.to_account_info(),
                to: ctx.accounts.base_vault.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        amount,
    )?;

    // 3) выпуск share: подписывает ПРОГРАММА от имени vault_authority (PDA)
    let vault_key = ctx.accounts.vault.key();
    let bump = [ctx.accounts.vault.authority_bump];
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, vault_key.as_ref(), &bump];
    let signer = &[seeds];
    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            MintTo {
                mint: ctx.accounts.share_mint.to_account_info(),
                to: ctx.accounts.user_share_account.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            signer,
        ),
        shares,
    )?;

    // 4) учёт
    let vault = &mut ctx.accounts.vault;
    vault.total_deposited = vault
        .total_deposited
        .checked_add(amount)
        .ok_or(VaultError::MathOverflow)?;
    let card = &mut ctx.accounts.user_card;
    card.deposited = card.deposited.checked_add(amount).ok_or(VaultError::MathOverflow)?;

    emit!(Deposited {
        vault: vault_key,
        user: ctx.accounts.user.key(),
        amount,
        shares,
        total_assets_after: total_assets.saturating_add(amount),
        total_shares_after: total_shares.saturating_add(shares),
    });
    msg!("Депозит {} → {} share", amount, shares);
    Ok(())
}
