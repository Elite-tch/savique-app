use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

declare_id!("HDCpXSPNtqsjZZMrELMVj7mDanhLA71xGtvSdv6bhasw");

#[program]
pub mod savique {
    use super::*;

    pub fn initialize_vault(
        ctx: Context<InitializeVault>,
        purpose: String,
        unlock_timestamp: i64,
        penalty_bps: u64,
        beneficiary: Pubkey,
    ) -> Result<()> {
        let vault = &mut ctx.accounts.vault;
        vault.owner = ctx.accounts.owner.key();
        vault.purpose = purpose;
        vault.unlock_timestamp = unlock_timestamp;
        vault.penalty_bps = penalty_bps;
        vault.beneficiary = beneficiary;
        vault.bump = ctx.bumps.vault;
        vault.token_account_bump = ctx.bumps.vault_token_account;
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        let cpi_accounts = Transfer {
            from: ctx.accounts.user_token_account.to_account_info(),
            to: ctx.accounts.vault_token_account.to_account_info(),
            authority: ctx.accounts.owner.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts);
        token::transfer(cpi_ctx, amount)?;
        ctx.accounts.vault.total_deposited += amount;
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>) -> Result<()> {
        let vault = &ctx.accounts.vault;
        let clock = Clock::get()?;
        let balance = ctx.accounts.vault_token_account.amount;

        let (penalty_amount, user_amount) = if clock.unix_timestamp >= vault.unlock_timestamp {
            (0u64, balance)
        } else {
            let penalty = (balance as u128 * vault.penalty_bps as u128 / 10000) as u64;
            (penalty, balance - penalty)
        };

        let seeds = &[
            b"vault",
            vault.owner.as_ref(),
            vault.purpose.as_bytes(),
            &[vault.bump],
        ];
        let signer = &[&seeds[..]];

        if penalty_amount > 0 {
            let cpi_accounts = Transfer {
                from: ctx.accounts.vault_token_account.to_account_info(),
                to: ctx.accounts.treasury_token_account.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            };
            let cpi_ctx = CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), cpi_accounts, signer);
            token::transfer(cpi_ctx, penalty_amount)?;
        }

        if user_amount > 0 {
            let cpi_accounts = Transfer {
                from: ctx.accounts.vault_token_account.to_account_info(),
                to: ctx.accounts.user_token_account.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            };
            let cpi_ctx = CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), cpi_accounts, signer);
            token::transfer(cpi_ctx, user_amount)?;
        }

        Ok(())
    }

    pub fn claim_by_beneficiary(ctx: Context<ClaimBeneficiary>) -> Result<()> {
        let vault = &ctx.accounts.vault;
        let clock = Clock::get()?;
        let balance = ctx.accounts.vault_token_account.amount;

        // 5 min grace period for testing (use 365 days in production)
        require!(
            clock.unix_timestamp > vault.unlock_timestamp + 300,
            SaviqueError::GracePeriodNotOver
        );

        let seeds = &[
            b"vault",
            vault.owner.as_ref(),
            vault.purpose.as_bytes(),
            &[vault.bump],
        ];
        let signer = &[&seeds[..]];

        let cpi_accounts = Transfer {
            from: ctx.accounts.vault_token_account.to_account_info(),
            to: ctx.accounts.beneficiary_token_account.to_account_info(),
            authority: ctx.accounts.vault.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(ctx.accounts.token_program.to_account_info(), cpi_accounts, signer);
        token::transfer(cpi_ctx, balance)?;

        Ok(())
    }
}

// ─── Account Contexts ────────────────────────────────────────────────────────

#[derive(Accounts)]
#[instruction(purpose: String)]
pub struct InitializeVault<'info> {
    #[account(
        init,
        payer = owner,
        space = 8 + 32 + 4 + purpose.len() + 8 + 8 + 32 + 8 + 1 + 1,
        seeds = [b"vault", owner.key().as_ref(), purpose.as_bytes()],
        bump
    )]
    pub vault: Account<'info, Vault>,

    #[account(
        init,
        payer = owner,
        token::mint = usdc_mint,
        token::authority = vault,
        seeds = [b"vault_token", vault.key().as_ref()],
        bump
    )]
    pub vault_token_account: Account<'info, TokenAccount>,

    pub usdc_mint: Account<'info, Mint>,

    #[account(mut)]
    pub owner: Signer<'info>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut, seeds = [b"vault", owner.key().as_ref(), vault.purpose.as_bytes()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,

    #[account(mut, seeds = [b"vault_token", vault.key().as_ref()], bump = vault.token_account_bump)]
    pub vault_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub user_token_account: Account<'info, TokenAccount>,

    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut, seeds = [b"vault", owner.key().as_ref(), vault.purpose.as_bytes()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,

    #[account(mut, seeds = [b"vault_token", vault.key().as_ref()], bump = vault.token_account_bump)]
    pub vault_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub user_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub treasury_token_account: Account<'info, TokenAccount>,

    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ClaimBeneficiary<'info> {
    #[account(mut)]
    pub vault: Account<'info, Vault>,

    #[account(mut, seeds = [b"vault_token", vault.key().as_ref()], bump = vault.token_account_bump)]
    pub vault_token_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub beneficiary_token_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

// ─── State ───────────────────────────────────────────────────────────────────

#[account]
pub struct Vault {
    pub owner: Pubkey,           // 32
    pub purpose: String,         // 4 + N
    pub unlock_timestamp: i64,   // 8
    pub penalty_bps: u64,        // 8
    pub beneficiary: Pubkey,     // 32
    pub total_deposited: u64,    // 8
    pub bump: u8,                // 1
    pub token_account_bump: u8,  // 1
}

// ─── Errors ──────────────────────────────────────────────────────────────────

#[error_code]
pub enum SaviqueError {
    #[msg("The grace period after maturity has not yet passed.")]
    GracePeriodNotOver,
}
