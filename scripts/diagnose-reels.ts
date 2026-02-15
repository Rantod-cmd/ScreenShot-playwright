import { chromium } from "playwright";
import fs from "fs";
import path from "path";

async function run() {
    const url = "https://www.facebook.com/share/r/18K5wDiyRW/";
    const browser = await chromium.launch({ headless: true });

    const cookiesPath = path.join(process.cwd(), "cookies", "facebook.json");
    const statePath = path.join(process.cwd(), "cookies", "state.json");

    const context = await browser.newContext({
        storageState: fs.existsSync(statePath) ? statePath : undefined,
        viewport: { width: 1440, height: 1080 }
    });

    if (!fs.existsSync(statePath) && fs.existsSync(cookiesPath)) {
        const cookies = JSON.parse(fs.readFileSync(cookiesPath, "utf-8"));
        await context.addCookies(cookies.map((c: any) => ({
            ...c,
            expires: c.expirationDate || c.expiry || -1,
            sameSite: "Lax"
        })));
    }

    const page = await context.newPage();
    console.log(`Navigating to ${url}...`);
    await page.goto(url, { waitUntil: "networkidle" });

    // Wait for comments a bit
    await page.waitForTimeout(5000);

    // Check if we are on a Reels page and if comments are closed
    await page.screenshot({ path: "public/reels-initial.png" });

    const data = await page.evaluate(() => {
        const articles = Array.from(document.querySelectorAll('[role="article"]'));
        const labels = Array.from(document.querySelectorAll('*'))
            .filter(el => el.hasAttribute('aria-label'))
            .map(el => ({ tag: el.tagName, label: el.getAttribute('aria-label'), role: el.getAttribute('role') }))
            .filter(x => x.label?.toLowerCase().includes('comment') || x.label?.includes('ความคิดเห็น'));

        return {
            totalArticles: articles.length,
            matchingLabels: labels,
            htmlSlice: document.body.innerHTML.substring(0, 1000)
        };
    });

    console.log("Diagnostic Data:", JSON.stringify(data, null, 2));

    await page.screenshot({ path: "public/reels-diagnose.png" });
    await browser.close();
}

run().catch(console.error);
