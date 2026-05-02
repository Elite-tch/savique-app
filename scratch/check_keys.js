const { PublicKey } = require("@solana/web3.js");

try {
    const pk = new PublicKey("Sav1que111111111111111111111111111111111111");
    console.log("Valid:", pk.toString());
} catch (e) {
    console.error("Invalid:", e.message);
}

try {
    const treasury = new PublicKey("Sav1queTreasury11111111111111111111111111");
    console.log("Treasury Valid:", treasury.toString());
} catch (e) {
    console.error("Treasury Invalid:", e.message);
}
