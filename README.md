# Liquidity Vault на Solana

Мой стартап-проект на Solana: что я сделала по неделям 8–15.

Vault — программа на Solana, которая принимает токены пользователей в общий «котёл» и выдаёт взамен **share-токены** — квитанцию о доле. Собранными средствами управляет администратор: меняет токены на Raydium и размещает их в CLMM-пуле в выбранном диапазоне цен, где они зарабатывают комиссии. Когда пользователь выходит, он сжигает share и забирает свою долю. Токенами распоряжается только программа (через PDA), поэтому админ не может забрать их себе.

Стек: Rust · Anchor 1.1.2 · Solana devnet · TypeScript · Raydium CLMM · React + Wallet Adapter

## Отчёты по неделям
| Неделя | Тема | Отчёт |
|---|---|---|
| 8 | Каркас vault · РК1 | [отчёт](weeks/08-vault-skeleton/REPORT.md) |
| 9 | Депозит и share-токены | [отчёт](weeks/09-deposit-shares/REPORT.md) |
| 10 | CPI и вывод | [отчёт](weeks/10-cpi-withdraw/REPORT.md) |
| 11 | AMM и концентрированная ликвидность | [отчёт](weeks/11-amm-clmm/REPORT.md) |
| 12 | Swap через Raydium | [отчёт](weeks/12-raydium-swap/REPORT.md) |
| 13 | Позиция в CLMM-пуле | [отчёт](weeks/13-clmm-position/REPORT.md) |
| 14 | Capstone build week | [отчёт](weeks/14-capstone/REPORT.md) |
| 15 | Demo Day · РК2 | [отчёт](weeks/15-demo-day/REPORT.md) |

## Инструкции программы
| Инструкция | Кто вызывает | Что делает | Неделя |
|---|---|---|---|
| `initialize_vault` | админ | создать настройки vault, share-токен и хранилище | 8 |
| `open_user_card` | пользователь | открыть свою карточку | 8 |
| `deposit(amount)` | пользователь | внести токены и получить share | 9 |
| `withdraw(shares)` | пользователь | вернуть share и забрать свою долю | 10 |
| `init_strategy` | админ | привязать пул Raydium, создать второе хранилище | 12 |
| `swap(amount_in, min_out, base_to_quote)` | админ | обмен через Raydium CLMM | 12 |
| `open_position` / `collect_fees` / `close_position` | админ | позиция vault в CLMM-пуле | 13 |

## Адреса в devnet
| Что | Ссылка |
|---|---|
| Программа | [`Cvve5k…2bws`](https://explorer.solana.com/address/Cvve5kVMmgscBkfXZWUj41eTnXkgnZaFADGRcHkE2bws?cluster=devnet) |
| Vault (недели 8–10) | [`14H4ZH…W7Di`](https://explorer.solana.com/address/14H4ZHxveEeErXsmKdNWP8PeCpExrt93BWsXG1AyW7Di?cluster=devnet) |
| CLMM-пул Raydium | [`ELxQ5S…PfXU`](https://explorer.solana.com/address/ELxQ5S6EZMw2GkSfCCwgGN31k6BpP3uA4qft9RgePfXU?cluster=devnet) |
| Второе хранилище vault | [`AfdSZJ…RCmP`](https://explorer.solana.com/address/AfdSZJ6GQBX93VdkFtwcQqcBGNJsCYYJfx7w1aQhRCmP?cluster=devnet) |
| Веб-интерфейс | https://solana-liquidity-vault-r3omx44ax-kamillash999.vercel.app |

## Как запустить
Пошагово — в [HOW_TO_RUN.md](HOW_TO_RUN.md). Коротко:
```bash
yarn install
anchor keys sync && anchor build
anchor deploy --provider.cluster devnet
bash scripts/devnet-all.sh   # весь сценарий недель 8–13 + ссылки в отчёты
cd app && npm install && npm run dev
```

## Что я сделала
Программу на Anchor (все инструкции), вызовы Raydium CLMM, скрипты для devnet, тесты, веб-интерфейс и отчёты по неделям.

## Безопасность
Ключей и seed-фраз в репозитории нет (`.gitignore`). Работаю только в localnet и devnet.
