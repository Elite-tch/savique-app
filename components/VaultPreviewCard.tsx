"use client";

import { Card } from "@/components/ui/card";
import Link from "next/link";
import { motion } from "framer-motion";
import { useConnection } from "@solana/wallet-adapter-react";
import { useEffect, useState, useMemo, useCallback } from "react";
import { PublicKey } from "@solana/web3.js";
import { getVaultByAddress, getReceiptsByVault, SavedVault } from "@/lib/receiptService";
import { Progress } from "@/components/ui/progress";
import { fetchVaultData, fetchVaultBalance, VaultData, USDC_DECIMALS } from "@/hooks/useSavique";

export function VaultPreviewCard({ address, index }: { address: string; index: number }) {
    const { connection } = useConnection();

    const [vaultData, setVaultData] = useState<VaultData | null>(null);
    const [balance, setBalance] = useState("0.00");
    const [savedVault, setSavedVault] = useState<SavedVault | null>(null);
    const [historicalAmount, setHistoricalAmount] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const pda = new PublicKey(address);

            // Fetch on-chain vault state and balance in parallel
            const [onchain, bal, metadata] = await Promise.all([
                fetchVaultData(connection, pda),
                fetchVaultBalance(connection, pda),
                getVaultByAddress(address),
            ]);

            setVaultData(onchain);
            setBalance(bal);
            setSavedVault(metadata);

            // If empty, look for historical withdrawal receipt
            if (parseFloat(bal) === 0) {
                const receipts = await getReceiptsByVault(address);
                const withdrawal = receipts.find(r => r.type === "completed" || r.type === "breaked");
                if (withdrawal) setHistoricalAmount(withdrawal.amount);
            }
        } catch (e) {
            console.error("[VaultPreviewCard] Failed to load vault:", e);
        }
    }, [address, connection]);

    useEffect(() => {
        load();
    }, [load]);

    const displayBalance = historicalAmount || balance;

    const unlockDate = vaultData
        ? new Date(vaultData.unlockTimestamp * 1000)
        : new Date();
    const isLocked = new Date() < unlockDate;

    const progressValue = useMemo(() => {
        if (!savedVault?.targetAmount) return 0;
        const current = historicalAmount ? parseFloat(historicalAmount) : parseFloat(balance);
        const target = parseFloat(savedVault.targetAmount);
        if (target === 0) return 100;
        return Math.min(100, (current / target) * 100);
    }, [savedVault, balance, historicalAmount]);

    return (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.1 }} className="h-full">
            <Link href={`/dashboard/savings/${address}`} className="h-full block">
                <Card className="bg-zinc-900/40 border-zinc-800/50 hover:border-zinc-700 transition-all cursor-pointer group p-8 h-full flex flex-col">
                    <div className="flex justify-between items-start mb-4">
                        <h3 className="text-lg font-bold text-white truncate">
                            {vaultData?.purpose || "Loading..."}
                        </h3>
                        <div className={`px-2 py-1 rounded text-xs font-medium shrink-0 ${isLocked
                            ? 'bg-orange-500/10 text-orange-400'
                            : progressValue >= 100
                                ? 'bg-green-500/10 text-green-400'
                                : 'bg-primary/10 text-primary'}`}>
                            {isLocked ? 'Active' : progressValue >= 100 ? 'Completed' : 'Expired'}
                        </div>
                    </div>
                    <div className="space-y-4 mt-auto">
                        <div className="flex justify-between text-sm">
                            <span className="text-gray-400">Balance:</span>
                            <span className="text-white font-medium">${parseFloat(displayBalance).toFixed(2)}</span>
                        </div>

                        {savedVault?.targetAmount && parseFloat(savedVault.targetAmount) > 0 && (
                            <div className="space-y-1.5 pt-1">
                                <div className="flex justify-between text-[10px] uppercase tracking-wider font-bold">
                                    <span className="text-gray-500">Progress</span>
                                    <span className="text-primary">{progressValue.toFixed(0)}%</span>
                                </div>
                                <Progress value={progressValue} className="h-1.5 bg-white/5" />
                            </div>
                        )}

                        <div className="flex justify-between text-sm pt-1">
                            <span className="text-gray-400">
                                {isLocked ? "Target Date:" : progressValue >= 100 ? "Completed on:" : "Expired on:"}
                            </span>
                            <span className="text-white font-medium">{unlockDate.toLocaleDateString()}</span>
                        </div>
                    </div>
                </Card>
            </Link>
        </motion.div>
    );
}
