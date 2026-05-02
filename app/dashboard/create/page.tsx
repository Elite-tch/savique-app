"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, AlertTriangle, ShieldCheck, Coins, Lock, Calendar, TrendingUp, Info, Wallet, Loader2, Check, ChevronDown } from "lucide-react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction, SystemProgram, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import {
    getAssociatedTokenAddress,
    getAccount,
    createAssociatedTokenAccountInstruction,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { BN, AnchorProvider, Program } from "@coral-xyz/anchor";
import { toast } from "sonner";
import { saveReceipt, saveVault } from "@/lib/receiptService";
import { createNotification } from "@/lib/notificationService";
import { getUserProfile } from "@/lib/userService";
import { USDC_MINT, PROGRAM_ID, IDL } from "@/lib/contracts";
import { deriveVaultPDA, deriveVaultTokenAccountPDA, USDC_DECIMALS, getSaviqueProgram } from "@/hooks/useSavique";

const FIXED_PENALTY = 10;

function CustomSelect({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
    const [isOpen, setIsOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false); };
        document.addEventListener("mousedown", handler);
        return () => document.removeEventListener("mousedown", handler);
    }, []);

    const selected = options.find(o => o.value === value);
    return (
        <div className="space-y-2 relative" ref={ref}>
            <label className="text-xs text-gray-400">{label}</label>
            <div onClick={() => setIsOpen(!isOpen)} className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white flex items-center justify-between cursor-pointer hover:border-primary/50 transition-all">
                <span>{selected?.label || "Select..."}</span>
                <ChevronDown className={`w-4 h-4 text-gray-500 transition-transform ${isOpen ? "rotate-180" : ""}`} />
            </div>
            {isOpen && (
                <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="absolute z-50 top-full left-0 w-full mt-2 bg-[#1a1a1d] border border-white/10 rounded-xl shadow-2xl overflow-hidden backdrop-blur-xl">
                    <div className="max-h-60 overflow-y-auto no-scrollbar">
                        {options.map(opt => (
                            <div key={opt.value} onClick={() => { onChange(opt.value); setIsOpen(false); }} className={`px-4 py-3 text-sm cursor-pointer transition-colors flex items-center justify-between ${value === opt.value ? "bg-primary/20 text-white font-bold" : "text-gray-400 hover:bg-white/5 hover:text-white"}`}>
                                {opt.label}
                                {value === opt.value && <Check className="w-3 h-3 text-primary" />}
                            </div>
                        ))}
                    </div>
                </motion.div>
            )}
        </div>
    );
}

type Step = "idle" | "creating" | "done";

