import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    turbopack: {},
    webpack: (config, { isServer }) => {
        if (!isServer) {
            config.resolve.fallback = {
                ...config.resolve.fallback,
                fs: false,
                os: false,
                path: false,
                crypto: false,
            };
        }
        return config;
    },
    // Required for some Solana wallet adapters
    transpilePackages: [
        "@solana/wallet-adapter-base",
        "@solana/wallet-adapter-react",
        "@solana/wallet-adapter-react-ui",
        "@solana/wallet-adapter-wallets",
    ],
};

export default nextConfig;
