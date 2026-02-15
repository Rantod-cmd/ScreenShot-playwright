
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

async function main() {
    console.log("--------------------------------------------------");
    console.log("🚀 Launching simple browser for manual login...");
    console.log("--------------------------------------------------");

    // Try simpler launch to ensure it opens on Windows
    const browser = await chromium.launch({
        headless: false,
        channel: "chrome", // Try to use installed Chrome if possible
    }).catch(async () => {
        console.log("Falling back to default chromium bundle...");
        return await chromium.launch({ headless: false });
    });

    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
    });

    const page = await context.newPage();

    console.log("Opening Facebook...");
    try {
        await page.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded" });

        console.log("\n👉 ACTION REQUIRED:");
        console.log("1. Please LOG IN to your Facebook account in the browser window.");
        console.log("2. Once you see your News Feed, I will detect it and save the cookies.\n");

        // Wait for feed or profile to appear
        await page.waitForSelector('div[role="feed"], div[role="main"], div[aria-label="Stories"], #mount_0_0_, [aria-label="Facebook"]', {
            timeout: 300000
        });

        console.log("✅ Login Success detected!");
        await page.waitForTimeout(3000);

        const cookies = await context.cookies();
        const cookiePath = path.join(process.cwd(), "cookies", "facebook.json");

        if (!fs.existsSync(path.dirname(cookiePath))) fs.mkdirSync(path.dirname(cookiePath), { recursive: true });

        fs.writeFileSync(cookiePath, JSON.stringify(cookies, null, 2));

        console.log(`\n🎉 SUCCESS! Saved ${cookies.length} fresh cookies.`);
        console.log(`📍 ${cookiePath}`);

    } catch (e: any) {
        console.error("\n❌ Error or Timeout:", e.message);
    } finally {
        await browser.close();
    }
}

main().catch(console.error);
