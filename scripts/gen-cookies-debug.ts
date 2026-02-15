
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

async function main() {
    console.log("1. Starting main...");

    try {
        console.log("2. Launching chromium (headless: false)...");
        const browser = await chromium.launch({
            headless: false,
            timeout: 30000
        });
        console.log("3. Browser launched!");

        const context = await browser.newContext();
        const page = await context.newPage();

        console.log("4. Navigating to Facebook...");
        await page.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded" });

        console.log("\n✅ ACTION REQUIRED:");
        console.log("Please log in to Facebook in the browser window.");
        console.log("Waiting for news feed...");

        await page.waitForSelector('div[role="feed"], div[role="main"]', { timeout: 0 });

        console.log("5. Feed detected! Saving cookies...");
        const cookies = await context.cookies();
        const cookiePath = path.join(process.cwd(), "cookies", "facebook.json");

        fs.writeFileSync(cookiePath, JSON.stringify(cookies, null, 2));
        console.log(`6. Saved ${cookies.length} cookies to ${cookiePath}`);

        await browser.close();
        console.log("7. All done!");
    } catch (e: any) {
        console.error("\n❌ ERROR during launch:", e);
    }
}

main();
