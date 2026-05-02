"use client";

import { Button } from "@/components/ui/button";
import { AlertTriangle, TrendingDown, X } from "lucide-react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PublicKey } from "@solana/web3.js";
import { saveReceipt } from "@/lib/receiptService";
import { createNotification } from "@/lib/notificationService";
import { getUserProfile } from "@/lib/userService";
import { deriveVaultTokenAccountPDA, getSaviqueProgram } from "@/hooks/useSavique";
import { USDC_MINT, TREASURY_WALLET } from "@/lib/contracts";
import { getAssociatedTokenAddress, TOKEN_PROGRAM_ID } from "@solana/spl-token";

interface VaultBreakModalProps {
    isOpen: boolean;
    onClose: () => void;
    address: string; // vault PDA as base58 string
    purpose: string;
    balance: string;
    penaltyBps?: number;
}

export function VaultBreakModal({
    isOpen,
    onClose,
    address,
    purpose,
    balance,
    penaltyBps = 1000,
}: VaultBreakModalProps) {
    const toastStyle = {
        className: "bg-[#E62058]/10 border-[#E62058]/20 text-[#E62058]",
        style: {
            backgroundColor: 'rgba(230, 32, 88, 0.1)',
            borderColor: 'rgba(230, 32, 88, 0.2)',
            color: '#E62058'
        }
    };

    const router = useRouter();
    const { publicKey, sendTransaction } = useWallet();
    const { connection } = useConnection();

    const [isPending, setIsPending] = useState(false);
    const toastId = useRef<string | number | null>(null);

    const penaltyPercent = penaltyBps / 100;
    const penaltyAmount = parseFloat(balance) * (penaltyPercent / 100);
    const amountToReceive = Math.max(0, parseFloat(balance) - penaltyAmount);

    const handleWithdraw = useCallback(async () => {
        if (!publicKey) return;
        setIsPending(true);
        toastId.current = toast.loading("Initializing Transaction...", toastStyle);

        try {
            const program = getSaviqueProgram(connection, { publicKey } as any);
            const vaultPDA = new PublicKey(address);
            const [vaultTokenAccount] = deriveVaultTokenAccountPDA(vaultPDA);

            // Get user's USDC ATA
            const userTokenAccount = await getAssociatedTokenAddress(USDC_MINT, publicKey);
            const treasuryTokenAccount = await getAssociatedTokenAddress(USDC_MINT, TREASURY_WALLET);

            // Build the withdraw instruction via the Anchor program
            const tx = await program.methods
                .withdraw()
                .accounts({
                    vault: vaultPDA,
                    vaultTokenAccount: vaultTokenAccount,
                    userTokenAccount: userTokenAccount,
                    treasuryTokenAccount: treasuryTokenAccount,
                    owner: publicKey,
                    tokenProgram: TOKEN_PROGRAM_ID,
                } as any)
                .transaction();

            const sig = await sendTransaction(tx, connection);
            await connection.confirmTransaction(sig, "confirmed");

            toast.success("Transaction Successful", { ...toastStyle, id: toastId.current });
            toastId.current = null;

            // Persist the break receipt
            await saveReceipt({
                walletAddress: publicKey.toString(),
                vaultAddress: address,
                txHash: sig,
                timestamp: Date.now(),
                purpose: purpose || "Savings Broken",
                amount: amountToReceive.toFixed(2),
                penalty: penaltyAmount.toFixed(2),
                type: "breaked",
                verified: false,
            });

            await createNotification(
                publicKey.toString(),
                "Savings Broken",
                `You broke "${purpose}" early. Funds recovered with penalty applied.`,
                "warning",
                "/dashboard/history"
            );

            // Email notification
            try {
                const profile = await getUserProfile(publicKey.toString());
                if (profile?.email && (!profile.notificationPreferences || profile.notificationPreferences.withdrawals)) {
                    await fetch("/api/notify", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            type: "SAVINGS_BROKEN",
                            userEmail: profile.email,
                            purpose,
                            amount: amountToReceive.toFixed(2),
                            txHash: sig,
                        }),
                    });
                }
            } catch (e) {
                console.warn("[Email] Failed to send break notification:", e);
            }

            toast.success("Processed Successfully", toastStyle);
            onClose();
            router.push("/dashboard/savings");
        } catch (e: any) {
            console.error("Break failed:", e);
            if (toastId.current) toast.dismiss(toastId.current);
            toast.error(`Transaction Failed: ${e?.message?.split("\n")[0] || "Unknown error"}`, toastStyle);
        } finally {
            setIsPending(false);
        }
    }, [publicKey, address, balance, penaltyBps, amountToReceive, penaltyAmount, purpose, connection, sendTransaction, router, onClose]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
            <div
                className="bg-zinc-900 border border-red-500/20 text-white rounded-2xl w-full max-w-xl m-4 p-6 relative shadow-2xl animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                <button
                    onClick={onClose}
                    className="absolute top-4 right-4 text-zinc-500 hover:text-white transition-colors"
                    disabled={isPending}
                >
                    <X className="w-5 h-5" />
                </button>

                <div className="mb-6 text-center">
                    <div className="mx-auto w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mb-4">
                        <AlertTriangle className="w-8 h-8 text-red-500" />
                    </div>
                    <h2 className="text-2xl font-bold text-red-500 mb-2">Break Commitment?</h2>
                    <p className="text-sm text-zinc-400">
                        Breaking your commitment means losing your accrued success bonus and paying a 10% early exit fee.
                    </p>
                </div>

                <div className="mb-8 space-y-4">
                    <div className="bg-red-950/20 border border-red-500/20 rounded-xl p-5 space-y-4">
                        <div className="flex justify-between items-center text-sm">
                            <span className="text-zinc-400">Locked Balance</span>
                            <span className="font-mono text-white">{parseFloat(balance).toFixed(2)} USDC</span>
                        </div>
                        <div className="flex justify-between items-center text-sm text-red-400">
                            <span className="flex items-center gap-1">
                                <TrendingDown className="w-4 h-4" /> Commitment Fee ({penaltyPercent}%)
                            </span>
                            <span className="font-mono font-bold">-{penaltyAmount.toFixed(2)} USDC</span>
                        </div>
                        <div className="h-px bg-red-500/20 w-full" />
                        <div className="flex justify-between items-center">
                            <span className="text-white font-medium">You Recover</span>
                            <span className="font-mono font-bold text-xl text-white">{amountToReceive.toFixed(2)} USDC</span>
                        </div>
                    </div>
                    <p className="text-xs text-center text-zinc-500 px-4">
                        All accrued success bonuses and the commitment fee will be forfeited to the protocol.
                    </p>
                </div>

                <div className="flex flex-col gap-3">
                    <Button
                        onClick={handleWithdraw}
                        className="w-full bg-red-600 hover:bg-red-700 text-white border-none py-2 text-lg font-semibold shadow-lg shadow-red-900/20"
                        disabled={isPending}
                    >
                        {isPending ? "Processing Withdrawal..." : "Confirm & Break Savings"}
                    </Button>
                    <Button variant="ghost" onClick={onClose} disabled={isPending} className="hover:bg-zinc-800">
                        Keep it Locked (Recommended)
                    </Button>
                </div>
            </div>
        </div>
    );
}
