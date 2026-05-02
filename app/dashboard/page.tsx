"use client";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Lock, Wallet, TrendingUp, CheckCircle, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { useState, useEffect, useCallback } from "react";
import { PublicKey } from "@solana/web3.js";
import { VaultPreviewCard } from "@/components/VaultPreviewCard";
import { getUserVaultsFromDb, saveVault } from "@/lib/receiptService";
import {
    fetchVaultData,
    fetchVaultBalance,
    useSaviqueWallet,
    USDC_DECIMALS,
} from "@/hooks/useSavique";

function StatCard({ stat }: { stat: any }) {
    const [isVisible, setIsVisible] = useState(false);
    const Icon = stat.icon;

    return (
        <Card className="relative p-0 overflow-hidden bg-zinc-900/40 border-zinc-800/50 hover:border-zinc-700 transition-all">
            <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-primary/10 to-transparent rounded-full blur-2xl" />
            <div className="relative p-6">
                <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-lg bg-black/40 ${stat.color}`}>
                            <Icon className="w-5 h-5" />
                        </div>
                        <p className="text-sm text-gray-400">{stat.label}</p>
                    </div>
                    {stat.isPrivacy && (
                        <button
                            onClick={() => setIsVisible(!isVisible)}
                            className="text-gray-500 hover:text-white transition-colors"
                        >
                            {isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                        </button>
                    )}
                </div>
                <h2 className="text-2xl font-bold text-white">
                    {stat.isPrivacy ? (isVisible ? stat.value : "••••••") : stat.value}
                </h2>
                {stat.subValue && (
                    <p className="text-[10px] text-gray-500 font-mono mt-1">
                        {stat.isPrivacy ? (isVisible ? stat.subValue : "••••••") : stat.subValue}
                    </p>
                )}
            </div>
        </Card>
    );
}

export default function Dashboard() {
    const { publicKey, connected } = useWallet();
    const { connection } = useConnection();
    const { usdcBalance, solBalance, isLoadingBalance } = useSaviqueWallet();

    const [vaultAddresses, setVaultAddresses] = useState<string[] | undefined>(undefined);
    const [loadingVaults, setLoadingVaults] = useState(true);
    const [totalLocked, setTotalLocked] = useState("0.00");
    const [activeCount, setActiveCount] = useState(0);
    const [completedCount, setCompletedCount] = useState(0);

    const fetchVaults = useCallback(async () => {
        if (!publicKey) { setLoadingVaults(false); return; }
        const address = publicKey.toString();

        try {
            const dbVaults = await getUserVaultsFromDb(address);
            const unique = Array.from(new Set(dbVaults));
            setVaultAddresses(unique);

            // Fetch balances + unlock times for all vaults in parallel
            let total = 0;
            let active = 0;
            let completed = 0;
            const now = Date.now() / 1000;

            await Promise.all(
                unique.map(async (vaddr) => {
                    try {
                        const pda = new PublicKey(vaddr);
                        const [bal, onchain] = await Promise.all([
                            fetchVaultBalance(connection, pda),
                            fetchVaultData(connection, pda),
                        ]);
                        const b = parseFloat(bal);
                        total += b;
                        if (b > 0) {
                            if (onchain && now < onchain.unlockTimestamp) active++;
                        } else {
                            completed++;
                        }
                    } catch { /* skip failed vaults */ }
                })
            );

            setTotalLocked(total.toFixed(2));
            setActiveCount(active);
            setCompletedCount(completed);
        } catch (e) {
            console.error("Failed to load vaults", e);
        } finally {
            setLoadingVaults(false);
        }
    }, [publicKey, connection]);

    useEffect(() => { fetchVaults(); }, [fetchVaults]);

    const recentVaults = (vaultAddresses || []).slice(0, 3);

    const stats = [
        {
            label: "USDC Balance",
            value: isLoadingBalance ? "Loading..." : `${usdcBalance} USDC`,
            icon: Wallet,
            color: "text-green-400",
            isPrivacy: true,
        },
        {
            label: "Active Savings",
            value: activeCount.toString(),
            icon: Lock,
            color: "text-primary",
            isPrivacy: false,
        },
        {
            label: "Total Locked",
            value: `$ ${totalLocked}`,
            icon: TrendingUp,
            color: "text-purple-400",
            isPrivacy: true,
        },
        {
            label: "Completed Savings",
            value: completedCount.toString(),
            icon: CheckCircle,
            color: "text-primary",
            isPrivacy: false,
        },
    ];

    if (!connected) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <Card className="p-12 text-center max-w-md bg-zinc-900/40 border-zinc-800/50 hover:border-zinc-700 transition-all">
                    <Wallet className="w-16 h-16 text-gray-500 mx-auto mb-4" />
                    <h2 className="text-2xl font-bold text-white mb-2">Connect Your Wallet</h2>
                    <p className="text-gray-400">
                        Please connect your wallet to view your dashboard and manage your savings.
                    </p>
                </Card>
            </div>
        );
    }

    return (
        <div className="space-y-8">
            <div className="flex justify-between items-center">
                <div>
                    <h1 className="text-3xl font-bold text-white">Dashboard Overview</h1>
                    <p className="text-gray-400 mt-1">Snapshot of your wealth and Savings activity.</p>
                </div>
            </div>

            {/* Stats Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {stats.map((stat, i) => (
                    <motion.div
                        key={stat.label}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.1 }}
                    >
                        <StatCard stat={stat} />
                    </motion.div>
                ))}
            </div>

            {/* Action Row */}
            <div className="flex justify-between md:flex-row flex-col gap-3 md:items-center">
                <h2 className="text-2xl font-bold text-white">Recent Savings</h2>
                <div className="flex md:flex-row flex-col gap-4 md:items-center">
                    <div className="flex justify-end">
                        <Link href="/dashboard/savings">
                            <Button variant="ghost" className="text-gray-400 hover:text-white">
                                View All
                            </Button>
                        </Link>
                    </div>
                    <Link href="/dashboard/create">
                        <Button className="gap-2 bg-primary text-white hover:bg-primary/90">
                            <Plus className="w-4 h-4" /> Create New Savings
                        </Button>
                    </Link>
                </div>
            </div>

            {/* Vaults Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {loadingVaults ? (
                    [1, 2, 3].map((i) => (
                        <Card key={i} className="h-64 animate-pulse bg-white/5 border-transparent">
                            <div className="w-full h-full" />
                        </Card>
                    ))
                ) : recentVaults.length === 0 ? (
                    <Card className="border-dashed border-white/10 bg-transparent flex flex-col items-center justify-center p-12 text-center col-span-full h-64">
                        <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mb-4">
                            <Lock className="w-8 h-8 text-gray-500" />
                        </div>
                        <h3 className="text-lg font-medium text-white">No Savings Found</h3>
                        <p className="text-gray-400 mb-6 max-w-sm">
                            You don't have any savings plans yet. Start by creating your first savings vault.
                        </p>
                        <Link href="/dashboard/create">
                            <Button variant="outline" className="border-white/20 hover:bg-white/10">Get Started</Button>
                        </Link>
                    </Card>
                ) : (
                    recentVaults.map((vaultAddr, index) => (
                        <VaultPreviewCard key={vaultAddr} address={vaultAddr} index={index} />
                    ))
                )}
            </div>
        </div>
    );
}