export default function CreatePersonalVault() {
    const router = useRouter();
    const { publicKey, connected, sendTransaction } = useWallet();
    const { connection } = useConnection();

    const [usdcBalance, setUsdcBalance] = useState("0.00");
    const [formData, setFormData] = useState({
        purpose: "",
        amount: "",
        targetAmount: "",
        duration: "30",
        durationUnit: "days" as "minutes" | "hours" | "days",
        beneficiary: "",
    });
    const [customDuration, setCustomDuration] = useState("");
    const [currentStep, setCurrentStep] = useState<Step>("idle");
    const toastId = useRef<string | number | null>(null);

    const toastStyle = {
        className: "bg-[#E62058]/10 border-[#E62058]/20 text-[#E62058]",
        style: { backgroundColor: "rgba(230,32,88,0.1)", borderColor: "rgba(230,32,88,0.2)", color: "#E62058" },
    };

    // Load user USDC balance
    const loadBalance = useCallback(async () => {
        if (!publicKey) return;
        try {
            const ata = await getAssociatedTokenAddress(USDC_MINT, publicKey);
            const acc = await getAccount(connection, ata);
            setUsdcBalance((Number(acc.amount) / Math.pow(10, USDC_DECIMALS)).toFixed(2));
        } catch { setUsdcBalance("0.00"); }
    }, [publicKey, connection]);

    useEffect(() => { loadBalance(); }, [loadBalance]);

    // Calculate lock duration in seconds
    const getLockSeconds = () => {
        const val = customDuration ? parseInt(customDuration) : parseInt(formData.duration);
        if (formData.durationUnit === "minutes") return val * 60;
        if (formData.durationUnit === "hours") return val * 3600;
        return val * 86400;
    };

    const unlockDate = new Date(Date.now() + getLockSeconds() * 1000);
    const potentialPenalty = formData.amount ? (parseFloat(formData.amount) * FIXED_PENALTY / 100).toFixed(4) : "0";
    const isProcessing = currentStep !== "idle" && currentStep !== "done";

    const getButtonText = () => {
        if (currentStep === "creating") return "Creating Vault on Solana...";
        if (currentStep === "done") return "Redirecting...";
        return "Create & Lock Funds";
    };

    const handleCreate = useCallback(async () => {
        if (!publicKey || !formData.purpose || !formData.amount) return;
        setCurrentStep("creating");
        toastId.current = toast.loading("Creating & Funding Savings...", toastStyle);

        try {
            const unlockTimestamp = Math.floor(Date.now() / 1000) + getLockSeconds();
            const penaltyBps = FIXED_PENALTY * 100;
            const amountLamports = Math.floor(parseFloat(formData.amount) * Math.pow(10, USDC_DECIMALS));

            // Derive vault PDAs
            const [vaultPDA] = deriveVaultPDA(publicKey, formData.purpose);
            const [vaultTokenAccount] = deriveVaultTokenAccountPDA(vaultPDA);
            const userTokenAccount = await getAssociatedTokenAddress(USDC_MINT, publicKey);

            // Beneficiary defaults to the owner if not provided
            const beneficiary = formData.beneficiary
                ? new PublicKey(formData.beneficiary)
                : publicKey;

            // Build Anchor program instance using a basic provider (we won't use it to send)
            const provider = new AnchorProvider(connection, {} as any, { preflightCommitment: "confirmed" });
            const program = new Program(IDL as any, provider);

            const tx = new Transaction();

            // Check if user ATA exists; create it first if not
            const userAtaInfo = await connection.getAccountInfo(userTokenAccount);
            if (!userAtaInfo) {
                tx.add(
                    createAssociatedTokenAccountInstruction(publicKey, userTokenAccount, publicKey, USDC_MINT, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID)
                );
            }

            // Step 1: initialize_vault instruction
            const initIx = await (program.methods as any)
                .initializeVault(
                    formData.purpose,
                    new BN(unlockTimestamp),
                    new BN(penaltyBps),
                    beneficiary
                )
                .accounts({
                    vault: vaultPDA,
                    vaultTokenAccount: vaultTokenAccount,
                    usdcMint: USDC_MINT,
                    owner: publicKey,
                    systemProgram: SystemProgram.programId,
                    tokenProgram: TOKEN_PROGRAM_ID,
                    rent: SYSVAR_RENT_PUBKEY,
                })
                .instruction();
            tx.add(initIx);

            // Step 2: deposit instruction
            const depositIx = await (program.methods as any)
                .deposit(new BN(amountLamports))
                .accounts({
                    vault: vaultPDA,
                    vaultTokenAccount: vaultTokenAccount,
                    userTokenAccount: userTokenAccount,
                    owner: publicKey,
                    tokenProgram: TOKEN_PROGRAM_ID,
                })
                .instruction();
            tx.add(depositIx);

            // Send all instructions in a single transaction
            const { blockhash } = await connection.getLatestBlockhash();
            tx.recentBlockhash = blockhash;
            tx.feePayer = publicKey;

            const sig = await sendTransaction(tx, connection);
            await connection.confirmTransaction(sig, "confirmed");

            const vaultAddr = vaultPDA.toString();
            toast.success("Savings Created!", { ...toastStyle, id: toastId.current });
            setCurrentStep("done");

            // Persist vault + receipt
            await saveVault({
                vaultAddress: vaultAddr,
                owner: publicKey.toString(),
                factoryAddress: PROGRAM_ID.toString(),
                createdAt: Date.now(),
                purpose: formData.purpose,
                targetAmount: formData.targetAmount || "0",
                beneficiary: formData.beneficiary || "",
            });

            await saveReceipt({ walletAddress: publicKey.toString(), vaultAddress: vaultAddr, txHash: sig, timestamp: Date.now(), purpose: formData.purpose, amount: formData.amount, verified: false, type: "created" });
            await createNotification(publicKey.toString(), "Savings Created", `Your Savings "${formData.purpose}" has been successfully secured.`, "success", `/dashboard/savings/${vaultAddr}`);

            const unlockDateStr = unlockDate.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
            try {
                const profile = await getUserProfile(publicKey.toString());
                if (profile?.email && (!profile.notificationPreferences || profile.notificationPreferences.deposits)) {
                    await fetch("/api/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "DEPOSIT_CONFIRMED", userEmail: profile.email, purpose: formData.purpose, amount: formData.amount, txHash: sig, unlockDate: unlockDateStr, targetAmount: formData.targetAmount || "0" }) });
                }
            } catch { }

            setTimeout(() => router.push("/dashboard/savings"), 1500);
        } catch (e: any) {
            console.error("Create vault failed:", e);
            if (toastId.current) toast.dismiss(toastId.current);
            toast.error(`Transaction Failed: ${e?.message?.split("\n")[0] || "Unknown error"}`, toastStyle);
            setCurrentStep("idle");
        }
    }, [publicKey, formData, connection, sendTransaction, router]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!connected || !publicKey) { alert("Please connect your wallet first"); return; }
        if (!formData.amount || parseFloat(formData.amount) <= 0) { alert("Please enter a valid deposit amount"); return; }
        handleCreate();
    };

    if (!connected) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <Card className="p-12 text-center max-w-md bg-white/5 border-white/10">
                    <Wallet className="w-16 h-16 text-gray-500 mx-auto mb-4" />
                    <h2 className="text-2xl font-bold text-white mb-2">Connect Your Wallet</h2>
                    <p className="text-gray-400">Please connect your wallet to create a savings vault.</p>
                </Card>
            </div>
        );
    }

    return (
        <div className="max-w-4xl mx-auto">
            <div className="grid md:grid-cols-3 gap-6">
                <div className="md:col-span-2">
                    <Card className="md:p-8">
                        <div className="mb-8">
                            <h2 className="text-3xl font-bold text-white mb-2">Commit Your Savings</h2>
                            <p className="text-gray-400">Lock your USDC to reach your goals and earn a success bonus upon completion.</p>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-6">
                            <div className="space-y-2">
                                <label className="text-sm font-semibold text-white flex items-center gap-2"><TrendingUp className="w-4 h-4 text-primary" /> Savings Goal</label>
                                <input type="text" placeholder="e.g., New Laptop, Emergency Fund" required maxLength={50} disabled={isProcessing}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 text-white focus:border-primary/50 focus:outline-none"
                                    value={formData.purpose} onChange={(e) => setFormData({ ...formData, purpose: e.target.value })} />
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-semibold text-white flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-primary" /> Emergency Beneficiary (Optional)</label>
                                <input type="text" placeholder="Enter Solana wallet address" disabled={isProcessing}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 text-white focus:border-primary/50 focus:outline-none font-mono text-sm"
                                    value={formData.beneficiary} onChange={(e) => setFormData({ ...formData, beneficiary: e.target.value })} />
                                <p className="text-[10px] text-gray-500 italic">If you remain inactive after the lock ends, this wallet can claim the funds.</p>
                            </div>

                            <div className="grid md:grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-white flex items-center gap-2"><Coins className="w-4 h-4 text-primary" /> Initial Deposit</label>
                                    <div className="relative">
                                        <input type="number" required step="0.01" min="0.1" disabled={isProcessing}
                                            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 pr-20 text-white focus:border-primary/50 focus:outline-none [appearance:textfield]"
                                            value={formData.amount} onChange={(e) => setFormData({ ...formData, amount: e.target.value })} />
                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 font-medium">USDC</span>
                                    </div>
                                    <p className="text-xs text-gray-500 mt-1">Available: {usdcBalance} USDC</p>
                                </div>

                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-white flex items-center gap-2"><TrendingUp className="w-4 h-4 text-primary" /> Target Goal (Optional)</label>
                                    <div className="relative">
                                        <input type="number" step="0.01" disabled={isProcessing}
                                            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 pr-20 text-white focus:border-primary/50 focus:outline-none [appearance:textfield]"
                                            value={formData.targetAmount} onChange={(e) => setFormData({ ...formData, targetAmount: e.target.value })} />
                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 font-medium">USDC</span>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-3">
                                <div className="flex justify-between md:flex-row flex-col gap-2 md:items-center">
                                    <label className="text-sm font-semibold text-white flex items-center gap-2"><Calendar className="w-4 h-4 text-primary" /> Lock Duration</label>
                                    <div className="flex bg-white/5 p-1 rounded-lg border justify-end w-fit ml-auto border-white/10">
                                        {(["minutes", "hours", "days"] as const).map((u) => (
                                            <button key={u} type="button" onClick={() => setFormData({ ...formData, durationUnit: u })}
                                                className={`px-3 py-1 rounded-md text-[10px] uppercase font-bold transition-all ${formData.durationUnit === u ? "bg-primary text-white" : "text-gray-500"}`}>
                                                {u}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                                    {formData.durationUnit === "days" && [{ val: "7", label: "1 Week" }, { val: "30", label: "1 Month" }, { val: "90", label: "3 Months" }, { val: "180", label: "6 Months" }].map((o) => (
                                        <button type="button" key={o.val} onClick={() => { setFormData({ ...formData, duration: o.val }); setCustomDuration(""); }}
                                            className={`p-3 rounded-xl border-2 transition-all ${formData.duration === o.val ? "bg-primary/20 border-primary text-white" : "border-white/10 text-gray-400"}`}>
                                            <div className="font-bold">{o.label}</div><div className="text-xs opacity-70">{o.val} days</div>
                                        </button>
                                    ))}
                                    {formData.durationUnit === "hours" && [{ val: "1", label: "1 Hour" }, { val: "6", label: "6 Hours" }, { val: "12", label: "12 Hours" }, { val: "24", label: "24 Hours" }].map((o) => (
                                        <button type="button" key={o.val} onClick={() => { setFormData({ ...formData, duration: o.val }); setCustomDuration(""); }}
                                            className={`p-3 rounded-xl border-2 transition-all ${formData.duration === o.val ? "bg-primary/20 border-primary text-white" : "border-white/10 text-gray-400"}`}>
                                            <div className="font-bold">{o.label}</div>
                                        </button>
                                    ))}
                                    {formData.durationUnit === "minutes" && [{ val: "5", label: "5 Mins" }, { val: "15", label: "15 Mins" }, { val: "30", label: "30 Mins" }, { val: "45", label: "45 Mins" }].map((o) => (
                                        <button type="button" key={o.val} onClick={() => { setFormData({ ...formData, duration: o.val }); setCustomDuration(""); }}
                                            className={`p-3 rounded-xl border-2 transition-all ${formData.duration === o.val ? "bg-primary/20 border-primary text-white" : "border-white/10 text-gray-400"}`}>
                                            <div className="font-bold">{o.label}</div>
                                        </button>
                                    ))}
                                </div>

                                <input type="number" placeholder={`Custom ${formData.durationUnit}...`}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white focus:outline-none [appearance:textfield]"
                                    value={customDuration} onChange={(e) => { setCustomDuration(e.target.value); setFormData({ ...formData, duration: "" }); }} />
                                <p className="text-xs text-gray-500">Unlocks on: {unlockDate.toLocaleString()}</p>
                            </div>

                            {isProcessing && (
                                <div className="p-4 bg-primary/10 rounded-xl border border-primary/20 space-y-2">
                                    <div className="flex items-center gap-2">
                                        {currentStep === "creating" ? <Loader2 className="w-4 h-4 animate-spin text-primary" /> : <Check className="w-4 h-4 text-green-500" />}
                                        <span className={`text-sm ${currentStep === "creating" ? "text-primary font-bold" : "text-gray-400"}`}>Creating Vault & Depositing USDC...</span>
                                    </div>
                                </div>
                            )}

                            <Button type="submit" size="lg" className="w-full bg-primary hover:bg-primary/90 text-white font-semibold" disabled={isProcessing}>
                                {isProcessing && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                                {getButtonText()}
                            </Button>
                        </form>
                    </Card>
                </div>

                <div className="space-y-4">
                    <Card className="p-6 bg-gradient-to-br from-white/5 to-white/10 border-white/10">
                        <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2"><Info className="w-5 h-5 text-primary" /> Summary</h3>
                        <div className="space-y-4">
                            <div>
                                <p className="text-xs text-gray-500 mb-1">Locking Amount</p>
                                <p className="text-2xl font-bold text-white">{formData.amount || "0"} USDC</p>
                            </div>
                            <div className="h-px bg-white/10" />
                            <div>
                                <p className="text-xs text-gray-500 mb-1">Early Exit Fee</p>
                                <p className="text-sm font-medium text-red-500">{FIXED_PENALTY}% ({potentialPenalty} USDC)</p>
                            </div>
                            <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                                <p className="text-xs text-red-400 flex gap-2">
                                    <AlertTriangle className="w-4 h-4 shrink-0" />
                                    <span>Early withdrawal cancels all earned bonuses and incurs a 10% penalty.</span>
                                </p>
                            </div>
                        </div>
                    </Card>
                </div>
            </div>
        </div>
    );
}
