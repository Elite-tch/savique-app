"use client";

import { PROGRAM_ID, USDC_MINT } from "@/lib/contracts";

/**
 * A simplified, Solana-native replacement for useContractAddresses.
 * On Solana, addresses are fixed — there is no factory pattern,
 * so we just export the constants directly.
 * This hook exists for compatibility with any component that previously used it.
 */
export function useContractAddresses() {
    return {
        programId: PROGRAM_ID,
        usdcMint: USDC_MINT,
        isLoaded: true,
    };
}
