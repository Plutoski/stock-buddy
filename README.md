# Stock Buddy

An agent that buys and sells Coinbase tokenized stocks on Base from $1, and shows you the price gap before you pay.

**Live app:** https://stock-buddy-gnt7.vercel.app
**Verified trades:** https://stock-buddy-gnt7.vercel.app/proof
**Build log:** https://stock-buddy-gnt7.vercel.app/log

Built for Base Stocks Maxxing, Agentic Stock Finance track. Trades are real, on Base mainnet, with real USDC.

## The problem

Coinbase's official price for a tokenized stock stops when the US market closes. The token keeps trading on Base at night and at weekends. So the price a buyer pays can sit several percent above or below the official value, and wallets don't show that. First-time buyers also don't know that one token can stand for more than one share, or what a trade costs before they confirm it.

Stock Buddy puts the live price on Base next to the official price, says what the gap means, and prepares the trade. The user approves every trade in their own wallet.

## What the agent does

| You say or do | Stock Buddy |
| --- | --- |
| "What is the price of NVDA?" | Gets a live KyberSwap quote on Base and shows it beside Coinbase's official price, the gap and shares per token |
| "Buy $5 of NVIDIA" | Finds the token, gets a quote, explains the gap and whether the US market is open, and opens the order filled in |
| "Sell half my Google" | Prepares a sale of half your GOOGLc with the quote loaded |
| "Alert me when NVDA is within 1%" | Sets a gap alert. Stock Buddy checks every 10 minutes, even with the page closed. When the gap is within your limit, it gets your buy ready |
| "Should I buy Tesla?" | Refuses. It never gives buy, sell or hold advice |

Gap alerts are the part that runs on its own. You choose the limit (at or below official, or 0.5%, 1% or 2% above) and the buy size ($5, $10 or $25). A scheduled job checks every alert against live prices. A fired alert appears at the top of the page with the buy ready to review, and as a browser notification if the tab is in the background. There's no sign-up: each browser keeps a random id.

## Check it yourself in 30 seconds

```bash
# Every trade made through Stock Buddy, read back from Base. The builder's wallets are excluded.
curl -s https://stock-buddy-gnt7.vercel.app/api/proof

# Live trading prices on Base next to the official prices, with the gap in percent
curl -s https://stock-buddy-gnt7.vercel.app/api/prices

# A token that isn't on Coinbase's list is refused
curl -s "https://stock-buddy-gnt7.vercel.app/api/quote?token=0x0000000000000000000000000000000000000001&usdc=5"
```

On `/proof`, paste any Base transaction hash or Basescan link to see whether it counts and why.

## How a trade is verified

`/proof` counts a trade only if all of these are true. Each check is read from Base, not reported by the browser.

| Check | A trade fails it when |
| --- | --- |
| The transaction succeeded and KyberSwap's router emitted `Swapped` | it reverted, or went through another router |
| It swapped USDC for a listed Coinbase stock token, or back | it swapped anything else |
| The tokens went to the wallet that paid | the swap paid out to a different wallet |
| It carries Stock Buddy's `stock-buddy` source label, or contains the exact swap Stock Buddy built for that wallet | it was made in another app |
| The wallet isn't the builder's | it came from a wallet in `PROOF_EXCLUDE_WALLETS` |

Trades are recorded two ways: the browser reports the hash after a trade, and a trade finder reads stock-token transfers on Base for wallets Stock Buddy built a swap for in the last 48 hours. So a trade still counts if the buyer closes the tab.

## How it works

```mermaid
flowchart LR
  U[Buyer] -->|"buy $5 of NVIDIA"| A[Stock Buddy agent]
  A -->|token list, official prices| C[Coinbase tokenized stocks API]
  A -->|live quote, swap| K[KyberSwap on Base]
  A -->|order filled in| W[Buyer's wallet]
  W -->|approve + swap| B[(Base)]
  S[GitHub Actions, every 10 min] -->|check alerts, find trades| A
  A -->|alerts, verified trades| R[(Upstash Redis)]
  P["/proof"] -->|reads receipts| B
```

