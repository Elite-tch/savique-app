"use client";

import { useEffect, useRef } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { toast } from "sonner";

const IDLE_TIMEOUT = 5 * 60 * 1000; // 5 minutes

export function AutoDisconnect() {
    const { disconnect, connected } = useWallet();
    const timerRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        if (!connected) return;

        const resetTimer = () => {
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => {
                disconnect();
                toast.warning("Disconnected due to inactivity", {
                    duration: 5000,
                    description: "You have been disconnected for your security after 5 minutes of inactivity."
                });
            }, IDLE_TIMEOUT);
        };

        const events = ["mousedown", "mousemove", "keydown", "scroll", "touchstart"];
        events.forEach((event) => window.addEventListener(event, resetTimer));
        resetTimer();

        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
            events.forEach((event) => window.removeEventListener(event, resetTimer));
        };
    }, [disconnect, connected]);

    return null;
}