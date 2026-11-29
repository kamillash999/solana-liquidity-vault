//! Честный учёт долей. Вся арифметика в u128 и с проверкой переполнения.
//! Модуль не зависит от Anchor, поэтому его можно тестировать обычным `cargo test`.

/// Сколько share-токенов положено за депозит `amount`.
/// * первый вкладчик (share ещё нет) получает 1:1;
/// * дальше — пропорционально: amount ÷ total_assets × total_shares (округление вниз,
///   в пользу vault, чтобы нельзя было «вытащить» лишнее на округлении).
pub fn shares_for_deposit(amount: u64, total_assets: u64, total_shares: u64) -> Option<u64> {
    if total_shares == 0 {
        return Some(amount);
    }
    if total_assets == 0 {
        // share есть, а активов нет — vault «обнулился», депозит запрещаем
        return None;
    }
    let s = (amount as u128)
        .checked_mul(total_shares as u128)?
        .checked_div(total_assets as u128)?;
    u64::try_from(s).ok()
}

/// Сколько базовых токенов положено за `shares` (округление вниз).
/// shares ÷ total_shares × total_assets
pub fn assets_for_shares(shares: u64, total_assets: u64, total_shares: u64) -> Option<u64> {
    if total_shares == 0 {
        return None;
    }
    let a = (shares as u128)
        .checked_mul(total_assets as u128)?
        .checked_div(total_shares as u128)?;
    u64::try_from(a).ok()
}

/// Какая часть «внесённого» уходит вместе с выводом `shares` из `user_shares`.
pub fn principal_for_shares(deposited: u64, shares: u64, user_shares: u64) -> u64 {
    if user_shares == 0 {
        return deposited;
    }
    let p = (deposited as u128) * (shares.min(user_shares) as u128) / (user_shares as u128);
    p as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_depositor_gets_one_to_one() {
        assert_eq!(shares_for_deposit(1_000, 0, 0), Some(1_000));
    }

    #[test]
    fn example_from_methodichka() {
        // В vault 1 100 токенов, выпущено 1 000 share. Вносим 110 → 100 share.
        assert_eq!(shares_for_deposit(110, 1_100, 1_000), Some(100));
    }

    #[test]
    fn late_depositor_does_not_steal_profit() {
        // Alice: 1000 → 1000 share. Vault заработал +100.
        let alice = shares_for_deposit(1_000, 0, 0).unwrap();
        let assets = 1_100u64;
        // Bob вносит 1100 → 1000 share
        let bob = shares_for_deposit(1_100, assets, alice).unwrap();
        assert_eq!(bob, 1_000);
        let assets = assets + 1_100;
        let supply = alice + bob;
        // Alice выводит всё: 1100 (её 1000 + прибыль 100)
        assert_eq!(assets_for_shares(alice, assets, supply), Some(1_100));
        // Bob получает ровно своё
        assert_eq!(assets_for_shares(bob, assets, supply), Some(1_100));
    }

    #[test]
    fn rounding_favours_vault() {
        // 10 ÷ 3 × 1 — округляем вниз
        assert_eq!(shares_for_deposit(10, 3, 1), Some(3));
        assert_eq!(assets_for_shares(1, 10, 3), Some(3));
    }

    #[test]
    fn no_overflow_on_big_numbers() {
        assert_eq!(shares_for_deposit(u64::MAX, u64::MAX, u64::MAX), Some(u64::MAX));
        assert_eq!(assets_for_shares(u64::MAX, u64::MAX, u64::MAX), Some(u64::MAX));
    }

    #[test]
    fn empty_vault_with_shares_rejects_deposit() {
        assert_eq!(shares_for_deposit(100, 0, 50), None);
    }

    #[test]
    fn principal_is_proportional() {
        assert_eq!(principal_for_shares(1_000, 250, 1_000), 250);
        assert_eq!(principal_for_shares(1_000, 1_000, 1_000), 1_000);
    }
}
