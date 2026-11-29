# Неделя 8 — Каркас vault · Build Sprint · РК1

## Задача недели
Сделать «скелет» Liquidity Vault: продумать аккаунты, в которых vault хранит информацию, создать vault и дать каждому пользователю свою карточку. Денег пока нет — только структура.

## Что я сделала
1. Нарисовала схему аккаунтов (ниже) и решила, кто чем владеет.
2. Создала Anchor-проект (Anchor 1.1.2) и написала две инструкции:
   - **`initialize_vault`** — один раз создаёт настройки vault, share-токен и хранилище токенов. Все три аккаунта — PDA.
   - **`open_user_card`** — пользователь открывает свою карточку. Адрес карточки вычисляется из адреса vault и адреса пользователя, поэтому список пользователей хранить не нужно.
3. Сделала отдельный PDA **`vault_authority`** — у него нет данных и нет приватного ключа. Он mint authority у share-токена и владелец хранилища, то есть распоряжаться деньгами может только программа.
4. Написала тесты на localnet и скрипты для devnet: создать тестовый токен, создать vault, открыть карточку.
5. Задеплоила программу в devnet и нашла все аккаунты в Solana Explorer.

## Схема аккаунтов
```
base_mint (токен, который принимает vault)
   │
   ▼
Vault  PDA ["vault", base_mint]            owner: моя программа
   admin, base_mint, share_mint, base_vault, total_deposited, users_count, bumps
   │
   ├── vault_authority  PDA ["authority", vault]     нет данных, нет ключа
   │      ├── mint authority у share_mint
   │      └── authority у base_vault
   │
   ├── share_mint  PDA ["share_mint", vault]         owner: Token Program
   ├── base_vault  PDA ["base_vault", vault]         owner: Token Program (здесь лежат токены)
   │
   └── UserCard  PDA ["user", vault, user]           owner: моя программа
          owner, vault, deposited
```

| Аккаунт | Кто владеет | Кто распоряжается | Что хранит |
|---|---|---|---|
| Vault | моя программа | программа по своим правилам | настройки и общий учёт |
| vault_authority | — (пустой PDA) | только программа (`invoke_signed`) | ничего, это «подпись» vault |
| share_mint | Token Program | mint authority = vault_authority | выпущенные share-токены |
| base_vault | Token Program | authority = vault_authority | внесённые токены |
| UserCard | моя программа | программа, по подписи владельца | сколько внёс пользователь |

## Ссылки в Explorer (devnet)
| Что | Ссылка |
|---|---|
| Программа | {{program}} |
| Vault (настройки) | {{w8_vault}} |
| vault_authority | {{w8_authority}} |
| Share mint | {{w8_share_mint}} |
| Хранилище (base_vault) | {{w8_base_vault}} |
| Моя карточка | {{w8_card}} |
| Транзакция initialize_vault | {{tx_initialize_vault}} |
| Транзакция open_user_card | {{tx_open_user_card}} |

Код: [`initialize_vault.rs`](../../programs/liquidity_vault/src/instructions/initialize_vault.rs), [`open_user_card.rs`](../../programs/liquidity_vault/src/instructions/open_user_card.rs), [`state.rs`](../../programs/liquidity_vault/src/state.rs).

## Проверьте себя
**Почему share-токен выпускает программа, а не администратор?**
Mint authority у share-токена — PDA `vault_authority`, у которого нет приватного ключа. Выпустить share может только программа, и только по правилам: при депозите и пропорционально вкладу. Если бы выпускал админ, он мог бы напечатать себе share и забрать чужие токены.

**Что такое PDA и почему у неё нет приватного ключа?**
PDA (Program Derived Address) — адрес, который вычисляется из seeds и id программы. Он специально лежит вне кривой ed25519, поэтому приватного ключа для него не существует. «Подписать» за PDA может только программа, которая его породила, через `invoke_signed` с теми же seeds и bump.

**Как найти карточку конкретного пользователя?**
Посчитать `PDA(["user", vault, адрес_пользователя])` — в клиенте это `PublicKey.findProgramAddressSync`. Хранить список всех пользователей не нужно.
