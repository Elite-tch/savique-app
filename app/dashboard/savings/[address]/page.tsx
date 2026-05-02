"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import {
    getAssociatedTokenAddress,
    TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Lock, Unlock, ArrowLeft, Clock, Wallet, AlertTriangle, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";
import Link from "next/link";
import { VaultBreakModal } from "@/components/VaultBreakModal";
import { saveReceipt, getVaultByAddress, SavedVault, getReceiptsByVault, Receipt } from "@/lib/receiptService";
import { createNotification } from "@/lib/notificationService";
import { getUserProfile } from "@/lib/userService";
import { Progress } from "@/components/ui/progress";
import { Loader2, Plus, ArrowUpCircle } from "lucide-react";
import {
    fetchVaultData,
    fetchVaultBalance,
    deriveVaultTokenAccountPDA,
    USDC_DECIMALS,
    VaultData,
    getSaviqueProgram,
} from "@/hooks/useSavique";
import { USDC_MINT, TREASURY_WALLET } from "@/lib/contracts";

const MOTIVATION_QUOTES = [
    "Discipline is doing what needs to be done, even if you don't want to do it.",
    "The secret of getting ahead is getting started.",
    "Do something today that your future self will thank you for.",
    "Savings represent the option to buy your freedom in the future.",
    "Patience is not the ability to wait, but the ability to keep a good attitude while waiting.",
    "Wealth is the ability to fully experience life.",
    "Small steps in the right direction can turn out to be the biggest step of your life.",
];

function useCountdown(targetDate: Date) {
    const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: false });
    useEffect(() => {
        const t = targetDate.getTime();
        const calc = () => {
            const diff = t - Date.now();
            if (diff <= 0) { setTimeLeft(p => p.isExpired ? p : { days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true }); return; }
            setTimeLeft({ days: Math.floor(diff / 86400000), hours: Math.floor((diff % 86400000) / 3600000), minutes: Math.floor((diff % 3600000) / 60000), seconds: Math.floor((diff % 60000) / 1000), isExpired: false });
        };
        calc();
        const id = setInterval(calc, 1000);
        return () => clearInterval(id);
    }, [targetDate.getTime()]);
    return timeLeft;
}

const toastStyle = {
    className: "bg-[#E62058]/10 border-[#E62058]/20 text-[#E62058]",
    style: { backgroundColor: "rgba(230,32,88,0.1)", borderColor: "rgba(230,32,88,0.2)", color: "#E62058" },
};

