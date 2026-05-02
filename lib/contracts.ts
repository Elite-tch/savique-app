import { PublicKey } from "@solana/web3.js";
import SaviqueIDL from "../target/idl/savique.json";

// Solana Program Configurations
export const PROGRAM_ID = new PublicKey("HDCpXSPNtqsjZZMrELMVj7mDanhLA71xGtvSdv6bhasw");

// USDC Mint on Devnet (Commonly used)
// Change to EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v for Mainnet
export const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

// Treasury Address (Where penalties go)
export const TREASURY_WALLET = new PublicKey("2cxXwPQPv69f8RhCWM5mjxVLoriWZoJPMa1WNimbaHzp");

export const IDL = SaviqueIDL;

