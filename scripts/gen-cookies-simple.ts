
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

async function main() {
    console.log("--------------------------------------------------");
    console.log("🚀 Launching browser for manual Facebook login...");
    console.log("--------------------------------------------------");

    try {
        const browser = await chromium.launch({
            headless: false,
            args: [
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-gpu", // Windows compatibility
                "--window-position=0,0"
            ],
            ignoreDefaultArgs: ["--enable-automation"],
        });

        const context = await browser.newContext();
        const page = await context.newPage();

        console.log("Opening Facebook...");
        await page.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded" });

        console.log("\n👉 ACTION REQUIRED:");
        console.log("1. Please LOG IN to your Facebook account manually.");
        console.log("2. The script will wait until you are on the News Feed.");

        await page.waitForSelector('div[role="feed"], div[role="main"], div[aria-label="Stories"]', {
            timeout: 0 // Wait forever until user logs in
        });

        console.log("✅ Login Success detected!");
        const cookies = await context.cookies();
        const cookiePath = path.join(process.cwd(), "cookies", "facebook.json");

        fs.writeFileSync(cookiePath, JSON.stringify(cookies, null, 2));
        console.log(`\n🎉 SUCCESS! Saved ${cookies.length} fresh cookies.`);

        await browser.close();
    } catch (e: any) {
        console.error("\n❌ Error:", e.message);
    }
}

main();
