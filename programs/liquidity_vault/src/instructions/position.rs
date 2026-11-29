//! Неделя 13: vault становится провайдером ликвидности в Raydium CLMM.
//! open_position → collect_fees → close_position. Всё только для админа,
//! NFT позиции принадлежит PDA vault_authority, Raydium-вызовы подписывает программа.
use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::invoke_signed;
use anchor_lang::system_program;
use anchor_spl::token::{Token, TokenAccount};

use crate::constants::*;
use crate::errors::VaultError;
use crate::events::{FeesCollected, PositionClosed, PositionOpened};
use crate::raydium::*;
use crate::state::Vault;

/// Хранилища, переданные как token_account_0/1 пула, должны быть именно
/// base_vault и quote_vault этого vault (в любом порядке).
fn check_vault_accounts(vault: &Vault, t0: &Pubkey, t1: &Pubkey) -> Result<()> {
    let ok = (*t0 == vault.base_vault && *t1 == vault.quote_vault)
        || (*t0 == vault.quote_vault && *t1 == vault.base_vault);
    require!(ok, VaultError::WrongVaultAccounts);
    Ok(())
}

fn amount_of(acc: &AccountInfo) -> Result<u64> {
    Ok(TokenAccount::try_deserialize(&mut &acc.data.borrow()[..])?.amount)
}

// =====================================================================
// open_position
// =====================================================================
#[derive(Accounts)]
pub struct OpenPosition<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [VAULT_SEED, vault.base_mint.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized,
        has_one = pool,
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: PDA-подписант vault. Платит rent за аккаунты позиции и владеет NFT.
    #[account(mut, seeds = [AUTHORITY_SEED, vault.key().as_ref()], bump = vault.authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    /// Новый mint NFT позиции (свежий Keypair, подписывает клиент)
    #[account(mut)]
    pub position_nft_mint: Signer<'info>,
    /// CHECK: ATA(vault_authority, nft, Token-2022) — создаёт Raydium
    #[account(mut)]
    pub position_nft_account: UncheckedAccount<'info>,

    /// CHECK: PoolState = vault.pool
    #[account(mut)]
    pub pool: UncheckedAccount<'info>,
    /// CHECK: проверяет Raydium
    #[account(mut)]
    pub protocol_position: UncheckedAccount<'info>,
    /// CHECK: tick array нижней границы, проверяет Raydium
    #[account(mut)]
    pub tick_array_lower: UncheckedAccount<'info>,
    /// CHECK: tick array верхней границы, проверяет Raydium
    #[account(mut)]
    pub tick_array_upper: UncheckedAccount<'info>,
    /// CHECK: PersonalPositionState PDA["position", nft] — создаёт Raydium
    #[account(mut)]
    pub personal_position: UncheckedAccount<'info>,

    /// Хранилище vault для token0 пула
    #[account(mut, token::authority = vault_authority)]
    pub vault_token_0: Box<Account<'info, TokenAccount>>,
    /// Хранилище vault для token1 пула
    #[account(mut, token::authority = vault_authority)]
    pub vault_token_1: Box<Account<'info, TokenAccount>>,
    /// CHECK: хранилище пула token0
    #[account(mut)]
    pub pool_token_vault_0: UncheckedAccount<'info>,
    /// CHECK: хранилище пула token1
    #[account(mut)]
    pub pool_token_vault_1: UncheckedAccount<'info>,
    /// CHECK: mint token0
    pub vault_0_mint: UncheckedAccount<'info>,
    /// CHECK: mint token1
    pub vault_1_mint: UncheckedAccount<'info>,

    /// CHECK: программа Raydium CLMM
    #[account(address = CLMM_PROGRAM_ID)]
    pub clmm_program: UncheckedAccount<'info>,
    pub rent: Sysvar<'info, Rent>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    /// CHECK: Associated Token program
    pub associated_token_program: UncheckedAccount<'info>,
    /// CHECK: Token-2022 program (NFT позиции на Token-2022)
    pub token_program_2022: UncheckedAccount<'info>,
}