Without Coinbase's tokenized stocks API there's no official price, so there's no gap to show, and no list of tokens to trade. Without Base there's nothing to buy: the tokens and the swaps live there. Base Account gives phone and laptop users a passkey wallet with no extension.

## Safety

- Stock Buddy never holds money. Swaps go from the buyer's wallet to KyberSwap's router and back to the same wallet.
- Only KyberSwap's known router on Base (`0x6131B5fae19EA4f9D964eAc0408E4408b66337b5`) is approved or sent to, checked on the server and in the browser. Swaps never send ETH.
- Approvals cover one trade, never an unlimited amount.
- Buys are $1 to $100, checked in the app and on the server. A trade stops if the price moves more than 0.5%.
- Endpoints that call KyberSwap or the Base RPC are rate-limited per visitor.
- Security headers stop other sites from framing the app.
- Advice questions are refused before they reach any model.
- On the first visit, users confirm they are 18 or older, not a US person, and understand the risks.

## What's real and what's limited

| Part | Status |
| --- | --- |
| Buying and selling | Real, on Base mainnet, with real USDC |
| Prices | Live, from Coinbase's API and KyberSwap quotes |
| `/proof` | Real, read from Base receipts. It counts only trades made through Stock Buddy |
| Gap alerts | Real. The 10-minute schedule runs on GitHub Actions, which can start a few minutes late. There are no push notifications to a closed browser: a fired alert shows when you open Stock Buddy |
| Chat | A rules-based agent for prices, orders and alerts, with answers written in advance. Setting `ANTHROPIC_API_KEY` adds model answers for other questions |
| Gas | Buyers need a little ETH on Base. A first buy needs a USDC approval and then the swap |
| Eligibility | Self-confirmed by the user. Coinbase tokenized stocks aren't for US persons |
| Builder Code (ERC-8021) | Supported, but not set in the live app |

## Run it locally

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
npm test                     # 100 tests: price gaps, market hours, trade parsing, the advice guard, trade checks, the trade finder and gap alerts
```

| Name | Needed for | What it is |
| --- | --- | --- |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | `/proof` and alerts | Added when you connect Upstash Redis in Vercel, under Storage |
| `PROOF_EXCLUDE_WALLETS` | `/proof` | The builder's wallet addresses, separated by commas |
| `BASE_RPC_URL` | Optional | Base RPC for checking trades. Defaults to https://mainnet.base.org |
| `KYBER_CLIENT_ID` | Optional | Client name sent to KyberSwap |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Optional | Model answers in the chat. The model defaults to `claude-haiku-5-5` |
| `NEXT_PUBLIC_BUILDER_CODE` | Optional | A Base Builder Code |
| `NEXT_PUBLIC_SITE_URL` | Optional | Public address for link previews. Defaults to the live app |
| `NEXT_PUBLIC_BASE_APP_ID` | Optional | App ID from the Base Dashboard, for the `base:app_id` meta tag |
| `GITHUB_TOKEN` | Optional | Raises GitHub's rate limit for `/log` |
| `USE_SAMPLE_DATA` | Optional | Set to `1` to run with sample data and no network |

## Where things are

| Path | What it holds |
| --- | --- |
| `lib/intent.ts`, `lib/alerts.ts` | How the agent reads trade, price and alert requests |
| `lib/pricing.ts` | Price gap rules and wording |
| `lib/proof.ts`, `lib/scan.ts` | Trade verification and the trade finder |
| `lib/run-alerts.ts`, `app/api/alerts/` | Gap alert checks |
| `.github/workflows/find-trades.yml` | The 10-minute schedule |
| `tests/` | Automated tests |

## Disclaimer

Stock Buddy is an educational tool, not a broker or a financial adviser. Coinbase tokenized stocks are only for eligible people outside the United States. Prices can go down as well as up.

Built by AJ ([@Plutoski](https://github.com/Plutoski)).
