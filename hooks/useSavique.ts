"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useState } from "react";
import { PublicKey, Transaction, SystemProgram, Connection } from "@solana/web3.js";
import {
  getAssociatedTokenAddress,
  getAccount,
  createAssociatedTokenAccountInstruction,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { PROGRAM_ID, USDC_MINT, TREASURY_WALLET, IDL } from "@/lib/contracts";

// USDC on Solana Devnet has 6 decimals
export const USDC_DECIMALS = 6;

/**
 * Derives the PDA address for a vault given owner public key and purpose string
 */
export function deriveVaultPDA(owner: PublicKey, purpose: string): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), owner.toBuffer(), Buffer.from(purpose)],
    PROGRAM_ID
  );
}

/**
 * Derives the token account PDA for a given vault PDA
 */
export function deriveVaultTokenAccountPDA(vaultPDA: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault_token"), vaultPDA.toBuffer()],
    PROGRAM_ID
  );
}

/**
 * Helper to get the Anchor program instance
 */
export function getSaviqueProgram(connection: Connection, wallet: any) {
  const provider = new AnchorProvider(connection, wallet, {
    preflightCommitment: "confirmed",
  });
  return new Program(IDL as any, provider);
}

export interface VaultData {
  owner: PublicKey;
  purpose: string;
  unlockTimestamp: number; // in seconds (unix)
  penaltyBps: number;
  beneficiary: PublicKey;
  totalDeposited: number; // in USDC lamports
  bump: number;
  tokenAccountBump: number;
}

/**
 * Fetches raw vault account data from Solana using manual buffer parsing.
 * This is more robust than Anchor's decoder in some browser environments.
 */
export async function fetchVaultData(
  connection: Connection,
  vaultPDA: PublicKey
): Promise<VaultData | null> {
  try {
    const accountInfo = await connection.getAccountInfo(vaultPDA);
    if (!accountInfo) return null;

    const data = accountInfo.data;
    if (data.length < 102) {
      console.warn("[useSavique] Account data too short:", data.length);
      return null;
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 8; // Skip Anchor discriminator

    const owner = new PublicKey(data.slice(offset, offset + 32));
    offset += 32;

    const purposeLen = view.getUint32(offset, true);
    offset += 4;

    // Safety check for purpose string length
    if (purposeLen > 200 || offset + purposeLen > data.length) {
      console.warn("[useSavique] Invalid purpose length:", purposeLen);
      return null;
    }

    const purpose = new TextDecoder().decode(data.slice(offset, offset + purposeLen));
    offset += purposeLen;

    const unlockTimestamp = Number(view.getBigInt64(offset, true));
    offset += 8;

    const penaltyBps = Number(view.getBigUint64(offset, true));
    offset += 8;

    const beneficiary = new PublicKey(data.slice(offset, offset + 32));
    offset += 32;

    const totalDeposited = Number(view.getBigUint64(offset, true));
    offset += 8;

    const bump = data[offset];
    offset += 1;
    const tokenAccountBump = data[offset];

    return {
      owner,
      purpose,
      unlockTimestamp,
      penaltyBps,
      beneficiary,
      totalDeposited,
      bump,
      tokenAccountBump
    };
  } catch (e) {
    console.error("[useSavique] Failed to parse vault data:", e);
    return null;
  }
}

/**
 * Fetches the USDC balance of a vault's token account (in human-readable units)
 */
export async function fetchVaultBalance(
  connection: Connection,
  vaultPDA: PublicKey
): Promise<string> {
  try {
    const [vaultTokenAccount] = deriveVaultTokenAccountPDA(vaultPDA);
    const tokenAccountInfo = await getAccount(connection, vaultTokenAccount);
    const rawAmount = Number(tokenAccountInfo.amount);
    return (rawAmount / Math.pow(10, USDC_DECIMALS)).toFixed(2);
  } catch (e) {
    // This is expected if the vault has 0 balance (ATA not created yet)
    return "0.00";
  }
}

/**
 * Main hook for wallet-connected Savique interactions
 */
export function useSaviqueWallet() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connected } = useWallet();

  const [usdcBalance, setUsdcBalance] = useState<string>("0.00");
  const [solBalance, setSolBalance] = useState<string>("0.00");
  const [isLoadingBalance, setIsLoadingBalance] = useState(false);

  const fetchUsdcBalance = useCallback(async () => {
    if (!publicKey) return;
    setIsLoadingBalance(true);
    try {
      // Fetch SOL balance
      const sol = await connection.getBalance(publicKey);
      setSolBalance((sol / 1e9).toFixed(4));

      // Fetch USDC balance
      const ata = await getAssociatedTokenAddress(USDC_MINT, publicKey);
      try {
        const balanceInfo = await connection.getTokenAccountBalance(ata);
        setUsdcBalance(balanceInfo.value.uiAmountString || "0.00");
      } catch {
        // If ATA doesn't exist or is empty, balance is 0
        setUsdcBalance("0.00");
      }
    } catch (e) {
      console.error("[useSavique] Error fetching balances:", e);
    } finally {
      setIsLoadingBalance(false);
    }
  }, [publicKey, connection]);

  useEffect(() => {
    if (connected) {
      fetchUsdcBalance();
      // Polling for balance updates
      const id = setInterval(fetchUsdcBalance, 10000);
      return () => clearInterval(id);
    } else {
      setUsdcBalance("0.00");
      setSolBalance("0.00");
    }
  }, [connected, fetchUsdcBalance]);

  /**
   * Ensures the user's USDC Associated Token Account exists, creates it if not.
   * Returns the ATA public key.
   */
  const ensureATA = useCallback(
    async (owner: PublicKey): Promise<PublicKey> => {
      const ata = await getAssociatedTokenAddress(USDC_MINT, owner);
      const accountInfo = await connection.getAccountInfo(ata);
      if (!accountInfo) {
        const tx = new Transaction().add(
          createAssociatedTokenAccountInstruction(
            publicKey!,
            ata,
            owner,
            USDC_MINT,
            TOKEN_PROGRAM_ID,
            ASSOCIATED_TOKEN_PROGRAM_ID
          )
        );
        const { blockhash } = await connection.getLatestBlockhash();
        tx.recentBlockhash = blockhash;
        tx.feePayer = publicKey!;
        await sendTransaction(tx, connection);
      }
      return ata;
    },
    [connection, publicKey, sendTransaction]
  );

  return {
    publicKey,
    connected,
    usdcBalance,
    solBalance,
    isLoadingBalance,
    fetchUsdcBalance,
    ensureATA,
    connection,
    sendTransaction,
  };
}
