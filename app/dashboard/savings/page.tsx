"use client";

import { useState, useEffect, useMemo, useCallback, Suspense } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Lock, Unlock, Wallet, Clock, Calendar, Loader2, History } from "lucide-react";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { motion } from "framer-motion";
import { getReceiptsByWallet, Receipt, getUserVaultsFromDb, getVaultByAddress, SavedVault } from "@/lib/receiptService";
import { Progress } from "@/components/ui/progress";
import { ChevronLeft, ChevronRight, CheckCircle2, Eye } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { fetchVaultData, fetchVaultBalance, VaultData, USDC_DECIMALS } from "@/hooks/useSavique";

function useCountdown(targetDate: Date) {
    const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: false });

    useEffect(() => {
        const targetTime = targetDate.getTime();
        const calculate = () => {
            const diff = targetTime - Date.now();
            if (diff <= 0) {
                setTimeLeft(p => p.isExpired ? p : { days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true });
                return;
            }
            setTimeLeft({
                days: Math.floor(diff / 86400000),
                hours: Math.floor((diff % 86400000) / 3600000),
                minutes: Math.floor((diff % 3600000) / 60000),
                seconds: Math.floor((diff % 60000) / 1000),
                isExpired: false,
            });
        };
        calculate();
        const id = setInterval(calculate, 1000);
        return () => clearInterval(id);
    }, [targetDate.getTime()]);

    return timeLeft;
}

function CompletedVaultCard({ vault, receipt, activeTab }: { vault: SavedVault; receipt?: Receipt; activeTab: string }) {
    const isBroken = receipt?.type === "breaked";
    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <Card className="bg-zinc-900/40 border-zinc-800/50 hover:border-zinc-700 transition-all">
                <div className="p-2 space-y-4">
                    <div className="flex justify-between items-center gap-3">
                        <h3 className="text-lg font-bold text-white truncate max-w-[180px]">
                            {vault.purpose && vault.purpose.length > 20 ? vault.purpose.slice(0, 17) + "..." : vault.purpose || "Savings"}
                        </h3>
                        <span className={`px-2 py-0.5 rounded-[4px] text-[10px] uppercase font-bold tracking-wider border ${isBroken ? 'bg-red-500/10 text-red-500 border-red-500/20' : 'bg-green-500/10 text-green-500 border-green-500/20'}`}>
                            {isBroken ? "Broken Early" : "Withdrawal"}
                        </span>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <p className="text-[10px] text-zinc-500 uppercase font-bold mb-0.5">Withdrawn</p>
                            <div className="flex items-baseline gap-1">
                                <span className="text-xl font-bold text-white">{receipt?.amount || "0.00"}</span>
                                <span className="text-[10px] text-zinc-500">USDC</span>
                            </div>
                        </div>
                        <div className="text-right">
                            <p className="text-[10px] text-zinc-500 uppercase font-bold mb-0.5">Date</p>
                            <p className="text-xs text-white">
                                {receipt ? new Date(receipt.timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "N/A"}
                            </p>
                        </div>
                    </div>
                    <div className="pt-3 border-t border-white/5 flex">
                        <Link href={`/dashboard/savings/${vault.vaultAddress}?tab=${activeTab}`} className="flex-1">
                            <Button variant="ghost" size="sm" className="w-full h-8 text-[10px] bg-white/5 hover:bg-white/10 text-zinc-400">
                                <Eye className="w-3 h-3 mr-2" /> Details
                            </Button>
                        </Link>
                    </div>
                </div>
            </Card>
        </motion.div>
    );
}