#[allow(clippy::too_many_arguments)]
pub fn open_handler<'info>(
    ctx: Context<'_, '_, '_, 'info, OpenPosition<'info>>,
    tick_lower: i32,
    tick_upper: i32,
    tick_array_lower_start: i32,
    tick_array_upper_start: i32,
    liquidity: u128,
    amount_0_max: u64,
    amount_1_max: u64,
    sol_topup: u64,
) -> Result<()> {
    let a = &ctx.accounts;
    require!(!a.vault.position_open, VaultError::PositionAlreadyOpen);
    require!(tick_lower < tick_upper, VaultError::InvalidRange);
    require!(liquidity > 0, VaultError::ZeroAmount);
    check_vault_accounts(&a.vault, &a.vault_token_0.key(), &a.vault_token_1.key())?;

    // vault_authority платит rent за новые аккаунты Raydium — админ пополняет её SOL.
    // Это только SOL на rent, токены пользователей админ не трогает.
    if sol_topup > 0 {
        system_program::transfer(
            CpiContext::new(
                a.system_program.key(),
                system_program::Transfer {
                    from: a.admin.to_account_info(),
                    to: a.vault_authority.to_account_info(),
                },
            ),
            sol_topup,
        )?;
    }

    let before0 = a.vault_token_0.amount;
    let before1 = a.vault_token_1.amount;

    let ix = build_ix(
        open_position_data(
            tick_lower,
            tick_upper,
            tick_array_lower_start,
            tick_array_upper_start,
            liquidity,
            amount_0_max,
            amount_1_max,
        ),
        &[
            (a.vault_authority.key(), true, true), // payer
            (a.vault_authority.key(), false, false), // position_nft_owner
            (a.position_nft_mint.key(), true, true),
            (a.position_nft_account.key(), true, false),
            (a.pool.key(), true, false),
            (a.protocol_position.key(), true, false),
            (a.tick_array_lower.key(), true, false),
            (a.tick_array_upper.key(), true, false),
            (a.personal_position.key(), true, false),
            (a.vault_token_0.key(), true, false),
            (a.vault_token_1.key(), true, false),
            (a.pool_token_vault_0.key(), true, false),
            (a.pool_token_vault_1.key(), true, false),
            (a.rent.key(), false, false),
            (a.system_program.key(), false, false),
            (a.token_program.key(), false, false),
            (a.associated_token_program.key(), false, false),
            (a.token_program_2022.key(), false, false),
            (a.vault_0_mint.key(), false, false),
            (a.vault_1_mint.key(), false, false),
        ],
        ctx.remaining_accounts,
    );
    let mut infos = vec![
        a.vault_authority.to_account_info(),
        a.position_nft_mint.to_account_info(),
        a.position_nft_account.to_account_info(),
        a.pool.to_account_info(),
        a.protocol_position.to_account_info(),
        a.tick_array_lower.to_account_info(),
        a.tick_array_upper.to_account_info(),
        a.personal_position.to_account_info(),
        a.vault_token_0.to_account_info(),
        a.vault_token_1.to_account_info(),
        a.pool_token_vault_0.to_account_info(),
        a.pool_token_vault_1.to_account_info(),
        a.rent.to_account_info(),
        a.system_program.to_account_info(),
        a.token_program.to_account_info(),
        a.associated_token_program.to_account_info(),
        a.token_program_2022.to_account_info(),
        a.vault_0_mint.to_account_info(),
        a.vault_1_mint.to_account_info(),
        a.clmm_program.to_account_info(),
    ];
    infos.extend(ctx.remaining_accounts.iter().cloned());

    let vault_key = a.vault.key();
    let bump = [a.vault.authority_bump];
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, vault_key.as_ref(), &bump];
    invoke_signed(&ix, &infos, &[seeds])?;

    let used0 = before0.saturating_sub(amount_of(&a.vault_token_0.to_account_info())?);
    let used1 = before1.saturating_sub(amount_of(&a.vault_token_1.to_account_info())?);
    require!(used0 <= amount_0_max && used1 <= amount_1_max, VaultError::SlippageExceeded);

    let nft = a.position_nft_mint.key();
    let vault = &mut ctx.accounts.vault;
    vault.position_open = true;
    vault.position_nft_mint = nft;
    vault.tick_lower = tick_lower;
    vault.tick_upper = tick_upper;

    emit!(PositionOpened {
        vault: vault_key,
        nft_mint: nft,
        tick_lower,
        tick_upper,
        liquidity,
        amount_0: used0,
        amount_1: used1,
    });
    msg!("Позиция открыта: ticks [{}, {}], L={}, внесено {} / {}", tick_lower, tick_upper, liquidity, used0, used1);
    Ok(())
}

