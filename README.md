# 🛡️ Savique Protocol
**A Purpose-Based Non-Custodial Savings Protocol on Solana**

[![Solana](https://img.shields.io/badge/Solana-Protocol-14F195?logo=solana&logoColor=white)](https://solana.com)
[![Anchor](https://img.shields.io/badge/Anchor-Framework-000000?logo=rust&logoColor=white)](https://www.anchor-lang.com)
[![Next.js](https://img.shields.io/badge/Next.js-Frontend-black?logo=next.js&logoColor=white)](https://nextjs.org)

Savique is a decentralized, non-custodial savings application built on Solana that allows users to lock digital assets into purpose-driven "Vaults" for specific financial goals. By leveraging Program Derived Addresses (PDAs) and Associated Token Accounts (ATAs), Savique enforces time-locked savings discipline directly via on-chain smart contracts.

---

## 🛑 The Problem
Saving money consistently can be difficult, especially when funds remain easily accessible in a highly liquid Web3 wallet.

* **Spending Before the Right Time:** Without hard commitments, users often spend funds allocated for essential goals (e.g., rent, tuition) before the deadline.
* **Emotional Market Behavior:** Market volatility can trigger panic selling. Without structural barriers, users liquidate assets during short-term price movements.
* **No Structural Protection for Savings:** Standard wallets allow instant transfers, lacking the friction needed to encourage disciplined holding.

## 💡 The Solution
Savique introduces **goal-based, time-locked savings spaces (Vaults)**. 

Users deposit SPL tokens into a specialized Vault PDA. The tokens are mathematically locked until the specified maturity date. Early withdrawals are mathematically possible but trigger a programmatic **10% penalty**, providing enough friction to discourage impulsive spending while keeping funds accessible for true emergencies.

---

## 🏗️ Technical Architecture

Savique is built entirely on the **Solana** blockchain using the **Anchor Framework**, ensuring maximum security, predictability, and performance.

### Core Protocol Design
* **100% Non-Custodial:** Savique operates without escrow administrators. All Vaults are programmatically controlled PDAs.
* **Program Derived Addresses (PDAs):** Each savings vault is deterministically generated using `[b"vault", owner_pubkey.as_ref(), purpose.as_bytes()]`. No private key exists for the Vault, meaning assets can only move if the exact instruction conditions (like `timestamp > unlock_time`) are met.
* **Associated Token Accounts (ATAs):** Deposited assets are securely stored in an ATA owned strictly by the Vault's PDA.

```mermaid
graph TD
    User([User Wallet]) -- "deposit(amount)" --> Program[Savique Anchor Program]
    Program -- "transfer" --> VaultATA[(Vault SPL Token Account)]
    VaultATA -- "Owned by" --> VaultPDA[Vault State PDA]
    
    User -- "withdraw()" --> Program
    Program -- "Checks clock_sysvar" --> VaultPDA
    VaultPDA -- "If mature: transfer" --> User
```

### Core Instructions
The Anchor smart contract exposes four primary instructions:

1. `create_vault`: Derives the vault PDA, initializes the state (`VaultAccount`), creates the vault ATA, and transfers the initial SPL token deposit.
2. `deposit`: Allows incremental funding of an existing active vault without resetting the maturity date.
3. `withdraw`: Executes a zero-penalty withdrawal, transferring the total balance back to the owner *only* if `Clock::get()?.unix_timestamp >= vault.unlock_date`.
4. `break_vault`: Executes an early withdrawal, calculating a 10% penalty fee and returning the remaining 90% of the principal to the user.

### On-Chain vs Off-Chain State
* **On-Chain (Source of Truth):** Balances, owner public keys, token mints, unlock timestamps, and penalty logic are stored in the `VaultAccount` struct on Solana.
* **Off-Chain (UX Optimization):** A lightweight Firebase caching layer stores UI-specific metadata (goal names, transaction histories) to provide sub-second dashboard load times without spamming the RPC node. 

### Beneficiary Recovery System
To prevent permanent loss of funds due to lost keys, Savique implements a **Beneficiary Recovery Protocol**. When initializing a Vault, users designate a fallback public key. If a vault matures and remains untouched past a grace period, the beneficiary can permissionlessly claim the locked funds.

---

## 🚀 Quickstart & Deployment

### Prerequisites
* Rust 1.70.0+ & Cargo
* Solana CLI tools (`v1.16+`)
* Anchor CLI (`v0.30.1+`)
* Node.js (`v18+`)

### 1. Build & Deploy the Solana Program
```bash
# Navigate to the Solana workspace
cd solana

# Build the Anchor program
anchor build

# Get the local Program ID and update Anchor.toml & lib.rs
anchor keys list

# Deploy to Devnet
anchor deploy --provider.cluster devnet
```

### 2. Run the Frontend Dashboard
```bash
# Install dependencies
npm install

# Copy environment variables
cp .env.example .env.local
# Update NEXT_PUBLIC_PROGRAM_ID with your deployed contract address

# Start the Next.js app
npm run dev
```

---

## 🔮 Future Roadmap
* **Yield-Bearing Vaults:** Routing idle locked assets into Solana DeFi protocols (like Kamino or Marginfi) to generate yield while locked.
* **Automated DCA:** Scheduled recurring deposits from user wallets into Vault PDAs.
* **Shared Vaults:** Multi-signature savings goals for families or DAOs.
* **Zero-Knowledge Savings Proofs:** Generate verifiable cryptographic proofs of held funds (for housing applications or proof-of-reserves) without revealing the user's primary wallet address.

---

## 🔗 Links
* **Live App (Devnet):** [https://savique-8ck4tpyk0-elite-tchs-projects.vercel.app/](https://savique-8ck4tpyk0-elite-tchs-projects.vercel.app/)
* **Devnet Contract Address:** `EXfgq3u62BMSyPDT9hvyfYUCjEGuTcbq1ftkydqttAyA`
* **Contact:** izuchukwujohnbosco95@gmail.com