function VaultCard({ address, activeTab }: { address: string; activeTab: string }) {
    const { connection } = useConnection();
    const [onchain, setOnchain] = useState<VaultData | null>(null);
    const [balance, setBalance] = useState("0");
    const [savedVault, setSavedVault] = useState<SavedVault | null>(null);

    useEffect(() => {
        const load = async () => {
            const pda = new PublicKey(address);
            const [data, bal, meta] = await Promise.all([
                fetchVaultData(connection, pda),
                fetchVaultBalance(connection, pda),
                getVaultByAddress(address),
            ]);
            setOnchain(data);
            setBalance(bal);
            setSavedVault(meta);
        };
        load().catch(console.error);
    }, [address, connection]);

    const unlockDate = onchain ? new Date(onchain.unlockTimestamp * 1000) : new Date();
    const isLocked = new Date() < unlockDate;
    const countdown = useCountdown(unlockDate);

    const progressValue = useMemo(() => {
        if (!savedVault?.targetAmount) return 0;
        const current = parseFloat(balance);
        const target = parseFloat(savedVault.targetAmount);
        if (target === 0) return 100;
        return Math.min(100, (current / target) * 100);
    }, [savedVault, balance]);

    const formatCountdown = () => {
        if (countdown.isExpired) return "Unlocked!";
        const p = [];
        if (countdown.days > 0) p.push(`${countdown.days}d`);
        if (countdown.hours > 0 || p.length > 0) p.push(`${countdown.hours}h`);
        if (countdown.minutes > 0 || p.length > 0) p.push(`${countdown.minutes}m`);
        p.push(`${countdown.seconds}s`);
        return p.join(" ");
    };

    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <Link href={`/dashboard/savings/${address}?tab=${activeTab}`}>
                <Card className="bg-zinc-900/40 border-zinc-800/50 hover:border-zinc-700 transition-all cursor-pointer group h-full">
                    <div className="p-4 space-y-4">
                        <div className="flex justify-between items-center">
                            <h3 className="text-xl font-bold text-white truncate max-w-[200px]">{onchain?.purpose || "Loading..."}</h3>
                            <div className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${isLocked ? 'bg-orange-500/10 text-orange-400 border-orange-500/20' : progressValue >= 100 ? 'bg-green-500/10 text-green-500 border-green-500/20' : 'bg-primary/10 text-primary border-primary/20'}`}>
                                {isLocked ? "Active" : progressValue >= 100 ? "Completed" : "Expired"}
                            </div>
                        </div>

                        <div>
                            <div className="flex items-center gap-2 text-gray-500 text-xs mb-3">
                                <Calendar className="w-3 h-3" />
                                <span>Created: {savedVault?.createdAt ? new Date(savedVault.createdAt).toLocaleDateString() : "..."}</span>
                            </div>

                            {isLocked ? (
                                <div className="bg-zinc-950/50 border border-white/5 rounded-xl p-3">
                                    <div className="flex justify-between items-center mb-1">
                                        <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold">Target Remaining</p>
                                        <Clock className="w-3 h-3 text-orange-500" />
                                    </div>
                                    <div className="font-mono text-lg font-bold text-white">{formatCountdown()}</div>
                                </div>
                            ) : (
                                <div className={`rounded-xl p-3 border ${progressValue >= 100 ? 'bg-green-500/5 border-green-500/10 text-green-500' : 'bg-primary/5 border-primary/10 text-primary'}`}>
                                    <div className="flex items-center gap-2 text-xs font-bold">
                                        {progressValue >= 100 ? "Goal Reached - Ready for Withdrawal" : "Period Ended - Ready for Withdrawal"}
                                    </div>
                                </div>
                            )}
                        </div>

                        {savedVault?.targetAmount && parseFloat(savedVault.targetAmount) > 0 && (
                            <div className="space-y-2">
                                <div className="flex justify-between items-end">
                                    <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest leading-none">Goal Progress</span>
                                    <span className="text-xs font-bold text-primary leading-none">{progressValue.toFixed(0)}%</span>
                                </div>
                                <Progress value={progressValue} className="h-1.5 bg-white/5 border-none" />
                            </div>
                        )}

                        <div className="pt-3 border-t border-white/5">
                            <p className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest mb-1">Total Savings</p>
                            <div className="text-2xl font-bold text-white flex items-baseline gap-1">
                                {parseFloat(balance).toLocaleString()} <span className="text-[10px] font-normal text-zinc-500">USDC</span>
                            </div>
                        </div>
                    </div>
                </Card>
            </Link>
        </motion.div>
    );
}

type TabType = "active" | "matured" | "completed";

export default function SavingsPage() {
    return (
        <Suspense fallback={<div className="h-40 flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>}>
            <SavingsDashboard />
        </Suspense>
    );
}

function SavingsDashboard() {
    const { publicKey, connected } = useWallet();
    const { connection } = useConnection();
    const router = useRouter();
    const searchParams = useSearchParams();

    const activeTab = (searchParams.get("tab") as TabType) || "active";
    const [currentPage, setCurrentPage] = useState(1);
    const ITEMS_PER_PAGE = 6;
    const [isLoading, setIsLoading] = useState(true);
    const [currentTime, setCurrentTime] = useState(Date.now());

    const [rawVaults, setRawVaults] = useState<{ vaddr: string; balance: number; unlockTimestamp: number }[]>([]);
    const [completedHistory, setCompletedHistory] = useState<{ vault: SavedVault; receipt?: Receipt }[]>([]);

    useEffect(() => {
        const id = setInterval(() => setCurrentTime(Date.now()), 10000);
        return () => clearInterval(id);
    }, []);

    const load = useCallback(async () => {
        if (!publicKey) return;
        setIsLoading(true);
        try {
            const dbVaults = await getUserVaultsFromDb(publicKey.toString());
            const unique = Array.from(new Set(dbVaults));
            if (unique.length === 0) { setRawVaults([]); setCompletedHistory([]); return; }

            const results = await Promise.all(
                unique.map(async (vaddr) => {
                    try {
                        const pda = new PublicKey(vaddr);
                        const [bal, data] = await Promise.all([fetchVaultBalance(connection, pda), fetchVaultData(connection, pda)]);
                        return { vaddr, balance: parseFloat(bal), unlockTimestamp: data?.unlockTimestamp || 0 };
                    } catch { return null; }
                })
            );
            const valid = results.filter(Boolean) as { vaddr: string; balance: number; unlockTimestamp: number }[];
            setRawVaults(valid);

            // Completed = zero balance vaults
            const completedAddrs = valid.filter(r => r.balance === 0).map(r => r.vaddr);
            const [allReceipts, ...metadatas] = await Promise.all([
                getReceiptsByWallet(publicKey.toString()),
                ...completedAddrs.map(a => getVaultByAddress(a)),
            ]);
            const indexed = completedAddrs.map((vaddr, i) => {
                const meta = metadatas[i];
                if (!meta) return null;
                const receipt = allReceipts.find(r => r.vaultAddress === vaddr && (r.type === "completed" || r.type === "breaked"));
                return { vault: meta, receipt };
            }).filter(Boolean) as { vault: SavedVault; receipt?: Receipt }[];
            setCompletedHistory(indexed);
        } catch (e) {
            console.error("Failed to load vaults:", e);
        } finally {
            setIsLoading(false);
        }
    }, [publicKey, connection]);

    useEffect(() => { load(); }, [load]);

    const allVaultsData = useMemo(() => {
        const active: string[] = [];
        const matured: string[] = [];
        rawVaults.forEach(r => {
            if (r.balance > 0) {
                if (currentTime / 1000 >= r.unlockTimestamp) matured.push(r.vaddr);
                else active.push(r.vaddr);
            }
        });
        return { active, matured, completed: completedHistory };
    }, [rawVaults, completedHistory, currentTime]);

    const currentList = allVaultsData[activeTab];
    const totalPages = Math.ceil(currentList.length / ITEMS_PER_PAGE);
    const currentItems = currentList.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

    const handleTabChange = (tab: TabType) => {
        const p = new URLSearchParams(searchParams.toString());
        p.set("tab", tab);
        router.replace(`?${p.toString()}`, { scroll: false });
        setCurrentPage(1);
    };

    if (!connected) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <Card className="p-12 text-center max-w-md bg-white/5 border-white/10">
                    <Wallet className="w-16 h-16 text-gray-500 mx-auto mb-4" />
                    <h2 className="text-2xl font-bold text-white mb-2">Connect Your Wallet</h2>
                    <p className="text-gray-400">Please connect your wallet to view your savings.</p>
                </Card>
            </div>
        );
    }

    return (
        <div className="space-y-8 animate-in fade-in duration-500">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                <div>
                    <h1 className="text-3xl font-bold text-white tracking-tight">My Savings</h1>
                    <p className="text-zinc-500 mt-1">Track and manage your progressive capital accumulation.</p>
                </div>
                <Link href="/dashboard/create">
                    <Button className="shrink-0 bg-primary hover:bg-primary/90 text-white font-bold px-6 h-11 shadow-[0_0_20px_rgba(230,32,88,0.3)]">
                        <Plus className="w-5 h-5 mr-2" /> New Savings
                    </Button>
                </Link>
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-1 bg-white/5 p-1 rounded-xl w-full md:w-fit border border-white/10 overflow-x-scroll no-scrollbar flex-wrap gap-4">
                {(["active", "matured", "completed"] as TabType[]).map((tab) => (
                    <button
                        key={tab}
                        onClick={() => handleTabChange(tab)}
                        className={`px-6 py-2.5 rounded-lg text-sm font-bold transition-all flex items-center gap-2 shrink-0 ${activeTab === tab ? "bg-primary text-white shadow-lg" : "text-zinc-500 hover:text-zinc-300 border-white/5 border hover:bg-white/5"}`}
                    >
                        <span className="capitalize">{tab === "completed" ? "Withdrawal" : tab}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] ${activeTab === tab ? "bg-white/20 text-white" : "bg-white/10 text-zinc-500"}`}>
                            {allVaultsData[tab].length}
                        </span>
                    </button>
                ))}
            </div>

            {/* Grid */}
            <div className="min-h-[400px]">
                {isLoading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {[1, 2, 3].map((i) => <div key={i} className="h-[280px] rounded-2xl bg-white/5 animate-pulse border border-white/5" />)}
                    </div>
                ) : currentItems.length > 0 ? (
                    <>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {activeTab === "completed"
                                ? (currentItems as { vault: SavedVault; receipt?: Receipt }[]).map((item) => (
                                    <CompletedVaultCard key={item.vault.vaultAddress} vault={item.vault} receipt={item.receipt} activeTab={activeTab} />
                                ))
                                : (currentItems as string[]).map((addr) => (
                                    <VaultCard key={addr} address={addr} activeTab={activeTab} />
                                ))}
                        </div>
                        {totalPages > 1 && (
                            <div className="flex justify-center items-center gap-4 mt-12 pb-8">
                                <Button variant="ghost" size="sm" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="bg-white/5 border border-white/10">
                                    <ChevronLeft className="w-4 h-4 mr-1" /> Previous
                                </Button>
                                <span className="text-zinc-500 text-sm font-medium">Page <span className="text-white">{currentPage}</span> of {totalPages}</span>
                                <Button variant="ghost" size="sm" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="bg-white/5 border border-white/10">
                                    Next <ChevronRight className="w-4 h-4 ml-1" />
                                </Button>
                            </div>
                        )}
                    </>
                ) : (
                    <Card className="border-dashed border-white/10 bg-transparent flex flex-col items-center justify-center p-12 text-center h-[400px]">
                        <div className="w-20 h-20 bg-white/5 rounded-full flex items-center justify-center mb-6">
                            {activeTab === "active" ? <Lock className="w-10 h-10 text-zinc-600" /> : activeTab === "matured" ? <Unlock className="w-10 h-10 text-zinc-600" /> : <History className="w-10 h-10 text-zinc-600" />}
                        </div>
                        <h3 className="text-xl font-bold text-white mb-2">
                            {activeTab === "active" ? "No Active Goals" : activeTab === "matured" ? "No Matured Savings" : "No Completed History"}
                        </h3>
                        <p className="text-zinc-500 mb-8 max-w-sm mx-auto">
                            {activeTab === "active" ? "You don't have any locked commitment plans yet. Create one to secure your future." : activeTab === "matured" ? "All your locks are currently active. Once a lock expires, it will appear here." : "You haven't fully withdrawn or broken any Savings yet."}
                        </p>
                        {activeTab === "active" && (
                            <Link href="/dashboard/create">
                                <Button className="bg-primary hover:bg-primary/90 text-white font-bold h-11 px-8">Start Your First Goal</Button>
                            </Link>
                        )}
                    </Card>
                )}
            </div>
        </div>
    );
}