// =====================================================================
// collect_fees / close_position — общие аккаунты
// =====================================================================
#[derive(Accounts)]
pub struct ManagePosition<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [VAULT_SEED, vault.base_mint.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized,
        has_one = pool,
        constraint = vault.position_open @ VaultError::NoOpenPosition,
    )]
    pub vault: Box<Account<'info, Vault>>,

    /// CHECK: PDA-подписант vault, владелец NFT позиции
    #[account(mut, seeds = [AUTHORITY_SEED, vault.key().as_ref()], bump = vault.authority_bump)]
    pub vault_authority: UncheckedAccount<'info>,

    /// CHECK: mint NFT позиции = vault.position_nft_mint
    #[account(mut, address = vault.position_nft_mint @ VaultError::WrongVaultAccounts)]
    pub position_nft_mint: UncheckedAccount<'info>,
    /// CHECK: ATA с NFT позиции (Token-2022) — Raydium проверяет владельца и mint
    #[account(mut)]
    pub position_nft_account: UncheckedAccount<'info>,
    /// CHECK: PersonalPositionState — проверяю владельца, NFT и пул вручную
    #[account(mut, owner = CLMM_PROGRAM_ID @ VaultError::WrongVaultAccounts)]
    pub personal_position: UncheckedAccount<'info>,

    /// CHECK: PoolState = vault.pool
    #[account(mut)]
    pub pool: UncheckedAccount<'info>,
    /// CHECK: проверяет Raydium
    #[account(mut)]
    pub protocol_position: UncheckedAccount<'info>,
    /// CHECK: проверяет Raydium
    #[account(mut)]
    pub tick_array_lower: UncheckedAccount<'info>,
    /// CHECK: проверяет Raydium
    #[account(mut)]
    pub tick_array_upper: UncheckedAccount<'info>,

    #[account(mut, token::authority = vault_authority)]
    pub vault_token_0: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::authority = vault_authority)]
    pub vault_token_1: Box<Account<'info, TokenAccount>>,
    /// CHECK: хранилище пула token0
    #[account(mut)]
    pub pool_token_vault_0: UncheckedAccount<'info>,
    /// CHECK: хранилище пула token1
    #[account(mut)]
    pub pool_token_vault_1: UncheckedAccount<'info>,
    /// CHECK: mint token0
    pub vault_0_mint: UncheckedAccount<'info>,
    /// CHECK: mint token1
    pub vault_1_mint: UncheckedAccount<'info>,

    /// CHECK: программа Raydium CLMM
    #[account(address = CLMM_PROGRAM_ID)]
    pub clmm_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    /// CHECK: Token-2022 program
    pub token_program_2022: UncheckedAccount<'info>,
    /// CHECK: Memo program
    pub memo_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

fn signer_seeds_bump(vault: &Vault) -> [u8; 1] {
    [vault.authority_bump]
}

/// CPI decrease_liquidity_v2. liquidity = 0 → только забрать накопленные комиссии.
fn decrease<'info>(
    a: &ManagePosition<'info>,
    remaining: &[AccountInfo<'info>],
    liquidity: u128,
    amount_0_min: u64,
    amount_1_min: u64,
) -> Result<()> {
    let ix = build_ix(
        decrease_liquidity_data(liquidity, amount_0_min, amount_1_min),
        &[
            (a.vault_authority.key(), false, true), // nft_owner
            (a.position_nft_account.key(), false, false),
            (a.personal_position.key(), true, false),
            (a.pool.key(), true, false),
            (a.protocol_position.key(), true, false),
            (a.pool_token_vault_0.key(), true, false),
            (a.pool_token_vault_1.key(), true, false),
            (a.tick_array_lower.key(), true, false),
            (a.tick_array_upper.key(), true, false),
            (a.vault_token_0.key(), true, false),
            (a.vault_token_1.key(), true, false),
            (a.token_program.key(), false, false),
            (a.token_program_2022.key(), false, false),
            (a.memo_program.key(), false, false),
            (a.vault_0_mint.key(), false, false),
            (a.vault_1_mint.key(), false, false),
        ],
        remaining,
    );
    let mut infos = vec![
        a.vault_authority.to_account_info(),
        a.position_nft_account.to_account_info(),
        a.personal_position.to_account_info(),
        a.pool.to_account_info(),
        a.protocol_position.to_account_info(),
        a.pool_token_vault_0.to_account_info(),
        a.pool_token_vault_1.to_account_info(),
        a.tick_array_lower.to_account_info(),
        a.tick_array_upper.to_account_info(),
        a.vault_token_0.to_account_info(),
        a.vault_token_1.to_account_info(),
        a.token_program.to_account_info(),
        a.token_program_2022.to_account_info(),
        a.memo_program.to_account_info(),
        a.vault_0_mint.to_account_info(),
        a.vault_1_mint.to_account_info(),
        a.clmm_program.to_account_info(),
    ];
    infos.extend(remaining.iter().cloned());

    let vault_key = a.vault.key();
    let bump = signer_seeds_bump(&a.vault);
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, vault_key.as_ref(), &bump];
    invoke_signed(&ix, &infos, &[seeds])?;
    Ok(())
}

