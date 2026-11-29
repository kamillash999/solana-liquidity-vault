# Неделя 12 — Swap через Raydium

## Задача недели
Vault впервые работает с внешней биржей: сам меняет часть своих токенов через мой CLMM-пул.

## Что я сделала
1. **Второе хранилище.** Добавила в `Vault` поля `pool`, `quote_mint`, `quote_vault` и инструкцию **`init_strategy`** ([код](../../programs/liquidity_vault/src/instructions/init_strategy.rs)). Админ привязывает vault к пулу, а программа проверяет, что владелец аккаунта пула — Raydium CLMM и что пул состоит ровно из моих двух токенов. Создаётся хранилище `PDA ["quote_vault", vault]`, им владеет `vault_authority`.
2. **Обмен.** Инструкция **`swap(amount_in, minimum_amount_out, base_to_quote)`** ([код](../../programs/liquidity_vault/src/instructions/swap.rs)):
   - запускать может только админ (`has_one = admin`) и только с пулом, который записан в vault (`has_one = pool`);
   - программа сверяет, что переданные хранилища пула совпадают с данными самого пула;
   - CPI в Raydium `swap_v2`, где плательщик и подписант — **PDA vault_authority** (`invoke_signed`);
   - tick arrays пула передаются через `remaining_accounts`;
   - `minimum_amount_out` уходит в Raydium как `other_amount_threshold`. Если пул отдаёт меньше, обмен отменяется. После вызова я ещё раз сама проверяю по балансу, сколько пришло (`SlippageExceeded`).
3. **Как вызываю Raydium.** Библиотека Raydium требует старую версию Anchor, а у меня 1.1.2. Поэтому инструкцию я собираю сама по официальному IDL Raydium ([`raydium.rs`](../../programs/liquidity_vault/src/raydium.rs)): discriminator `sha256("global:swap_v2")[..8]` + аргументы в формате Borsh + 13 аккаунтов в порядке IDL. Раскладку байтов проверяют тесты.
4. **Ожидаемая сумма.** Скрипт [`12-swap.ts`](../../scripts/12-swap.ts) сначала симулирует тот же обмен с минимумом 0 и смотрит, сколько придёт. Минимум ставлю на 1% меньше. В режиме `FORCE_FAIL` минимум выше ожидаемого — так я получила отклонённый обмен.

> Структура `Vault` изменилась, поэтому для недель 12+ я создала новый vault, где базовый токен — tokenA пула. Vault недель 8–10 остался в devnet.

## Ссылки (devnet)
| Что | Ссылка |
|---|---|
| init_strategy (привязка пула) | [2xQFgZ…4fwx](https://explorer.solana.com/tx/2xQFgZsdqFoCGBZ962RrMT7ZMTcpmtAXexDQVgA83r63uPnbEkhMCP5bUzEHNRFEBkTAD4btfS1VPbcwjg2P4fwx?cluster=devnet) |
| Второе хранилище (quote_vault) | [`AfdSZJ…RCmP`](https://explorer.solana.com/address/AfdSZJ6GQBX93VdkFtwcQqcBGNJsCYYJfx7w1aQhRCmP?cluster=devnet) |
| ✅ Успешный обмен | [uEfJ6X…vncg](https://explorer.solana.com/tx/uEfJ6XFf1YuUnqpDLJ23TpZ4BVkko5V5uJjBkZUcMDr7A2guoMuAK5EGqctH98PKcnp63RBFU24X3Ct4u3Svncg?cluster=devnet) |
| ❌ Обмен, отклонённый из-за slippage | [5ssMKw…afpo](https://explorer.solana.com/tx/5ssMKwjbTq8qpctxci2rXGbsw4pF8vQNVVsyWmSQLsUz4EVMgUg6Z9yunNpKgTkjUa1nYy7i4Qz4NQ44LjUnafpo?cluster=devnet) |

**Как изменилась цена пула после обмена:** 1.000000 → 0.977102 (отдали 2 500 tokenA, ожидали 2 469,977, получили 2 469,977 tokenB)

Когда vault продаёт tokenA в пул, в пуле становится больше A и меньше B, поэтому цена A падает (тик уменьшается). Обмен проходит по тикам, пока не наберётся нужная сумма.

## Что видно в транзакции swap
```
liquidity_vault: Swap
 └─ Raydium CLMM: SwapV2                    подписант — PDA vault_authority
     ├─ Token: TransferChecked   хранилище vault → хранилище пула
     └─ Token: TransferChecked   хранилище пула → хранилище vault
```

## Проверьте себя
**Что такое slippage и как от него защищаются?**
Это разница между ценой, которую я ожидала, и ценой, по которой обмен реально прошёл. Пока транзакция идёт в сеть, другие могут успеть сдвинуть цену. Защита — указать минимум, который я согласна получить. Если пул отдаёт меньше, Raydium откатывает всю транзакцию (у меня есть такая транзакция в ссылках выше).

**Почему цена сдвигается сильнее, если около текущей цены мало ликвидности?**
Обмен идёт по тикам. На каждом тике можно обменять объём, который зависит от ликвидности на этом тике. Если ликвидности мало, тик быстро «заканчивается», и цена переходит к следующему — то есть уходит дальше для той же суммы.

**Почему обмен подписывает программа, а не администратор?**
Токены лежат в хранилищах, которыми владеет PDA `vault_authority`, а не админ. Админ только даёт команду своей подписью. Программа проверяет правила (только мой пул, только хранилища vault, минимум) и подписывает за PDA. Токены vault никогда не попадают на кошелёк админа.
