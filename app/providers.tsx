"use client";

import { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { clusterApiUrl } from "@solana/web3.js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AutoDisconnect } from "@/components/AutoDisconnect";
import { WalletSync } from "@/components/WalletSync";
import { WelcomeToast } from "@/components/WelcomeToast";

// Use Devnet for testing, switch to Mainnet for production
const NETWORK = WalletAdapterNetwork.Devnet;

// Optional: Override RPC endpoint for better reliability
const CUSTOM_RPC = process.env.NEXT_PUBLIC_SOLANA_RPC || clusterApiUrl(NETWORK);

const queryClient = new QueryClient();

export default function Providers({ children }: { children: React.ReactNode }) {
    // Standard wallets (Phantom, Solflare, etc.) are automatically detected via the Wallet Standard
    // and don't need to be explicitly initialized here.
    const wallets = useMemo(() => [], []);

    return (
        <ConnectionProvider endpoint={CUSTOM_RPC}>
            <WalletProvider wallets={wallets} autoConnect>
                <WalletModalProvider>
                    <QueryClientProvider client={queryClient}>
                        <AutoDisconnect />
                        <WalletSync />
                        <WelcomeToast />
                        {children}
                        <Toaster
                            position="top-right"
                            theme="dark"
                            closeButton
                            toastOptions={{
                                classNames: {
                                    toast: 'bg-primary hover:bg-primary/95 border-none shadow-2xl text-white font-medium rounded-xl',
                                    title: 'text-white font-bold text-sm',
                                    description: 'text-white/80 text-xs',
                                    closeButton: 'bg-white/10 text-white border border-white/20 hover:bg-white hover:text-primary transition-colors',
                                    icon: 'text-white',
                                    actionButton: 'bg-white text-primary hover:bg-white/90 font-bold',
                                    cancelButton: 'bg-white/10 text-white hover:bg-white/20',
                                }
                            }}
                        />
                    </QueryClientProvider>
                </WalletModalProvider>
            </WalletProvider>
        </ConnectionProvider>
    );
}