/// Читает позицию Raydium и проверяет, что это позиция именно этого vault.
fn position_liquidity(a: &ManagePosition) -> Result<u128> {
    let data = a.personal_position.try_borrow_data()?;
    let p = read_position(&data).ok_or(VaultError::WrongVaultAccounts)?;
    require_keys_eq!(p.nft_mint, a.vault.position_nft_mint, VaultError::WrongVaultAccounts);
    require_keys_eq!(p.pool, a.vault.pool, VaultError::WrongVaultAccounts);
    Ok(p.liquidity)
}

pub fn collect_handler<'info>(ctx: Context<'_, '_, '_, 'info, ManagePosition<'info>>) -> Result<()> {
    let a = &ctx.accounts;
    check_vault_accounts(&a.vault, &a.vault_token_0.key(), &a.vault_token_1.key())?;
    position_liquidity(a)?;
    let before0 = a.vault_token_0.amount;
    let before1 = a.vault_token_1.amount;

    decrease(a, ctx.remaining_accounts, 0, 0, 0)?;

    let fee0 = amount_of(&a.vault_token_0.to_account_info())?.saturating_sub(before0);
    let fee1 = amount_of(&a.vault_token_1.to_account_info())?.saturating_sub(before1);
    let vault_key = a.vault.key();

    let vault = &mut ctx.accounts.vault;
    vault.fees_collected_0 = vault.fees_collected_0.saturating_add(fee0);
    vault.fees_collected_1 = vault.fees_collected_1.saturating_add(fee1);

    emit!(FeesCollected { vault: vault_key, fee_0: fee0, fee_1: fee1 });
    msg!("Собраны комиссии: {} token0, {} token1", fee0, fee1);
    Ok(())
}

pub fn close_handler<'info>(
    ctx: Context<'_, '_, '_, 'info, ManagePosition<'info>>,
    amount_0_min: u64,
    amount_1_min: u64,
) -> Result<()> {
    let a = &ctx.accounts;
    check_vault_accounts(&a.vault, &a.vault_token_0.key(), &a.vault_token_1.key())?;
    let liquidity = position_liquidity(a)?;
    let before0 = a.vault_token_0.amount;
    let before1 = a.vault_token_1.amount;

    // 1) вывести всю ликвидность вместе с комиссиями; минимумы — защита от slippage
    decrease(a, ctx.remaining_accounts, liquidity, amount_0_min, amount_1_min)?;

    // 2) закрыть позицию: Raydium сжигает NFT, rent возвращается на vault_authority
    let ix = build_ix(
        close_position_data(),
        &[
            (a.vault_authority.key(), true, true), // nft_owner
            (a.position_nft_mint.key(), true, false),
            (a.position_nft_account.key(), true, false),
            (a.personal_position.key(), true, false),
            (a.system_program.key(), false, false),
            (a.token_program_2022.key(), false, false), // NFT на Token-2022
        ],
        &[],
    );
    let infos = vec![
        a.vault_authority.to_account_info(),
        a.position_nft_mint.to_account_info(),
        a.position_nft_account.to_account_info(),
        a.personal_position.to_account_info(),
        a.system_program.to_account_info(),
        a.token_program_2022.to_account_info(),
        a.clmm_program.to_account_info(),
    ];
    let vault_key = a.vault.key();
    let bump = signer_seeds_bump(&a.vault);
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, vault_key.as_ref(), &bump];
    invoke_signed(&ix, &infos, &[seeds])?;

    let got0 = amount_of(&a.vault_token_0.to_account_info())?.saturating_sub(before0);
    let got1 = amount_of(&a.vault_token_1.to_account_info())?.saturating_sub(before1);
    require!(got0 >= amount_0_min && got1 >= amount_1_min, VaultError::SlippageExceeded);

    let vault = &mut ctx.accounts.vault;
    vault.position_open = false;
    vault.position_nft_mint = Pubkey::default();

    emit!(PositionClosed { vault: vault_key, liquidity, amount_0: got0, amount_1: got1 });
    msg!("Позиция закрыта: вернулось {} token0 и {} token1", got0, got1);
    Ok(())
}
