"use client";

import { useState, useEffect, useRef } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { toast } from "sonner";
import { Loader2, ShieldCheck, Clock, Wallet, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { getAllVaults } from "@/lib/receiptService";
import { fetchVaultData, fetchVaultBalance, getSaviqueProgram, getVaultTokenAccountPDA } from "@/hooks/useSavique";
import { getAssociatedTokenAddress, TOKEN_PROGRAM_ID } from "@solana/spl-token";

interface EligibleVault {
    address: string;
    purpose: string;
    beneficiary: string;
    balance: string;
    unlockTime: number;
    gracePeriodEnd: number;
}

export default function BeneficiaryReleasesPage() {
    const [eligibleVaults, setEligibleVaults] = useState<EligibleVault[]>([]);
    const [loading, setLoading] = useState(true);
    const [processingVault, setProcessingVault] = useState<string | null>(null);

    const { connection } = useConnection();
    const { publicKey, sendTransaction } = useWallet();
    const toastId = useRef<string | number | null>(null);

    const toastStyle = {
        className: "bg-[#E62058]/10 border-[#E62058]/20 text-[#E62058]",
        style: {
            backgroundColor: 'rgba(230, 32, 88, 0.1)',
            borderColor: 'rgba(230, 32, 88, 0.2)',
            color: '#E62058'
        }
    };

    const fetchEligibleVaults = async () => {
        if (!connection) return;

        try {
            setLoading(true);
            const allVaultsFromDb = await getAllVaults();
            const eligible: EligibleVault[] = [];
            const now = Math.floor(Date.now() / 1000);

            // Process in chunks to avoid RPC rate limits
            const CHUNK_SIZE = 5;
            for (let i = 0; i < allVaultsFromDb.length; i += CHUNK_SIZE) {
                const chunk = allVaultsFromDb.slice(i, i + CHUNK_SIZE);
                await Promise.all(chunk.map(async (v) => {
                    try {
                        const vaultPDA = new PublicKey(v.vaultAddress);
                        const vaultData = await fetchVaultData(connection, vaultPDA);
                        
                        if (vaultData) {
                            const balance = await fetchVaultBalance(connection, vaultPDA);
                            const unlockTimestamp = vaultData.unlockTimestamp;
                            // 5 min grace period as per lib.rs (300 seconds)
                            const gracePeriodSeconds = 300; 
                            const gracePeriodEnd = unlockTimestamp + gracePeriodSeconds;

                            // Check if eligible
                            if (
                                vaultData.beneficiary.toString() !== PublicKey.default.toString() &&
                                now > gracePeriodEnd &&
                                parseFloat(balance) > 0
                            ) {
                                eligible.push({
                                    address: v.vaultAddress,
                                    purpose: vaultData.purpose,
                                    beneficiary: vaultData.beneficiary.toString(),
                                    balance: balance,
                                    unlockTime: unlockTimestamp,
                                    gracePeriodEnd,
                                });
                            }
                        }
                    } catch (err) {
                        console.error(`Error reading vault ${v.vaultAddress}:`, err);
                    }
                }));
            }

            setEligibleVaults(eligible);
        } catch (error) {
            console.error("Error fetching eligible vaults:", error);
            toast.error("Failed to load eligible vaults", toastStyle);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchEligibleVaults();
    }, [connection]);

    const handleAuthorize = async (vaultAddress: string, beneficiaryAddress: string) => {
        if (!publicKey || !connection) {
            toast.error("Wallet not connected");
            return;
        }

        setProcessingVault(vaultAddress);
        toastId.current = toast.loading("Authorizing Release...", toastStyle);

        try {
            const program = getSaviqueProgram(connection, { publicKey } as any);
            const vaultPDA = new PublicKey(vaultAddress);
            const beneficiaryPK = new PublicKey(beneficiaryAddress);
            
            // Get ATAs
            const vaultTokenAccount = getVaultTokenAccountPDA(vaultPDA);
            const beneficiaryTokenAccount = await getAssociatedTokenAddress(
                new PublicKey("EPjFWdd5AufqztE9qxAv9BW7qpePY98iH1iqc29TBTGB"), // USDC Mint
                beneficiaryPK
            );

            const tx = await program.methods
                .claimByBeneficiary()
                .accounts({
                    vault: vaultPDA,
                    vaultTokenAccount: vaultTokenAccount,
                    beneficiaryTokenAccount: beneficiaryTokenAccount,
                    tokenProgram: TOKEN_PROGRAM_ID,
                } as any)
                .transaction();

            const signature = await sendTransaction(tx, connection);
            await connection.confirmTransaction(signature, 'confirmed');

            if (toastId.current) toast.dismiss(toastId.current);
            toast.success("Release Authorized Successfully!", toastStyle);
            setProcessingVault(null);
            fetchEligibleVaults();
        } catch (error: any) {
            console.error("Authorize error:", error);
            if (toastId.current) toast.dismiss(toastId.current);
            toast.error(error.message || "Transaction failed", toastStyle);
            setProcessingVault(null);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <Loader2 className="w-8 h-8 text-primary animate-spin" />
            </div>
        );
    }

    return (
        <div className="max-w-6xl mx-auto space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold text-white mb-2">Beneficiary Releases</h1>
                    <p className="text-gray-400">Solana Vaults eligible for emergency beneficiary claim</p>
                </div>
                <Button
                    onClick={fetchEligibleVaults}
                    variant="outline"
                    className="border-white/10 hover:bg-[#E62058]/5 hover:text-[#E62058] transition-colors"
                >
                    Refresh
                </Button>
            </div>

            {eligibleVaults.length === 0 ? (
                <Card className="p-12 text-center bg-white/5 border-white/10">
                    <ShieldCheck className="w-16 h-16 text-gray-500 mx-auto mb-4" />
                    <h2 className="text-xl font-bold text-white mb-2">No Pending Releases</h2>
                    <p className="text-gray-400">
                        All vaults are either active or have been claimed by their owners.
                    </p>
                </Card>
            ) : (
                <div className="grid gap-4">
                    {eligibleVaults.map((vault) => (
                        <Card key={vault.address} className="p-6 bg-zinc-900/50 border-zinc-800 hover:border-zinc-700 transition-all">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                <div className="flex-1 space-y-3">
                                    <div className="flex items-start justify-between">
                                        <div>
                                            <h3 className="text-lg font-bold text-white mb-1">{vault.purpose}</h3>
                                            <Link
                                                href={`/dashboard/savings/${vault.address}`}
                                                className="text-xs text-gray-500 hover:text-primary font-mono"
                                            >
                                                {vault.address}
                                            </Link>
                                        </div>
                                        <div className="px-3 py-1 rounded-full bg-[#E62058]/10 border border-[#E62058]/20 text-[#E62058] text-xs font-bold">
                                            ELIGIBLE
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                        <div className="flex items-center gap-2 text-sm">
                                            <Wallet className="w-4 h-4 text-gray-500" />
                                            <span className="text-gray-400">Balance:</span>
                                            <span className="text-white font-bold">{parseFloat(vault.balance).toFixed(2)} USDC</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-sm">
                                            <ShieldCheck className="w-4 h-4 text-gray-500" />
                                            <span className="text-gray-400">Beneficiary:</span>
                                            <span className="text-white font-mono text-xs">{vault.beneficiary.slice(0, 6)}...{vault.beneficiary.slice(-6)}</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-sm">
                                            <Clock className="w-4 h-4 text-gray-500" />
                                            <span className="text-gray-400">Grace Ended:</span>
                                            <span className="text-white">{new Date(vault.gracePeriodEnd * 1000).toLocaleDateString()}</span>
                                        </div>
                                    </div>
                                </div>

                                <Button
                                    onClick={() => handleAuthorize(vault.address, vault.beneficiary)}
                                    disabled={processingVault === vault.address}
                                    className="bg-[#E62058] hover:bg-[#E62058]/90 text-white shadow-lg shadow-[#E62058]/20 min-w-[200px]"
                                >
                                    {processingVault === vault.address ? (
                                        <>
                                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                            Processing...
                                        </>
                                    ) : (
                                        <>
                                            <CheckCircle2 className="w-4 h-4 mr-2" />
                                            Authorize Release
                                        </>
                                    )}
                                </Button>
                            </div>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}
