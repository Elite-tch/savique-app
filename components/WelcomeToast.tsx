"use client";

import { useEffect, useRef } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useConnection } from "@solana/wallet-adapter-react";
import { toast } from "sonner";
import { PROGRAM_ID, IDL } from "@/lib/contracts";
import { getUserVaultsFromDb } from "@/lib/receiptService";

/**
 * WelcomeToast shows a personalized greeting once per day when the user connects.
 */
export function WelcomeToast() {
    const { publicKey, connected } = useWallet();
    const hasToastFired = useRef(false);

    useEffect(() => {
        if (!connected || !publicKey || hasToastFired.current) return;

        const address = publicKey.toString();
        const today = new Date().toDateString();
        const storageKey = `savique_welcome_${address.toLowerCase()}`;
        const lastWelcomeDate = localStorage.getItem(storageKey);

        if (lastWelcomeDate !== today) {
            // Fetch from Firestore for count
            getUserVaultsFromDb(address).then((vaults) => {
                const vaultCount = vaults.length;
                const message = vaultCount === 0 ? "Welcome to Savique!" : "Welcome back!";
                const description = vaultCount === 0
                    ? "Ready to start your financial savings journey today?"
                    : `You currently have ${vaultCount} active savings working for you.`;

                toast.success(message, { description, duration: 6000 });
                localStorage.setItem(storageKey, today);
            }).catch(() => {
                toast.success("Welcome to Savique!", { duration: 4000 });
            });

            hasToastFired.current = true;
        }

        if (!connected) {
            hasToastFired.current = false;
        }
    }, [publicKey, connected]);

    return null;
}
