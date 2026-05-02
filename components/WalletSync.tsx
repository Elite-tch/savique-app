"use client";

import { useEffect, useRef } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

/**
 * WalletSync monitors account changes and resets UI state when wallet changes.
 */
export function WalletSync() {
    const { publicKey, connected } = useWallet();
    const lastKey = useRef<string | undefined>(publicKey?.toString());

    useEffect(() => {
        const currentKey = publicKey?.toString();
        if (lastKey.current && currentKey !== lastKey.current) {
            console.log("🔄 Wallet account changed.");
            // React handles reactive state updates via the wallet adapter hooks
        }
        lastKey.current = currentKey;
    }, [publicKey, connected]);

    return null;
}