export default function VaultDetailPage() {
    const params = useParams();
    const router = useRouter();
    const searchParams = useSearchParams();
    const address = params?.address as string;
    const returnTab = searchParams.get("tab") || "active";

    const { publicKey, connected, sendTransaction } = useWallet();
    const { connection } = useConnection();

    const [quote, setQuote] = useState("");
    const [isBreakModalOpen, setIsBreakModalOpen] = useState(false);

    const [onchain, setOnchain] = useState<VaultData | null>(null);
    const [balance, setBalance] = useState("0.00");
    const [vaultData, setVaultData] = useState<SavedVault | null>(null);
    const [withdrawalReceipt, setWithdrawalReceipt] = useState<Receipt | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    const [isTopUpMode, setIsTopUpMode] = useState(false);
    const [topUpAmount, setTopUpAmount] = useState("");
    const [isProcessing, setIsProcessing] = useState(false);
    const [userUsdcBalance, setUserUsdcBalance] = useState("0.00");

    const toastId = useRef<string | number | null>(null);

    const loadData = useCallback(async () => {
        if (!address) return;
        setIsLoading(true);
        try {
            const pda = new PublicKey(address);
            const [data, bal, meta, receipts] = await Promise.all([
                fetchVaultData(connection, pda),
                fetchVaultBalance(connection, pda),
                getVaultByAddress(address),
                getReceiptsByVault(address),
            ]);
            setOnchain(data);
            setBalance(bal);
            setVaultData(meta);
            const wr = receipts.find(r => r.type === "completed" || r.type === "breaked");
            if (wr) setWithdrawalReceipt(wr);

            if (data && publicKey && data.owner.toString() !== publicKey.toString()) {
                router.push("/dashboard/savings");
                return;
            }
        } catch (e) {
            console.error("[VaultDetail] Load error:", e);
        } finally {
            setIsLoading(false);
        }
    }, [address, connection, publicKey, router]);

    const loadUserBalance = useCallback(async () => {
        if (!publicKey) return;
        try {
            const ata = await getAssociatedTokenAddress(USDC_MINT, publicKey);
            const balanceInfo = await connection.getTokenAccountBalance(ata);
            setUserUsdcBalance(balanceInfo.value.uiAmountString || "0.00");
        } catch { setUserUsdcBalance("0.00"); }
    }, [publicKey, connection]);

    useEffect(() => { setQuote(MOTIVATION_QUOTES[Math.floor(Math.random() * MOTIVATION_QUOTES.length)]); }, []);
    useEffect(() => { loadData(); }, [loadData]);
    useEffect(() => { loadUserBalance(); }, [loadUserBalance]);

    const unlockDate = onchain ? new Date(onchain.unlockTimestamp * 1000) : new Date();
    const isLocked = new Date() < unlockDate;
    const countdown = useCountdown(unlockDate);
    const isOwner = publicKey && onchain && publicKey.toString() === onchain.owner.toString();

    const progressValue = useMemo(() => {
        if (!vaultData?.targetAmount || !balance) return 0;
        const current = parseFloat(balance);
        const target = parseFloat(vaultData.targetAmount);
        if (target === 0) return 100;
        return Math.min(100, (current / target) * 100);
    }, [vaultData, balance]);

    const handleWithdrawUnlocked = useCallback(async () => {
        if (!publicKey || !onchain) return;
        setIsProcessing(true);
        toastId.current = toast.loading("Initializing Transaction...", toastStyle);
        try {
            const program = getSaviqueProgram(connection, { publicKey } as any);
            const vaultPDA = new PublicKey(address);
            const [vaultTokenAccount] = deriveVaultTokenAccountPDA(vaultPDA);
            const userTokenAccount = await getAssociatedTokenAddress(USDC_MINT, publicKey);
            const treasuryTokenAccount = await getAssociatedTokenAddress(USDC_MINT, TREASURY_WALLET);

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

            await saveReceipt({ walletAddress: publicKey.toString(), vaultAddress: address, txHash: sig, timestamp: Date.now(), purpose: `Withdrawal: ${onchain?.purpose}`, amount: parseFloat(balance).toFixed(2), type: "completed", verified: false });
            await createNotification(publicKey.toString(), "Withdrawal Secure", `Successfully withdrew funds from your "${onchain?.purpose}" savings.`, "success", "/dashboard/history");

            try {
                const profile = await getUserProfile(publicKey.toString());
                if (profile?.email) {
                    await fetch("/api/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "WITHDRAWAL_SUCCESS", userEmail: profile.email, purpose: onchain?.purpose, amount: balance, txHash: sig }) });
                }
            } catch { }

            await loadData();
            router.push("/dashboard/savings");
        } catch (e: any) {
            console.error("Withdraw error:", e);
            if (toastId.current) toast.dismiss(toastId.current);
            toast.error(`Transaction Failed: ${e?.message?.split("\n")[0] || "Unknown"}`, toastStyle);
        } finally {
            setIsProcessing(false);
        }
    }, [publicKey, address, balance, connection, sendTransaction, onchain, router, loadData]);

    const handleTopUp = useCallback(async () => {
        if (!publicKey || !topUpAmount || !onchain) return;
        const adding = parseFloat(topUpAmount);
        const current = parseFloat(balance);
        const target = vaultData?.targetAmount ? parseFloat(vaultData.targetAmount) : 0;

        if (target > 0 && current + adding > target) {
            toast.error(`Deposit exceeds goal! Your target is $${target}.`, toastStyle);
            return;
        }

        setIsProcessing(true);
        toastId.current = toast.loading("Processing Deposit...", toastStyle);
        try {
            const program = getSaviqueProgram(connection, { publicKey } as any);
            const vaultPDA = new PublicKey(address);
            const [vaultTokenAccount] = deriveVaultTokenAccountPDA(vaultPDA);
            const userTokenAccount = await getAssociatedTokenAddress(USDC_MINT, publicKey);

            const amountBN = new (require("bn.js"))(Math.floor(adding * Math.pow(10, USDC_DECIMALS)));

            const tx = await program.methods
                .deposit(amountBN)
                .accounts({
                    vault: vaultPDA,
                    vaultTokenAccount: vaultTokenAccount,
                    userTokenAccount: userTokenAccount,
                    owner: publicKey,
                    tokenProgram: TOKEN_PROGRAM_ID,
                } as any)
                .transaction();

            const sig = await sendTransaction(tx, connection);
            await connection.confirmTransaction(sig, "confirmed");

            toast.success("Deposit Successful!", { ...toastStyle, id: toastId.current });

            await saveReceipt({ walletAddress: publicKey.toString(), vaultAddress: address, txHash: sig, timestamp: Date.now(), purpose: `Contributed: ${onchain?.purpose}`, amount: parseFloat(topUpAmount).toFixed(2), type: "created", verified: false });
            await createNotification(publicKey.toString(), "Deposit Secure", `Successfully added ${topUpAmount} USDC to "${onchain?.purpose}".`, "success", `/dashboard/savings/${address}`);

            try {
                const profile = await getUserProfile(publicKey.toString());
                if (profile?.email) {
                    await fetch("/api/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "TOP_UP_CONFIRMED", userEmail: profile.email, purpose: onchain?.purpose, amount: topUpAmount, txHash: sig, currentBalance: balance }) });
                }
            } catch { }

            setTopUpAmount("");
            setIsTopUpMode(false);
            await loadData();
            await loadUserBalance();
            setTimeout(() => router.push("/dashboard/savings"), 1500);
        } catch (e: any) {
            console.error("Deposit error:", e);
            if (toastId.current) toast.dismiss(toastId.current);
            toast.error(`Deposit Failed: ${e?.message?.split("\n")[0] || "Unknown"}`, toastStyle);
        } finally {
            setIsProcessing(false);
        }
    }, [publicKey, address, topUpAmount, balance, vaultData, connection, sendTransaction, onchain, router, loadData, loadUserBalance]);

    if (!connected) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <Card className="p-12 text-center max-w-md bg-white/5 border-white/10">
                    <Wallet className="w-16 h-16 text-gray-500 mx-auto mb-4" />
                    <h2 className="text-2xl font-bold text-white mb-2">Connect Your Wallet</h2>
                    <p className="text-gray-400">Please connect your wallet to manage your savings.</p>
                </Card>
            </div>
        );
    }

    if (!address) return <div>Invalid Savings Address</div>;

    return (
        <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
            {/* Header */}
            <div className="flex items-center gap-4">
                <Link href={`/dashboard/savings?tab=${returnTab}`}>
                    <Button variant="ghost" size="icon" className="rounded-full hover:bg-white/10">
                        <ArrowLeft className="w-5 h-5 text-gray-400" />
                    </Button>
                </Link>
                <div>
                    <h1 className="text-2xl font-bold text-white flex items-center gap-2">
                        {onchain?.purpose || "Savings Details"}
                        <span className={`px-2 py-0.5 rounded text-xs border ${withdrawalReceipt?.type === "breaked" ? "bg-red-500/10 border-red-500/20 text-red-500" : "bg-green-500/10 border-green-500/20 text-green-500"}`}>
                            {parseFloat(balance) <= 0 ? (withdrawalReceipt?.type === "breaked" ? "Broken" : "Completed") : (isLocked ? "Locked" : "Active")}
                        </span>
                    </h1>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {/* Main Status Card */}
                <Card className="md:col-span-2 p-8 bg-gradient-to-br from-zinc-900 to-zinc-950 border-zinc-800 relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2" />
                    <div className="relative z-10 flex flex-col items-center justify-center text-center h-full py-8 space-y-6">
                        {isLoading ? (
                            <Loader2 className="w-10 h-10 animate-spin text-primary" />
                        ) : parseFloat(balance) > 0 && isLocked ? (
                            <>
                                <div className="w-20 h-20 bg-orange-500/10 rounded-full flex items-center justify-center border border-orange-500/20 shadow-[0_0_30px_rgba(249,115,22,0.15)]">
                                    <Lock className="w-10 h-10 text-orange-500" />
                                </div>
                                <div className="space-y-2">
                                    <p className="text-zinc-500 font-medium tracking-wide text-sm uppercase">Time Remaining</p>
                                    <div className="flex items-baseline justify-center gap-2 text-3xl md:text-4xl font-bold text-white tabular-nums tracking-tight">
                                        {countdown.days > 0 && <span>{countdown.days}<span className="text-lg text-zinc-600 ml-1 mr-3">d</span></span>}
                                        <span>{countdown.hours.toString().padStart(2, "0")}<span className="text-lg text-zinc-600 ml-1 mr-3">h</span></span>
                                        <span>{countdown.minutes.toString().padStart(2, "0")}<span className="text-lg text-zinc-600 ml-1 mr-3">m</span></span>
                                        <span className="text-zinc-500">{countdown.seconds.toString().padStart(2, "0")}<span className="text-lg text-zinc-600 ml-1">s</span></span>
                                    </div>
                                    <p className="text-sm text-zinc-500">Until {unlockDate.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
                                </div>
                                {vaultData?.targetAmount && parseFloat(vaultData.targetAmount) > 0 && (
                                    <div className="w-full max-w-md space-y-3 mt-4">
                                        <div className="flex justify-between items-end">
                                            <div className="text-left"><p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold">Goal Progress</p><p className="text-sm font-bold text-white">{progressValue.toFixed(1)}%</p></div>
                                            <div className="text-right"><p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold">Target</p><p className="text-sm font-bold text-primary">${parseFloat(vaultData.targetAmount).toLocaleString()}</p></div>
                                        </div>
                                        <Progress value={progressValue} className="h-2 bg-white/5 border border-white/10 overflow-hidden" />
                                        <div className="flex justify-between text-[10px] text-zinc-600">
                                            <span>${parseFloat(balance).toLocaleString()} Saved</span>
                                            <span>${Math.max(0, parseFloat(vaultData.targetAmount) - parseFloat(balance)).toLocaleString()} Remaining</span>
                                        </div>
                                    </div>
                                )}
                            </>
                        ) : (
                            <>
                                <div className={`w-20 h-20 ${withdrawalReceipt?.type === "breaked" ? "bg-red-500/10 border-red-500/20" : "bg-[#E62058]/10 border-[#E62058]/20"} rounded-full flex items-center justify-center border shadow-lg`}>
                                    {withdrawalReceipt?.type === "breaked" ? <ShieldCheck className="w-10 h-10 text-red-500" /> : <Unlock className="w-10 h-10 text-[#E62058]" />}
                                </div>
                                <div>
                                    <h2 className="text-4xl font-bold text-white mb-2">{withdrawalReceipt?.type === "breaked" ? "Savings Closed" : "Goal Achieved!"}</h2>
                                    <p className="text-zinc-400 max-w-sm mx-auto">{withdrawalReceipt?.type === "breaked" ? "This Savings was closed early. Your principal (after penalty) has been returned to your wallet." : "You have successfully completed your savings goal. Your funds have been withdrawn."}</p>
                                </div>
                            </>
                        )}
                    </div>
                </Card>

                {/* Info & Actions Column */}
                <div className="space-y-6">
                    {/* Balance Card */}
                    <Card className="p-6 bg-zinc-900/50 border-zinc-800">
                        <p className="text-sm text-zinc-500 mb-1">{parseFloat(balance) <= 0 ? "Total Withdrawn" : "Total Savings"}</p>
                        <div className="space-y-2">
                            <h3 className="text-2xl font-bold text-white flex items-baseline gap-1">
                                {parseFloat(balance) > 0 ? parseFloat(balance).toFixed(2) : (withdrawalReceipt ? withdrawalReceipt.amount : "0.00")}
                                <span className="text-sm font-normal text-zinc-500">USDC</span>
                            </h3>
                            {withdrawalReceipt?.penalty && parseFloat(withdrawalReceipt.penalty) > 0 && (
                                <div className="flex items-center gap-2 text-red-500/80 text-[10px] font-bold uppercase tracking-wider">
                                    <AlertTriangle className="w-3 h-3" /> Penalty Applied: -{withdrawalReceipt.penalty} USDC
                                </div>
                            )}
                        </div>
                    </Card>

                    {/* Quote Card */}
                    <Card className="p-6 bg-primary/5 border-primary/20">
                        <p className="text-primary/80 font-medium text-sm italic leading-relaxed">"{quote}"</p>
                    </Card>

                    {/* Beneficiary */}
                    {onchain?.beneficiary && onchain.beneficiary.toString() !== "11111111111111111111111111111111" && onchain.beneficiary.toString() !== onchain.owner.toString() && (
                        <Card className="p-4 bg-zinc-900 border-zinc-800">
                            <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-2">Emergency Beneficiary</p>
                            <div className="flex items-center gap-2 text-xs text-white font-mono bg-black/30 p-2 rounded border border-white/5">
                                <ShieldCheck className="w-3 h-3 text-primary" />
                                {onchain.beneficiary.toString().slice(0, 6)}...{onchain.beneficiary.toString().slice(-4)}
                            </div>
                        </Card>
                    )}

                    {/* Actions */}
                    <div className="space-y-3 pt-2">
                        {parseFloat(balance) <= 0 ? (
                            <Button disabled className="w-full bg-zinc-800/50 text-zinc-500 border border-zinc-700/30 cursor-not-allowed">Savings Inactive</Button>
                        ) : isLocked ? (
                            <>
                                {vaultData?.targetAmount && parseFloat(vaultData.targetAmount) > parseFloat(balance) && (
                                    <>
                                        {isTopUpMode ? (
                                            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="space-y-4 p-4 rounded-xl bg-white/5 border border-white/10">
                                                <div className="space-y-2">
                                                    <div className="flex justify-between text-xs">
                                                        <span className="text-zinc-500">Amount to Add</span>
                                                        <span className="text-zinc-400">Bal: {userUsdcBalance} USDC</span>
                                                    </div>
                                                    <input
                                                        type="number" placeholder="0.00"
                                                        className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-primary/50 text-sm [appearance:textfield]"
                                                        value={topUpAmount}
                                                        onChange={(e) => setTopUpAmount(e.target.value)}
                                                    />
                                                </div>
                                                <div className="flex gap-2">
                                                    <Button className="flex-1 h-9 rounded-lg" onClick={handleTopUp} disabled={isProcessing || !topUpAmount}>
                                                        {isProcessing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <ArrowUpCircle className="w-4 h-4 mr-2" />}
                                                        {isProcessing ? "Processing..." : "Confirm"}
                                                    </Button>
                                                    <Button variant="ghost" className="h-9 w-9 p-0 rounded-lg hover:bg-white/10" onClick={() => { setIsTopUpMode(false); setTopUpAmount(""); }}>
                                                        <ArrowLeft className="w-4 h-4" />
                                                    </Button>
                                                </div>
                                            </motion.div>
                                        ) : (
                                            <Button className="w-full h-12 rounded-xl bg-primary hover:bg-primary/90 text-white font-bold shadow-lg shadow-primary/20" onClick={() => setIsTopUpMode(true)}>
                                                <Plus className="w-5 h-5 mr-2" /> Top Up Savings
                                            </Button>
                                        )}
                                    </>
                                )}
                                <Button variant="ghost" size="sm" className="w-full border-white/5 border py-3 text-zinc-500 hover:text-red-400 hover:bg-red-500/5 mt-2" onClick={() => setIsBreakModalOpen(true)}>
                                    <AlertTriangle className="w-4 h-4 mr-2" /> Break Savings Early
                                </Button>
                            </>
                        ) : (
                            <div className="space-y-3">
                                {isOwner && (
                                    <Button size="lg" className="w-full bg-[#E62058] hover:bg-[#E62058]/90 text-white shadow-lg shadow-primary/20" onClick={handleWithdrawUnlocked} disabled={isProcessing}>
                                        {isProcessing ? "Processing..." : "Withdraw Funds"}
                                    </Button>
                                )}
                                {!isOwner && (
                                    <Button disabled className="w-full bg-zinc-800/50 text-zinc-500 border border-zinc-700/30 cursor-not-allowed">Vault Matured</Button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <VaultBreakModal
                isOpen={isBreakModalOpen}
                onClose={() => setIsBreakModalOpen(false)}
                address={address}
                purpose={onchain?.purpose || ""}
                balance={balance}
            />
        </div>
    );
}